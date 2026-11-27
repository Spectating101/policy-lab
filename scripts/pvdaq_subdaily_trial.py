#!/usr/bin/env python3
"""Anonymous acquisition and unchanged-CLI intake diagnostics for the trial.

Raw responses stay git-ignored. No data repair or replacement cohort is used.
"""
import argparse
import csv
from collections import Counter
import hashlib
import io
import json
from statistics import median
import math
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "downloads/pvdaq-subdaily"
MANIFEST = ROOT / "docs/pvdaq-subdaily/manifest.json"
BASE = "https://oedi-data-lake.s3.amazonaws.com/"
NS = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}


def fetch(url):
    """Save successful and HTTP-error response bytes; ledger network failures too."""
    ledger = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {
        "schema": "policylab.pvdaq_subdaily.acquisition.v1",
        "selection_rule": "docs/pvdaq-subdaily-selection.txt",
        "selection_commit": "defe39b",
        "requests": [],
    }
    prior = next((r for r in ledger["requests"] if r["url"] == url), None)
    if prior:
        if prior["path"]:
            path = ROOT / prior["path"]
            if path.exists():
                body = path.read_bytes()
                assert hashlib.sha256(body).hexdigest() == prior["sha256"], path
                return prior
        else:
            return prior
    rec = {"url": url, "retrieved_at": datetime.now(timezone.utc).isoformat(),
           "http_status": None, "error": None, "path": None,
           "bytes": None, "sha256": None}
    body = None
    req = urllib.request.Request(url, headers={"User-Agent": "PolicyLab-PVDAQ-Subdaily-Trial/1.0"})
    try:
        response = urllib.request.urlopen(req, timeout=45)
    except urllib.error.HTTPError as exc:
        response = exc
        rec["error"] = f"HTTP {exc.code}: {exc.reason}"
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        response = None
        rec["error"] = f"{type(exc).__name__}: {exc}"
    if response is not None:
        with response:
            rec.update(http_status=response.code, final_url=response.url,
                       etag=response.headers.get("ETag"),
                       last_modified=response.headers.get("Last-Modified"),
                       content_type=response.headers.get("Content-Type"))
            try:
                body = response.read()
            except (OSError, TimeoutError) as exc:
                rec["error"] = f"{type(exc).__name__} while reading: {exc}"
    if body is not None:
        path = DATA / "responses" / (hashlib.sha256(url.encode()).hexdigest() + ".bin")
        if prior:
            if hashlib.sha256(body).hexdigest() != prior["sha256"]:
                raise RuntimeError(f"Response differs from pinned SHA-256; original ledger preserved: {url}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
            return prior
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        rec.update(path=str(path.relative_to(ROOT)), bytes=len(body),
                   sha256=hashlib.sha256(body).hexdigest())
    if prior:
        raise RuntimeError(f"Unable to restore pinned response; original ledger preserved: {url}: {rec['error']}")
    ledger["requests"].append(rec)
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(ledger, indent=2) + "\n")
    return rec


def read(url):
    rec = fetch(url)
    if rec["http_status"] != 200 or rec["error"]:
        raise RuntimeError(json.dumps(rec))
    return (ROOT / rec["path"]).read_bytes()


def listing(prefix, delimiter="/"):
    pages, files, prefixes = [], [], []
    token = None
    while True:
        query = {"list-type": 2, "prefix": prefix, "max-keys": 1000}
        if delimiter:
            query["delimiter"] = delimiter
        if token:
            query["continuation-token"] = token
        url = BASE + "?" + urllib.parse.urlencode(query)
        tree = ET.fromstring(read(url))
        pages.append(url)
        for item in tree.findall("s:Contents", NS):
            files.append({"key": item.findtext("s:Key", namespaces=NS),
                          "bytes": int(item.findtext("s:Size", namespaces=NS))})
        prefixes.extend(p.findtext("s:Prefix", namespaces=NS)
                        for p in tree.findall("s:CommonPrefixes", NS))
        if tree.findtext("s:IsTruncated", namespaces=NS) == "false":
            break
        token = tree.findtext("s:NextContinuationToken", namespaces=NS)
        if not token:
            raise RuntimeError("Truncated listing without continuation token")
    return {"pages": pages, "files": files, "prefixes": prefixes}


