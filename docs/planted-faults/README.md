# Planted faults on real PVDAQ observations

The unchanged single-site screen **caught the copied day and both positive stuck
meters, and missed both late-clock shifts and the five-day 50% output drop**, on
each of two bases: PVDAQ-2107 and PVDAQ-4901. That is six caught and six missed
plants, with no check or threshold changed. These are deliberately altered copies
of real observations, not confirmed field faults or an estimate of sensitivity.

PVDAQ-2107's unmodified October 2023 control has **no data-check findings**: four
within-site checks run and pass. Overall HOLD reflects unavailable PEER_YIELD
(0 of 10 neighbours) and COPIED_SERIES (single site). WEATHER_YIELD is not configured.
All controls and plants were screened individually through the installed TRY_IT CLI.

## Results and raw check evidence

In the table, `F` = DAYLIGHT_FLATLINE's longest run, `R` = REPEATED_DAYS' matching
pair count, and `N` = NIGHT_OUTPUT in kWh per declared kW over the whole file.
Flatline HOLD starts at `F >= 6`; repeated-day HOLD at `R > 0`; night HOLD at
`N > threshold`. These are exact report metrics, not inferred detections. A catch
requires a **new data finding relative to that system's control**. The shared
evidence HOLDs and 4901's unchanged completeness finding never count as catches.

| Base / plant | Size and location (local time) | Result / check | Raw report evidence |
| --- | --- | --- | --- |
| 2107 control | October 2023; 2,976 × 15 min; unchanged bytes | No data finding | `findings=[]`; completeness `1`; `F=3`; `R=0`; `N=0.001433370660694289 <= 0.20394736842105265` |
| 2107 copied day | Oct 1 profile → Oct 2; 96 intervals replaced, 46 numeric changes | **Caught: REPEATED_DAYS** | `R=1`, threshold `0`; finding names days **1 and 2** |
| 2107 stuck 2 h | Oct 1, 08:00–10:00; 8 readings held at first observed value | **Caught: DAYLIGHT_FLATLINE** | `F=8`, threshold `6`; finding: “8 consecutive productive daytime readings have exactly equal parsed interval energy.” |
| 2107 stuck 6 h | Oct 1, 08:00–14:00; 24 readings held at same seed | **Caught: DAYLIGHT_FLATLINE** | `F=24`, threshold `6`; finding: “24 consecutive productive daytime readings have exactly equal parsed interval energy.” |
| 2107 clock +30 min | All 2,976 timestamps shifted; energy unchanged; edge rows retained | **Missed** | `findings=[]`; `N=0.001612541993281075 <= 0.20394736842105265`; completeness `1`, `F=3`, `R=0` |
| 2107 clock +60 min | All 2,976 timestamps shifted; energy unchanged; edge rows retained | **Missed** | `findings=[]`; `N=0.11484882418812987 <= 0.20394736842105265`; completeness `1`, `F=3`, `R=0` |
| 2107 output −50%, 5 days | Oct 1–5; 480 intervals; 237 positive values halved, zeros remain zero; 11,688.400 kWh removed | **Missed** | `findings=[]`; total `118036.960 → 106348.560` kWh; completeness `1`, `F=3`, `R=0`, `N=0.001433370660694289` |
| 4901 control | September 2017; 43,149 × 1 min; unchanged bytes | Existing DATA_COMPLETENESS finding only | Completeness `0.9988194444444445`; “51 internal interval readings are missing”; `F=4`, `R=0`, `N=0` |
| 4901 copied day | Sep 4 profile → Sep 9 (first two complete productive days); 1,440 intervals replaced, 768 numeric changes | **Caught: REPEATED_DAYS** | `R=1`, threshold `0`; finding names complete-day indexes **1 and 2** (Sep 4 and Sep 9); original completeness finding persists |
| 4901 stuck 2 h | Sep 4, 06:37–08:37; 120 readings held at first observed value | **Caught: DAYLIGHT_FLATLINE** | `F=120`, threshold `6`; finding: “120 consecutive productive daytime readings have exactly equal parsed interval energy.”; original completeness finding persists |
| 4901 stuck 6 h | Sep 4, 06:37–12:37; 360 readings held at same seed | **Caught: DAYLIGHT_FLATLINE** | `F=360`, threshold `6`; finding: “360 consecutive productive daytime readings have exactly equal parsed interval energy.”; original completeness finding persists |
| 4901 clock +30 min | All 43,149 timestamps shifted; energy and 51 gaps retained | **Missed** | Only original DATA_COMPLETENESS finding; `N=0.00014343642611683842 <= 0.19713541666666667`; `F=4`, `R=0` |
| 4901 clock +60 min | All 43,149 timestamps shifted; energy and 51 gaps retained | **Missed** | Only original DATA_COMPLETENESS finding; `N=0.08129628865979377 <= 0.19713541666666667`; `F=4`, `R=0` |
| 4901 output −50%, 5 days | Sep 1–5; 7,189 observed intervals (11 absent); 3,587 positive values halved; 2,060.558 kWh removed | **Missed** | Only original DATA_COMPLETENESS finding; total `26938.183 → 24877.624` kWh; `F=4`, `R=0`, `N=0` |

