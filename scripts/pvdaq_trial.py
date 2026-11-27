#!/usr/bin/env python3
"""Anonymous PVDAQ acquisition and explicit CSV preparation (stdlib only).

Raw responses and derived CSVs stay under ignored downloads/pvdaq-trial/.
Every successful HTTP response saved by this script is hashed in the manifest.
No credentials, SDK, AWS account, or synthetic fallback is used.
"""
import argparse
import csv
import hashlib
import json
import time
import math
import subprocess
import itertools
from collections import Counter
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "downloads/pvdaq-trial"
MANIFEST = ROOT / "docs/pvdaq-trial/manifest.json"
BASE = "https://oedi-data-lake.s3.amazonaws.com/"


def utcnow():
    return datetime.now(timezone.utc).isoformat()


def fetch(url, name):
    path = DATA / name
    if not path.resolve().is_relative_to(DATA.resolve()):
        raise ValueError("Download path must stay in downloads/pvdaq-trial")
    path.parent.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {
        "schema": "policylab.pvdaq_trial.downloads.v1", "files": []}
    expected = next((r for r in manifest["files"] if r["path"] == str(path.relative_to(ROOT))), None)
    if not path.exists():
        started = utcnow()
        request = urllib.request.Request(url, headers={"User-Agent": "PolicyLab-PublicDataTrial/1.0"})
        with urllib.request.urlopen(request, timeout=60) as response:
            body = response.read()
            record = {"url": url, "final_url": response.url, "retrieved_at": started,
                      "http_status": response.status, "etag": response.headers.get("ETag"),
                      "last_modified": response.headers.get("Last-Modified")}
        digest = hashlib.sha256(body).hexdigest()
        if expected and (expected["url"] != url or expected["sha256"] != digest):
            raise RuntimeError(f"Remote response differs from pinned manifest: {url}")
        path.write_bytes(body)
    else:
        record = next((r for r in manifest["files"] if r["path"] == str(path.relative_to(ROOT))), None)
        if record is None or record["url"] != url:
            raise RuntimeError(f"Unmanifested or mismatched cached response: {path}")
    body = path.read_bytes()
    digest = hashlib.sha256(body).hexdigest()
    if "sha256" in record and record["sha256"] != digest:
        raise RuntimeError(f"Cached SHA-256 mismatch: {path}")
    record.update(path=str(path.relative_to(ROOT)), bytes=len(body), sha256=digest)
    manifest["files"] = sorted([r for r in manifest["files"] if r["path"] != record["path"]] + [record], key=lambda r: r["path"])
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    return path


def listing(prefix):
    query = urllib.parse.urlencode({"list-type": 2, "prefix": prefix, "delimiter": "/", "max-keys": 1000})
    name = "listings/" + prefix.strip("/").replace("/", "_") + ".xml"
    root = ET.parse(fetch(BASE + "?" + query, name)).getroot()
    ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
    if root.findtext("s:IsTruncated", namespaces=ns) != "false":
        raise RuntimeError("Listing truncated; refuse incomplete discovery")
    return {"files": [{"key": c.findtext("s:Key", namespaces=ns), "bytes": int(c.findtext("s:Size", namespaces=ns))}
                      for c in root.findall("s:Contents", ns)],
            "prefixes": [c.findtext("s:Prefix", namespaces=ns) for c in root.findall("s:CommonPrefixes", ns)]}