def verify(cohort=False):
    ledger = json.loads(MANIFEST.read_text())
    records = ledger["requests"]
    if cohort:
        preparation = json.loads((MANIFEST.parent / "preparation.json").read_text())
        urls = {s[key] for s in preparation["systems"] for key in ("source_url", "metadata_url")}
        records = [r for r in records if r["url"] in urls]
        assert len(records) == len(urls) == 40
    count = 0
    for rec in records:
        if rec["path"]:
            body = (ROOT / rec["path"]).read_bytes()
            assert len(body) == rec["bytes"], rec["url"]
            assert hashlib.sha256(body).hexdigest() == rec["sha256"], rec["url"]
            count += 1
        else:
            assert rec["error"] and rec["sha256"] is None, rec["url"]
    result = {"scope": "cohort source CSVs and metadata" if cohort else "entire acquisition manifest",
              "requests": len(records), "verified_responses": count}
    if cohort:
        for site in preparation["systems"]:
            assert hashlib.sha256((ROOT / site["input_path"]).read_bytes()).hexdigest() == site["input_sha256"]
        assert hashlib.sha256((DATA / "diagnostic-inputs/fleet.csv").read_bytes()).hexdigest() == preparation["fleet_sha256"]
        result["verified_diagnostic_inputs"] = len(preparation["systems"]) + 1
    print(json.dumps(result))
    return result


