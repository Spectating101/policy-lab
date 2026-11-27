# Real-data PASS check

Follow-up: [separate outcome reporting and the flatline precision fix](VERDICT_SPLIT_CHECK.md)
rerun this frozen cohort without changing verdict policy. The original trial below is retained.

**No PASS was demonstrated: 0/12 qualifying real systems passed in fleets,
and 0/12 passed individually. Among the two systems with 100% of expected
measurements, 0/2 passed.** In particular, **0/1 complete, nonnegative,
healthy-looking export passed**: PVDAQ-2107 has all 2,976 quarter-hour readings,
passes every configured data check, and HOLDs solely because it has **zero
eligible local peers**. Completeness is therefore not the only obstacle to
v0.1 passing real data. Physical health is not independently certified here.

**Does it catch real faults? It finds real source gaps and unusable readings,
but detection of independently confirmed physical faults remains unproven.**
There is also a demonstrated flatline false alarm. With **zero fleet PASS
sites**, the five-PASS audit and three PASS-based planted tests have no eligible
base: **0 audits and 0 injections performed**, not three successful detections.
No checks, thresholds, importer behavior, guide, or package code were changed.

Trial date: 2026-11-15 UTC. This is a negative operability/diagnostic result for
the selected public exports, not an estimate of accuracy over healthy PV plants.

## Selection was committed before screening

The [prospective selection rule](real-pass-check/SELECTION.md) was committed as
`2244dcb`, the [acquisition clarifications](real-pass-check/ELIGIBILITY_NOTES.md)
as `fbcacbd`, and the final [frozen cohort](real-pass-check/PRE_SCREEN.json) as
`1a76875`, all **before the first real-data CLI screen**. Executable baseline:
`592ff5340c83d265eb709dd958d267db94a24d9e`.

Eligibility required a full contiguous calendar month, native sub-hourly
average AC power or interval AC energy, at least 98% measured intervals,
declared lat/lon, nameplate capacity and timezone, and documented channel and
interval alignment. Selection used metadata and availability, never screen
outcomes. Fixed-offset common months were ranked by metadata coverage, then
newest date; at most twelve months per family. If none supplied ten qualifying
systems, retain the month with most qualifying systems, breaking ties by date.
The twelve IDs below are distinct; different months of one ID were not counted
as additional systems. No site/month was replaced after screening.

Availability means finite observed measurements, including ordinary signed
negative AC power. It excludes missing/placeholder cells. It is **different
from the importer's nonnegative usable share**. The pre-screen clarification
also excludes unresolved negative magnitudes above declared nameplate from
availability: e.g. a -999 kW code at a 242.5 kW system is not a measurement of
generation. Those cells remain untouched in the mapped diagnostic CSVs.

The [manifest](real-pass-check/manifest.json) pins **1,210 saved responses,
3,066,029,655 bytes: 1,209 HTTP 200 and one HTTP 401**, with every retrieved URL,
final URL, retrieval time, status, byte length, local response path and SHA-256.
This includes documentation, listings, metadata, rejected-month files and the
unauthorized response. Incomplete timed-out transfers were discarded and
retried; only complete saved responses are claimed as hash-verifiable.
All 1,210 retained responses verify. Raw files, mapped CSVs, row lineage,
installed tarball, full original reports and logs remain in ignored
`downloads/real-pass-check/`. **No raw meter series is committed.**

