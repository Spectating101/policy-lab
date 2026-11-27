# Preregistered experiment: what sun-position physics adds to the screen

This plan is committed before any estimator is run on the frozen controls. It was
preceded by two read-only inspections: the results table in `docs/TRY_IT.md` and
`docs/planted-faults/README.md`, and a rough exploratory pass of a daily-profile
versus clear-sky comparison on six files (2107 and 4901, each unmodified and with
the +30 and +60 minute plants). That pass is the only exposure to outcomes; every
setting below was fixed before the full runs. The experiment measures candidate
checks outside the product. It does not change `packages/` or any threshold.

## Why

`docs/planted-faults/README.md` records 6 caught / 8 missed planted faults. The
misses that a physical model could address are: a late clock (30 and 60 minutes,
both bases), output reduced by half for five days, and output scaled up together
with its declared capacity. The 1.5 capacity bound leaves 12.03% headroom on
the real file with the highest ratio (PVDAQ-14694, 1.339), so moderate
over-reporting also passes. External work (NREL PVAnalytics, pvlib) and DePIN
fraud papers propose the same two remedies: compare timing with the sun, and
bound output by location-dependent physics. This experiment measures what each
would catch on real files and what it would falsely accuse.

## Inputs

- The 12 frozen controls in `downloads/planted-faults/inputs/` (2107, 9068, 4901,
  4902, 4903, 14200, 14201, 14596, 14598, 14602, 14694, 14697), unmodified
  bytes, with their declared `lat`, `lon`, `capacity_kw`, `utc_offset_hours`,
  native cadence and timestamp-marks-interval-start convention.
- The existing 12 planted files of PR #174 and the two scale plants of the PR
  #176 recheck, read from their ignored archives, for a direct before/after.
- Plants generated here from the 12 controls, deterministically, each from a
  fresh copy and never combined: whole-file clock shift of +-15, +-30, +-45,
  +-60, +-90 and +-120 minutes (timestamps move, values and offset label do
  not); a step shift of +30 and +60 minutes from local midnight of day 16 to
  the end; all positive readings x1.10, x1.20, x1.35, x1.50.
- Software: Python with pvlib and PVAnalytics at the versions recorded in
  `evidence.json`. No raw meter data is committed.

## Estimators (fixed before running)

**E1 alignment lag.** Interval midpoint = timestamp + cadence/2. Compute solar
position with pvlib and clear-sky GHI with Haurwitz. Keep local days whose
readings cover at least 90% of the modelled intervals with solar elevation above
5 degrees, and require at least 5 such days; otherwise the result is
`UNASSESSABLE`, never a pass. Average the readings and the model into diurnal
profiles by local time of day, correlate them over daylight bins after shifting
the model from -240 to +240 minutes in 5 minute steps, and report the lag with
the highest correlation, refined by a parabola. Positive means production
arrives later than the declared clock predicts.

**E2 PVAnalytics as shipped.** `pvanalytics.quality.time.shifts_ruptures` on the
daily daytime-event times, with its documented defaults, applied to controls and
to whole-file and step shifts. This detects a change inside a file; a whole-file
shift contains no change, so a miss there is expected and is reported as such.

**E3 clear-sky headroom.** Upper bound for interval average power:
`capacity_kw x 1.25 x (DNI + DHI)/1000` from pvlib Ineichen clear-sky with its
default turbidity, which equals a two-axis tracker's plane-of-array irradiance
and so bounds any fixed or tracking orientation. The 1.25 is fixed a priori as
1.10 for cold-cell gain times 1.15 for cloud enhancement. Per control, the
statistic is R = the largest valid interval reading divided by its bound;
`1/R` is the smallest uniform over-reporting factor the bound could detect on
that file. Negative or non-numeric readings are excluded and counted.

**E4 sustained low output.** Daily energy divided by modelled clear-sky energy
(same E3 bound without the 1.25), then flag any run of at least 4 consecutive
days whose ratio is below 0.6 times the file's 80th percentile.

## Decision rules and metrics

A single file contains no information about array orientation, which moves an
absolute alignment lag by tens of minutes for east- or west-facing arrays. So:

1. Report, per control, the E1 lag, its correlation, coverage and whether it is
   assessable. The false-accusation rate of a rule `|lag| > T` is the share of
   assessable controls it flags. Report it for T = 30, 45, 60, 90 and 120.
2. For every plant, report the lag change from its own control. The detectable
   shift is the smallest plant size recovered within 15 minutes on at least
   10 of the 12 controls. Also report detection against fixed T values, because a
   product check has no control to compare with.
3. E3: report R, `1/R`, and the share of controls with R above 1. A control above
   1 is a finding to explain, not a reason to change 1.25. Report the share of
   each inflation plant that exceeds the bound, per control.
4. E4: report flags on controls (false alarms) and on the 5-day, x0.5 plants.
5. A candidate becomes a product check only if it flags none of the assessable
   controls whose clock is documented as resolved, at a threshold set from the
   physics argument above and not from plant outcomes. Otherwise it is reported
   as a measured limit and no product change follows.

Controls with unresolved clock context (the `pvdb` family 14596, 14598, 14602,
14694, 14697) are listed separately. A large lag there is evidence about the
source clock, not a false accusation, and is reported with the existing
NIGHT_OUTPUT findings for the same files.

## What counts as a limit of this study

Simulated shifts and scalings of real public files, on 12 systems from a handful
of sites and years, do not estimate field detection rates or false-alarm rates in
general. Clear-sky models do not know about snow, soiling, shade, clipping or
curtailment; the bound is one-sided and says nothing about under-reporting.
Capacity and coordinates are declared by the submitter and trusted here, as in
the product.

## Erratum and clarifications, committed before the full run

No full-run result existed when these were written; only the six-file smoke test
of the finished code, which also exposed the first item.

1. **E2 expectation was wrong.** The plan said a whole-file shift would be missed
   by `shifts_ruptures` because it contains no change. After reading the function,
   it returns for each segment the rounded mode of event time minus reference
   time, so with solar transit as the reference a constant shift is reportable.
   E2 is therefore scored like E1 on whole-file shifts, and additionally on step
   shifts. Defaults are unchanged (`period_min=15`, `shift_min=15`).
   PVAnalytics 0.2.2 fails to import `RollingGroupby` under pandas 3, so E2 runs
   in a second environment with pandas below 3; E1, E3 and E4 are run in both and
   must agree.
2. **E3 row set.** The bound is evaluated only on intervals whose modelled solar
   elevation exceeds 5 degrees, the same value E1 and E4 use. Readings above 2%
   of capacity outside those intervals are counted separately as off-clock output.
3. **E1 search limit.** A lag at the +-240 minute edge of the search grid means
   "outside the search range", not a measurement. Such results are reported as
   `>= 240` and never used to compute a recovery error.
