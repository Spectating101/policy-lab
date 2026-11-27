# PVDAQ subdaily trial: intake blocker and rerun

The original trial below is preserved as the **before** record. See
[After the intake fix](#after-the-intake-fix) for the hash-matched rerun:
**20 fleet HOLD, 0 PASS**, with bad cells omitted as missing, not zeroed.

Trial date: 2026-11-15 UTC. **20 real systems, native five-minute AC power,
103,732 present readings across May 2019. Fleet: input ERROR, no report.
Individual diagnostics: 14 input ERROR, 6 HOLD, 0 PASS.**

This is a blocked trial, not a completed detection validation. The data was
reachable: it would be incorrect to report that OEDI had no sub-hourly data.
However, the unchanged guide/importer cannot ingest the fixed cohort without
an additional, unresolved treatment of negative source values. All six files
that import also have large timestamp gaps. The five-PASS audit and three
PASS-based planted tests were therefore **not possible**. Their acceptance
criteria remain unmet; no miss rate or successful fault-detection claim follows.

## Prospective rule, acquisition and evidence

The [selection rule](pvdaq-subdaily-selection.txt) was committed as
`defe39b519cc2d9201f19cb09bd6eebfc1f86fd5` **before acquisition and screening**.
It fixes newest eligible common month, ascending numeric IDs, context and native
cadence requirements, first-five PASS audit order and first-three PASS injection
order. The [cohort and diagnostic scope](pvdaq-subdaily/PRE_SCREEN.md), source
inventory and preparation ledger were committed as
`d7c18d28763af570ac1bd1365fa22fec8f1c6592` before the first CLI invocation.
No ID or month was replaced because of a screen result or intake refusal.

The [manifest](pvdaq-subdaily/manifest.json) records **122 saved responses**:
116 HTTP 200 and six HTTP 404, totalling 70,009,921 bytes. Each has the exact
URL, retrieval time, HTTP status, saved-byte SHA-256 and byte length, including
error bodies. Source CSVs, metadata, indexes, documentation, listings and
rejected candidate downloads are covered. Raw/diagnostic files, installed
package, logs and original CLI reports stay in ignored
`downloads/pvdaq-subdaily/`; no raw series or planted series is committed.
Committed JSON contains provenance, aggregates, check reports and small review
excerpts, not meter-series exports.

The [OEDI entry](https://data.openei.org/submissions/4568) exposes the older
per-system layouts. Discovery found:

- Older parquet data and channel metadata are reachable. In the downloaded
  global inverter table, 162 entries have blank alignment and three have `L`.
  The latter are systems 4901–4903, whose index coverage ends in March 2018.
  Blank alignment was not guessed. A probe with `month=06` was empty; the
  actual older directory uses `month=6`. An empty prefix was not called a
  network failure.
- The inspected 2019 PVOutput file for 10000 is daily, with `daily_max`,
  `daily_mean` and `daily_sum` columns. It was not disaggregated. This was a
  layout probe, not an exhaustive inspection of every PVOutput annual file.
- IDs 14200–14201 start in June 2020 and cannot join May 2019. The six probed
  regular-layout metadata URLs for 2105, 2107, 7333, 7334, 9068 and 9069 return
  HTTP 404. These are not proof that the separately stored prize datasets are
  unavailable; that different layout was not used as a replacement cohort.
- The publisher's [July 28 change log](https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv/pvdata/change_log_csv_pvdata_20250728.pdf)
  identifies `_corrected.csv` as the native-resolution replacement for
  mistakenly daily-resampled files for IDs 14500–14764. Only corrected native
  files were used for the acquired cohort.

Within that 240-system PVDB collection, the index's ordinary last timestamps
end by June 21, 2019, too early for 28 June dates. One impossible 2079 index
timestamp was not treated as real future coverage. May 2019 was the newest
plausible month investigated. Ascending-ID acquisition reached its twentieth
candidate at 14562. The [candidate inventory](pvdaq-subdaily/candidate-inventory.json)
records all 63 IDs encountered: insufficient date coverage, multiple AC channels
without an assumed system total, and observed channel coverage. For example,
14512 advertises coverage into June but has only seven May dates in its AC
channel and was excluded before screening.

**Selection limit:** the full globally newest eligible month across every OEDI
layout was not established. Discovery reached a 20-system native cohort, then
stopped at the documented preparation failure. This is not a claim of an
exhaustive negative search, nor full satisfaction of the prospective global
selection rule. The acquisition and intake failure are reproducible without
making that stronger claim.

## Guide-only mapping and exact stopping point

The existing [TRY_IT.md](TRY_IT.md) was not edited. Its pack, independent
`npm init -y`, offline install and installed CLI steps succeeded. Paths and npm
cache/temporary directories were placed inside the ignored trial directory.
Software: Node v24.18.0, npm 11.16.0, package 0.1.0-rc.1. Source baseline and
guide, engine, importer, CLI and tarball hashes are in
[runtime.json](pvdaq-subdaily/runtime.json).

For each acquired system, the publisher declares one `AC power` channel,
`aggregation_type: avg`, engineering units `kW`, and an inverter with `L`
alignment. We mapped that channel to long `kw`, supplied
`interval_minutes=5`, and repeated declared lat/lon, system DC nameplate kW
and date-resolved numeric offset. No other channel was added. The importer
converts valid average power by **kWh = kW × 5/60**. No cumulative energy,
daily maximum, DC channel, repeated raw-sensor scaling or interpolation was used.

The dictionary describes `measured_on` as local instrument time. Accordingly,
the diagnostic mapping attaches the site's declared `America/Los_Angeles`
zone and retains its left-labelled start. All May dates resolve to UTC−7;
there is no DST transition in the selected month. No time was rounded or moved
to make the solar profile fit. The source-clock concern below remains unresolved.

Four empty AC cells were omitted as absent readings, with source line numbers
in [preparation.json](pvdaq-subdaily/preparation.json). **90 negative AC cells
in 14 systems were retained**, not omitted, clamped, re-scaled or replaced.
Their value is `-1000000.0`; the fetched dictionary and channel metadata do not
establish its meaning or authorize treating it as missing. This is the guide
gap: there is no justified provider-specific missing-code conversion to apply.
Treating that number literally as five-minute average kW would imply
−83,333.333… kWh. The diagnostic CSVs intentionally remain invalid at those
rows, so they are not presented as successfully prepared generation data.

The installed fleet command exits **1**, with no JSON report:

```text
policy-lab screen: CSV row 5086, column "kw": must be non-negative
```

This is PVDAQ-14515, source CSV line **21818**, `2019-05-31 12:50:00`,
`ac_power_inv_30198 = -1000000.0`. Every other negative-bearing individual
file likewise exits 1. This is an input refusal, **not HOLD, PASS or a detected
meter fault**. No repaired or reduced fleet was screened after this failure.
The six nonnegative individual files were retained as isolated diagnostics;
they cannot substitute for a fleet result.

## Systems and individual results

All have native five-minute spacing on an exact lattice, allowing absent
intervals. The attempted period is May 1–31, 2019, with **8,928 expected
intervals per system**. All observe 31 dates except 14544 (29). Full source
and metadata URLs, channel keys, hashes, omitted rows and first invalid-row
lineage are in preparation.json and the manifest. Context is publisher-declared,
not independently surveyed. `ERROR` means exit 1; `HOLD` means exit 2.

| ID | Latitude, longitude | DC kW | Present intervals | Negative cells | Individual result | Verdict |
| --- | --- | ---: | ---: | ---: | --- | --- |
| 14515 | 33.77289, -117.80456 | 5.30 | 5,218 | 1 | ERROR | Unsupported negative input; checks not run |
| 14517 | 33.73036, -117.87135 | 5.13 | 5,162 | 2 | ERROR | Unsupported negative input; checks not run |
| 14522 | 33.77971, -117.77954 | 10.56 | 5,110 | 0 | HOLD | True coverage problem; night finding unclear |
| 14523 | 33.76854, -117.77599 | 6.91 | 5,405 | 11 | ERROR | Unsupported negative input; checks not run |
| 14527 | 33.75447, -117.88624 | 4.88 | 5,370 | 14 | ERROR | Unsupported negative input; checks not run |
| 14530 | 33.76816, -117.77159 | 6.94 | 5,233 | 1 | ERROR | Unsupported negative input; checks not run |
| 14531 | 33.71185, -117.90075 | 5.40 | 5,383 | 13 | ERROR | Unsupported negative input; checks not run |
| 14532 | 33.73603, -117.85890 | 3.77 | 5,326 | 7 | ERROR | Unsupported negative input; checks not run |
| 14535 | 33.76810, -117.80548 | 7.21 | 5,234 | 1 | ERROR | Unsupported negative input; checks not run |
| 14536 | 33.76847, -117.82252 | 7.86 | 5,052 | 0 | HOLD | True coverage problem; night finding unclear |
| 14539 | 33.76994, -117.81311 | 8.11 | 5,104 | 0 | HOLD | True coverage problem; night/flatline unclear |
| 14540 | 33.74546, -117.82033 | 8.05 | 5,053 | 0 | HOLD | True coverage problem; night finding unclear |
| 14544 | 33.76801, -117.77933 | 3.78 | 4,834 | 7 | ERROR | Unsupported negative input; checks not run |
| 14546 | 33.77268, -117.77746 | 5.06 | 5,203 | 0 | HOLD | True coverage problem; night finding unclear |
| 14550 | 33.72463, -117.88905 | 2.86 | 5,302 | 4 | ERROR | Unsupported negative input; checks not run |
| 14552 | 33.76620, -117.79500 | 10.71 | 5,056 | 1 | ERROR | Unsupported negative input; checks not run |
| 14556 | 33.70228, -117.89388 | 3.00 | 4,987 | 0 | HOLD | True coverage problem; night finding unclear |
| 14557 | 33.77101, -117.79094 | 5.24 | 5,391 | 16 | ERROR | Unsupported negative input; checks not run |
| 14559 | 33.71711, -117.85799 | 2.95 | 5,167 | 8 | ERROR | Unsupported negative input; checks not run |
| 14562 | 33.72617, -117.85895 | 2.54 | 5,142 | 4 | ERROR | Unsupported negative input; checks not run |

## Raw review of every HOLD

The [raw review ledger](pvdaq-subdaily/raw-review.json) identifies exact source
URL/SHA, source lines and timestamp gaps for each HOLD. Counts were obtained
directly from source CSV timestamps, independently of the completeness result.
They agree with the CLI's missing-interval counts. Every file has **zero
complete local days**. A true coverage problem here means missing measurement
evidence, not proof that a meter or PV installation failed.

| ID | Absent / 8,928 | Present | Raw gap evidence (source lines, May 1) | Reported night kWh | Night verdict |
| --- | ---: | ---: | --- | ---: | --- |
| 14522 | 3,818 | 57.2% | 16416→16417: 02:35→13:05; 125 absent intervals | 533.162 | Unclear |
| 14536 | 3,876 | 56.6% | 16230→16231: 02:30→02:40; one absent interval; larger gaps also present | 610.045 | Unclear |
| 14539 | 3,824 | 57.2% | 16401→16402: 02:35→13:10; 126 absent intervals | 539.238 | Unclear |
| 14540 | 3,875 | 56.6% | 16215→16216: 02:35→13:10; 126 absent intervals | 414.868 | Unclear |
| 14546 | 3,725 | 58.3% | 16608→16609: 02:40→13:00; 123 absent intervals | 402.060 | Unclear |
| 14556 | 3,941 | 55.9% | 15928→15929: 02:35→13:25; 129 absent intervals | 261.986 | Unclear |

The six `DATA_COMPLETENESS` findings are **true problems**: 3,725–3,941
five-minute readings are absent per file. At site level, each HOLD is justified
by this measured evidence gap. None is exonerated as a clean complete file.

All six `NIGHT_OUTPUT` findings are **unclear as physical problems**. For
example, 14522 source line 16385 is labelled May 1 midnight and contains
0.5880999999999998 kW. The raw record supports the declared-clock inconsistency.
It does not establish production at physical midnight. The shared pattern of
early-morning-to-afternoon gaps is consistent with an unzoned UTC export being
misdescribed as local time; this is an **inference**, not an established source
correction. The published semantics and actual clock basis need reconciliation.
Changing the offset based on the resulting solar profile would prejudge the
clock test, so no such change was made.

14539 also holds on `DAYLIGHT_FLATLINE`: **9** five-minute intervals versus the
unchanged threshold of **6**. Source lines 17104–17112, May 5 17:45–18:25,
contain **8 distinct power values**, 6.7505–6.7619 kW. Each rounds to
0.563 kWh after conversion at the screen's 0.001-kWh precision. Verdict:
**unclear**, not established frozen hardware and not a confirmed false alarm.
The source precision shows why a rounded plateau is weaker than an exact
copied value. Potential clipping and the unresolved source clock remain.

For every isolated HOLD, `REPEATED_DAYS` is **evidence unavailable** because
there are no complete days. `PEER_YIELD` and `COPIED_SERIES` are **evidence
unavailable** because an individual run has zero other sites. These are not
labelled data faults or false alarms. `WEATHER_YIELD` was not configured.
All 20 acquired sites are in one one-degree cell, but the refused fleet never
ran peer or cross-series checks, so no fleet comparison result is claimed.

## Counts, PASS audit and planted tests

| Quantity | Count and denominator | Interpretation |
| --- | --- | --- |
| Acquired native systems | 20 / 20 target | Real five-minute AC series with declared context; preparation blocked |
| Fleet screening | 0 / 20 systems assessed | Whole input refused, exit 1; no fleet HOLD/PASS table exists |
| Individual intake errors | 14 / 20 | Errors are excluded from HOLD and detection denominators |
| Individual HOLD | 6 / 6 successfully imported; 6 / 20 attempted | All six reviewed against raw data |
| Confirmed unnecessary site HOLDs | 0 / 6 adjudicated individual HOLDs | All have real coverage gaps; this is not a false-positive rate over healthy systems |
| Data-finding adjudications | 6 true / 13 findings; 0 false; 7 unclear | Six coverage findings, six unclear night findings, one unclear flatline |
| Adjudicable finding false alarms | 0 / 6 resolved findings | Seven unclear findings excluded; no independent healthy-file denominator |
| PASS audit | 0 / 5 required; eligible PASS set empty | First-five-by-ID rule fixed beforehand; no replacements |
| Audited misses | 0 / 0 audited PASS | **Miss rate not estimable**, not 0% |
| Physical-fault sensitivity | No independently labelled real-fault denominator | Not estimable |

The preselected audit ordering is ascending numeric ID among fleet PASSs.
There are no fleet results and no individual PASSs. Therefore no five PASS
sites can honestly be named or audited. Inspecting HOLD files above does not
satisfy that acceptance criterion.

| Planned planted fault | Preselected baseline rule | Caught or missed |
| --- | --- | --- |
| Copied day | First real fleet PASS ID | **NOT RUN**: no real PASS baseline |
| Six-hour stuck meter | Second real fleet PASS ID | **NOT RUN**: no real PASS baseline |
| One-hour clock shift | Third real fleet PASS ID | **NOT RUN**: no real PASS baseline |

**0 / 3 planted tests executed.** None is counted caught or missed. No planted
data was created. Using an input-error/HOLD original or filling its missing
intervals would violate the prospective design. This criterion remains unmet.

## Needed resolution and limits

No checks, thresholds, importer, CLI, guide or canonical project surface were
changed. The next justified work requires source semantics, not a looser screen:

1. Establish the publisher's meaning of **90 `-1000000.0` AC values across
   14/20 systems**. If these are documented missing codes, a separately recorded
   preparation rule could omit them as absent, with row lineage. This trial did
   not assume that rule. Ordinary small negative standby/net-export readings
   would need a different source/channel decision.
2. Establish the corrected files' actual timestamp basis. All six imported
   systems trigger night output under the dictionary's local-time meaning.
   Do not apply an assumed seven-hour shift and call the outcome validation.
3. Obtain measured full-day coverage. The cohort has **74,828 absent intervals
   out of 178,560 expected**, before considering whether the 90 negative cells
   are valid measurements. The six imported files have zero complete days.
   Even resolving invalid codes will not supply those missing observations.
   Filling nights with invented zeros is not an acceptable fix.
4. For a future flatline review, test duration and source precision explicitly:
   **six five-minute intervals are 30 minutes**, while the observed nine-value
   rounded plateau spans 45 minutes of intervals. No duration or rounding
   threshold was altered here, and the nine-value case is not a validated
   false-positive label.

The cohort is geographically concentrated and ordered by public ID, not random.
Distinct IDs do not prove distinct physical installations. Source declarations,
public downloads, hashes and deterministic reports establish provenance and
reproduction only. There are no owner labels, meter inspections, weather
validation, calibrated US thresholds, monetary-performance evidence, R4 result
or assurance upgrade. This subdaily acquisition identifies preparation and
evidence limits; it does not establish that PASS is safe.

## After the intake fix

Rerun date: 2026-11-15 UTC. The installed rebuilt package now completes the
unchanged fleet input with **exit 2 and 20 per-site HOLD reports**. All 20
individual diagnostics also exit 2 with reports. Before: fleet exit 1/no report,
14 individual input ERROR and six HOLD. After: **zero input ERROR, 20 HOLD,
zero PASS**. No system, month, timestamp, raw cell or threshold was replaced.

The [after runs](pvdaq-subdaily/after-intake-fix-runs.json) record commands,
exits, report hashes and per-site checks. The [after raw review](pvdaq-subdaily/after-intake-fix-review.json)
independently verifies each source hash, counts usable timestamps, checks the
completeness share and reconciles reported energy with the sum of nonnegative
published kW × 5/60. The [after runtime](pvdaq-subdaily/after-intake-fix-runtime.json)
pins the rebuilt tarball, source and guide hashes. Manifest and preparation
bytes are identical to the original trial, including all 21 mapped-input hashes.
Raw data and full CLI reports stay under ignored `downloads/pvdaq-subdaily/`.

All **90 `-1000000.0` cells** are now missing intervals at their respective
sites, with counts and input row numbers in `DATA_READINGS`. The source-row
lineage remains in preparation.json and the after raw review. No sentinel was
used as energy or silently converted to zero. The original preparation already
omitted four blank AC cells with recorded source lines; those omissions remain
missing. The regression suite separately exercises blank cells directly.

| ID | Before individual | After fleet / individual | Excluded cells | Usable / 8,928 | Missing intervals | Usable share |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 14515 | ERROR | HOLD / HOLD | 1 | 5,217 | 3,711 | 58.43% |
| 14517 | ERROR | HOLD / HOLD | 2 | 5,160 | 3,768 | 57.80% |
| 14522 | HOLD | HOLD / HOLD | 0 | 5,110 | 3,818 | 57.24% |
| 14523 | ERROR | HOLD / HOLD | 11 | 5,394 | 3,534 | 60.42% |
| 14527 | ERROR | HOLD / HOLD | 14 | 5,356 | 3,572 | 59.99% |
| 14530 | ERROR | HOLD / HOLD | 1 | 5,232 | 3,696 | 58.60% |
| 14531 | ERROR | HOLD / HOLD | 13 | 5,370 | 3,558 | 60.15% |
| 14532 | ERROR | HOLD / HOLD | 7 | 5,319 | 3,609 | 59.58% |
| 14535 | ERROR | HOLD / HOLD | 1 | 5,233 | 3,695 | 58.61% |
| 14536 | HOLD | HOLD / HOLD | 0 | 5,052 | 3,876 | 56.59% |
| 14539 | HOLD | HOLD / HOLD | 0 | 5,104 | 3,824 | 57.17% |
| 14540 | HOLD | HOLD / HOLD | 0 | 5,053 | 3,875 | 56.60% |
| 14544 | ERROR | HOLD / HOLD | 7 | 4,827 | 4,101 | 54.07% |
| 14546 | HOLD | HOLD / HOLD | 0 | 5,203 | 3,725 | 58.28% |
| 14550 | ERROR | HOLD / HOLD | 4 | 5,298 | 3,630 | 59.34% |
| 14552 | ERROR | HOLD / HOLD | 1 | 5,055 | 3,873 | 56.62% |
| 14556 | HOLD | HOLD / HOLD | 0 | 4,987 | 3,941 | 55.86% |
| 14557 | ERROR | HOLD / HOLD | 16 | 5,375 | 3,553 | 60.20% |
| 14559 | ERROR | HOLD / HOLD | 8 | 5,159 | 3,769 | 57.78% |
| 14562 | ERROR | HOLD / HOLD | 4 | 5,138 | 3,790 | 57.55% |

**Every one of the 20 HOLDs has a real coverage gap.** There are now 74,918
missing/unusable intervals out of 178,560 expected (**41.96%**), versus
74,828 absent timestamps before excluding sentinels. Only 103,642 usable
measurements remain. No site has a complete local day. Fixing intake cannot
supply the missing ~42% of observations, and **no site now passes**.

The fleet has 20 `DATA_COMPLETENESS` findings, 14 `DATA_READINGS` findings,
20 `NIGHT_OUTPUT` findings and the same one `DAYLIGHT_FLATLINE` finding at
14539. Coverage and excluded-cell findings are direct data problems; the night
findings remain physically **unclear** because the actual source clock is
unresolved. The rounded flatline remains **unclear**, for the source-precision
reasons above. `REPEATED_DAYS` is unavailable at all 20 sites because no complete
days remain. `PEER_YIELD` and `COPIED_SERIES` now run for every fleet site and
PASS those checks; they no longer inherit the isolated diagnostic's lack of
neighbours. Weather remains unconfigured. This does not resolve the source
clock, establish independent installation identity or validate fault detection.
The eligible PASS set is still empty: the five-PASS audit and three PASS-based
planted tests remain **NOT RUN**, with no miss rate estimable.

The named `SMALL_NEGATIVE_POWER_TOLERANCE_KW = 0.05` is solely a reporting
boundary for possible standby. Both sides remain missing. All observed cohort
negatives are −1,000,000 kW, so there is no empirical standby calibration in
this cohort and no basis to call −0.05 kW measured zero generation. See the
updated [guide](TRY_IT.md) and the code comment. Original timestamps determine
cadence and span before omission, preventing gaps from stretching the remaining
energy or disappearing at file boundaries.

No screening threshold changes. The completeness signature diff retains 0.95:

```diff
-export function checkDataCompleteness(intervals, step, period, { minShare = 0.95 } = {}) {
+export function checkDataCompleteness(intervals, step, period, { minShare = 0.95, anchor = intervals[0]?.window_start ?? period.start } = {}) {
```

`BENCHMARK_DEFAULT_THRESHOLDS` is byte-identical to the base (night
`0.2 / 30.4`, peer `1.397`, weather `null`); minimum peers remains 10, flatline
length remains 6, and contextChecks.js is unchanged. A regression verifies
that a single missing cell still HOLDs even at 39/40 = 97.5% coverage.
All 10 new core regressions failed on the base, including the sentinel fleet,
blank, small negative and all-bad cases, and pass after the fix. The added CLI
and browser regression preserves the other 11 synthetic sites' decisions.
Existing test files are unchanged.

Reproduce using the original acquisition/preparation scripts, keeping the
before ledgers and reports. Restore manifest URLs with `get` as above, then:

```sh
python3 scripts/pvdaq_subdaily_trial.py inventory
python3 scripts/pvdaq_subdaily_trial.py prepare-diagnostic
python3 scripts/pvdaq_subdaily_trial.py verify --cohort
npm pack ./packages/policy-lab --pack-destination downloads/pvdaq-subdaily
(
  cd downloads/pvdaq-subdaily/installed
  npm init -y
  npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.1.tgz
)
python3 scripts/pvdaq_subdaily_trial.py screen-after-intake-fix
node scripts/pvdaq_subdaily_audit.mjs --after-intake-fix
python3 scripts/pvdaq_subdaily_trial.py runtime-after-intake-fix
```

`verify --cohort` checks all **40/40 source CSV and metadata responses** used
by this fixed cohort, plus **21/21 mapped inputs**, against the unchanged
ledgers. Of the original 122 responses, 114 could be restored byte-for-byte;
eight unused discovery responses changed (one S3 directory listing, the OEDI
landing page and six 404 bodies). Their new bytes were rejected, not saved over
the pinned evidence. The entire 122-response restoration is therefore not
claimed; none of those eight responses is needed to rerun this cohort.

Validation: core **229/229**, package **58/58**, frontend **157/157** (42 files), current-surface
integrity and preflight pass, along with the exact scheduler check command.
No token/SPK code was changed. This establishes intake operability and
reproduction, not physical truth, certification, monetary performance or an
assurance upgrade.

## Original reproduction and validation

Use Python 3 with `pyarrow` only for optional older-parquet discovery; the
committed acquisition/preparation/diagnostic script itself uses the standard
library. Node 22+ and npm are required for the guide's local package install.
Download any retained manifest URL with the acquisition script's `get` action
to restore its ignored response; `inventory` alone retrieves the cohort inputs,
not every optional discovery response. Verify every saved response against the
manifest before reusing it. Source responses can change after this trial.

```sh
python3 scripts/pvdaq_subdaily_trial.py inventory
python3 scripts/pvdaq_subdaily_trial.py prepare-diagnostic
mkdir -p downloads/pvdaq-subdaily/installed
npm pack ./packages/policy-lab --pack-destination downloads/pvdaq-subdaily
(
  cd downloads/pvdaq-subdaily/installed
  npm init -y
  npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.1.tgz
)
python3 scripts/pvdaq_subdaily_trial.py screen-diagnostic
node scripts/pvdaq_subdaily_audit.mjs
python3 scripts/pvdaq_subdaily_trial.py verify
```

`screen-diagnostic` records exits 0/1/2 and refuses to overwrite prior successful
reports. Run it in a fresh trial directory when reproducing. It does not silently
repair the negative-bearing files. CLI commands, errors, results and report
hashes are retained in [diagnostic-runs.json](pvdaq-subdaily/diagnostic-runs.json).

Validation: current-surface integrity and preflight passed. The exact required
command below passed with **exit 0**, as did all **122 response-hash checks**
and `git diff --check`. Test temporary directories and npm cache were directed
inside the worktree. A diff against the baseline confirms no changes to core,
package, guide or canonical-surface files. Final handoff is recorded in
`.dispatch/REPORT.md`. Passing software suites does not complete the blocked
real-data experiment.

```sh
test -s docs/PVDAQ_SUBDAILY_TRIAL.md && node --test packages/constraint-core/test/*.test.mjs >/dev/null && npm --prefix packages/policy-lab test >/dev/null
```
