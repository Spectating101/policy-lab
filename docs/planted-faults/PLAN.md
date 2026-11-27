# Preregistered planted-fault experiment

This plan is committed before package installation, surface/test commands, control
screening, source profiling, or any planted-data run. Read-only inspection of the
current surface, TRY_IT, executable checks, and available source filenames preceded
this plan. The experiment measures the existing screen; it does not tune it.

## Inputs and controls

- Start with the unmodified prepared PVDAQ-2107 October 2023 single-site CSV in
  the supplied read-only `pl-real-pass-check/downloads/real-pass-check/` archive.
  Copy needed files into this worktree's ignored `downloads/planted-faults/`.
  Preserve metadata, mapping/row lineage, zeros, precision and bad cells.
- Screen the 12 previously prepared system files individually, using their original
  trial periods (2107, 9068, 4901, 4902, 4903, 14200, 14201, 14596, 14598, 14602,
  14694, 14697). Choose up to two additional systems in ascending numeric ID order
  whose controls have no data findings and all four within-site data checks run.
  Missing peers and single-site copied-series evidence do not disqualify a base.
  If fewer qualify, document that result rather than cleaning or repairing data.
- Keep each fault in its own fresh copy. Never combine plants or use a planted file
  as the next base. Unmodified control bytes must be identical to the archived CSV.
- Record source and prepared-input hashes, source lineage, original screening
  period, input/output hashes, exact CLI arguments, exit codes, findings, metrics,
  thresholds and unavailable evidence. No raw meter data is committed.

## Plants and advance expectations

Placement is deterministic, selected from source values before inspecting plant
screen results. Full days use the declared fixed local UTC offset. A productive day
has positive energy totalling at least 0.1 kWh per declared kW.

| Independent copy | Size / placement rule | Expected screen behaviour |
| --- | --- | --- |
| Control | No edits | No within-site data findings on 2107, as reported by the task; verify. Overall HOLD for unavailable PEER_YIELD and COPIED_SERIES is expected. |
| Copied day | Replace all interval energy/power values on the second full productive day with the first full productive day's profile, retaining target timestamps and context | REPEATED_DAYS should flag at least the donor/target pair. DATA_COMPLETENESS should stay clean. |
| Stuck meter, 2 h | Freeze 2 hours of interval average power at the first value of the six-hour window below | DAYLIGHT_FLATLINE should flag six or more exactly equal productive readings at native cadence. No missing timestamps. |
| Stuck meter, 6 h | Earliest six-hour contiguous window in a full day with all interval midpoints at solar elevation >10 degrees, and first power >=5% and <90% of declared capacity; repeat that first power across the window | DAYLIGHT_FLATLINE should flag. This represents a frozen positive interval-power channel, not a cumulative counter or zero outage. Use the same start/seed as the 2 h plant. If no such window exists, record it as blocked rather than selecting after outcomes. |
| Clock shift, +30 min | Add 30 minutes to every timestamp for the entire period; retain energy, cadence, explicit offset and context; keep shifted edge rows | NIGHT_OUTPUT is the relevant check, but may miss because twilight, one-hour daylight-saving allowance and aggregate night threshold tolerate shifts. Completeness should remain regular for this single-site period. |
| Clock shift, +60 min | As above, with 60 minutes | Same expectation; record caught or missed without increasing the shift. These test a late clock only, not both shift directions. |
| Output drop | Multiply every observed interval power/energy by 0.5 on the first five consecutive full local days; preserve measured zeros, timestamps and all other fields | Likely missed: no configured single-site low-output/change-point check; weather is unconfigured and peers are unavailable. Incidental findings still count and must be named. |

## Execution and scoring

After this plan commit, run `npm run policy-lab:surface`, prepare the package with
`npm pack ./packages/policy-lab`, and install the resulting tarball offline with
`--ignore-scripts` into an independent ignored trial project, as in `docs/TRY_IT.md`.
Run its bundled example as an installation smoke check, then use
`npx --no-install policy-lab screen INPUT.csv --out REPORT.json` for every control
and every plant, one site per invocation, with default checks and thresholds.
Exit 2 is an expected HOLD report, not a command failure; exit 1 is a failed run.

Classify a plant **caught** when it creates at least one actual data-check finding
relative to its clean control; identify each check and its raw report evidence.
Classify **missed** when no new data-check finding appears. Unavailable evidence
and overall HOLD alone are never catches. Report any unexpected control findings
and do not silently remove, repair or replant them. Save unchanged JSON reports and
CLI logs under ignored downloads; commit compact report extracts, transformation
manifests and the results table under this directory. Distinguish simulated changes
to real public observations from confirmed physical faults or population sensitivity.

Do not change any package, check, threshold, canonical surface or historical system.
Run the requested acceptance command and project preflight. Commit the scripts and
results and write the ignored `.dispatch/REPORT.md`. No pushes or external writes.

## Pre-run clarification: additional bases with small gaps

Before the first control or plant screen, inspection of the archived mapping shows
that a high observed share can still HOLD for small internal gaps. To implement the
request's “cleanly enough” condition, if fewer than two additional controls meet the
strict clean rule, fill the remaining places in ascending numeric ID order with
controls whose **only** data finding is DATA_COMPLETENESS, whose present share is
at least 0.95, and whose DAYLIGHT_FLATLINE, REPEATED_DAYS and NIGHT_OUTPUT all ran
and passed. Do not accept unusable-cell findings. Keep existing gaps and explicitly
report the baseline completeness finding. All plant windows must use full observed
days; new findings are scored against that system's own control, so an unchanged
completeness HOLD cannot count as detection. This clarification is committed before
any control/plant result is generated; it does not alter the primary 2107 control
or any check, threshold, plant size or placement rule.

## Prospective supplemental placement for 4901's output drop

The initial batch found only 4901 eligible as a secondary base. It has no five
consecutive *complete* days, so its output-drop plant was recorded as blocked and
was not screened. Before running that plant, amend only its placement: halve all
observed readings in the first five consecutive calendar days (September 1–5,
2017), leaving the existing missing intervals absent. This tests a five-day drop
in an imperfect base without inventing measurements. It is a disclosed deviation
from the full-day rule, not a retry of a missed plant. Retain the initial blocked
disposition in the evidence. The baseline completeness finding still cannot count
as a catch. Primary 2107 results, other plants, fault sizes and checks stay fixed.
