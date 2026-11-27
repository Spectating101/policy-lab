#!/usr/bin/env python3
"""Exploratory, not preregistered: how much of E3's headroom survives conservative inputs?

A shipped check does not know a site's elevation or atmosphere. This recomputes the
E3 statistic with a fixed Linke turbidity and altitude instead of pvlib's per-site
turbidity lookup and sea level, for the declared-clock controls.

    bound_sensitivity.py CONTROLS_DIR
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pvlib

sys.path.insert(0, str(Path(__file__).parent))
import estimators as E  # noqa: E402

DECLARED = [2107, 9068, 4901, 4902, 4903, 14200, 14201]
OLD = {4901: 0.926598, 4902: 0.945327, 4903: 0.935142, 2107: 0.766137, 9068: 0.735965, 14200: 0.656233, 14201: 0.735494}
CASES = [('pvlib default (per-site turbidity, sea level)', None, 0),
         ('turbidity 2.0, sea level', 2.0, 0),
         ('turbidity 2.0, 1500 m', 2.0, 1500),
         ('turbidity 2.0, 3000 m', 2.0, 3000)]


def r_max(site, turbidity, altitude):
    g, idx, ok = E._model(site)
    mid = g['mid']
    if turbidity is None:
        plane = g['plane']
    else:
        loc = pvlib.location.Location(site.lat, site.lon, altitude=altitude)
        sp = loc.get_solarposition(mid)
        pressure = pvlib.atmosphere.alt2pres(altitude)
        am = pvlib.atmosphere.get_relative_airmass(sp['apparent_zenith'])
        am_abs = pvlib.atmosphere.get_absolute_airmass(am, pressure)
        dni_extra = pvlib.irradiance.get_extra_radiation(mid)
        cs = pvlib.clearsky.ineichen(sp['apparent_zenith'], am_abs, turbidity, altitude, dni_extra)
        plane = (cs['dni'] + cs['dhi']).to_numpy()
    bound = site.cap * E.BOUND_K * plane / 1000.0
    use = ok & np.isfinite(site.kw)
    i = idx[use]
    sel = g['elev'][i] > E.ELEV_MIN_DEG
    return float((site.kw[use][sel] / bound[i][sel]).max())


if __name__ == '__main__':
    d = Path(sys.argv[1])
    print('| System | existing 1.5 x capacity detects | ' + ' | '.join(c[0] for c in CASES) + ' |')
    print('| --- | ---: |' + ' ---: |' * len(CASES))
    for sid in DECLARED:
        site = E.Site(pd.read_csv(d / f'{sid}.csv'))
        cells = [f'{1.0 / r_max(site, t, a):.3f}' for _, t, a in CASES]
        print(f'| {sid} | {1.5 / OLD[sid]:.3f} | ' + ' | '.join(cells) + ' |')
    print('\nEntries are the smallest uniform over-reporting factor the bound could detect (1/R); 9068 is below 1 because its clock is about an hour off.')
