#!/usr/bin/env python3
"""Strict offline Green Button ESPI XML (Atom/ESPI) *subset* importer.

No OAuth, no utility trust, no certificate entitlement, no network access.
Handles only interval delta electricity energy, flow 1 (delivered/import) or
19 (reverse/export), uom 72 (Wh) and explicit power-of-ten multipliers.
Other/ambiguous channels and mixed/missing intervals fail closed.
"""
from __future__ import annotations

import argparse
import csv
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlparse
from xml.etree import ElementTree as ET

ATOM = "{http://www.w3.org/2005/Atom}"
ESPI = "{http://naesb.org/espi}"
SCHEMA = "policylab.green_button_espi_offline.v1"
MAX_BYTES = 20 * 1024 * 1024
MAX_READINGS = 100_000
DIRECTIONS = {"1": ("grid_import", "grid_import_kwh"),
              "19": ("grid_export", "export_kwh")}


def require(condition, message):
    if not condition:
        raise ValueError("ESPI subset importer: " + message)


def sha256(data: bytes):
    return hashlib.sha256(data).hexdigest()


def childtext(el, tag):
    item = el.find(ESPI + tag)
    return item.text.strip() if item is not None and item.text else None


def resource_path(url):
    require(isinstance(url, str) and url.strip(), "missing explicit resource reference")
    parsed = urlparse(url)
    require(parsed.scheme in ("http", "https") and parsed.path.startswith("/"),
            "resource href must be an HTTP(S) URL with an explicit path")
    # Include the origin. Two unrelated custodians may use identical URL paths.
    require(parsed.hostname is not None and parsed.username is None and parsed.password is None,
            "invalid resource URL authority")
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}{parsed.path.rstrip('/')}"


def link_paths(entry, relation):
    return [resource_path(link.attrib.get("href"))
            for link in entry.findall(ATOM + "link")
            if link.attrib.get("rel") == relation]


def unique(items, description):
    require(len(items) == 1, f"{description}: exactly one reference required, found {len(items)}")
    return items[0]


def positive_int(value, label, max_value=2_678_400):
    require(value is not None and re.fullmatch(r"[0-9]+", value),
            label + " must be a positive integer")
    number = int(value)
    require(0 < number <= max_value, label + " is outside supported range")
    return number


def utc(timestamp):
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat(
        timespec="seconds").replace("+00:00", "Z")


def atomic_parse(xml_bytes):
    require(len(xml_bytes) <= MAX_BYTES, "XML exceeds 20 MiB limit")
    require(not re.search(br"<!\s*(?:DOCTYPE|ENTITY)\b", xml_bytes, flags=re.I),
            "DOCTYPE/ENTITY are not permitted in offline source files")
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise ValueError("ESPI subset importer: malformed XML") from exc
    require(root.tag == ATOM + "feed", "expected Atom feed namespace")
    return root