def prepare():
    """Select before screening; map published daily AC energy to documented long CSV."""
    limit = 20
    index = fetch(BASE + "pvdaq/csv/systems_20250729.csv", "raw/pvdaq/csv/systems_20250729.csv")
    rows = list(csv.DictReader(index.open()))
    selected, excluded = [], []
    fields = ["timestamp", "site", "kwh", "lat", "lon", "capacity_kw", "utc_offset_hours"]
    output = DATA / "prepared"
    output.mkdir(parents=True, exist_ok=True)
    fleet = []
    seen = set()
    for row in sorted(rows, key=lambda r: int(r["system_id"])):
        sid = int(row["system_id"])
        if sid in seen:
            continue
        seen.add(sid)
        end = datetime.strptime(row["last_timestamp"], "%m/%d/%Y %H:%M") if row["last_timestamp"] else None
        if end is None or end < datetime(2025, 1, 30):
            excluded.append({"system_id": sid, "reason": "index last_timestamp before 2025-01-30 or absent"})
            continue
        available = listing(f"pvdaq/csv/pvdata/system_id={sid}/year=2025/")
        files = [f for f in available["files"] if f["key"].endswith(".csv") and "_ac_" in f["key"]]
        if len(files) != 1:
            excluded.append({"system_id": sid, "reason": "no unique annual AC CSV in listed 2025 directory"})
            continue
        meta_key = f"pvdaq/csv/system_metadata/{sid}_system_metadata.json"
        meta = json.loads(fetch(BASE + meta_key, "raw/" + meta_key).read_text())
        channels = [(key, metric) for key, metric in meta.get("Metrics", {}).items()
                    if metric.get("common_name") == "AC energy cumulative" and metric.get("units") == "kWh"]
        if len(channels) != 1:
            excluded.append({"system_id": sid, "reason": "no unique cumulative AC parent channel for published daily_sum"})
            continue
        channel = channels[0][0] + "_daily_sum"
        key = files[0]["key"]
        source = fetch(BASE + urllib.parse.quote(key, safe="/="), "raw/" + key)
        raw = list(csv.DictReader(source.open()))
        if not raw or channel not in raw[0]:
            raise RuntimeError(f"{sid}: declared daily AC column missing")
        timezone_name = meta["System"]["timezone_code"]
        zone = ZoneInfo(timezone_name)
        site_rows, omitted, lineage = [], [], []
        for line, item in enumerate(raw, 2):
            day = item[""]
            if not "2025-01-01" <= day < "2025-02-01":
                continue
            value = item[channel]
            if not value or not math.isfinite(float(value)) or float(value) < 0:
                omitted.append({"date": day, "source_line": line, "value": value})
                continue
            dt = datetime.fromisoformat(day).replace(tzinfo=zone)
            offset = dt.utcoffset().total_seconds() / 3600
            site_rows.append([dt.isoformat(), f"PVDAQ-{sid}", value, meta["Site"]["latitude"],
                              meta["Site"]["longitude"], meta["System"]["power"], offset])
            lineage.append({"date": day, "source_line": line})
        if len({r[0][:10] for r in site_rows}) < 30:
            excluded.append({"system_id": sid, "reason": "fewer than 30 January dates with representable daily AC energy", "omitted": omitted})
            continue
        if len({r[-1] for r in site_rows}) != 1:
            raise RuntimeError("selected period crosses offset change")
        if len({r[0] for r in site_rows}) != len(site_rows):
            raise RuntimeError("duplicate source date")
        with (output / f"{sid}.csv").open("w", newline="") as handle:
            writer = csv.writer(handle); writer.writerow(fields); writer.writerows(site_rows)
        fleet.extend(site_rows)
        selected.append({"system_id": sid, "name": meta["System"]["public_name"], "timezone": timezone_name,
                         "utc_offset_hours": site_rows[0][-1], "latitude": site_rows[0][3], "longitude": site_rows[0][4],
                         "capacity_kw": site_rows[0][5], "source_key": key, "metadata_key": meta_key,
                         "column": channel, "rows": len(site_rows), "omitted": omitted, "lineage": lineage,
                         "total_kwh": sum(float(r[2]) for r in site_rows)})
        print(f"Prepared {sid}: {len(site_rows)} published daily AC totals", flush=True)
        if len(selected) == limit:
            break
    with (output / "fleet.csv").open("w", newline="") as handle:
        writer = csv.writer(handle); writer.writerow(fields); writer.writerows(fleet)
    selection = {"prepared_at": utcnow(), "period": "2025-01-01/2025-02-01 local, fixed offset",
                 "resolution_minutes": 1440, "selection_rule": "docs/pvdaq-trial/SELECTION.md",
                 "selected": selected, "excluded": excluded}
    (MANIFEST.parent / "selection.json").write_text(json.dumps(selection, indent=2) + "\n")
    if len(selected) != limit:
        raise RuntimeError(f"Only {len(selected)} eligible systems, expected {limit}")


