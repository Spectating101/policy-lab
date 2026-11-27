#!/usr/bin/env python3
"""E11: independently downloaded OPSD 2020 release -> bounded public grid context.
This is national/grid aggregated MW and MW capacity, never a site meter export.
No third-party API calls; source must be downloaded separately and SHA-pinned.
"""
import argparse
import csv
import hashlib
import io
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

SOURCE_URL = "https://data.open-power-system-data.org/time_series/2020-10-06/time_series_60min_singleindex.csv"
SOURCE_SHA256 = "6a7f2bc571314cbf9c321cc03437691cd4be95c3a6f075e60ff99e8035c704c8"
DATE_START = datetime(2018, 7, 1, tzinfo=timezone.utc)
HOURS = 48
REQUIRED = ("utc_timestamp", "DE_solar_generation_actual", "DE_solar_capacity")
LICENSE = "CC BY 4.0 per dataset package and publisher attribution; original data from ENTSO-E"
def digest(buf):
    return hashlib.sha256(buf).hexdigest()
def emit(file_bytes, *, require_source_hash=True):
    if require_source_hash and digest(file_bytes) != SOURCE_SHA256:
        raise ValueError("E11 OPSD source SHA-256 mismatch. New source version must be reviewed and re-pinned.")
    decoded = file_bytes.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(decoded, newline=""))
    if any(col not in reader.fieldnames for col in REQUIRED):
        raise ValueError("OPSD source required columns missing")
    selected = []
    stop = DATE_START + timedelta(hours=HOURS)
    for record in reader:
        raw = record["utc_timestamp"]
        if not raw: continue
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if not DATE_START <= dt < stop: continue
        actual = float(record["DE_solar_generation_actual"])
        capacity = float(record["DE_solar_capacity"])
        if not 0 <= actual <= capacity or capacity <= 0:
            raise ValueError("OPSD power/capacity consistency failed")
        selected.append({"utc_timestamp": raw,"DE_solar_generation_actual_MW": actual,
            "DE_solar_capacity_MW": capacity})
    expected = [DATE_START + timedelta(hours=h) for h in range(HOURS)]
    observed = [datetime.fromisoformat(r["utc_timestamp"].replace("Z","+00:00")) for r in selected]
    if observed != expected: raise ValueError("Selected hourly rows missing, duplicate or out of order")
    buf = io.StringIO(newline="")
    columns = list(selected[0])
    writer = csv.DictWriter(buf, fieldnames=columns, lineterminator="\n")
    writer.writeheader()
    writer.writerows(selected)
    extract_bytes = buf.getvalue().encode("utf-8")
    maxpower = max(r["DE_solar_generation_actual_MW"] for r in selected)
    energy_mwh = sum(r["DE_solar_generation_actual_MW"] for r in selected)  # MW * 1 hour = MWh
    manifest = {
        "schema":"policylab.e11_external_grid_context.v1",
        "kind":"PUBLIC_GRID_AGGREGATE_CONTEXT_NOT_SITE_EVIDENCE",
        "publisher":"Open Power System Data (primary generation source ENTSO-E Transparency)",
        "dataset":"Time series version 2020-10-06", "doi":"10.25832/time_series/2020-10-06",
        "source_url":SOURCE_URL,"source_file_bytes":len(file_bytes),
        "source_sha256":digest(file_bytes),"source_sha_pinned":require_source_hash,
        "excerpt_file":"opsd_de_solar_2018_07_01_02.csv",
        "excerpt_sha256":digest(extract_bytes),
        "start_utc":"2018-07-01T00:00:00Z","end_exclusive_utc":"2018-07-03T00:00:00Z",
        "hours":HOURS,"columns":columns,
        "source_measurement":"DE_solar_generation_actual is national aggregate MW as published via ENTSO-E",
        "derived_energy_mwh":round(energy_mwh,5), "peak_generation_mw":maxpower,
        "capacity_at_start_mw":selected[0]["DE_solar_capacity_MW"],
        "capacity_is_country_aggregate":True,
        "site_output_attested":False,"site_nameplate_known":False,
        "allow_e7_single_site_csv":False,"legal_energy_issuance":False,
        "license":LICENSE,
        "attribution":"Open Power System Data (2020), Time series version 2020-10-06, https://doi.org/10.25832/time_series/2020-10-06. Original primary solar generation series from ENTSO-E.",
        "notes":"No site meter identity, load, owner, export path, project PPA, or cashflow. Do not rescale to a fictitious plant; keep this contextual comparison separate from E7 local single-site admissions."
    }
    return extract_bytes, manifest
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--source", required=True)
    parser.add_argument("--out", required=True)
    opts=parser.parse_args()
    data=Path(opts.source).read_bytes()
    excerpt, manifest=emit(data)
    target=Path(opts.out)
    target.mkdir(parents=True,exist_ok=True)
    (target / manifest["excerpt_file"]).write_bytes(excerpt)
    (target / "manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    print(json.dumps({"source_pinned":True,"hours":manifest["hours"],"excerpt_sha256":manifest["excerpt_sha256"],"output":str(target)}))
if __name__=="__main__":main()
