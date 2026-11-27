#!/usr/bin/env python3
"""Verify a witness logger's /witness.csv and convert it to the Policy Lab screen CSV.

    verify_log.py witness.csv pubkey.pem [--anchor SEQ:SHA256] [--site S --lat LAT
                  --lon LON --capacity-kw KW --utc-offset-hours H --out screen.csv]

`pubkey.pem` must be the key recorded when the device was provisioned, never the copy
the firmware writes to the SD card beside the log it would authenticate.

Checks, for every record: sequence numbers start at 0 and increase by one, prev_hash is
the SHA-256 of the previous full line, the ECDSA P-256 signature over the line without
its final `,sig` field verifies, interval starts strictly increase on the interval grid,
and the boot counter never decreases. An empty log fails. `--anchor SEQ:SHA256` names a
record seen outside the device (for example, uploaded earlier); the log must still contain
exactly that record, which exposes a log truncated or restarted after it. Any failure is
reported and the exit status is 1; a screen CSV is written only when every check passes.

A verified chain proves the records came unaltered from whoever holds the device key.
It does not prove the readings are physically true: that is the screen's job.
"""
import argparse
import csv
import hashlib
import sys
from datetime import datetime, timedelta, timezone

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

HEADER = ("seq,interval_start_utc,interval_minutes,samples,mean_kw,energy_wh,mean_bus_v,"
          "gps_valid,gps_age_s,rtc_minus_gps_s,boot,rtc_adjusts,prev_hash,sig")
GENESIS = "0" * 64


def _start(fields):
    return datetime.strptime(fields["interval_start_utc"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def verify(lines, public_key, anchor=None):
    """Return (records, problems). Each record is a dict of the CSV fields.

    `anchor` is an optional (seq, sha256-of-line) pair recorded outside the device.
    """
    problems, records = [], []
    if not lines or lines[0] != HEADER:
        return [], ["missing or unexpected header"]
    if len(lines) == 1:
        return [], ["log has no records"]
    prev_line, expected_seq, prev_fields = None, None, None
    anchor_seen = False
    for n, line in enumerate(lines[1:], start=2):
        if len(line.split(",")) != len(HEADER.split(",")):
            problems.append(f"line {n}: wrong field count")
            continue
        body, _, sig_hex = line.rpartition(",")
        fields = dict(zip(HEADER.split(","), line.split(",")))
        seq = int(fields["seq"])
        if seq != (0 if expected_seq is None else expected_seq):
            problems.append(f"line {n}: seq {seq}, expected {0 if expected_seq is None else expected_seq}")
        want_prev = GENESIS if prev_line is None else hashlib.sha256(prev_line.encode()).hexdigest()
        if fields["prev_hash"] != want_prev:
            problems.append(f"line {n}: prev_hash does not match the previous record")
        try:
            public_key.verify(bytes.fromhex(sig_hex), body.encode(), ec.ECDSA(hashes.SHA256()))
        except (InvalidSignature, ValueError):
            problems.append(f"line {n}: signature does not verify")
        if prev_fields is not None:
            step = int(fields["interval_minutes"]) * 60
            gap = (_start(fields) - _start(prev_fields)).total_seconds()
            if gap <= 0 or gap % step:
                problems.append(f"line {n}: interval start does not advance on the {step // 60}-minute grid")
            if int(fields["boot"]) < int(prev_fields["boot"]):
                problems.append(f"line {n}: boot counter went backwards")
        if anchor is not None and seq == anchor[0]:
            anchor_seen = True
            if hashlib.sha256(line.encode()).hexdigest() != anchor[1]:
                problems.append(f"line {n}: record {seq} differs from the anchored one")
        records.append(fields)
        prev_line, expected_seq, prev_fields = line, seq + 1, fields
    if anchor is not None and not anchor_seen:
        problems.append(f"anchored record {anchor[0]} is missing: log truncated or restarted")
    return records, problems


def to_screen_rows(records, site, lat, lon, capacity_kw, utc_offset_hours):
    tz = timezone(timedelta(hours=utc_offset_hours))
    for r in records:
        start = _start(r)
        yield {"timestamp": start.astimezone(tz).isoformat(), "site": site, "kw": r["mean_kw"],
               "interval_minutes": r["interval_minutes"], "lat": lat, "lon": lon,
               "capacity_kw": capacity_kw, "utc_offset_hours": utc_offset_hours}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("log")
    ap.add_argument("pubkey")
    ap.add_argument("--anchor", help="SEQ:SHA256 of a record recorded outside the device")
    ap.add_argument("--site", default="WITNESS-1")
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--capacity-kw", type=float)
    ap.add_argument("--utc-offset-hours", type=float, default=0.0)
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    with open(a.pubkey, "rb") as f:
        key = serialization.load_pem_public_key(f.read())
    with open(a.log, encoding="utf-8") as f:
        lines = [ln.rstrip("\r\n") for ln in f if ln.strip()]
    anchor = None
    if a.anchor:
        seq, _, digest = a.anchor.partition(":")
        anchor = (int(seq), digest.lower())
    records, problems = verify(lines, key, anchor)
    for p in problems:
        print(p, file=sys.stderr)
    print(f"{len(records)} records, {len(problems)} problems")
    if problems:
        return 1
    if a.out:
        if None in (a.lat, a.lon, a.capacity_kw):
            ap.error("--out needs --lat, --lon and --capacity-kw")
        with open(a.out, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, ["timestamp", "site", "kw", "interval_minutes", "lat", "lon",
                                   "capacity_kw", "utc_offset_hours"])
            w.writeheader()
            w.writerows(to_screen_rows(records, a.site, a.lat, a.lon, a.capacity_kw, a.utc_offset_hours))
    return 0


if __name__ == "__main__":
    sys.exit(main())
