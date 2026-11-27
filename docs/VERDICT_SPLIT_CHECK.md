# Verdict reporting and flatline precision follow-up

All twelve frozen systems still HOLD in fleets and individually: **0/12 PASS**, all sixteen CLI commands exit 2. No overall verdict, input energy, completeness decision, peer decision, unavailable evidence or configured threshold changed. The 4903 false flatline finding is removed. No physical health claim is established.

Base: `40f9435ad1ad2f2ea3f41c6f17b4c4eed3a9fcf0` (the PR #172 report commit). The base CLI reproduces every result in the original `docs/real-pass-check/runs.json` exactly. The follow-up runs the same four fleet and twelve individual inputs, read-only from the original worktree. All **28 frozen CSV/lineage SHA-256 values** match `PRE_SCREEN.json`. Full inputs and CLI outputs remain ignored; [machine-readable per-site changes](real-pass-check/verdict-split.json) contain no raw series.

## What the output now says

For every site the JSON adds `data_checks`, `peer_comparison` and `evidence`. CLI text, the offline CSV report page and the maintainer fleet Markdown/CSV reports show the two outcomes separately, including PASS sites. Counts exclude peer yield from data checks and exclude unconfigured weather. A required data check without evidence prevents the data summary from claiming all checks passed. Findings can coexist with unavailable evidence.

PVDAQ-2107 fleet output (118,036.960 kWh):

```text
Before: HOLD | Data problem found: none by checks that ran
        Evidence unavailable: PEER_YIELD: Only 0 neighbouring sites to compare with (at least 10 needed).
After:  HOLD | Data checks: passed (5 of 5 run)
        Peer comparison: not possible (0 of 10 neighbours)
        Data problem found: none by checks that ran
```

When screened alone it remains HOLD and now says `Data checks: no problems found (4 of 5 run; 1 unavailable)`, with peer comparison not possible (0 of 10). Copied-series comparison also lacks evidence. This is a positive statement about the checks that ran, not a claim that all checks passed.

NIST-4903 fleet output (selected fields; unusable-reading row lists are unchanged and omitted here):

```text
Before: HOLD | DAYLIGHT_FLATLINE: HOLD, metric 10, threshold 6
        10 consecutive productive daytime readings have unchanged energy at 0.001 kWh precision.
After:  HOLD | Data checks: findings need review (3 of 5 run; 2 unavailable)
        Peer comparison: not possible (2 of 10 neighbours)
        DAYLIGHT_FLATLINE: PASS, metric 3, threshold 6
        The flatline reason/finding is removed. DATA_READINGS and DATA_COMPLETENESS findings remain.
```

When screened alone, 4903 now reports findings (2 of 5 run; 3 unavailable), peer comparison not possible (0 of 10); the flatline change is identical. Repeated-day, night and copied-series evidence remain unavailable there.

## Every site, before and after

Every overall result below is **HOLD → HOLD**. Every row gains the data/peer/evidence summaries and the completeness requirement beside the unchanged 0.95 threshold. “Findings” counts include intake findings as well as failed checks; therefore they need not equal the number of failed checks. Peer comparison is **not possible** in every row; the table shows eligible neighbours / 10 required. Weather remains not configured.

| Scope | Site | Data outcome after | Checks passed / run / configured | Peers | Flatline before → after (longest run) | Findings before → after |
|---|---|---|---|---|---|---|
| nist fleet | PVDAQ-4901 | findings | 4 / 5 / 5 | 2/10 | PASS 4 → PASS 4 | 1 → 1 |
| nist fleet | PVDAQ-4902 | findings | 4 / 5 / 5 | 2/10 | PASS 4 → PASS 4 | 2 → 2 |
| nist fleet | PVDAQ-4903 | findings | 2 / 3 / 5 | 2/10 | HOLD 10 → PASS 3 | 3 → 2 |
| nist 4901 | PVDAQ-4901 | findings | 3 / 4 / 5 | 0/10 | PASS 4 → PASS 4 | 1 → 1 |
| nist 4902 | PVDAQ-4902 | findings | 3 / 4 / 5 | 0/10 | PASS 4 → PASS 4 | 2 → 2 |
| nist 4903 | PVDAQ-4903 | findings | 1 / 2 / 5 | 0/10 | HOLD 10 → PASS 3 | 3 → 2 |
| bounty fleet | PVDAQ-2107 | passed | 5 / 5 / 5 | 0/10 | PASS 3 → PASS 3 | 0 → 0 |
| bounty fleet | PVDAQ-9068 | findings | 2 / 4 / 5 | 0/10 | PASS 2 → PASS 2 | 3 → 3 |
| bounty 2107 | PVDAQ-2107 | incomplete | 4 / 4 / 5 | 0/10 | PASS 3 → PASS 3 | 0 → 0 |
| bounty 9068 | PVDAQ-9068 | findings | 1 / 3 / 5 | 0/10 | PASS 2 → PASS 2 | 3 → 3 |
| sas fleet | PVDAQ-14200 | findings | 2 / 3 / 5 | 1/10 | PASS 2 → PASS 1 | 2 → 2 |
| sas fleet | PVDAQ-14201 | findings | 2 / 3 / 5 | 1/10 | PASS 2 → PASS 1 | 2 → 2 |
| sas 14200 | PVDAQ-14200 | findings | 1 / 2 / 5 | 0/10 | PASS 2 → PASS 1 | 2 → 2 |
| sas 14201 | PVDAQ-14201 | findings | 1 / 2 / 5 | 0/10 | PASS 2 → PASS 1 | 2 → 2 |
| pvdb fleet | PVDAQ-14596 | findings | 3 / 5 / 5 | 4/10 | PASS 2 → PASS 2 | 2 → 2 |
| pvdb fleet | PVDAQ-14598 | findings | 2 / 4 / 5 | 4/10 | PASS 1 → PASS 1 | 3 → 3 |
| pvdb fleet | PVDAQ-14602 | findings | 3 / 5 / 5 | 4/10 | PASS 1 → PASS 1 | 2 → 2 |
| pvdb fleet | PVDAQ-14694 | findings | 2 / 4 / 5 | 4/10 | PASS 2 → PASS 2 | 3 → 3 |
| pvdb fleet | PVDAQ-14697 | findings | 2 / 4 / 5 | 4/10 | PASS 1 → PASS 1 | 3 → 3 |
| pvdb 14596 | PVDAQ-14596 | findings | 2 / 4 / 5 | 0/10 | PASS 2 → PASS 2 | 2 → 2 |
| pvdb 14598 | PVDAQ-14598 | findings | 1 / 3 / 5 | 0/10 | PASS 1 → PASS 1 | 3 → 3 |
| pvdb 14602 | PVDAQ-14602 | findings | 2 / 4 / 5 | 0/10 | PASS 1 → PASS 1 | 2 → 2 |
| pvdb 14694 | PVDAQ-14694 | findings | 1 / 3 / 5 | 0/10 | PASS 2 → PASS 2 | 3 → 3 |
| pvdb 14697 | PVDAQ-14697 | findings | 1 / 3 / 5 | 0/10 | PASS 1 → PASS 1 | 3 → 3 |

The only numerical check changes are 4903 (10 → 3, HOLD → PASS) and SAS-14200/14201 (2 → 1, PASS → PASS), in both scopes. All other flatline metrics are unchanged. The only removed finding/reason is the 4903 flatline false alarm. Completeness metadata is added to every result; existing completeness explanations are unchanged. All other legacy fields and check results are identical, as asserted by the rerun script.

## Precision, policy and tests

Flatline now compares parsed interval energy by exact numeric equality, without 1 Wh quantization. At regular cadence the kW conversion retains these source changes. The ten source values at 2017-09-12 13:10–13:19 UTC are 11.14, 11.16, 11.14, 11.16, 11.16, 11.13, 11.13, 11.16, 11.16, 11.18 kW. Their longest exactly equal run is 2; the whole month's is 3. All ten fall into one old 1 Wh bucket. The core fixture tests both kW and kWh intake.

The minimum remains six readings. A genuinely constant six-hour productive daylight run still HOLDs at one-, five- and fifteen-minute cadence: longest runs **360, 72, 24**, threshold **6** in all cases. A duration-based minimum is only a future proposal: six readings currently represent 6, 30 and 90 minutes at those cadences. Neither a new duration nor a tolerance has been calibrated or implemented.

Completeness wording now states: any missing interval inside the screening period holds the site, even above the stored 95% minimum; regular spacing and full coverage are required. No gaps are filled. `BENCHMARK_DEFAULT_THRESHOLDS`, all `minPeers = 10` defaults, the 0.95 completeness minimum and six-reading flatline minimum are unchanged. There is no separate CSV-screen thresholds file: these definitions live in `fleetScreen.js`, whose reporting/flatline code changes. Extracted threshold definitions are byte-identical; per-input threshold objects, review objects and every check threshold are asserted equal. The diff of `state/product/economic_launch_thresholds.csv` and `protocol/policies-v2/` is empty (the former is a separate historical economic surface, not the CSV-screen configuration).

New tests were copied into an archive of base commit 40f9435 and run there: **13 tests, 10 fail, 3 pass**, exit 1. Both 4903 fixtures fail on base with HOLD instead of PASS; the completeness contract and all output-summary tests fail on base. The three six-hour constant-reading cases pass on base as invariants. The updated package-closure assertion also fails on base (9 modules rather than the required 10 including the reporting helper). On the changed tree: **13/13 new tests pass**. Full core suite: **235/235**. Full package suite: **65/65**. The offline page was also exercised in Chromium with the frozen 2107 individual and fleet CSVs; both displayed the HOLD and separate summaries with no runtime page error (one unrelated favicon 404). Current-surface and preflight checks pass.

## Reproduce

The maintainer CLI tests also pass (5 pass, 1 optional real-PVAnalytics test skipped because `POLICY_LAB_QC_PYTHON` is unset). The updated external-adapter summary assertion fails on base, then passes after the fix: merged external findings are included in the data summary. The adapter double verifies reporting and source binding, not the real PVAnalytics detector.

Create an archive of base commit 40f9435 inside an ignored directory (no changes to the source worktree), then:

```sh
node scripts/verdict_split_check.mjs \
  --source-root /path/to/pl-real-pass-check \
  --base-root .dispatch/base \
  --out .dispatch/cohort
```

The script verifies the frozen inputs, reruns both source CLIs, verifies base results against the original ledger, asserts unchanged verdicts/thresholds/other checks, and writes full before/after reports and a comparison ledger under the output directory. Package tests independently pack and install the distribution offline and exercise both shipped CLIs and the browser bundle.

## Still unproven

No qualifying ten-peer group, real-system PASS, independent equipment-health label, physical-fault sensitivity, planted-fault catch rate or PASS-site miss rate has been established. Signed-negative AC, source-clock ambiguity and US transfer of Australian benchmark thresholds remain unresolved. Exact equality fixes this demonstrated precision loss; it is not a newly calibrated detector. R4 monetary performance remains UNTESTED. No owner decision is needed to apply this reporting/precision fix. A duration-based flatline threshold or a different PASS/evidence policy would require separate calibration and a separate decision.
