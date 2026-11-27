#!/usr/bin/env python3
"""Exploratory, not preregistered: how far does array orientation move E1's lag?

Builds a perfect, correct-clock month of clear days from pvlib plane-of-array
irradiance for several orientations at a real control's coordinates and reports
the lag E1 would read. Any lag here is orientation, not a clock error.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pvlib

sys.path.insert(0, str(Path(__file__).parent))
import estimators as E  # noqa: E402

SITES = {'2107 (39.0N, -122.1)': (38.996306, -122.134111, -7.0, '2023-10-01'),
         '4901 (39.1N, -77.2)': (39.1385, -77.2155, -5.0, '2017-09-01')}


def month_df(lat, lon, off, start, power_fn):
    ts = pd.date_range(pd.Timestamp(start, tz=f'Etc/GMT{int(-off):+d}'), periods=30 * 288, freq='5min')
    mid = ts + pd.Timedelta(minutes=2.5)
    sp = pvlib.solarposition.get_solarposition(mid, lat, lon)
    cs = pvlib.location.Location(lat, lon).get_clearsky(mid, model='ineichen')
    kw = np.clip(power_fn(cs, sp), 0, None)
    return pd.DataFrame({'timestamp': [t.isoformat() for t in ts], 'site': 'SIM', 'kw': kw, 'interval_minutes': 5,
                         'lat': lat, 'lon': lon, 'capacity_kw': 1.0, 'utc_offset_hours': off})


def fixed(tilt, az):
    def f(cs, sp):
        poa = pvlib.irradiance.get_total_irradiance(tilt, az, sp['apparent_zenith'], sp['azimuth'],
                                                    cs['dni'], cs['ghi'], cs['dhi'])
        return poa['poa_global'].fillna(0).to_numpy() / 1000.0
    return f


def single_axis(cs, sp):
    tr = pvlib.tracking.singleaxis(sp['apparent_zenith'], sp['azimuth'], axis_tilt=0, axis_azimuth=180, max_angle=60, backtrack=True)
    poa = pvlib.irradiance.get_total_irradiance(tr['surface_tilt'].fillna(0), tr['surface_azimuth'].fillna(180),
                                                sp['apparent_zenith'], sp['azimuth'], cs['dni'], cs['ghi'], cs['dhi'])
    return poa['poa_global'].fillna(0).to_numpy() / 1000.0


if __name__ == '__main__':
    print('| Orientation | ' + ' | '.join(SITES) + ' |')
    print('| --- |' + ' ---: |' * len(SITES))
    rows = [(f'fixed tilt {t} deg, azimuth {a} ({n})', fixed(t, a))
            for t in (20, 35) for a, n in ((180, 'south'), (225, 'south-west'), (270, 'west'), (135, 'south-east'), (90, 'east'))]
    rows.append(('single-axis tracker, north-south axis', single_axis))
    for name, fn in rows:
        cells = []
        for lat, lon, off, start in SITES.values():
            r = E.e1_alignment(E.Site(month_df(lat, lon, off, start, fn)))
            cells.append(f"{r['lag_min']:+.0f}" if r['lag_min'] is not None else 'n/a')
        print(f'| {name} | ' + ' | '.join(cells) + ' |')
