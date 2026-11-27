#!/usr/bin/env python3
"""Extract genuinely measured 2016 hourly increments from OPSD cumulative kWh channels.
Publisher explicitly warns of original missingness and interpolation. Exclude any
two-point difference involving an interpolated point. Do NOT treat this as 2025 load.
"""
import argparse
import csv
import hashlib
import json
import re
from collections import Counter
from datetime import datetime, timezone, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

SOURCE = "https://data.open-power-system-data.org/household_data/2020-04-15/household_data_60min_singleindex.csv"
CHANNELS = (
    "DE_KN_industrial3_compressor",
    "DE_KN_industrial3_cooling_aggregate",
    "DE_KN_industrial3_cooling_pumps",
    "DE_KN_industrial3_ventilation",
)
HEAD = ["timestamp_utc", "local_month", "local_weekday", "local_hour", "local_utc_offset_minutes"] + [
    c.replace("DE_KN_industrial3_", "") + "_kwh" for c in CHANNELS
]
def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as stream:
        for part in iter(lambda:stream.read(2*1024*1024),b""):
            h.update(part)
    return h.hexdigest()
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--input",required=True)
    p.add_argument("--csv",required=True)
    p.add_argument("--manifest",required=True)
    args=p.parse_args()
    source=Path(args.input)
    out=Path(args.csv)
    manifest_path=Path(args.manifest)
    out.parent.mkdir(parents=True,exist_ok=True)
    manifest_path.parent.mkdir(parents=True,exist_ok=True)
    zone=ZoneInfo("Europe/Berlin")
    previous = None
    count=Counter()
    min_time=datetime(2016,1,1,tzinfo=timezone.utc)
    max_time=datetime(2017,1,1,tzinfo=timezone.utc)
    last_timestamp=None
    with source.open("r",newline="",encoding="utf-8-sig") as inp, out.open("w",newline="",encoding="utf-8") as dst:
        reader=csv.DictReader(inp)
        if not set(CHANNELS).issubset(reader.fieldnames):raise ValueError("Source channel schema mismatch")
        writer=csv.DictWriter(dst,fieldnames=HEAD,lineterminator="\n")
        writer.writeheader()
        for row in reader:
            ts=datetime.strptime(row["utc_timestamp"],"%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            if ts < min_time:continue
            if ts > max_time:break
            if last_timestamp is not None and ts != last_timestamp + timedelta(hours=1):
                raise ValueError("Input hourly timestamp gap / overlap")
            last_timestamp=ts
            if ts < max_time: count["calendar_2016_rows"]+=1
            if previous is None:
                previous=(ts,row)
                continue
            if ts-previous[0]!=timedelta(hours=1):
                count["excluded_missing_previous"]+=1
                previous=(ts,row)
                continue
            interval_start=previous[0]
            prev=previous[1]
            flagged=set(filter(None,(item.strip() for item in re.split(r"[|;]",row["interpolated"].lower()))))
            prev_flagged=set(filter(None,(item.strip() for item in re.split(r"[|;]",prev["interpolated"].lower()))))
            values={}
            invalid=None
            for channel in CHANNELS:
                if not row[channel] or not prev[channel]:
                    invalid="missing cumulative channel"
                    break
                if channel.lower() in flagged or channel.lower() in prev_flagged:
                    invalid="interpolated endpoint"
                    break
                before=float(prev[channel])
                now=float(row[channel])
                d=now-before
                if not (0 <= d < 10000):
                    invalid="unexpected nonmonotonic or oversized increment"
                    break
                values[channel.replace("DE_KN_industrial3_","") + "_kwh"]=round(d,6)
            if invalid:
                count["excluded_"+invalid.replace(" ","_")]+=1
            else:
                local=interval_start.astimezone(zone)
                writer.writerow({
                    "timestamp_utc":interval_start.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
                    "local_month":local.month,
                    "local_weekday":int(local.weekday()),
                    "local_hour":local.hour,
                    "local_utc_offset_minutes":int(local.utcoffset().total_seconds()/60),
                    **values,
                })
                count["valid_derived_hourly_rows"]+=1
            previous=(ts,row)
    if count["calendar_2016_rows"]!=8784:raise ValueError("2016 leap year should cover 8784 hourly readings")
    if count["valid_derived_hourly_rows"]<8500:raise ValueError("Insufficient measured, non-interpolated coverage")
    manifest={
        "schema":"policylab.opsd_2016_measured_industrial_hourly_v0.1",
        "source_publisher":"Open Power System Data / CoSSMic",
        "dataset_release":"2020-04-15",
        "source_url":SOURCE,
        "license":"CC BY 4.0 (publisher lists Creative Commons Attribution-International)",
        "dataset_page":"https://data.open-power-system-data.org/household_data/2020-04-15",
        "input_full_source_sha256":digest(source),
        "derived_csv_sha256":digest(out),
        "source_measurement_period":"2016 UTC calendar year",
        "channels":list(CHANNELS),
        "units":"Original cumulative kWh readings; differenced to kWh per 1-hour interval, timestamp is interval START (reading at t+1 minus reading at t)",
        "timezone":"Europe/Berlin, IANA conversion from UTC; weekday Monday=0",
        "source_data_quality":"Publisher says data gaps can be interpolated/filled; flagged two-point differences were excluded, but missing unflagged artifacts cannot be ruled out",
        "counts":dict(count),
        "technology_interpretation":"Small industrial/research-institute submeter traces; device technical flexibility NOT documented",
        "prohibition":"Not 2025 consumption. Pairing derived 2016 archetypes with 2025 SMARD is synthetic across years; no customer price agreement, settlement evidence, or observed response.",
    }
    manifest_path.write_text(json.dumps(manifest,indent=2)+"\n")
    print(json.dumps({"csv":str(out),"manifest":str(manifest_path),**manifest["counts"],"source_hash":manifest["input_full_source_sha256"],"derived_hash":manifest["derived_csv_sha256"]},indent=2))
if __name__=="__main__":main()