Sources are the [OEDI PVDAQ submission](https://data.openei.org/submissions/4568)
and its [publisher dictionary](https://github.com/openEDI/documentation/blob/main/pvdaq.md).
The submission carries a Creative Commons Attribution 4.0 notice; no differing
licence was found in the inspected OEDI source metadata. Attribution: Chris
Deline, Kirsten Perry, Michael Deceglie, Matthew Muller, William Sekulic and Dirk
Jordan, NREL, *Photovoltaic Data Acquisition (PVDAQ) Public Datasets*,
[DOI 10.25984/1846021](https://doi.org/10.25984/1846021).

## Exactly what was searched

| Family/layout | Inspection and selection |
| --- | --- |
| Current OEDI catalog | `systems_20250729.csv`: 1,862 catalog rows, including repeated mount records; not 1,862 independent installations. CSV and parquet roots, system/channel metadata and all six Solar Data Bounty prefixes were inventoried. Exact listing URLs are in the manifest. |
| NREL/NIST research arrays | All 17 NREL/NIST-named IDs in the catalog: 4, 10, 36, 50, 51, 1208, 1283, 1284, 1289, 1332, 1430–1433, 4901–4903. Fourteen NREL-named IDs have blank inverter interval alignment in the inspected metadata and were excluded without guessing it. NIST metric dictionaries confirm sole-inverter average AC kW and `L` alignment. Daily CSV and older parquet time pairs were checked. |
| NIST months | Inspected February 2018, January 2018, December 2017, October 2017, September 2017, in that prospective ranking. February's finite placeholder values initially inflated apparent availability; the pre-screen clarification corrected eligibility. September 2017 is the first month where all three NIST IDs qualify, the maximum possible for this family. Retained all three. See [inspected months](real-pass-check/nist-inspected.json). |
| Solar Data Bounty | Inspected metadata/layouts for 2105, 2107, 7333, 9068, 9069, including the newer five-minute 7333 layout and 2024–2025 9068 meter layout. 2105 lacks resolved meter alignment; 7333 and 9069's inspected AC metrics are `sample`, not interval averages. Did not treat them as energy or sum components into a total. The two usable whole-system average-AC meter channels, 2107/9068, both have 100% October 2023 coverage, their latest common full fixed-offset month under the inspected metadata. Retained both. |
| SAS CSV layout | 14200 and 14201 expose explicit `utc_measured_on` and right-aligned average-AC revenue-meter channels. Both qualify in October 2022, their latest common full fixed-offset month. Retained both. |
| Older PVDB native files | Inspected **all 240 metadata IDs**, including years outside the earlier May 2019 trial. **119** have a unique average AC channel; **108** overlap the ranked months. Retrieved **299 distinct corrected native annual AC files**, evaluating **1,177 candidate system-months**. Multiple-inverter channels without an established total were excluded. The [candidate ledger](real-pass-check/pvdb-candidates.json) records every ID and exclusion. |
| Other public-source probes | The [Open Climate Fix UK PV README endpoint](https://huggingface.co/datasets/openclimatefix/uk_pv/raw/main/README.md) returned HTTP 401; no credentials were sought. The [Bright/Killinger/Engerer Australian dataset record](https://zenodo.org/records/2635887) and its licence/metadata response were retrieved. Its bespoke research-only terms prohibit redistribution; inspected documentation did not resolve interval alignment of its modified averages. Its observation archive was not acquired or screened. Neither probe contributes to the denominator. |

The twelve PVDB month results, in selection order, were:

| Month | Metadata-covered single-channel IDs | IDs meeting 98% |
| --- | ---: | ---: |
| 2017-04 | 101 | 5 |
| 2017-08 | 100 | 3 |
| 2017-07 | 100 | 0 |
| 2017-09 | 99 | 0 |
| 2017-05 | 99 | 5 |
| 2017-10 | 98 | 1 |
| 2017-06 | 98 | 0 |
| 2017-12 | 97 | 4 |
| 2017-02 | 97 | 0 |
| 2018-02 | 96 | 4 |
| 2018-01 | 96 | 0 |
| 2016-12 | 96 | 5 |

May 2017 wins the five-system tie by date. This is a bounded, reproducible
search, not a claim that no other qualifying month, channel or public source
exists. There are **twelve qualifying systems in total**, although no one
matching-period family supplies ten; fleets were kept separate as preregistered.

## Preparation and execution followed TRY_IT.md

Used the unchanged [guide](TRY_IT.md): pack the local package, create an
independent npm project, `npm init -y`, offline install with scripts disabled,
then `npx --no-install policy-lab screen ... --out ...`. Node v24.18.0, npm
11.16.0, Python 3 and pyarrow for parquet metadata/time verification.
The example returned its documented **10 PASS / 2 HOLD**, exit 2. Software,
guide and tarball hashes are in [runtime.json](real-pass-check/runtime.json).

For every selected source, one documented whole-system meter or sole inverter
was mapped to long `kw` with its actual `interval_minutes`; engineering kW
values were retained without applying sensor scaling again. The unchanged
importer converts kW × minutes/60. No cumulative register was differenced,
daily total disaggregated, timestamp rounded, negative clamped, gap filled,
or output rescaled to pass a check. Every mapped row has an ignored source
URL/physical-line mapping whose hash is frozen in PRE_SCREEN.json.

- NIST: sole-inverter average kW, one-minute `L` timestamps. Publisher parquet
  UTC/local pairs establish **UTC−5 instrument standard time**, including
  September; geographic daylight-saving time was not substituted for it.
- Bounty: total revenue-meter average kW, 15 minutes for 2107 and five for 9068,
  publisher `L` alignment. October 2023 resolves to UTC−7 for 2107's `PST8PDT`;
  9068's numeric standard-time code is UTC−7.
- SAS: total revenue-meter average kW, five-minute `R` timestamps. Explicit UTC
  source times were converted to October US/Eastern, UTC−4, then five minutes
  subtracted for interval starts. No timezone was inferred from the machine.
- PVDB: sole-inverter average kW, corrected native five-minute files, publisher
  `L` and `America/Los_Angeles`, UTC−7 in May. The clock inconsistency below was
  **not repaired** to obtain different screen results.

Four fleet and twelve individual commands all exited **2**, wrote JSON, and
returned **24 HOLD decisions over twelve distinct systems**; no input ERROR.
The [run ledger](real-pass-check/runs.json) retains commands, original report
hashes and all result/check summaries. Individual runs have the same other
check results as fleet runs and additionally lack copied-series comparison.

## Every HOLD, including its source evidence

All twelve have unavailable peer evidence: NIST has two peers per site,
Bounty zero, SAS one, PVDB four; ten are required. Every isolated run has zero
peers and no other series to compare. These are evidence limitations, not
findings of a defective meter. Weather was not configured in any run.

In the table, **present** counts finite measurements passing acquisition
eligibility; **usable** counts nonnegative cells available to the screen.
Negative counts include unresolved negative placeholders, which are separately
identified in the review ledger. Percentages are present/expected, not usable.

| ID | Month; minutes; DC kW | Present / expected | Availability | Usable | Negative cells | Fleet / individual | Overall HOLD verdict |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 4901 | 2017-09; 1; 242.5 | 43,149 / 43,200 | 99.882% | 43,149 | 0 | HOLD / HOLD | **True problem:** 51 absent source timestamps; peer evidence also unavailable. |
| 4902 | 2017-09; 1; 270.7 | 43,173 / 43,200 | 99.938% | 43,173 | 5 | HOLD / HOLD | **True problem:** 22 absent timestamps plus five unusable negative cells; peers unavailable. |
| 4903 | 2017-09; 1; 73.7 | 42,650 / 43,200 | 98.727% | 21,010 | 21,704 | HOLD / HOLD | **True problem:** 486 absent timestamps, 64 implausible negative cells and 21,640 other signed negatives; repeated-day/night/peer evidence unavailable. **Flatline finding is a false alarm**, below. |
| 2107 | 2023-10; 15; 893 | 2,976 / 2,976 | **100%** | 2,976 | 0 | HOLD / HOLD | **Unclear, evidence-only:** no data problem found; peer gate alone blocks fleet PASS. No independent operator health label. |
| 9068 | 2023-10; 5; 4,738 | 8,928 / 8,928 | **100%** | 4,087 | 4,841 | HOLD / HOLD | **True problem for this generation-claim input:** measured signed negatives become missing; no complete nonnegative day for repetition. Night finding **unclear** for a signed revenue meter; peers unavailable. |
| 14200 | 2022-10; 5; 1,000 | 8,920 / 8,928 | 99.910% | 3,895 | 5,025 | HOLD / HOLD | **True problem:** eight source gaps and signed AC cells unusable for this nonnegative claim; repetition/night/peer evidence unavailable. Physical fault not established. |
| 14201 | 2022-10; 5; 1,340 | 8,920 / 8,928 | 99.910% | 4,003 | 4,917 | HOLD / HOLD | **True problem:** eight source gaps and signed AC cells unusable for this nonnegative claim; repetition/night/peer evidence unavailable. Physical fault not established. |
| 14596 | 2017-05; 5; 98.62 | 8,765 / 8,928 | 98.174% | 8,765 | 0 | HOLD / HOLD | **True problem:** 163 absent timestamps. Night/declared-clock inconsistency needs review; its cause is **unclear**. Peers unavailable. |
| 14598 | 2017-05; 5; 251.27 | 8,766 / 8,928 | 98.185% | 4,758 | 4,008 | HOLD / HOLD | **True problem:** 162 absent timestamps and signed negatives. Repetition unavailable; night/clock cause **unclear**; peers unavailable. |
| 14602 | 2017-05; 5; 96.98 | 8,750 / 8,928 | 98.006% | 8,750 | 0 | HOLD / HOLD | **True problem:** 178 absent timestamps. Night/clock cause **unclear**; peers unavailable. |
| 14694 | 2017-05; 5; 352.96 | 8,769 / 8,928 | 98.219% | 8,575 | 194 | HOLD / HOLD | **True problem:** 159 absent timestamps and negative cells. Repetition unavailable; night/clock cause **unclear**; peers unavailable. |
| 14697 | 2017-05; 5; 455.27 | 8,765 / 8,928 | 98.174% | 8,593 | 172 | HOLD / HOLD | **True problem:** 163 absent timestamps and negative cells. Repetition unavailable; night/clock cause **unclear**; peers unavailable. |

These are **eleven true input/evidence problems and one unclear evidence-only
HOLD**, not eleven proven equipment faults. The verdict applies to both fleet
and isolated HOLDs; the latter's additional copy-evidence gap is genuine.
No copied-series match was found in any fleet.

The [source review ledger](real-pass-check/review.json) supplies the exact
URL, SHA-256, channel, physical source lines, missing runs, negative references,
and separate raw-value calculations for **every row of this table**. It was
calculated from mapped observations plus their source-row lineage rather than
accepting a screen completeness metric as evidence of a gap. Examples:

| ID(s) | Checkable source evidence; physical lines count header as line 1 |
| --- | --- |
| 4901 | September 1 daily CSV lines **331–332** jump from 05:29 to 05:31; 51 absent minutes over the month. |
| 4902 | September 5 daily CSV lines **553–554** jump from 09:11 to 09:13; five additional bad cells remain mapped. |
| 4903 | September 1 daily CSV lines **303–304** jump from 05:01 to 05:03. Flatline evidence: September 12 daily CSV lines **485–494**, described below. |
| 2107 | Every one of the 31 local days has all 96 timestamps; no blank, nonfinite or negative AC cells. Total 118,036.960 kWh; maximum 684.16 kW against 893 kW DC, 76.614%. No source timing, repeated productive day or stuck-reading defect was found. This supports “healthy-looking export”, not independent physical health. |
| 9068 | All 8,928 timestamps exist. Independently computed signed dark energy is approximately **−966.833 kWh**, while positive-only dark energy is **1,403.250 kWh**; discarding negatives changes what the night metric represents. The exact product solar algorithm reports **1,583.667 kWh** positive dark energy. The independent solar approximation differs near dawn/dusk and is not substituted into the decision. |
| 14200 / 14201 | Both annual UTC CSVs, lines **86,444–86,445**: correctly mapped starts jump from October 27 23:30 to October 28 00:10 local, seven missing five-minute intervals; one further missing interval each. Nighttime raw signed sums are negative, while omission of negatives leaves no examined dark interval. |
| 14596 | Corrected 2017 annual CSV lines **37,662–37,663** skip May 13 15:05. |
| 14598 | Corrected 2017 annual CSV lines **37,672–37,673** skip May 13 15:20. |
| 14602 | Corrected 2017 annual CSV lines **30,891–30,892** skip May 13 15:00. |
| 14694 | Corrected 2017 annual CSV lines **37,524–37,525** skip May 13 15:15. |
| 14697 | Corrected 2017 annual CSV lines **25,687–25,688** skip May 13 15:15 and 15:20. |

The PVDB night findings are substantial, but their cause is unresolved. A
separate NOAA fractional-year solar sanity calculation gives the following
positive energy in wholly dark intervals. The second column diagnostically
interprets the same raw clock as UTC, seven hours earlier than the documented
local-clock mapping. **No shifted CSV was screened or accepted.**

| ID | Declared local-clock interpretation, kWh | Diagnostic UTC interpretation, kWh |
| --- | ---: | ---: |
| 14596 | 8,856.125 | 0.000 |
| 14598 | 20,945.756 | 0.000 |
| 14602 | 7,854.873 | 0.590 |
| 14694 | 32,605.074 | 0.000 |
| 14697 | 38,693.875 | 0.000 |

That strongly suggests a source time-label/metadata conflict. It does not prove
fabrication, defective panels, or permission to override the publisher's time
documentation. 14694 also reaches **472.605 kW / 352.96 kW = 1.339×** declared
DC capacity; capacity/channel/scaling context needs review. This is an
additional unresolved observation on an already-held site, not a PASS-site miss.

## Which checks block healthy or nearly complete data; proposed fixes only

**Peer evidence is a categorical gate, not a data defect.** 2107's completeness
is 1.0; flatline longest run is 3 versus 6; repeated-day pairs and copied-series
matches are zero; night output is **0.001433 kWh/kW versus 0.203947 allowed**.
It produces no `findings`. The sole fleet HOLD is `PEER_YIELD` with
`could_not_check: true`: zero neighbours versus ten required. Even ten perfect
co-located systems would each have only nine peers; eleven are required.
This is the intended executable policy, but it prevents a clean individual
system or a small research fleet from ever receiving overall PASS.

A proposed product fix is to report **data-check outcome and evidence
sufficiency separately**: e.g. 2107 “configured data checks passed; peer
evidence unavailable (0/10)”, keeping payment/readiness authority held. If
overall PASS must retain the current meaning, the guide must require eleven
co-located systems and the next validation must obtain that fleet. Lowering
`minPeers` without a new calibration would not establish accuracy. Neither
change is implemented here.

**Completeness effectively requires zero gaps.** 4901 holds at **99.882%** and
4902 at **99.938%**, despite the displayed minimum being 95%. Their gaps are
real, so these are not invented fault findings; the check explicitly holds on
any internal/period gap independently of the 0.95 share. The acquisition rule's
98% does not imply that this check will pass. Proposed clarification/fix:
expose “zero missing intervals required” as the actual current contract, or
separately evaluate a declared allowed-gap policy and energy uncertainty in a
future design. Do not claim that changing the displayed share alone would fix
it. No gaps were filled and no completeness policy was relaxed in this trial.

**The flatline check demonstrably loses published precision.** For 4903,
September 12 **13:10–13:19 UTC**, ten one-minute observations contain **four
distinct power values spanning 11.13–11.18 kW**. Their energies span
0.185500–0.186333 kWh, but all round to **0.186 kWh** under
`Math.round(kwh * 1000)`. At one-minute cadence that bucket is **60 W wide**,
versus the source's 10 W reporting increments. The check describes unchanged
energy even though the meter changed. This is a **false alarm for a frozen or
unchanged meter**, not evidence that the installation as a whole is healthy.
Its gap/negative/peer HOLDs remain independently justified.

Proposed fix: compare average power at declared source resolution, and express
minimum flatline duration in elapsed time instead of a fixed six readings
(six minutes here, thirty minutes at five-minute cadence, ninety minutes at
quarter-hour cadence). At 0.01 kW source resolution, this ten-reading window
contains multiple values rather than one frozen run; a genuinely six-hour
constant meter should remain detectable. Tolerance and duration need independent
calibration before implementation. **No flatline code or threshold was changed.**

**Signed AC is not missing telemetry.** 9068 is 100% measured but only
**45.777%** usable after 4,841 negative cells are removed. SAS becomes
43.627%/44.836% usable, and NIST-4903 48.634%. A signed revenue/inverter
measurement can include consumption or offsets; it does not establish zero
generation. The importer follows its documented conservative contract. A
proposed future fix must distinguish timestamp/measurement availability from
claimable nonnegative generation, explicitly declare gross versus net AC,
and calibrate meter-zero behavior using independent evidence. Clamping to zero
would invent generation evidence; increasing the 50 W reporting category
would still leave those cells missing. No such workaround was used.

For the PVDB clock issue, the prospective fix is **publisher-confirmed timestamp
semantics**, followed by a separately selected rerun. Increasing night tolerance
to absorb thousands of kWh is not justified by these observations.

## PASS audit and planted faults

The exact prospective ID order was frozen in PRE_SCREEN.json:
4901, 4902, 4903, 2107, 9068, 14200, 14201, 14596, 14598, 14602, 14694, 14697.
The first five fleet PASS sites in this order would have been audited; the
first three would have supplied distinct planted bases. **The PASS ID list is
empty.** The [audit/injection ledger](real-pass-check/audit-and-plants.json)
records the resulting shortfall, and an explicit NOT_RUN record is retained
under ignored `downloads/real-pass-check/planted/`.

| Required work | Performed | Result / exact reason |
| --- | ---: | --- |
| First five PASS-site raw-data audits | 0 / 5 | No fleet PASS exists among the twelve fixed IDs. No PASS-site false-negative denominator exists. |
| Labelled copied day in PASS copy | 0 / 1 | No eligible PASS base. Not classified caught or missed. |
| Labelled six-hour stuck meter in a second PASS copy | 0 / 1 | No second distinct PASS base. Not classified caught or missed. |
| Labelled one-hour clock shift in a third PASS copy | 0 / 1 | No third distinct PASS base. Not classified caught or missed. |

Substituting held systems, suppressing peer evidence, repairing source clocks,
or bypassing checks would manufacture a passing base and violate this job's
rule. The bundled synthetic example's two planted detections are installation
checks; they are not these three real-system tests. Physical-fault sensitivity,
PASS-site miss rate and planted-fault catch rate remain unmeasured.

## Reproduction and validation

Acquisition/preparation: [real_pass_check.py](../scripts/real_pass_check.py).
Source review: [real_pass_review.py](../scripts/real_pass_review.py), with
[flatline bucket tracing](../scripts/real_pass_flatline.mjs). Python's separate
solar approximation is a diagnostic, not an alternate product decision.

From a fresh ignored trial directory, restore each manifest response with the
script's `get URL` action and verify its hash; a changed remote response is
rejected. `discover` restores the catalog/layout inputs, `pvdb-inventory`,
`nist`, `bounty`, and `sas` reproduce eligibility/preparation; `freeze` rebuilds
the fixed fleet files. Check prepared and lineage hashes against the committed
PRE_SCREEN.json before screening. Then use the guide's pack and independent
offline install steps. `python3 scripts/real_pass_check.py screen` invokes
only the installed `npx --no-install policy-lab` and refuses to overwrite
existing reports. Run `node scripts/real_pass_flatline.mjs` then
`python3 scripts/real_pass_review.py` for the source review. `verify` hashes
all saved responses. No raw data need be committed to reproduce the work.

Validation: current-surface integrity and preflight pass; core **229/229** and
package **58/58** pass. The exact scheduler command below also passes, exit 0:

```sh
test -s docs/REAL_PASS_CHECK.md && node --test packages/constraint-core/test/*.test.mjs >/dev/null && npm --prefix packages/policy-lab test >/dev/null
```

The product source, package and TRY_IT.md diff against the executable baseline
is empty. Night allowance remains `0.2/30.4` kWh/kW/day, peer ratio `1.397`,
minimum peers `10`, flatline length `6`, completeness minimum `0.95`, and
weather unconfigured. The canonical project surface has not changed.

Limits: public metadata and source observations do not independently establish
operator health, meter calibration, a physical root cause, fraud, certification
or fitness for payment. This availability-selected sample has only two fully
measured months and only one fully measured nonnegative export; it has no
eligible ten-peer groups. Australian benchmark thresholds were not validated
for these US arrays. Negative measured AC is not reconstructed gross output.
R4 monetary performance remains UNTESTED. The owner must decide whether PASS
means data checks passed or all evidence gates satisfied before v0.1 can offer
a useful PASS result to a small-fleet/individual analyst.
