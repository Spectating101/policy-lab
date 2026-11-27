#!/usr/bin/env python3
"""Optional, offline PVAnalytics/pvlib quality cross-check for Policy Lab fleet inputs.

Reads the same CSV files as the Node fleet screen. Outputs machine-readable
screening *findings*, not certificate rights or authenticated meter records.
No API keys, no network traffic, and no writes to the source files.
"""
import argparse
import csv
import hashlib
import importlib.metadata
import json
import math
import sys
from pathlib import Path


def screen(sites_csv):
    try:
        import numpy as np
        import pandas as pd
        import pvlib
        from pvanalytics.quality import gaps, time, util
    except ImportError as exc:
        raise RuntimeError(
            "PVAnalytics adapter not installed; install pvanalytics, pvlib, pandas and numpy "
            "in the interpreter passed to --qc-python"
        ) from exc

    with sites_csv.open(newline="", encoding="utf-8-sig") as handle:
        entries = list(csv.DictReader(handle))
    if not entries:
        raise ValueError("No sites supplied")
    result = []
    seen = set()
    for entry in entries:
        site_id = entry["site_id"].strip()
        if not site_id or site_id in seen:
            raise ValueError("Missing or duplicate site_id")
        seen.add(site_id)
        capacity = float(entry["capacity_kw"])
        latitude, longitude = float(entry["lat"]), float(entry["lon"])
        if not (math.isfinite(capacity) and capacity > 0):
            raise ValueError(f"{site_id}: capacity must be positive and finite")
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            raise ValueError(f"{site_id}: bad location")
        source = (sites_csv.parent / entry["file"]).resolve()
        raw = source.read_bytes()
        with source.open(newline="", encoding="utf-8-sig") as handle:
            rows = list(csv.DictReader(handle))
        if len(rows) < 2:
            raise ValueError(f"{site_id}: too few readings")
        column = "window_start" if "window_start" in rows[0] else "timestamp"
        starts = pd.to_datetime([r[column] for r in rows], utc=True, errors="raise")
        if starts.hasnans or not starts.is_monotonic_increasing or starts.has_duplicates:
            raise ValueError(f"{site_id}: invalid or unordered timestamps")
        gaps_in_seconds = np.diff(starts.as_unit("ns").asi8) / 1_000_000_000
        step_seconds = float(np.median(gaps_in_seconds))
        if step_seconds <= 0 or not math.isfinite(step_seconds):
            raise ValueError(f"{site_id}: invalid interval duration")
        values = np.array([float(r["generation_kwh"]) for r in rows], dtype="float64")
        if not np.isfinite(values).all() or (values < 0).any():
            raise ValueError(f"{site_id}: bad generation data")
        # For a file with an isolated missing interval, retain nominal duration
        # rather than stretch the neighboring reading across the gap.
        power = pd.Series(values * 3600 / step_seconds, index=starts)
        spacing_ok = np.asarray(time.spacing(starts, pd.to_timedelta(step_seconds, unit="s")), dtype=bool)
        limits_ok = np.asarray(
            util.check_limits(power, lower_bound=0, upper_bound=capacity * 1.10,
                              inclusive_lower=True, inclusive_upper=True), dtype=bool
        )
        # PVAnalytics stale-values primitive; restrict to sustained *productive*
        # daylight below the clipping zone so harmless night zeros do not trigger.
        stale = gaps.stale_values_round(power, window=6, decimals=3, mark="tail")
        stale = np.asarray(stale.fillna(False), dtype=bool)
        elevation = pvlib.solarposition.get_solarposition(starts, latitude, longitude)[
            "apparent_elevation"
        ].to_numpy()
        eligible = (elevation > 10) & (power.to_numpy() >= capacity * 0.05) & (
            power.to_numpy() < capacity * 0.90
        )
        bad_spacing = int((~spacing_ok).sum())
        bad_limits = int((~limits_ok).sum())
        bad_flatline = int((stale & eligible).sum())
        checks = [
            {
                "id": "PVA_TIMESTAMP_SPACING",
                "status": "HOLD" if bad_spacing else "PASS",
                "metric": bad_spacing, "threshold": 0,
                "explanation": f"PVAnalytics detected {bad_spacing} nonstandard timestamp gap(s); check missing or irregular readings.",
            },
            {
                "id": "PVA_PHYSICAL_LIMIT",
                "status": "HOLD" if bad_limits else "PASS",
                "metric": bad_limits, "threshold": 0,
                "explanation": f"{bad_limits} reported intervals exceed declared 110% nameplate-power bound (or are negative).",
            },
            {
                "id": "PVA_DAYLIGHT_STALE",
                "status": "HOLD" if bad_flatline else "PASS",
                "metric": bad_flatline, "threshold": 0,
                "explanation": f"{bad_flatline} daytime productive samples belong to a rounded 6-interval flatline; check for sensor freeze or legitimate steady output.",
            },
        ]
        result.append({
            "site_id": site_id,
            "source_sha256": hashlib.sha256(raw).hexdigest(),
            "status": "HOLD" if any(c["status"] == "HOLD" for c in checks) else "PASS",
            "checks": checks,
        })
    return {
        "schema": "policylab.external_solar_quality.v1",
        "adapter": "pvanalytics+pvlib",
        "versions": {
            "pvanalytics": importlib.metadata.version("pvanalytics"),
            "pvlib": importlib.metadata.version("pvlib"),
            "pandas": importlib.metadata.version("pandas"),
            "numpy": importlib.metadata.version("numpy"),
        },
        "configuration": {
            "stale_window_samples": 6, "stale_precision_kw_decimals": 3,
            "positive_daylight_min_elevation_deg": 10, "minimum_active_fraction_capacity": 0.05,
            "maximum_flatline_fraction_capacity": 0.90, "upper_physical_limit_capacity_factor": 1.10
        },
        "trust_boundary": (
            "Checks source-file quality, not sensor authentication, legal energy rights or "
            "renewable certificate eligibility; a HOLD needs human review."
        ),
        "sites": result,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sites", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(screen(args.sites.resolve()), allow_nan=False, separators=(",", ":")))
    except Exception as exc:
        print(f"Policy Lab PVAnalytics bridge: {exc}", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