def inspect_2019():
    """Inventory the newest plausible PVDB month, without running the screen.

    The index ends by June 21 (one impossible 2079 outlier), so June cannot
    supply 20 systems spanning 28 dates. This writes selection evidence only.
    """
    index_url = BASE + "pvdaq/csv/systems_20250729.csv"
    index = list(csv.DictReader(io.StringIO(read(index_url).decode())))
    evidence_path = MANIFEST.parent / "candidate-inventory.json"
    evidence = json.loads(evidence_path.read_text()) if evidence_path.exists() else {
        "period_under_investigation": "2019-05", "candidates": []}
    if len([r for r in evidence["candidates"] if "exclusion" not in r]) >= 20:
        print("Inventory already reached the fixed 20-system cohort; no additional candidates acquired")
        return
    done = {r["system_id"] for r in evidence["candidates"]}
    for row in sorted(index, key=lambda r: int(r["system_id"])):
        sid = int(row["system_id"])
        if sid < 14500 or sid in done:
            continue
        rec = {"system_id": sid, "index_first": row["first_timestamp"],
               "index_last": row["last_timestamp"]}
        end = datetime.strptime(row["last_timestamp"], "%m/%d/%Y %H:%M")
        if end < datetime(2019, 5, 28):
            rec["exclusion"] = "Catalog ends before 28 May 2019 dates can exist"
        else:
            meta_url = BASE + f"pvdaq/csv/system_metadata/{sid}_system_metadata.json"
            meta = json.loads(read(meta_url))
            rec["metadata_url"] = meta_url
            rec["context"] = {"lat": meta["Site"].get("latitude"),
                              "lon": meta["Site"].get("longitude"),
                              "capacity_kw": meta["System"].get("power"),
                              "timezone": meta["System"].get("timezone_code")}
            channels = [(key, value) for key, value in meta.get("Metrics", {}).items()
                        if value.get("common_name") == "AC power"
                        and value.get("aggregation_type") == "avg"
                        and value.get("units") in ("W", "kW")]
            rec["average_ac_channels"] = [{"column": key, **value} for key, value in channels]
            if len(channels) != 1:
                rec["exclusion"] = f"{len(channels)} average AC channels; guide needs one generation channel, no whole-system sum assumed"
            else:
                channel, metric = channels[0]
                sources = [v for v in meta.get("Inverters", {}).values()
                           if str(v.get("inverter_id")) == str(metric.get("source_id"))]
                rec["alignment"] = sources[0].get("time_interval") if len(sources) == 1 else None
                if rec["alignment"] not in ("L", "C", "R"):
                    rec["exclusion"] = "Unresolved source timestamp alignment"
                else:
                    files = listing(f"pvdaq/csv/pvdata/system_id={sid}/year=2019/")["files"]
                    corrected = [f for f in files if f["key"].endswith("_corrected.csv") and "_ac_" in f["key"]]
                    original = [f for f in files if f["key"].endswith(".csv") and "_ac_" in f["key"]]
                    chosen = corrected or original
                    if len(chosen) != 1:
                        rec["exclusion"] = f"{len(chosen)} candidate 2019 AC files; no unique current source"
                    else:
                        url = BASE + urllib.parse.quote(chosen[0]["key"], safe="/=")
                        raw = list(csv.DictReader(io.StringIO(read(url).decode())))
                        rec["source_url"] = url
                        if not raw or channel not in raw[0]:
                            rec["exclusion"] = "Declared AC power column absent from source"
                        else:
                            monthly = [r for r in raw if r["measured_on"].startswith("2019-05")]
                            usable = [r for r in monthly if r[channel] != ""]
                            stamps = sorted(datetime.fromisoformat(r["measured_on"]) for r in usable)
                            gaps = [(b-a).total_seconds() for a, b in zip(stamps, stamps[1:])]
                            rec["may"] = {"rows": len(monthly), "present_ac_rows": len(usable),
                                          "dates": len({r["measured_on"][:10] for r in usable}),
                                          "gap_seconds_counts": dict(Counter(gaps).most_common(8)),
                                          "median_gap_seconds": median(gaps) if gaps else None,
                                          "negative_ac_rows": sum(float(r[channel]) < 0 for r in usable),
                                          "first": usable[0]["measured_on"] if usable else None,
                                          "last": usable[-1]["measured_on"] if usable else None}
                            if rec["may"]["dates"] < 28:
                                rec["exclusion"] = "Fewer than 28 observed May dates in chosen AC channel"
                            elif not gaps or median(gaps) > 900 or 86400 % median(gaps) != 0:
                                rec["exclusion"] = "Native cadence is not <=15 minutes dividing a day"
                            elif any((s-stamps[0]).total_seconds() % median(gaps) for s in stamps):
                                rec["exclusion"] = "Timestamps do not lie on a regular native interval lattice; no rounding allowed"
        evidence["candidates"].append(rec)
        evidence_path.write_text(json.dumps(evidence, indent=2) + "\n")
        print(sid, rec.get("exclusion", "ELIGIBLE"), rec.get("may", {}), flush=True)
        eligible = [r for r in evidence["candidates"] if "exclusion" not in r]
        if len(eligible) >= 20:
            break


