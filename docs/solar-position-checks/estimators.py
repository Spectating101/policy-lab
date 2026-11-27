"""Reference estimators for docs/solar-position-checks/PLAN.md.

Research code, deliberately outside every product `src/` directory. Inputs are
Policy Lab long CSVs: timestamp,site,kw,interval_minutes,lat,lon,capacity_kw,
utc_offset_hours, where each timestamp marks the start of an interval.
"""
from __future__ import annotations

import functools
import numpy as np
import pandas as pd
import pvlib

ELEV_MIN_DEG = 5.0          # shared by E1, E3 and E4
COVERAGE_MIN = 0.90         # share of modelled daylight intervals present in a day
DAYS_MIN = 5                # assessable days required by E1 and E4
LAGS = np.arange(-240, 241, 5)
BOUND_K = 1.25              # E3: 1.10 cold-cell gain x 1.15 cloud enhancement
E4_RATIO, E4_RUN = 0.6, 4


class Site:
    """One system: declared context and its readings, valid cells only."""

    def __init__(self, df: pd.DataFrame):
        self.lat = float(df['lat'].iloc[0])
        self.lon = float(df['lon'].iloc[0])
        self.cap = float(df['capacity_kw'].iloc[0])
        self.off = float(df['utc_offset_hours'].iloc[0])
        self.step = int(df['interval_minutes'].iloc[0])
        ts = pd.DatetimeIndex(pd.to_datetime(df['timestamp'], utc=True))
        kw = pd.to_numeric(df['kw'], errors='coerce').to_numpy(float)
        self.bad_cells = int((~np.isfinite(kw)).sum() + (kw < 0).sum())
        kw = np.where(np.isfinite(kw) & (kw >= 0), kw, np.nan)
        self.ts = ts
        self.kw = kw

    def with_timestamps(self, ts: pd.DatetimeIndex, kw=None) -> 'Site':
        clone = object.__new__(Site)
        clone.__dict__.update(self.__dict__)
        clone.ts = ts
        if kw is not None:
            clone.kw = kw
        return clone

    # --- plant generators: each returns a fresh Site, never touching the original ---
    def shifted(self, minutes: float, from_local_day: int | None = None) -> 'Site':
        ts = self.ts
        if from_local_day is None:
            return self.with_timestamps(ts + pd.Timedelta(minutes=minutes))
        local = ts + pd.Timedelta(hours=self.off)
        first = local.normalize()[0]
        late = local >= first + pd.Timedelta(days=from_local_day - 1)
        moved = ts.where(~late, ts + pd.Timedelta(minutes=minutes))
        return self.with_timestamps(pd.DatetimeIndex(moved))

    def scaled(self, factor: float) -> 'Site':
        return self.with_timestamps(self.ts, self.kw * factor)


