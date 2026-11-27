# PVDAQ selection rule, recorded before screening

Recorded 2026-11-14 UTC (2026-11-15 Asia/Taipei). No real-data screen has run.

Use the latest versioned CSV systems index exposed by anonymous OEDI S3 listing,
then examine its year coverage and per-system channel metadata. Choose the most
recent single year with at least 20 systems whose metadata supplies latitude,
longitude, positive nameplate capacity and timezone and whose AC generation is
documented as interval energy or average power. Consider years 2020 onward first;
report if the public archive cannot supply a recent eligible year.

Within that year consider system IDs in ascending numerical order. Select the
first 20 eligible systems having at least 30 calendar days of observations in a
common fixed-offset period. Use the first common full calendar month with at
least 30 days if available, otherwise the earliest common 30-day period. Prefer
the system-level AC channel; do not sum overlapping inverter and meter channels.
Reject undocumented instantaneous/cumulative channels instead of inventing an
integration rule. Record every exclusion and metadata ambiguity. Do not choose
systems based on PASS/HOLD outcomes, remove anomalies, interpolate missing
values, or invent zero readings. Retain explicit measured zeros. Any unsupported
negative/missing cells must be logged, retained in raw sources, and omitted only
with explicit disclosure of the representation limitation.

Screen one long fleet CSV with per-site context, then each site's identical
readings separately to inspect the documented peer-evidence limitation. Audit all
fleet HOLDs against the raw source; audit the first five fleet PASS systems by
ascending ID (or all if fewer than five). Count independently visible problems
in those audited PASSs as observed misses; do not infer population error rates.

The original guide has no provider-specific conversion recipe. The timed trial
will first attempt its documented installation and CSV preparation contract,
record gaps without quietly treating new instructions as pre-existing, and
explicitly distinguish analyst-supplied mapping from documented steps.

Discovery clarification, still before screening: the latest versioned index is
`systems_20250729.csv`. The PVOutput additions provide annual CSVs with one row
per local date and an AC `*_daily_sum` in kWh. Treat this published rollup as a
daily interval energy value, distinct from its cumulative parent metric. The
original guide does not require subdaily resolution, so do not silently exclude
these recent systems to improve the screen's performance. Select the first 20
with at least 30 representable dates in January 2025 and a unique daily AC sum.
Systems ending before January 30 are ineligible by the index; other candidates
must have a unique annual AC CSV and the per-system metadata. No disaggregation,
power integration or differencing of cumulative meters is permitted. Preserve
and report any conflict between the parent-channel metadata and derived rollup.
Explicitly audit whether daily aggregates can support each claimed check.
