#!/usr/bin/env python3
"""How closely do co-located real systems reconcile? Daily specific yield, valid days only.

    peer_floor.py CONTROLS_DIR

Uses the frozen controls: the NIST trio (4901, 4902, 4903) and the SAS pair (14200,
14201). A day counts when at least 90% of its modelled daylight intervals have valid
readings (the E1/E4 gate). Ratios use only days valid in both systems.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent.parent / 'solar-position-checks'))
import estimators as E  # noqa: E402

GROUPS = {'NIST trio': [4901, 4902, 4903], 'SAS pair': [14200, 14201]}


def daily_yield(path):
    s = E.Site(pd.read_csv(path))
    g, idx, ok = E._model(s)
    n, per = len(g['mid']) // g['per_day'], g['per_day']
    series = np.full(len(g['mid']), np.nan)
    series[idx[ok]] = s.kw[ok]
    mat = series.reshape(n, per)
    daylight = g['elev'].reshape(n, per) > E.ELEV_MIN_DEG
    cover = np.array([np.isfinite(mat[d][daylight[d]]).mean() if daylight[d].any() else 0 for d in range(n)])
    return np.where(cover >= E.COVERAGE_MIN, np.nansum(mat, axis=1) * s.step / 60.0 / s.cap, np.nan)


if __name__ == '__main__':
    root = Path(sys.argv[1])
    print('| Pair | Valid common days | Median daily ratio | sd of log daily ratio | Month-total ratio |')
    print('| --- | ---: | ---: | ---: | ---: |')
    for name, ids in GROUPS.items():
        y = {i: daily_yield(root / f'{i}.csv') for i in ids}
        for a in range(len(ids)):
            for b in range(a + 1, len(ids)):
                ya, yb = y[ids[a]], y[ids[b]]
                both = np.isfinite(ya) & np.isfinite(yb) & (yb > 0)
                r = ya[both] / yb[both]
                print(f'| {ids[a]} / {ids[b]} ({name}) | {both.sum()} | {np.median(r):.3f} | {np.log(r).std(ddof=1):.3f} | {ya[both].sum() / yb[both].sum():.3f} |')
