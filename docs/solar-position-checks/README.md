# What sun-position physics adds to the screen

**Result.** Against sun position alone, a file's clock can be checked to within
minutes **if a baseline is known**, but **one file cannot separate a 30 to 60
minute late clock from a legitimately west- or east-facing array**. A clear-sky
output bound tightens the existing 1.5 × capacity bound by 20 to 32% only when the
site's atmosphere and elevation are known; with conservative inputs it matches it.
None of the candidates met the preregistered bar for a new verdict check, so
**no package, check or threshold changed**. The residual faults are the ones a
trusted measurement channel would have to cover.

Preregistered in [PLAN.md](PLAN.md) (commit `94dcacc`, with an erratum committed
before the full run). Machine-readable results: [evidence.json](evidence.json).
Regenerate the tables with `summarize.py`. Run on 2026-11-19 with pvlib 0.16.1,
PVAnalytics 0.2.2, ruptures 1.1.10; E1, E3 and E4 give identical values under
pandas 2.3.3 and 3.1.1 (4,152 values compared, 0 differences). Source data are
the 12 frozen NREL PVDAQ controls and the 14 altered files already used by PR
#174 and the PR #176 recheck (Deline et al., [DOI 10.25984/1846021](https://doi.org/10.25984/1846021)).

The plan grouped seven controls as declared-clock (2107, 9068, 4901, 4902, 4903,
14200, 14201), because the earlier studies listed only the five `pvdb` systems
(14596, 14598, 14602, 14694, 14697) as unresolved; those five are reported apart.
9068 turned out to have a clock problem of its own, so "six clean" below means the
seven minus 9068.

## 1. Clock alignment

On the six clean declared-clock controls the estimated lag from the sun is
**−8.0, −0.1, +0.4, −0.4, +0.5 and −5.2 minutes** (2107, 4901, 4902, 4903, 14200,
14201). 9068 reads **+58.7**. Moving 9068's data back one hour (exploratory, not
preregistered) gives lag +4.2, E3 R from 1.907 to 0.725, and PVAnalytics 60 to 0.
That is consistent with a one-hour daylight-saving labelling difference; it is
not checked against the source's own metadata. The existing screen already holds
9068 on NIGHT_OUTPUT.

**Against a known baseline, recovery is essentially complete.** Planted whole-file
shifts of ±15 to ±120 minutes are recovered to within 15 minutes by E1 on every
assessable system and by PVAnalytics on 7 of 7 at every size. E1 abstains when a
shift pushes blank night cells into modelled daylight, as in 14200 (3,895 valid
readings out of 8,920 rows; median daylight coverage 0.919 at −60 and 0.870 at
−90 against a 0.90 gate). That is why its counts fall to 3 or 4 of 7 at ±90 and
±120; I checked the cause on 14200 only.

**Without a baseline, the answer depends on orientation.** An absolute rule
`|lag| > T` on the shifted file alone flags this many of the declared-clock
systems (control row first):

| Planted shift | T=30 | T=45 | T=60 | T=90 | T=120 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 (control) | 1/7 | 1/7 | 0/7 | 0/7 | 0/7 |
| +30 min | 2/6 | 0/6 | 0/6 | 0/6 | 0/6 |
| +45 min | 6/6 | 2/6 | 0/6 | 0/6 | 0/6 |
| +60 min | 6/6 | 6/6 | 2/6 | 0/6 | 0/6 |
| +90 min | 3/3 | 3/3 | 3/3 | 1/3 | 0/3 |
| +120 min | 3/3 | 3/3 | 3/3 | 3/3 | 1/3 |

The 12 controls are all south-facing or tracking, so they cannot show the problem.
A simulation of a perfect, correct-clock month of clear days
([orientation_bias.py](orientation_bias.py)) shows the lag E1 would read:

| Array | 39.0 N, 122.1 W | 39.1 N, 77.2 W |
| --- | ---: | ---: |
| south at tilt 20 and 35; single-axis tracker | 0 | 0 |
| tilt 20, south-west / south-east | +30 / −30 | +34 / −34 |
| tilt 20, west / east | +50 / −50 | +54 / −54 |
| tilt 35, south-west / south-east | +47 / −47 | +55 / −54 |
| tilt 35, west / east | +81 / −80 | +87 / −87 |

A threshold low enough to catch a 30 to 60 minute shift (T ≤ 45) would accuse a
healthy south-west or west array, and one high enough to avoid that (T ≥ 90)
never fires on shifts below 90 minutes. Real data already contains gross errors:
four `pvdb` systems read at the +240 minute search limit and the fifth (14598)
is unassessable, with about 2,480 readings each above 2% of capacity while the
sun is below 5 degrees on the declared clock. The existing screen already holds
all five on NIGHT_OUTPUT, so
this adds magnitude, not a new catch. PVAnalytics reports −45 for all five, which
disagrees with E1; its day-midpoint estimate is not reliable when the signal is
not solar-shaped.

**Step shifts (from day 16) are not solved.** PVAnalytics at its documented
defaults flags none of the five systems not already flagged, for +30 or +60, and
E1's file-level lag moves by about half the step (+15.3, +30.2). At default
settings it also reads the unmodified 2107 control as a −15 minute shift on all
31 days (raw estimate −7.4).

## 2. Over-reporting: clear-sky upper bound

The statistic is the largest reading divided by `1.25 × capacity × (DNI + DHI)`
from pvlib clear-sky at the site's own turbidity and sea level. `1/R` is the
smallest uniform over-reporting factor it could detect.

| System | existing 1.5 × capacity bound | clear-sky bound (per-site) | turbidity 2.0, sea level | turbidity 2.0, 1500 m | turbidity 2.0, 3000 m |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2107 | 1.958 | 1.527 | 1.696 | 1.811 | 1.966 |
| 4901 | 1.619 | 1.291 | 1.413 | 1.511 | 1.642 |
| 4902 | 1.587 | 1.248 | 1.365 | 1.457 | 1.581 |
| 4903 | 1.604 | 1.288 | 1.401 | 1.498 | 1.627 |
| 14200 | 2.286 | 1.574 | 1.938 | 2.066 | 2.244 |
| 14201 | 2.039 | 1.384 | 1.717 | 1.832 | 1.988 |

With per-site inputs the bound detects over-reporting from 25 to 57% instead of 59
to 129%. The planted uniform inflations show where that leaves modest cases: ×1.10
and ×1.20 exceed the bound on none of the six clean systems, ×1.35 on three (4901,
4902, 4903), ×1.50 on four (adding 14201). The existing bound catches ×1.5 on none
of them. A shipped check cannot assume per-site inputs, and with turbidity 2.0 and
3000 m the benefit disappears. 9068, whose clock is off, exceeds the bound at
R = 1.907 with 80 readings over. Two existing plants also exceed it: the +60 minute
clock shifts on both bases (R 1.43 and 1.42), but not the +30 minute ones. The
power-and-capacity ×1000 plants are missed by every estimator, as expected,
because the bound scales with the declared capacity.

## 3. Sustained low output

Runs of at least four consecutive days below 0.6 × the file's 80th percentile of
daily energy over clear-sky energy flag both existing five-day ×0.5 plants and
**1 of 12 controls** (9068: a six-day run, seven after the one-hour correction). The flag cannot distinguish weather or an outage from a fault, and 12
controls from a few sites are too few to estimate a false-alarm rate.

## Decision under the preregistered rule

| Candidate | Against the bar | Outcome |
| --- | --- | --- |
| E1 absolute alignment | Needs T ≥ 90 to spare legitimate arrays; adds nothing over NIGHT_OUTPUT on real files | Not adopted |
| E3 clear-sky bound | Flags 0 of 6 clean controls and tightens the bound, but only with per-site inputs; conservative inputs match the existing bound | Not adopted |
| E4 low-output run | Flags 1 of 12 controls; cannot separate weather from fault | Not adopted |