[evidence.json](evidence.json) preserves the selected runs' **verbatim JSON
`results` arrays**, including full `findings`, `checks`, `not_checked`, `not_run`,
overall status and the separate summaries. Find a run by `runs[].key`, for example
`2107-clock-60m`. Every row above has a matching `SYSTEM-control` or
`SYSTEM-FAULT` run. `plants[]` records affected rows, exact placement, sizes, totals
and changed-row hashes. `runs[]` records exact arguments, exit codes, input/report/
log hashes and local paths to the unchanged full reports and CLI logs. No interval
meter values or raw meter files are in the committed evidence.

Both clock shifts increase measured output in intervals classified as night,
without exceeding the existing aggregate allowance. For 2107, +60 min gives
102.560 kWh against a 182.125 kWh night allowance; for 4901 it gives 19.714 kWh
against 47.805 kWh. The +30 min cases give 1.440 and 0.034783 kWh respectively.
These misses occurred with the CLI's actual `dstAmbiguous=false` / `[0]` mask.
The plan's expectation mentioned a possible one-hour daylight-saving allowance;
that option is **not enabled by this CLI** and does not explain these results.
The existing darkness mask requires elevation below −6° at interval start,
midpoint and end. There is no configured low-output or change-point check; the
five-day drops create no repeated profiles, frozen positive runs or extra night
output. The results are retained without tuning or increasing plant sizes.

## Why only one additional base

All 12 original prepared single-site files were rerun. No additional control had
zero data findings. Under the prospective completeness-only fallback, **4901**
qualifies: 99.882% present, no unusable cells, and the other three within-site
checks run and pass. Its 51 gaps stay absent in every copy. It is an imperfect
secondary base, not a clean control or an overall PASS.

| System | Period | Usable share from DATA_COMPLETENESS | Actual data finding IDs | Base decision |
| --- | --- | --- | --- | --- |
| 2107 | 2023-10 | 100.000% | None | Primary |
| 4901 | 2017-09 | 99.882% | DATA_COMPLETENESS | Secondary; isolated small gaps |
| 4902 | 2017-09 | 99.938% | DATA_READINGS, DATA_COMPLETENESS | Reject: unusable cells |
| 4903 | 2017-09 | 48.634% | DATA_READINGS, DATA_COMPLETENESS | Reject: unusable cells, insufficient night/repeated-day evidence |
| 9068 | 2023-10 | 45.777% | DATA_READINGS, DATA_COMPLETENESS, NIGHT_OUTPUT | Reject: unusable cells and existing night finding |
| 14200 | 2022-10 | 43.627% | DATA_READINGS, DATA_COMPLETENESS | Reject: unusable cells, insufficient night/repeated-day evidence |
| 14201 | 2022-10 | 44.836% | DATA_READINGS, DATA_COMPLETENESS | Reject: unusable cells, insufficient night/repeated-day evidence |
| 14596 | 2017-05 | 98.174% | DATA_COMPLETENESS, NIGHT_OUTPUT | Reject: existing night finding |
| 14598 | 2017-05 | 53.293% | DATA_READINGS, DATA_COMPLETENESS, NIGHT_OUTPUT | Reject: unusable cells and existing night finding |
| 14602 | 2017-05 | 98.006% | DATA_COMPLETENESS, NIGHT_OUTPUT | Reject: existing night finding |
| 14694 | 2017-05 | 96.046% | DATA_READINGS, DATA_COMPLETENESS, NIGHT_OUTPUT | Reject: unusable cells and existing night finding |
| 14697 | 2017-05 | 96.248% | DATA_READINGS, DATA_COMPLETENESS, NIGHT_OUTPUT | Reject: unusable cells and existing night finding |

The control metrics, finding strings (long rejected-base row lists are explicitly
truncated) and unavailable checks are in `evidence.json: controls[]`. Full reports
for every rejected base stay in the ignored working directory, with hashes in
`runs[]`. Usable shares are not permission to leave gaps: the original screen
holds any internal missing interval even above 95%.

