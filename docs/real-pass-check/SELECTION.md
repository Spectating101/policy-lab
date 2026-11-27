# Prospective real-data PASS check

This rule is committed before any screen of this trial's real observations.
No check, threshold, importer, or guide will be changed. The executable source
baseline is the parent of this commit; runtime hashes will be recorded.

## Eligibility and stopping rule

Seek 10–20 distinct real system IDs, each with one contiguous full calendar
month of native sub-hourly AC interval energy or interval-average AC power,
publisher-declared coordinates, nameplate kW and timezone, and at least 98%
of expected interval timestamps with finite observed AC measurements. Require
an identifiable system-total channel (or a documented sole inverter); never
add a total and its components. Explicit provider missing codes are absent,
not measurements. Preserve real negatives, zeros, bad cells and gaps in the
mapped input as TRY_IT.md requires. Count measurement availability separately
from the screen's usable-nonnegative share. Do not infer health from completeness.

Search OEDI/PVDAQ outside the previously screened 2019 PVDB cohort: inspect
the current catalog and CSV, older parquet/daily and Solar Data Bounty layouts,
including NREL/NIST research arrays. Prefer research-array system IDs, then
other PVDAQ IDs in ascending numeric order. Inspect metadata before deciding
channel meaning; unknown aggregation, alignment or timezone excludes a channel.
Document attempted URLs and rejected candidates. If necessary inspect another
public measured dataset with an explicit licence; do not use modeled generation.

For each source family, rank common fixed-offset calendar months by number
of metadata-covered candidate systems (descending), then date (newest first).
Inspect up to twelve such months per family, skipping DST-transition months.
The first month with at least ten eligible systems fixes that family's cohort;
take the first twenty eligible IDs in the order above. If none reaches ten,
retain the month with most eligible systems (tie: newest) and say exactly what
was searched. A second source-family cohort is permitted to reach ten real
systems; screen each matching-period fleet separately. Do not combine different
months into one comparison fleet. Do not replace sites/months after screening.
Eligibility uses metadata, cadence and availability only, never screening checks
or production shape. No zeros may be invented to achieve 98% coverage.

## Freeze, preparation and review

Before screening, commit a PRE_SCREEN ledger fixing every cohort ID, month,
channel, context, availability and raw/prepared SHA-256. Record every retrieved
URL, status, byte length and SHA-256 in a manifest, including listings,
documentation, metadata, rejected candidates and error bodies. Raw downloads,
installed package, prepared CSVs, full logs and planted copies live only in
ignored `downloads/real-pass-check/`. No raw series is committed.

Use only docs/TRY_IT.md's documented conversion and pack/install/CLI workflow.
Keep source row lineage. Screen each fleet and every system alone. Preserve
exit 0 (PASS), 2 (HOLD), and 1 (ERROR) distinctly. Classify every HOLD as true
problem, false alarm or unclear with raw evidence; distinguish a measurement
fault from unavailable peer/copy evidence and importer treatment of negatives.

The audit order is fixed now: the first five fleet PASS IDs in the frozen cohort
order, across source families in search order. Independently inspect their
source timestamps, missing/bad/negative values, duplicated days/series, stuck
runs, solar timing and physically implausible output. Report limited ability
to establish health without operator logs or an independent meter. If fewer
than five PASS, audit all and give the exact denominator/shortfall.

Use the first three fleet PASS IDs, one fault per distinct system, in ignored
copies of the complete fleet: (1) copy local day 10's energy onto day 11;
(2) freeze day 15, 09:00–15:00 local at its 09:00 reading; (3) shift the complete
month's measured values one hour later cyclically within its existing timestamp
grid (label the boundary wrap). Retain original metadata and all other sites.
Report both any new HOLD and whether a relevant check detected the planted
fault. If a specified window has no productive value, use the earliest subsequent
day with productive 09:00 output and record it. If fewer than three PASS systems
exist, run only the available distinct-system tests and explain the shortfall;
never relabel a HOLD or bypass checks to create a PASS base.

Write docs/REAL_PASS_CHECK.md with the plain answer and denominators first,
all HOLD verdicts, PASS audit and planted outcomes, numerical diagnosis of
blocking checks, proposed fixes without implementation, and evidence limits.
Run the requested core/package suites and the surface preflight. No publication.
