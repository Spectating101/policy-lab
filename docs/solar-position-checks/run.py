#!/usr/bin/env python3
"""Run docs/solar-position-checks/PLAN.md.

    python run.py --controls DIR --plants DIR --scale-plants DIR --out evidence.json

DIR arguments point at ignored local archives (see PLAN.md, Inputs). Raw meter
rows are never written; only compact per-file metrics, hashes and versions.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import platform
import subprocess
import sys
from importlib import metadata
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import estimators as E  # noqa: E402

CONTROLS = [2107, 9068, 4901, 4902, 4903, 14200, 14201, 14596, 14598, 14602, 14694, 14697]
UNRESOLVED_CLOCK = {14596, 14598, 14602, 14694, 14697}
SHIFTS = [-120, -90, -60, -45, -30, -15, 15, 30, 45, 60, 90, 120]
STEPS = [30, 60]
SCALES = [1.10, 1.20, 1.35, 1.50]
EXISTING = ['copied-day', 'stuck-2h', 'stuck-6h', 'clock-30m', 'clock-60m', 'drop-50pct-5d']


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def measure(site: E.Site, with_e2: bool) -> dict:
    out = {'e1': E.e1_alignment(site), 'e3': E.e3_headroom(site), 'e4': E.e4_low_run(site), 'bad_cells': site.bad_cells}
    if with_e2:
        out['e2'] = E.e2_pvanalytics(site)
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--controls', required=True, type=Path)
    ap.add_argument('--plants', required=True, type=Path)
    ap.add_argument('--scale-plants', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    ap.add_argument('--no-pvanalytics', action='store_true')
    a = ap.parse_args()
    e2 = not a.no_pvanalytics

    commit = subprocess.run(['git', 'log', '-1', '--format=%H', '--', 'docs/solar-position-checks/PLAN.md'],
                            capture_output=True, text=True).stdout.strip()
    versions = {m: metadata.version(m) for m in ('pandas', 'numpy', 'pvlib', 'pvanalytics', 'ruptures')}
    result = {'plan_commit': commit, 'python': platform.python_version(), 'versions': versions,
              'constants': {'elev_min_deg': E.ELEV_MIN_DEG, 'coverage_min': E.COVERAGE_MIN, 'days_min': E.DAYS_MIN,
                            'lag_search_min': [int(E.LAGS[0]), int(E.LAGS[-1])], 'bound_k': E.BOUND_K,
                            'e4_ratio': E.E4_RATIO, 'e4_run_days': E.E4_RUN},
              'controls': {}, 'existing': {}}

    for sid in CONTROLS:
        path = a.controls / f'{sid}.csv'
        df = pd.read_csv(path)
        site = E.Site(df)
        rec = {'sha256': sha256(path), 'rows': len(df), 'cadence_min': site.step, 'lat': site.lat, 'lon': site.lon,
               'capacity_kw': site.cap, 'utc_offset_hours': site.off,
               'clock_context': 'unresolved' if sid in UNRESOLVED_CLOCK else 'declared',
               'control': measure(site, e2), 'shift': {}, 'step': {}, 'scale': {}}
        for m in SHIFTS:
            rec['shift'][str(m)] = measure(site.shifted(m), e2)
        for m in STEPS:
            rec['step'][str(m)] = measure(site.shifted(m, from_local_day=16), e2)
        for f in SCALES:
            rec['scale'][str(f)] = measure(site.scaled(f), e2)
        result['controls'][str(sid)] = rec
        print(f'control {sid}: lag={rec["control"]["e1"]["lag_min"]} R={rec["control"]["e3"].get("r_max")}', flush=True)

    for base in (2107, 4901):
        for name in EXISTING:
            path = a.plants / f'{base}-{name}.csv'
            result['existing'][f'{base}-{name}'] = {'sha256': sha256(path), **measure(E.Site(pd.read_csv(path)), e2)}
        path = a.scale_plants / f'{base}-power-and-capacity-x1000.csv'
        result['existing'][f'{base}-power-and-capacity-x1000'] = {'sha256': sha256(path), **measure(E.Site(pd.read_csv(path)), e2)}
        print(f'existing plants {base} done', flush=True)

    a.out.write_text(json.dumps(result, indent=1) + '\n')
    print(f'wrote {a.out}')


if __name__ == '__main__':
    main()