## Plan order and disclosed deviation

- `ee6cac3`: initial [plan](PLAN.md) committed before package installation, surface
  validation, control screening, source profiling or planting.
- `63abdd2`: pre-run clarification, also recorded as `evidence.json: plan_commit`.
  This commit is an ancestor of all experiment work. The
  pre-run clarification permits the small-gap secondary base, without repairing it.
- `8f27a28`: prospective supplemental placement committed before 4901's output-drop
  run. The initial batch could not place five consecutive complete days on 4901.
  Its initial **blocked, not screened** disposition is retained under
  `plants[].original_disposition`. The supplemental copy halves all observed
  readings across Sep 1–5 and keeps the 11 missing intervals there. This is the
  sole placement deviation; it is not a retry of a missed plant.

Both stuck durations start at the same deterministic seed per system. The seed is
an observed average power between 5% and 90% of declared capacity; every planted
interval midpoint is above 10° solar elevation. The six-hour window is selected
before inspecting planted outcomes. Each variant starts again from the original
CSV, with no combined plants, noise, rounding of non-target cells, gap filling,
negative removal, capacity changes or check changes. Clock shifts add minutes to
every timestamp, retaining explicit offset, all rows and energy; they do not wrap,
crop or fill the month. Shifted edge days may be partial.

## Reproduce locally

Requires Node 22+ (run used **v24.18.0**, npm **11.16.0**) and Python 3. Uses only
the supplied archive and local package sources; no new provider downloads.
Run from this checkout root. These commands write only ignored working files:

```sh
mkdir -p downloads/planted-faults/installed
export npm_config_cache="$PWD/downloads/planted-faults/npm-cache"
npm run policy-lab:surface
npm pack ./packages/policy-lab --pack-destination downloads/planted-faults
(
  cd downloads/planted-faults/installed
  npm init -y
  npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.1.tgz
)
node docs/planted-faults/run.mjs ../pl-real-pass-check/downloads/real-pass-check
node docs/planted-faults/supplement-4901.mjs
python3 docs/planted-faults/audit.py
```

The runner copies the prepared CSVs and row lineages, verifies their archived
SHA-256 values, checks installed engine bytes against current source, and runs the
bundled example (**10 PASS, 2 HOLD**) before the real-data controls. Actual commands
are `npx --no-install policy-lab screen INPUT.csv --out REPORT.json`, from an
independent installed trial project as in [TRY_IT](../TRY_IT.md). All 24 real-data
runs returned exit **2**, wrote reports, and had overall HOLD; there were no screen
input errors.

An optional first runner argument locates the read-only archive. The runner never
writes there. It copies raw acquisition objects for the selected bases into this
worktree's ignored directory and verifies source hashes. The metadata/mapping
locators come from the existing `docs/real-pass-check/PRE_SCREEN.json` and acquisition
manifest, but all classifications above come from newly executed reports. Source
URLs, channels, time interpretation, declared context and lineage hashes are
recorded in the evidence. 2107 uses the published revenue-grade AC channel at
15-minute cadence and UTC−7; 4901 uses `ac_power_inv_14537` at one-minute cadence
and the archived fixed UTC−5 interpretation. Both are left-labelled interval
average kW. No channel units, capacity or source clocks were recalibrated here.

## Verification and limits

[audit.py](audit.py) independently reads the copied raw source CSVs using physical
row lineage. It verified **every selected source power string and local timestamp**
(2,976 + 43,149 = 46,125), all 12 plant transformations, unchanged non-target
fields, gaps, report hashes and extracts, totals, and caught/missed classifications.
[audit.json](audit.json) records the results. The audit distinguishes target rows,
changed CSV strings and numerically changed power: halving a zero can change its
text representation while its measured numeric value stays zero.

The requested acceptance command and project preflight are recorded in
[validation.json](validation.json). No `packages/` file, check or threshold is
changed relative to `origin/auto/pl-verdict-split-20261113`. The canonical surface
is unchanged.

These selected months, exact copies and exact frozen positive readings do not
establish population recall, precision, false-positive rate, healthy meters,
calibrated thresholds, physical clock truth or actual equipment failure. Early
clock shifts, smaller/noisy/repeated faults, zero outages, clipping, alternate
seasons, complete additional bases, weather and peer comparisons remain untested.
The 4901 gap finding also prevents a clean-control claim for that system. Any
decision about future calibration or added checks belongs in separate work; no
owner decision is needed to record the catches and misses here.