@functools.lru_cache(maxsize=64)
def _grid(lat, lon, off, step, first_day, last_day):
    """Full-day model grid on the declared clock (interval midpoints, UTC)."""
    start_utc = pd.Timestamp(first_day, tz='UTC') - pd.Timedelta(hours=off)
    n = int((last_day - first_day).days + 1) * 1440 // step
    mid = pd.DatetimeIndex(start_utc + pd.to_timedelta(np.arange(n) * step + step / 2, unit='min'))
    sp = pvlib.solarposition.get_solarposition(mid, lat, lon)
    ghi = pvlib.clearsky.haurwitz(sp['apparent_zenith'])['ghi'].to_numpy()
    cs = pvlib.location.Location(lat, lon).get_clearsky(mid, model='ineichen')
    plane = (cs['dni'] + cs['dhi']).to_numpy()     # two-axis tracker plane-of-array, W/m2
    return {
        'mid': mid, 'elev': sp['elevation'].to_numpy(), 'ghi': ghi, 'plane': plane,
        'day': np.repeat(np.arange(n * step // 1440), 1440 // step), 'per_day': 1440 // step,
    }


def _model(site: Site):
    local = site.ts + pd.Timedelta(hours=site.off) + pd.Timedelta(minutes=site.step / 2)
    days = local.normalize()
    first, last = days.min().tz_localize(None), days.max().tz_localize(None)
    g = _grid(site.lat, site.lon, site.off, site.step, first, last)
    # place each reading on the grid by its declared-clock midpoint
    idx = np.round(((local.tz_localize(None) - first) / pd.Timedelta(minutes=site.step)).to_numpy() - 0.5).astype(int)
    ok = (idx >= 0) & (idx < len(g['mid']))
    return g, idx, ok


def e1_alignment(site: Site) -> dict:
    """Diurnal-profile lag against Haurwitz clear-sky GHI, in minutes (+ = later)."""
    g, idx, ok = _model(site)
    n_days, per = len(g['mid']) // g['per_day'], g['per_day']
    series = np.full(len(g['mid']), np.nan)
    series[idx[ok]] = site.kw[ok]
    mat = series.reshape(n_days, per)
    day_mask = (g['elev'].reshape(n_days, per) > ELEV_MIN_DEG)
    # keep the first day that has data on a clock-labelled shifted file spill-over out of coverage
    cover = np.array([np.isfinite(mat[d][day_mask[d]]).mean() if day_mask[d].any() else 0.0 for d in range(n_days)])
    sel = np.where(cover >= COVERAGE_MIN)[0]
    result = {'days_total': int(n_days), 'days_used': int(len(sel)), 'assessable': bool(len(sel) >= DAYS_MIN)}
    if not result['assessable']:
        return {**result, 'lag_min': None, 'corr': None}
    prof = np.nanmean(mat[sel], axis=0)
    prof = np.nan_to_num(prof, nan=0.0)
    ref = g['ghi'].reshape(n_days, per)[sel].mean(axis=0)
    tod = (np.arange(per) + 0.5) * site.step
    p = (prof - prof.mean()) / (prof.std() or 1.0)

    def corr(lag):
        shifted = np.interp(tod - lag, tod, ref, left=0.0, right=0.0)
        s = (shifted - shifted.mean()) / (shifted.std() or 1.0)
        return float((p * s).mean())

    r = np.array([corr(l) for l in LAGS])
    k = int(r.argmax())
    lag = float(LAGS[k])
    if 0 < k < len(LAGS) - 1:
        y0, y1, y2 = r[k - 1], r[k], r[k + 1]
        denom = y0 - 2 * y1 + y2
        if denom < 0:
            lag += float(5 * 0.5 * (y0 - y2) / denom)
    return {**result, 'lag_min': round(lag, 1), 'corr': round(float(r[k]), 4)}


def e3_headroom(site: Site) -> dict:
    """Largest valid interval reading over its clear-sky upper bound (elevation > 5 deg)."""
    g, idx, ok = _model(site)
    bound = site.cap * BOUND_K * g['plane'] / 1000.0
    use = ok & np.isfinite(site.kw)
    i = idx[use]
    sel = g['elev'][i] > ELEV_MIN_DEG
    if not sel.any():
        return {'assessable': False}
    ratio = site.kw[use][sel] / bound[i][sel]
    return {
        'assessable': True,
        'r_max': round(float(ratio.max()), 4),
        'r_p999': round(float(np.percentile(ratio, 99.9)), 4),
        'min_detectable_inflation': round(float(1.0 / ratio.max()), 4),
        'rows_over_bound': int((ratio > 1.0).sum()),
        'rows_used': int(sel.sum()),
        'rows_off_clock_output': int(((site.kw[use][~sel]) > 0.02 * site.cap).sum()),
    }


def e4_low_run(site: Site) -> dict:
    """Runs of low daily energy relative to clear-sky energy within the file."""
    g, idx, ok = _model(site)
    n_days, per = len(g['mid']) // g['per_day'], g['per_day']
    series = np.full(len(g['mid']), np.nan)
    series[idx[ok]] = site.kw[ok]
    mat = series.reshape(n_days, per)
    daylight = (g['elev'].reshape(n_days, per) > ELEV_MIN_DEG)
    cover = np.array([np.isfinite(mat[d][daylight[d]]).mean() if daylight[d].any() else 0.0 for d in range(n_days)])
    cs = (site.cap * g['plane'] / 1000.0).reshape(n_days, per)
    ratios = np.full(n_days, np.nan)
    for d in np.where(cover >= COVERAGE_MIN)[0]:
        den = cs[d].sum()
        ratios[d] = np.nansum(mat[d]) / den if den > 0 else np.nan
    valid = np.isfinite(ratios)
    if valid.sum() < DAYS_MIN:
        return {'assessable': False, 'flagged': False}
    p80 = float(np.nanpercentile(ratios, 80))
    low = valid & (ratios < E4_RATIO * p80)
    best = run = 0
    for flag in low:
        run = run + 1 if flag else 0
        best = max(best, run)
    return {'assessable': True, 'flagged': bool(best >= E4_RUN), 'longest_low_run_days': int(best), 'p80_ratio': round(p80, 4)}


def e2_pvanalytics(site: Site) -> dict:
    """PVAnalytics shifts_ruptures with solar transit as the reference, defaults otherwise."""
    from pvanalytics.features import daytime
    from pvanalytics.quality import time as pvtime
    tz = f'Etc/GMT{int(-site.off):+d}' if site.off == int(site.off) else None
    if tz is None:
        return {'assessable': False, 'reason': 'non-integer offset'}
    local = site.ts.tz_convert(tz)
    s = pd.Series(site.kw, index=local).sort_index()
    s = s[~s.index.duplicated()]
    freq = f'{site.step}min'
    s = s.reindex(pd.date_range(s.index.min().floor('D'), s.index.max().ceil('D') - pd.Timedelta(freq),
                                freq=freq, tz=tz))
    try:
        day = daytime.power_or_irradiance(s.fillna(0.0), freq=freq)
    except Exception as exc:          # recorded, not hidden
        return {'assessable': False, 'reason': f'daytime mask failed: {type(exc).__name__}: {exc}'[:120]}
    ev = {}
    for d, g in day.groupby(day.index.normalize()):
        on = g[g].index
        if len(on) < 4:
            continue
        mid = on[0] + (on[-1] - on[0]) / 2
        ev[d] = (mid - d).total_seconds() / 60.0
    if len(ev) < DAYS_MIN:
        return {'assessable': False, 'reason': 'too few daytime days'}
    ev = pd.Series(ev)
    days = pd.DatetimeIndex(ev.index)
    tr = pvlib.solarposition.sun_rise_set_transit_spa(days, site.lat, site.lon)['transit']
    ref = pd.Series([(t.tz_convert(tz) - d).total_seconds() / 60.0 for t, d in zip(tr, days)], index=ev.index)
    try:
        flagged, amount = pvtime.shifts_ruptures(ev.round().astype(int), ref.round().astype(int))
    except Exception as exc:
        return {'assessable': False, 'reason': f'shifts_ruptures failed: {type(exc).__name__}: {exc}'[:120]}
    # amount is the shift that would move the data onto the reference clock, so its
    # sign is opposite to E1's lag (positive lag = production later than predicted)
    return {'assessable': True, 'median_shift_min': float(np.median(amount)), 'shifted_days': int(flagged.sum()),
            'changes': int((np.diff(amount.to_numpy()) != 0).sum()),
            'raw_median_event_minus_transit': round(float(np.median(ev - ref)), 1)}