No `packages/` file, check, threshold or canonical surface changed, and
[TRY_IT](../TRY_IT.md) and the outreach draft are untouched.

## 4. Declared orientation on a real east and west pair

Preregistered separately in [PLAN_ORIENTATION.md](PLAN_ORIENTATION.md) (commit
`2354fce`) and run with [orientation_test.py](orientation_test.py); results in
[orientation-evidence.json](orientation-evidence.json). NREL PVDAQ 1257 faces
west-south-west (azimuth 244, tilt 33.3) and 1258 faces east (azimuth 96, tilt
19), both listed at 30.0017 N, 90.0926 W in New Orleans. July and August 2015 are
the only months complete for both; 5-minute `w_avg` power, `measured_on` read as
UTC−6. Lags in minutes:

| | July | August |
| --- | ---: | ---: |
| GHI reference, 1257 / 1258 | +41.8 / −55.8 | +48.7 / −47.2 |
| GHI split (prediction ≥ 30) | **97.6** | **95.9** |
| Declared-orientation reference, 1257 / 1258 | −18.9 / −15.8 | −11.7 / −5.5 |
| Disagreement (prediction ≤ 10) | **3.1** | **6.2** |
| ±30 and ±60 minute plants flagged by `\|lag − L\| > 15` | 8 of 8 | 8 of 8 |
| Unmodified controls flagged | 0 of 2 | 0 of 2 |

All three predictions held. Declaring tilt and azimuth collapses a 96 to 98 minute
orientation split to 3 to 6 minutes on real data, so the ambiguity in section 1 is
an orientation problem that declared orientation largely removes. ±15 minute
plants are flagged on some systems and not others, as expected at that threshold.

**Caveat the plan did not anticipate.** Both systems share a residual lag L of
−17.4 minutes in July and −8.6 in August, and the scoring rule measures shifts from
that L, which the unmodified files themselves supply. A product that assumed L = 0
would read −18.9 and −15.8 on the July controls, so it would either flag them at
T = 15 or need a looser threshold. At T = 30 with L = 0, the +30 plants read +11.1
and +14.2 in July and are missed. The source of L (timestamp convention, `w_avg`
alignment, or imprecise metadata: both systems share one neighbourhood coordinate,
and `wh_sum` does not match `w_avg` over the same interval) is not established.
So declared orientation works when the clock convention is also known, or when a
site has a reference period; it does not by itself make a 30 minute shift
detectable from zero.

## What this implies

- A file's declared clock is checkable against the sun, and baseline-relative
  recovery is precise, but the interpretation of a 30 to 60 minute lag needs the
  array's tilt and azimuth. Optional declared orientation and elevation are the
  inputs that would make the physics bite. Section 4 confirms this on one real
  east and west pair, with the clock-convention caveat stated there; one site and
  two months is not a field estimate.
- Comparing a site's alignment with its fleet is a candidate that this study did
  not run. It avoids needing orientation only if peers share it.
- What no data-only check recovered: uniform over-reporting below about 25%,
  capacity-consistent scaling, 30 to 60 minute shifts of unknown orientation,
  step shifts, and any consistent offset of an arbitrary reading. Those are the
  gaps a signed, independently clocked measurement would have to close.

## Limits

Simulated shifts and scalings of real public observations, on 12 systems from a
few sites and months, do not estimate detection or false-alarm rates in the field.
Clear-sky models ignore snow, soiling, shade, clipping and curtailment, and the
bound is one-sided. Capacity and coordinates are submitter-declared and trusted,
as in the product. The 9068 one-hour explanation, the orientation simulation and
the conservative-input table are exploratory and were run after seeing the
preregistered results. E1's 90% coverage gate is a fixed choice that drives its
abstentions.