def prepare_diagnostic():
    """Map guide columns without repairing invalid values, to expose refusal.

    These are diagnostic inputs, not a claim of successfully prepared data.
    Unknown negative sentinels remain negative; only empty readings are omitted.
    """
    evidence = json.loads((MANIFEST.parent / "candidate-inventory.json").read_text())
    chosen = [r for r in evidence["candidates"] if "exclusion" not in r][:20]
    assert len(chosen) == 20
    fields = ["timestamp", "site", "kw", "interval_minutes", "lat", "lon",
              "capacity_kw", "utc_offset_hours"]
    directory = DATA / "diagnostic-inputs"
    directory.mkdir(parents=True, exist_ok=True)
    fleet = []
    audit = {"schema": "policylab.pvdaq_subdaily.preparation.v1",
             "period": "2019-05", "status": "BLOCKED: unsupported negative AC values retained for importer diagnostics",
             "time_interpretation": "Publisher dictionary measured_on=local; inverter L alignment; no inferred clock repair",
             "power_conversion": "Published kW supplied as kw with interval_minutes=5; unchanged importer multiplies by 5/60",
             "systems": []}
    for candidate in chosen:
        rec = json.loads(json.dumps(candidate))
        sid = rec["system_id"]
        metric = rec["average_ac_channels"][0]
        assert metric["units"] == "kW" and rec["alignment"] == "L"
        context = rec["context"]
        zone = ZoneInfo(context["timezone"])
        offsets = {datetime(2019, 5, day, hour, tzinfo=zone).utcoffset().total_seconds()/3600
                   for day in range(1, 32) for hour in range(24)}
        assert len(offsets) == 1
        offset = offsets.pop()
        assert all(context[k] is not None and math.isfinite(float(context[k]))
                   for k in ("lat", "lon", "capacity_kw"))
        assert float(context["capacity_kw"]) > 0
        source_rows = list(csv.DictReader(io.StringIO(read(rec["source_url"]).decode())))
        output, omitted, invalid = [], [], []
        for line, row in enumerate(source_rows, 2):
            if not row["measured_on"].startswith("2019-05"):
                continue
            raw = row[metric["column"]]
            if raw == "":
                omitted.append({"source_line": line, "reason": "empty AC cell; absent reading"})
                continue
            dt = datetime.fromisoformat(row["measured_on"]).replace(tzinfo=zone)
            value = float(raw)
            assert math.isfinite(value)
            if value < 0:
                invalid.append({"source_line": line, "timestamp": row["measured_on"],
                                "value": raw, "diagnostic_csv_row": len(output)+2})
            output.append([dt.isoformat(), f"PVDAQ-{sid}", raw, 5,
                           context["lat"], context["lon"], context["capacity_kw"], offset])
        path = directory / f"{sid}.csv"
        with path.open("w", newline="") as handle:
            writer = csv.writer(handle); writer.writerow(fields); writer.writerows(output)
        fleet.extend(output)
        stamps = [r[0] for r in output]
        rec.update(utc_offset_hours=offset, observed_rows=len(output),
                   expected_month_intervals=31*288,
                   absent_month_intervals=31*288-len(set(stamps)),
                   duplicate_timestamps=len(stamps)-len(set(stamps)),
                   empty_ac_omissions=omitted,
                   negative_ac_count=len(invalid), first_negative=invalid[0] if invalid else None,
                   negative_source_lines=[v["source_line"] for v in invalid],
                   input_path=str(path.relative_to(ROOT)),
                   input_sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        audit["systems"].append(rec)
    with (directory / "fleet.csv").open("w", newline="") as handle:
        writer = csv.writer(handle); writer.writerow(fields); writer.writerows(fleet)
    audit["fleet_rows"] = len(fleet)
    audit["fleet_sha256"] = hashlib.sha256((directory / "fleet.csv").read_bytes()).hexdigest()
    (MANIFEST.parent / "preparation.json").write_text(json.dumps(audit, indent=2) + "\n")
    print(json.dumps({"systems": len(chosen), "rows": len(fleet),
                      "negative_values": sum(s["negative_ac_count"] for s in audit["systems"])}))


def screen_diagnostic(after_intake_fix=False):
    """Installed CLI only, no repairs or replacement cohort after refusal."""
    audit = json.loads((MANIFEST.parent / "preparation.json").read_text())
    cli = DATA / "installed/node_modules/.bin/policy-lab"
    if after_intake_fix:
        verify(cohort=True)
        installed = DATA / "installed/node_modules/policy-lab-verification/dist/core"
        for name in ("screenCsv.js", "fleetScreen.js", "contextChecks.js"):
            assert (installed / name).read_bytes() == (ROOT / "packages/constraint-core/src" / name).read_bytes(), f"Rebuild/reinstall the package before rerunning: {name}"
    reports = DATA / ("after-intake-fix-reports" if after_intake_fix else "diagnostic-reports")
    reports.mkdir(exist_ok=True)
    runs = []
    for name in ["fleet"] + [str(s["system_id"]) for s in audit["systems"]]:
        output = reports / f"{name}.json"
        command = [str(cli), "screen", str(DATA / f"diagnostic-inputs/{name}.csv"),
                   "--out", str(output)]
        assert not output.exists(), "Refuse overwriting an earlier diagnostic"
        run = subprocess.run(command, capture_output=True, text=True, cwd=DATA/"installed")
        (reports / f"{name}.stdout.txt").write_text(run.stdout)
        (reports / f"{name}.stderr.txt").write_text(run.stderr)
        assert run.returncode in (0, 1, 2), run.stderr
        assert output.exists() == (run.returncode in (0, 2))
        record = {"name": name, "command": [str(Path(x).relative_to(ROOT)) if x.startswith(str(ROOT)) else x for x in command],
                  "exit_status": run.returncode, "error": run.stderr.strip() or None}
        if output.exists():
            report = json.loads(output.read_text())
            record["report_sha256"] = hashlib.sha256(output.read_bytes()).hexdigest()
            record["results"] = report["results"]
        runs.append(record)
        print(name, run.returncode, record.get("error") or [r["status"] for r in record["results"]], flush=True)
    ledger_name = "after-intake-fix-runs.json" if after_intake_fix else "diagnostic-runs.json"
    (MANIFEST.parent / ledger_name).write_text(json.dumps({"kind": "Unrepaired source intake diagnostics; not a completed detection validation", "runs": runs}, indent=2) + "\n")


def snapshot_runtime(after_intake_fix=False):
    def command(*args):
        return subprocess.check_output(args, cwd=ROOT, text=True).strip()
    paths = ["docs/TRY_IT.md", "packages/constraint-core/src/fleetScreen.js",
             "packages/constraint-core/src/contextChecks.js", "packages/constraint-core/src/screenCsv.js",
             "packages/policy-lab/bin/screen.mjs",
             "downloads/pvdaq-subdaily/policy-lab-verification-0.1.0-rc.1.tgz"]
    if after_intake_fix:
        paths += ["docs/pvdaq-subdaily/manifest.json", "docs/pvdaq-subdaily/preparation.json",
                  "packages/policy-lab/scripts/build.mjs", "scripts/pvdaq_subdaily_trial.py",
                  "scripts/pvdaq_subdaily_audit.mjs"]
        runtime = {"comparison_baseline": command("git", "rev-parse", "HEAD"),
                   "node": command("node", "--version"), "npm": command("npm", "--version"),
                   "sha256": {p: hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in paths},
                   "cohort_verification": verify(cohort=True), "planted_data_created": False}
        for file in ("manifest.json", "preparation.json"):
            pinned = subprocess.check_output(["git", "show", f"HEAD:docs/pvdaq-subdaily/{file}"], cwd=ROOT)
            assert pinned == (MANIFEST.parent / file).read_bytes(), file
        (MANIFEST.parent / "after-intake-fix-runtime.json").write_text(json.dumps(runtime, indent=2) + "\n")
        print(json.dumps(runtime))
        return
    runtime = {"baseline_commit": command("git", "rev-parse", "defe39b^"),
               "selection_commit": command("git", "rev-parse", "defe39b"),
               "cohort_lock_commit": command("git", "rev-parse", "d7c18d2"),
               "node": command("node", "--version"), "npm": command("npm", "--version"),
               "sha256": {p: hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in paths},
               "planted_data_created": False}
    (MANIFEST.parent / "runtime.json").write_text(json.dumps(runtime, indent=2) + "\n")
    print(json.dumps(runtime))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["get", "list", "verify", "inventory", "prepare-diagnostic", "screen-diagnostic", "screen-after-intake-fix", "runtime", "runtime-after-intake-fix"])
    parser.add_argument("target", nargs="?")
    parser.add_argument("--cohort", action="store_true", help="Verify the fixed cohort's 40 source/metadata responses and 21 mapped inputs only")
    args = parser.parse_args()
    if args.action == "get":
        print(json.dumps(fetch(args.target), indent=2))
    elif args.action == "list":
        print(json.dumps(listing(args.target), indent=2))
    elif args.action == "verify":
        verify(cohort=args.cohort)
    elif args.action == "inventory":
        inspect_2019()
    elif args.action == "prepare-diagnostic":
        prepare_diagnostic()
    elif args.action == "screen-diagnostic":
        screen_diagnostic()
    elif args.action == "screen-after-intake-fix":
        screen_diagnostic(after_intake_fix=True)
    elif args.action == "runtime-after-intake-fix":
        snapshot_runtime(after_intake_fix=True)
    else:
        snapshot_runtime()