def parse(xml_bytes: bytes):
    root = atomic_parse(xml_bytes)
    rtypes, meters, blocks = {}, {}, []
    for entry in root.findall(ATOM + "entry"):
        content = entry.find(ATOM + "content")
        require(content is not None, "entry has no Atom content")
        found = list(content)
        require(len(found) == 1, "expected exactly one resource per Atom entry")
        resource = found[0]
        if resource.tag == ESPI + "ReadingType":
            ref = unique(link_paths(entry, "self"), "ReadingType self link")
            require(ref not in rtypes, "duplicate ReadingType resource")
            fields = {tag: childtext(resource, tag)
                      for tag in ("commodity", "accumulationBehaviour", "flowDirection",
                                  "uom", "powerOfTenMultiplier", "kind", "dataQualifier",
                                  "intervalLength")}
            require(fields["commodity"] == "1", "only electric-energy commodity 1 is supported")
            require(fields["accumulationBehaviour"] == "4",
                    "only delta-energy accumulation 4 is supported")
            require(fields["kind"] == "12", "only energy kind 12 is supported")
            require(fields["uom"] == "72", "only Wh unit (uom 72) is supported")
            require(fields["flowDirection"] in DIRECTIONS,
                    "net/unknown flow direction cannot be interpreted as import or solar export")
            require(fields["dataQualifier"] in ("12", None),
                    "non-normal dataQualifier unsupported without quality-review policy")
            require(childtext(resource, "defaultQuality") is None,
                    "ReadingType defaultQuality requires an explicit quality-review policy")
            require(fields["powerOfTenMultiplier"] is not None
                    and re.fullmatch(r"-?[0-9]+", fields["powerOfTenMultiplier"]),
                    "explicit decimal multiplier required")
            exp = int(fields["powerOfTenMultiplier"])
            require(-9 <= exp <= 9, "unreasonable power-of-ten multiplier")
            if fields["intervalLength"] is not None:
                positive_int(fields["intervalLength"], "ReadingType.intervalLength")
            rtypes[ref] = fields
        elif resource.tag == ESPI + "MeterReading":
            ref = unique(link_paths(entry, "self"), "MeterReading self link")
            related = [p for p in link_paths(entry, "related") if "/ReadingType/" in p]
            type_ref = unique(related, "MeterReading related ReadingType")
            require(ref not in meters, "duplicate MeterReading resource")
            meters[ref] = {"reading_type": type_ref, "intervals": []}
        elif resource.tag == ESPI + "IntervalBlock":
            up = unique(link_paths(entry, "up"), "IntervalBlock up link")
            require(up.endswith("/IntervalBlock"), "IntervalBlock parent path is malformed")
            meter_ref = up[:-len("/IntervalBlock")]
            blocks.append((meter_ref, resource))
    require(meters, "no MeterReading entries")
    require(blocks, "no IntervalBlock entries")
    require(len(meters) <= 24, "too many MeterReading channels")
    for meter_ref, meter in meters.items():
        require(meter["reading_type"] in rtypes, "MeterReading's related ReadingType absent")
    count = 0
    for meter_ref, block in blocks:
        require(meter_ref in meters, "IntervalBlock references absent MeterReading")
        meter = meters[meter_ref]
        rtype = rtypes[meter["reading_type"]]
        raw = block.findall(ESPI + "IntervalReading")
        require(raw, "IntervalBlock lacks readings")
        for reading in raw:
            require(reading.find(ESPI + "ReadingQuality") is None,
                    "explicit reading quality annotations require a separate validation policy")
            period = reading.find(ESPI + "timePeriod")
            require(period is not None, "IntervalReading lacks timePeriod")
            start_txt = childtext(period, "start")
            require(start_txt is not None and re.fullmatch(r"[0-9]+", start_txt),
                    "start must be Unix seconds")
            start = int(start_txt)
            require(0 <= start < 4_102_444_800, "unsupported timestamp")
            duration = positive_int(childtext(period, "duration"), "timePeriod.duration")
            if rtype["intervalLength"] is not None:
                require(duration == int(rtype["intervalLength"]),
                        "interval duration disagrees with ReadingType")
            value_txt = childtext(reading, "value")
            require(value_txt is not None and re.fullmatch(r"[0-9]+", value_txt),
                    "IntervalReading.value must be nonnegative integer")
            value = int(value_txt)
            require(value <= (2 ** 48 - 1), "IntervalReading.value exceeds Int48")
            kwh = Decimal(value) * (Decimal(10) ** int(rtype["powerOfTenMultiplier"])) / Decimal(1000)
            require(kwh.is_finite(), "invalid calculated energy")
            meter["intervals"].append((start, start + duration, kwh))
            count += 1
            require(count <= MAX_READINGS, "too many interval readings")
    series = []
    for ref, meter in sorted(meters.items()):
        data = sorted(meter["intervals"], key=lambda row: row[0])
        require(data, "MeterReading without interval observations")
        for index in range(1, len(data)):
            require(data[index - 1][1] == data[index][0],
                    "gap/overlap/duplicate interval in one metered channel")
        rtype = rtypes[meter["reading_type"]]
        direction, column = DIRECTIONS[rtype["flowDirection"]]
        series.append({
            "direction": direction,
            "column": column,
            "raw_flow_direction": rtype["flowDirection"],
            "raw_uom": rtype["uom"],
            "raw_power_of_ten_multiplier": int(rtype["powerOfTenMultiplier"]),
            "raw_accumulation_behaviour": rtype["accumulationBehaviour"],
            "meter_ref_sha256": sha256(ref.encode("utf-8")),
            "reading_type_ref_sha256": sha256(meter["reading_type"].encode("utf-8")),
            "reading_count": len(data),
            "start": utc(data[0][0]),
            "end": utc(data[-1][1]),
            "resolution_seconds": int(rtype["intervalLength"] or (data[0][1] - data[0][0])),
            "total_kwh": str(sum((row[2] for row in data), Decimal(0))),
            "rows": [(utc(s), utc(e), format(v, "f")) for s, e, v in data],
        })
    return series


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--xml", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    source = args.xml.resolve()
    target = args.out.resolve()
    require(source.is_file() and not source.is_symlink(), "source must be a real XML file")
    require(not target.exists(), "output must be a new directory")
    code_root = Path(__file__).resolve().parent.parent
    require(not (target == code_root or code_root in target.parents),
            "refusing to place private readings inside the source-code distribution")
    require(target != source.parent and not str(target).startswith(str(source.parent / source.name)),
            "refusing to place output on top of source")
    raw = source.read_bytes()
    series = parse(raw)
    target.mkdir(mode=0o700, parents=True)
    metadata = []
    for i, item in enumerate(series, start=1):
        name = f"channel-{i:02d}-{item['direction']}.csv"
        file = target / name
        with file.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle, lineterminator="\n")
            writer.writerow(["window_start", "window_end", item["column"]])
            writer.writerows(item["rows"])
        file.chmod(0o600)
        metadata.append({
            **{key: val for key, val in item.items() if key != "rows"},
            "relative_csv": name,
            "derived_csv_sha256": sha256(file.read_bytes()),
        })
    result = {
        "schema": SCHEMA,
        "source_file_sha256": sha256(raw),
        "source_format": "Green Button ESPI Atom XML (restricted subset)",
        "source_authenticated_by_original_utility": False,
        "customer_consent_or_api_authorization_verified": False,
        "renewable_generation_authenticated": False,
        "certificate_or_grid_export_right_verified": False,
        "interpretation": (
            "Flow 1 is utility delivered/import; flow 19 is reverse/export. "
            "Neither proves solar origin or legal REC entitlement. XML contents "
            "and reported direction could be altered without independent custodian attestation."
        ),
        "channels": metadata,
    }
    manifest = target / "IMPORT_REPORT.json"
    manifest.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    manifest.chmod(0o600)
    print(json.dumps({
        "schema": SCHEMA, "source_file_sha256": result["source_file_sha256"],
        "source_authenticated_by_original_utility": False,
        "channels": [{"direction": s["direction"], "count": s["reading_count"],
                      "total_kwh": s["total_kwh"]} for s in metadata]
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, OverflowError, InvalidOperation) as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(2) from None