def screen():
    """Use the locally packed current CLI, accepting its documented HOLD exit."""
    selection = json.loads((MANIFEST.parent / "selection.json").read_text())
    cli = DATA / "first-shell/node_modules/.bin/policy-lab"
    reports = DATA / "reports"
    reports.mkdir(exist_ok=True)
    for name in ["fleet"] + [str(s["system_id"]) for s in selection["selected"]]:
        command = [str(cli), "screen", str(DATA / f"prepared/{name}.csv"), "--out", str(reports / f"{name}.json")]
        started = time.monotonic()
        result = subprocess.run(command, text=True, capture_output=True, cwd=ROOT)
        (reports / f"{name}.txt").write_text(result.stdout + result.stderr)
        if result.returncode not in (0, 2):
            raise RuntimeError(result.stdout + result.stderr)
        print(f"{name}: exit {result.returncode}, {time.monotonic() - started:.3f}s", flush=True)


def audit():
    """Independent raw-rollup audit. Findings are observations, not engine changes."""
    selection = json.loads((MANIFEST.parent / "selection.json").read_text())
    report = json.loads((DATA / "reports/fleet.json").read_text())
    by_id = {r["site_id"]: r for r in report["results"]}
    evidence, sources = [], {}
    expected = {f"2025-01-{day:02d}" for day in range(1, 32)}
    firsts, ends = [], []
    for site in selection["selected"]:
        sid = site["system_id"]
        source = list(csv.DictReader((DATA / ("raw/" + site["source_key"])).open()))
        raw = {r[""]: (line, r) for line, r in enumerate(source, 2) if r[""].startswith("2025-01-")}
        sources[sid] = (site, raw)
        rows = list(csv.DictReader((DATA / f"prepared/{sid}.csv").open()))
        firsts.append(datetime.fromisoformat(rows[0]["timestamp"]).timestamp())
        ends.append(datetime.fromisoformat(rows[-1]["timestamp"]).timestamp() + 86400)
        metric = site["column"]
        pairs = []
        for (a, (line_a, ra)), (b, (line_b, rb)) in itertools.combinations(raw.items(), 2):
            ea, eb = float(ra[metric]), float(rb[metric])
            if ea > 0 and eb > 0 and abs(ea - eb) <= 0.0005:
                power = {key: [ra[key], rb[key]] for key in ra if "power" in key}
                pairs.append({"dates": [a, b], "source_lines": [line_a, line_b],
                              "energy_kwh": [ea, eb], "power_summaries": power})
        energy = {d: float(r[metric]) for d, (_, r) in raw.items()}
        hold = [c for c in by_id[f"PVDAQ-{sid}"]["checks"] if c["status"] == "HOLD"]
        evidence.append({"system_id": sid, "source_key": site["source_key"], "source_column": metric,
                         "source_lines_january": [min(line for line, _ in raw.values()), max(line for line, _ in raw.values())],
                         "present_dates": len(raw), "absent_dates": sorted(expected - raw.keys()),
                         "negative_count": sum(v < 0 for v in energy.values()), "zero_dates": [d for d, v in energy.items() if v == 0],
                         "min_kwh": min(energy.values()), "max_kwh": max(energy.values()),
                         "equal_daily_total_pairs": pairs, "holds": hold})
    comparisons = []
    # Audit every pair independently at the native daily resolution, ignoring UTC alignment.
    for (a, (sa, ra)), (b, (sb, rb)) in itertools.combinations(sources.items(), 2):
        common = sorted(ra.keys() & rb.keys())
        diffs = [(d, abs(float(ra[d][1][sa["column"]]) - float(rb[d][1][sb["column"]]))) for d in common]
        if len(common) >= 30 and max(v for _, v in diffs) <= 0.01:
            def power_agreement(stat):
                ca = sa["column"].replace("ac_energy_", "ac_power_").replace("daily_sum", f"daily_{stat}")
                cb = sb["column"].replace("ac_energy_", "ac_power_").replace("daily_sum", f"daily_{stat}")
                return sum(float(ra[d][1][ca]) == float(rb[d][1][cb]) for d in common)
            comparisons.append({"systems": [a, b], "shared_dates": len(common),
                                "exact_numeric_equal_dates": sum(v == 0 for _, v in diffs),
                                "equal_daily_max_power_dates": power_agreement("max"),
                                "equal_daily_mean_power_dates": power_agreement("mean"),
                                "max_absolute_difference_kwh": max(v for _, v in diffs),
                                "differing_dates": [{"date": d, "difference_kwh": v} for d, v in diffs if v != 0],
                                "source_names": [sa["name"], sb["name"]],
                                "capacities_kw": [sa["capacity_kw"], sb["capacity_kw"]],
                                "coordinates": [[sa["latitude"], sa["longitude"]], [sb["latitude"], sb["longitude"]]]})
    result = {"schema": "policylab.pvdaq_trial.audit.v1", "period": selection["period"],
              "method": "Raw date membership, numeric totals, equal-total pairs with unused power summaries, all-pair near-equality; no synthetic labels or data repair",
              "fleet_period_utc": [datetime.fromtimestamp(sorted(firsts)[len(firsts)//2], timezone.utc).isoformat(),
                                   datetime.fromtimestamp(sorted(ends)[len(ends)//2], timezone.utc).isoformat()],
              "status_counts": dict(Counter(r["status"] for r in report["results"])),
              "hold_check_counts": dict(Counter(c["id"] for r in evidence for c in r["holds"])),
              "finding_check_counts": dict(Counter(c["id"] for r in evidence for c in r["holds"] if not c.get("could_not_check"))),
              "unavailable_check_counts": dict(Counter(c["id"] for r in evidence for c in r["holds"] if c.get("could_not_check"))),
              "sites": evidence, "near_equal_series": comparisons}
    (MANIFEST.parent / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
    # Keep only derived screen reports in Git, never the downloaded or normalized observations.
    (MANIFEST.parent / "fleet.screen.json").write_text(json.dumps(report, indent=2) + "\n")
    singles = {str(s["system_id"]): json.loads((DATA / f"reports/{s['system_id']}.json").read_text())["results"][0]
               for s in selection["selected"]}
    (MANIFEST.parent / "per-system.screen.json").write_text(json.dumps(singles, indent=2) + "\n")
    print(json.dumps({"status_counts": result["status_counts"], "hold_check_counts": result["hold_check_counts"],
                      "fleet_period_utc": result["fleet_period_utc"], "near_equal_series": comparisons}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    p = sub.add_parser("list"); p.add_argument("prefix")
    p = sub.add_parser("get"); p.add_argument("key")
    sub.add_parser("prepare")
    sub.add_parser("screen")
    sub.add_parser("audit")
    sub.add_parser("verify")
    args = parser.parse_args()
    if args.action == "list":
        print(json.dumps(listing(args.prefix), indent=2))
    elif args.action == "get":
        print(fetch(BASE + urllib.parse.quote(args.key, safe="/="), "raw/" + args.key))
    elif args.action == "prepare":
        prepare()
    elif args.action == "screen":
        screen()
    elif args.action == "audit":
        audit()
    elif args.action == "verify":
        manifest = json.loads(MANIFEST.read_text())
        for record in manifest["files"]:
            body = (ROOT / record["path"]).read_bytes()
            if len(body) != record["bytes"] or hashlib.sha256(body).hexdigest() != record["sha256"]:
                raise RuntimeError(f"Manifest mismatch: {record['path']}")
        print(f"Verified {len(manifest['files'])} downloaded files against manifest")


if __name__ == "__main__":
    main()
