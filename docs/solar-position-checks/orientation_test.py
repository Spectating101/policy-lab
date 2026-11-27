#!/usr/bin/env python3
"""Run PLAN_ORIENTATION.md on PVDAQ 1257 and 1258, July and August 2015.

    orientation_test.py RAW_DIR OUT.json

RAW_DIR holds the OEDI daily CSVs `system_<id>__date_YYYY_MM_DD.csv`.
"""
import glob
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pvlib

sys.path.insert(0, str(Path(__file__).parent))
import estimators as E  # noqa: E402

LAT, LON, OFF = 30.0017, -90.0926, -6.0
SYSTEMS = {1257: {'azimuth': 244.0, 'tilt': 33.3, 'cap': 6.426}, 1258: {'azimuth': 96.0, 'tilt': 19.0, 'cap': 19.32}}
PLANTS = [-60, -30, -15, 15, 30, 60]
T = 15


def load(raw, sid, month):
    files = sorted(glob.glob(str(Path(raw) / f'system_{sid}__date_2015_{month:02d}_*.csv')))
    df = pd.concat([pd.read_csv(f) for f in files], ignore_index=True)
    col = next(c for c in df.columns if c.startswith('w_avg'))
    digest = hashlib.sha256(b''.join(Path(f).read_bytes() for f in files)).hexdigest()
    out = pd.DataFrame({'timestamp': df['measured_on'].astype(str) + '-06:00', 'site': f'PVDAQ-{sid}',
                        'kw': pd.to_numeric(df[col], errors='coerce') / 1000.0, 'interval_minutes': 5,
                        'lat': LAT, 'lon': LON, 'capacity_kw': SYSTEMS[sid]['cap'], 'utc_offset_hours': OFF})
    return E.Site(out), len(files), digest


def e1_poa(site, tilt, azimuth):
    """E1 with the Haurwitz GHI reference swapped for clear-sky plane-of-array irradiance."""
    g, idx, ok = E._model(site)
    sp = pvlib.solarposition.get_solarposition(g['mid'], site.lat, site.lon)
    cs = pvlib.location.Location(site.lat, site.lon).get_clearsky(g['mid'], model='ineichen')
    poa = pvlib.irradiance.get_total_irradiance(tilt, azimuth, sp['apparent_zenith'], sp['azimuth'],
                                                cs['dni'], cs['ghi'], cs['dhi'])['poa_global'].fillna(0).to_numpy()
    saved = g['ghi']
    g['ghi'] = poa                       # _grid is cached; restore after use
    try:
        return E.e1_alignment(site)
    finally:
        g['ghi'] = saved


def main():
    raw, out = sys.argv[1], Path(sys.argv[2])
    res = {'convention': 'measured_on read as UTC-6', 'months': {}}
    for month in (7, 8):
        m = res['months'][str(month)] = {}
        for sid, a in SYSTEMS.items():
            site, days, digest = load(raw, sid, month)
            rec = {'days': days, 'sha256_of_concatenated_files': digest, 'valid_readings': int(np.isfinite(site.kw).sum()),
                   'control': {'ghi': E.e1_alignment(site)['lag_min'], 'poa': e1_poa(site, a['tilt'], a['azimuth'])['lag_min']},
                   'plants': {}}
            for p in PLANTS:
                s = site.shifted(p)
                rec['plants'][str(p)] = {'ghi': E.e1_alignment(s)['lag_min'], 'poa': e1_poa(s, a['tilt'], a['azimuth'])['lag_min']}
            m[str(sid)] = rec
        L = (m['1257']['control']['poa'] + m['1258']['control']['poa']) / 2
        m['shared_convention_estimate_L'] = round(L, 1)
        m['prediction_1_ghi_east_earlier_by'] = round(m['1257']['control']['ghi'] - m['1258']['control']['ghi'], 1)
        m['prediction_2_poa_disagreement'] = round(abs(m['1257']['control']['poa'] - m['1258']['control']['poa']), 1)
        flags = {}
        for sid in ('1257', '1258'):
            ctrl_ghi = m[sid]['control']['ghi']
            flags[sid] = {
                'control_flag_poa': abs(m[sid]['control']['poa'] - L) > T,
                'poa': {p: abs(v['poa'] - L) > T for p, v in m[sid]['plants'].items()},
                'ghi_own_baseline': {p: abs(v['ghi'] - ctrl_ghi) > T for p, v in m[sid]['plants'].items()},
            }
        m['flags'] = flags
    out.write_text(json.dumps(res, indent=1) + '\n')
    for month, m in res['months'].items():
        print(f"month {month}: L={m['shared_convention_estimate_L']}  "
              f"1257 ghi={m['1257']['control']['ghi']} poa={m['1257']['control']['poa']} | "
              f"1258 ghi={m['1258']['control']['ghi']} poa={m['1258']['control']['poa']}")
        print(f"  P1 west-minus-east GHI lag {m['prediction_1_ghi_east_earlier_by']} (need >= 30); "
              f"P2 POA disagreement {m['prediction_2_poa_disagreement']} (need <= 10)")
        for sid in ('1257', '1258'):
            f = m['flags'][sid]
            print(f"  {sid}: control flagged={f['control_flag_poa']}  POA flags {f['poa']}")
            print(f"        plant lags POA " + ', '.join(f"{p}:{v['poa']}" for p, v in m[sid]['plants'].items()))


if __name__ == '__main__':
    main()
