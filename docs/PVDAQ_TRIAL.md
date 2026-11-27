# PVDAQ outside-analyst trial

The original PR #166 trial is recorded below. See [After fixes](#after-fixes)
for the fresh rerun, corrected findings and unchanged evidence limits.

Trial: 2026-11-14 UTC / 2026-11-15 Asia/Taipei. Software: source checkout of
`policy-lab-verification` 0.1.0-rc.1, packed and installed locally, Node 24.18.0,
npm 11.16.0, Linux, Python 3 stdlib. No check, threshold, importer or CLI code
was changed. The implementation baseline is
`d7921ca4141909741d75c1ee546658cec36b3abe` (the parent of the selection commit).

**20 real PVDAQ system IDs, 619 published daily AC energy observations in
January 2025: 20 HOLD, 0 PASS.** Each has 30 or 31 observed dates, coordinates,
capacity and timezone. These are daily rollups, not a successful subdaily
quality-validation trial. The screen accepted them but lacked sufficient night,
peer and copy evidence to clear any site. Public IDs also include probable
aliases of the same physical installations; do not interpret this as 20
independently established physical sites.

## Sources, selection and preparation

Anonymous HTTPS to OEDI worked. The browser fetch of the directory URL failed,
but S3 ListObjectsV2 returned HTTP 200 and the objects downloaded successfully.
The current [CSV directory listing](https://oedi-data-lake.s3.amazonaws.com/?list-type=2&prefix=pvdaq%2Fcsv%2F&delimiter=%2F&max-keys=1000)
exposed `systems_20250729.csv`; the misleading unversioned `systems.csv` was last
modified in 2022. The [OEDI dictionary](https://github.com/openEDI/documentation/blob/main/pvdaq.md)
explains metric units, scaling, local timestamps and interval alignment, but
its daily-partition layout does not describe every newer CSV addition.

The [selection rule](pvdaq-trial/SELECTION.md) was committed as `3386ede` before
any real-data screen. It chooses ascending numeric IDs in the latest eligible
year, at least 30 January dates, a unique annual AC file, and per-system context.
Discovery showed the 2025 PVOutput CSVs contain daily rollups. The clarification
to retain those, rather than replace them with older higher-resolution data,
was also recorded before screening. This tests the original guide's allowance
for interval energy at regular spacing dividing a day. No outcome-based
replacement, synthetic substitution, interpolation or disaggregation occurred.

The [download manifest](pvdaq-trial/manifest.json) records **98 saved responses**,
each with exact URL, SHA-256, byte length, retrieval time and HTTP metadata.
It includes listings, both used and rejected candidate files, metadata, and
discovery probes. Raw and prepared CSVs are in ignored `downloads/pvdaq-trial/`.
The [selection ledger](pvdaq-trial/selection.json) records all 235 excluded IDs
before the twentieth eligible ID, source columns, context, counts and row
lineage. Seven lower-ID candidates had no qualifying annual 2025 AC CSV in the
listed path. IDs 10006 and 10090 had fewer than 30 January observations; most
other exclusions ended too early according to the index. No selected source
row was omitted for a negative, blank or invalid energy value.

For each selected annual file, the conversion script:

1. Kept January dates and the published `ac_energy_inv_<id>_daily_sum` field in
   kWh. It did not multiply daily mean power by 24, sum cumulative readings,
   difference cumulative meters, reapply the raw Wh scale, or add channels.
2. Mapped that published daily total to `kwh`, the ID to `site`, and the local
   date to midnight at its declared IANA zone, expressed with an ISO offset.
   All selected zones have a constant January offset. The inferred interval is
   1,440 minutes. This midnight represents the start of the daily rollup, not
   a measured instantaneous midnight production sample.
3. Repeated metadata `Site.latitude`, `Site.longitude`, `System.power` in kW
   and the resolved numeric offset in the documented long CSV. Preserved source
   decimal strings; no raw observations were repaired.

**Source interpretation limit:** the metadata describes the underlying energy
channel as *AC energy cumulative*, while the annual CSV labels the derived
column `daily_sum`. This trial treats the published rollup as daily energy;
the publisher's aggregation algorithm and underlying subdaily integration were
not independently established. Thus the trial demonstrates ingestion and
screen behavior on published AC rollups, not verified physical daily energy.
An analyst needing that assurance must resolve the rollup provenance first.

## Timed first run and guide defects

The clock started in a fresh `bash --noprofile --norc` shell at
**2026-11-14T23:06:42Z** and stopped after the installed CLI wrote the first real
system report at **23:10:47Z: 4 minutes 5 seconds elapsed**. This includes
discovery, failed setup, metadata reading, writing the conversion script and
the first invocation. It is an experienced automated analyst's observed time,
not a novice usability estimate. The first result was PVDAQ-10000, 31 dates,
226.580 kWh, HOLD, exit 2. Its command was:

```sh
cd downloads/pvdaq-trial/first-shell
npx --no-install policy-lab screen ../prepared/10000.csv --out ../first-result.json
```

The pack destination and trial directory were placed in the ignored download
folder. That path adjustment does not fix the guide's installation defect.
The original guide did **not** supply an executable provider conversion recipe;
strictly following only its commands stops at an unprepared `my.csv`. The
column contract allowed a small analyst-written mapper, but discovery of source
fields, date interpretation and metadata joins required analyst judgment.
The timing includes that extra work; it is not evidence that the original
instructions were sufficient on their own.

| Original guide problem observed | Evidence / correction in TRY_IT.md |
| --- | --- |
| Empty trial directory was not an independent npm project | `npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.1.tgz` walked up to the checkout, warned that it was removing a non-directory checkout `node_modules`, then failed with `ENOTCACHED` for `yocto-queue-0.1.0.tgz`. `npm init -y` in the trial directory followed by the same install succeeded. Added that step. |
| No procedure from provider headers to accepted columns | Documented that extra long-table columns are refused, how to choose one AC channel and rename it, and how to retain raw files. No importer relaxation was needed. |
| Daily energy looked admissible without a useful-resolution warning | 1,440-minute data parsed but all 20 lacked dark intervals. Added a subdaily recommendation, daily HOLD warning and prohibition on invented subdaily readings. |
| Units and aggregation needed source-specific judgment | Parent energy was cumulative; derived CSV was daily sum; power included daily maximum and observed mean. Added a source-semantics prerequisite, W/Wh scaling guidance and an explicit warning against treating observed mean as 24-hour average. Unresolved aggregation remains a source limit. |
| Zone names and interval alignment had no conversion steps | Added IANA-to-date-specific numeric offset, start/end/centre alignment and numeric-zone sign guidance. No DST split was needed in January. |
| “Matching periods” did not specify UTC | Equal local January date ranges across UTC−5 to UTC−10 created ten completeness alerts. Added the UTC-boundary requirement; never shifted or invented energy intervals to make the trial pass. |
| Isolated runs' unavoidable HOLD was understated | All single-site runs held on peer and copied-series evidence. Added explicit single-site behavior, ten-peer geography and 48-shared-productive-reading copy requirements. |
| HOLD exit 2 can stop a shell batch using `set -e` | First real invocation returned 2 with a valid report. Added explicit handling of exits 0/2 versus errors; the download/screen script accepts 2 and stops on input errors. |
| “15 minutes” could be read as an own-data preparation promise | Retitled as the example's time, explained provider preparation, and chose an explicit writable report output for the example. |

## Systems and context

All periods are January 1–31, 2025 local dates, except missing January 6 at
10081. Metadata here is declared public context, not an independently surveyed
location or capacity. Full names, IANA zones, exact source/metadata keys and row
lineage are in the selection ledger and manifest. H = Pacific/Honolulu,
P = America/Los_Angeles, M = America/Denver, C = America/Chicago,
E = America/New_York; offsets are hours east of UTC.

| PVDAQ ID / public name | Latitude, longitude | kW | Zone / offset | Dates | kWh |
| --- | --- | ---: | --- | ---: | ---: |
| 10000 Erics System | 44.914573, −93.162525 | 5.850 | C / −6 | 31 | 226.580 |
| 10014 Oakhurst | 37.358162, −119.679978 | 6.000 | P / −8 | 31 | 891.382 |
| 10017 Andrews 30 Sunpower 240s | 40.006855, −75.802725 | 7.200 | E / −5 | 31 | 239.903 |
| 10020 Schaffer | 33.754828, −117.769851 | 6.525 | P / −8 | 31 | 467.636 |
| 10021 Salt Lake City UT | 40.706246, −111.856570 | 6.720 | M / −7 | 31 | 599.921 |
| 10022 Schaffer 2 (Auto Updates) | 33.739571, −117.786180 | 6.525 | P / −8 | 31 | 467.634 |
| 10034 DickThompson-MariettaNY_USA | 42.907903, −76.301451 | 4.410 | E / −5 | 31 | 74.332 |
| 10046 IMANsNYPower4MyVOLTmaxPanel | 41.823502, −73.773153 | 8.820 | E / −5 | 31 | 509.312 |
| 10053 Solar Bear | 45.511033, −122.794381 | 6.580 | P / −8 | 31 | 394.429 |
| 10058 IMANsNYPower4MyVOLTmaxInverter | 41.823502, −73.773165 | 8.100 | E / −5 | 31 | 509.312 |
| 10060 Shirley and Chris Solar | 37.889125, −122.293710 | 2.250 | P / −8 | 31 | 228.294 |
| 10081 Squire Oaks Farm | 39.279498, −77.651917 | 4.400 | E / −5 | 30 | 263.440 |
| 10083 8ynEvD8dUjo6 | 21.284000, −157.799250 | 4.590 | H / −10 | 31 | 542.995 |
| 10085 Benbrook TX | 32.714084, −97.455784 | 6.720 | C / −6 | 31 | 687.471 |
| 10087 Hawaii Kai | 21.294600, −157.697210 | 4.335 | H / −10 | 31 | 344.702 |
| 10089 DnS Solar | 44.726517, −92.861470 | 14.400 | C / −6 | 31 | 1539.662 |
| 10094 zimmerman | 42.318695, −71.423440 | 6.370 | E / −5 | 31 | 140.489 |
| 10099 PRVA-4 Meetinghouse | 42.196144, −71.762720 | 4.140 | E / −5 | 31 | 141.414 |
| 10106 Porter Ranch Power | 34.290657, −118.536841 | 5.040 | P / −8 | 31 | 508.266 |
| 10108 lumahai | 20.813777, −156.294501 | 8.160 | H / −10 | 31 | 856.354 |

## Every HOLD reviewed

[Original fleet results](pvdaq-trial/before/fleet.screen.json), [original per-system results](pvdaq-trial/before/per-system.screen.json)
and the [original independent raw-file audit](pvdaq-trial/before/audit.json) are committed derived
artifacts. The audit reads all January source rows, checks date membership,
negatives/zeros, equal daily totals and all 190 cross-system pairs. All selected
values are positive; no invalid-energy cells or duplicate date rows were found.
That does not establish subdaily completeness.

Codes below: **N** night evidence unavailable (daily intervals span daylight);
**P** insufficient peers (0 or 1, versus 10 required); **C** copy evidence
unavailable; **D** fleet completeness alert; **R** repeated-day alert;
**X** copied-series match. Every row's verdict includes N/P/C as applicable.
These unavailable-evidence HOLDs are appropriate abstentions, not diagnosed
meter faults and not counted as false alarms.

| ID | Fleet | HOLD checks | Raw-data verdict and evidence |
| --- | --- | --- | --- |
| 10000 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All January dates at source lines 2–32; single-site D passes. No night/profile observations. |
| 10014 | HOLD | N P C | **Unclear.** 31 dates, source lines 2–32, daily totals 8.809–33.385 kWh. No diagnosed gap or repeated total; subdaily faults unobservable. |
| 10017 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All 31 dates at lines 2–32; single-site D passes. |
| 10020 | HOLD | N P C | **Unclear; probable overlapping export.** Schaffer pair with 10022: 24/31 daily totals numerically equal, remaining differences ≤0.002 kWh; metadata names suggest an automatic-update alias. No copy diagnosis ran. |
| 10021 | HOLD | N P C | **Unclear.** 31 dates at lines 2–32, 0.586–32.720 kWh/day; no diagnosed gap or duplicate daily total. |
| 10022 | HOLD | N P C | **Unclear; probable overlapping export.** Same evidence as 10020; same 6.525 kW capacity, nearby declared coordinates, 467.634 versus 467.636 kWh/month. Physical identity unconfirmed. |
| 10034 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All 31 dates at lines 2–32; single-site D passes. Low winter energy alone does not establish failure or snow cover. |
| 10046 | HOLD | D N P X | **True duplicate-series data problem if treated as independent sites; physical cause unclear.** All 31 totals equal 10058, 509.312 kWh each, same daily maxima. Near-identical coordinates and “maxPanel”/“maxInverter” names suggest capacity variants of one installation, not proven fabrication. D is a period artifact. |
| 10053 | HOLD | N P C | **Unclear.** 31 dates at lines 2–32, 0.929–22.886 kWh/day. No visible daily gap or repeated total. |
| 10058 | HOLD | D N P X | **True duplicate-series data problem under independent-site interpretation; physical cause unclear.** Same 31/31 equality as 10046; capacities differ 8.1 versus 8.82 kW. D is a period artifact. |
| 10060 | HOLD | N P C | **Unclear.** 31 dates at lines 2–32, 1.051–10.052 kWh/day. No visible daily gap or repeated total. |
| 10081 | HOLD | D N P C | **True source gap.** January 6 absent; line 6 is January 5, 12.492 kWh, and line 7 is January 7, 0.197 kWh. One 48-hour gap, no omission by converter. D also includes one UTC-boundary artifact. Cause of missing source day unclear. |
| 10083 | HOLD | R N P C | **False R alarm; overall unclear.** January 9/11 each 17.199 kWh, but source lines 10/12 have different power maxima (3.180/3.108 kW) and means (1.551789/1.563545 kW). Equal daily totals are insufficient evidence of identical daily profiles. |
| 10085 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All 31 dates at lines 2–32; single-site D passes. |
| 10087 | HOLD | N P C | **Unclear.** 31 dates at lines 2–32, 1.132–15.786 kWh/day. No visible daily gap or repeated total. |
| 10089 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All 31 dates at lines 2–32; single-site D passes. No claim of physical overproduction from daily totals alone. |
| 10094 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All 31 dates at lines 2–32; single-site D passes. |
| 10099 | HOLD | D N P C | **Unclear overall; D is a period artifact.** All 31 dates at lines 2–32; single-site D passes. |
| 10106 | HOLD | N P C | **Unclear.** 31 dates at lines 2–32, 2.625–20.040 kWh/day. No visible daily gap or repeated total. |
| 10108 | HOLD | N P C | **Unclear.** 31 dates at lines 2–32, 13.996–38.369 kWh/day. No visible daily gap or repeated total. |

The fleet chose a median UTC period of **January 1 07:00 through February 1
07:00**. Ten sites start their daily intervals before 07:00 UTC. Their first
daily interval overlaps that period but its start falls outside it; no February
1 local row exists. Nine fully populated local months consequently get
30/31 = 96.774% presence and a missing-interval message; 10081 gets 29/31 =
93.548% plus its real internal gap. The isolated run recognizes 10081's actual
30/31 dates and keeps its internal-gap HOLD, while the other nineteen have
completeness PASS. These alerts are real mismatches against the screen's chosen
UTC period, **not nine raw-data gaps or clock-shift findings**.

Every per-system run is also HOLD: N/P/C on all 20, D only on 10081 and R only on
10083. None has another site for copy comparison. In the fleet the exact
10046/10058 pair is compared using the 12-active-reading fallback because its
completeness is HOLD; most other complete pairs cannot meet the normal 48
productive-reading requirement with only 31 daily rows.

## False alarms, misses and proposed corrections

| Counted quantity | Observed count / interpretation |
| --- | --- |
| All fleet HOLDs reviewed | 20/20 |
| Directly supported source gap | 1 site: 10081 |
| Exact duplicate daily series requiring identity review | 1 pair, 2 IDs: 10046/10058; not proof of independent physical faults |
| Demonstrable copied-day false alarm | **1 check result**, at 10083 |
| Completeness alerts on otherwise complete local months | **9 context artifacts**, all disappear in single-site runs; valid UTC-period mismatches, false diagnoses if read as source gaps |
| Extra boundary component on the real-gap site | 1, at 10081; not an additional false check result |
| Data-fault alerts unsupported under local-month interpretation | **10 check results at 10 IDs** = 1 repeated-day + 9 completeness artifacts. This is not a population false-positive rate. |
| Unavailable evidence | Night 20; peer 20; copy 18 (the other 2 have exact-copy matches). Counted separately from false alarms. |
| PASS sites available / audited | **0 / 0**; the preselected first-five-PASS audit has an empty sample |
| Problems found in PASS sites | **0 observed, denominator 0**; miss rate **not estimable**, not “0% missed” |
| Additional diagnostic omission among HOLDs | **1 probable alias pair**, 10020/10022, found by the independent raw comparison but not diagnosed by COPIED_SERIES (insufficient comparable readings). Not a PASS-site false negative. |

No threshold was changed in the original trial. Its recommended follow-up is
implemented in [After fixes](#after-fixes):

- For `REPEATED_DAYS`, a one-interval-per-day input must not justify a copied
  *profile* assertion. At 10083 the one matching scalar is 17.199 kWh, while
  the unused maximum power differs by 0.072 kW. Report insufficient temporal
  resolution for that assertion, or validate it against real subdaily profiles.
  Loosening the 0.0005 kWh tolerance does not address this failure.
- Make mismatched UTC boundaries an explicit preparation diagnostic, or define
  per-site expectations on each interval lattice before labeling observations
  missing. Here 31 local daily rows become 30 counted starts against the median
  UTC period. Do not “fix” this by shifting daily energy to another timezone or
  by lowering completeness thresholds: even 96.774% exceeds the current 95%
  share threshold, yet the missing-start reason independently holds it.
- Distinguish unavailable comparison evidence from a data-fault finding and
  soften copy explanations about physical identity. 31 identical totals with
  8.82/8.1 kW declarations and almost identical coordinates justify an alias
  investigation. They do not establish fabricated solar production.

## After fixes

Rerun: **2026-11-15 UTC**, after merging PR #167's branch at `2841cb5` into
this branch (merge `4ab81a7`, no conflicts, including the release notes).
`scripts/pvdaq_trial.py prepare`, `screen`, `audit` and `verify` ran against a
fresh download directory and a newly packed, offline-installed CLI. All **98
responses were downloaded again and matched the original manifest SHA-256 and
byte lengths**. Retrieval metadata in the manifest now records this rerun.
Selection, source row lineage, all 619 prepared daily observations and all
per-site energy totals are unchanged; only `prepared_at` changed in selection.
Raw data and the installed package remain in ignored `downloads/pvdaq-trial/`.

**Still 20 HOLD, 0 PASS, in both fleet and individual runs.** Daily data cannot
PASS this cohort: NIGHT_OUTPUT has no wholly dark intervals to examine.
REPEATED_DAYS now also correctly abstains on daily totals. Neither HOLD is a
diagnosed data fault. No threshold, tolerance, energy value or timestamp changed.

The [rerun fleet report](pvdaq-trial/fleet.screen.json), [individual reports](pvdaq-trial/per-system.screen.json)
and [raw-file audit](pvdaq-trial/audit.json) contain the actual new outputs.
The before snapshots linked above preserve PR #166's results byte for byte.
In the table, **D** = completeness data finding, **R** = repeated-profile data
finding, **X** = identical-series finding for identity review. **N/P/C** =
unavailable night/peer/copy evidence; **U** = unavailable repeated-profile
evidence. Every after row has **U N P C** unavailable. “None” means no data
problem found by checks that ran; it does not mean the file is validated.

| ID | Before → after status | Completeness before → after | Data findings before → after | Evidence unavailable before → after |
| --- | --- | --- | --- | --- |
| 10000 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10014 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10017 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10020 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10021 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10022 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10034 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10046 | HOLD → HOLD | 30/31 → 31/31 | D X → none | N P → U N P C |
| 10053 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10058 | HOLD → HOLD | 30/31 → 31/31 | D X → none | N P → U N P C |
| 10060 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10081 | HOLD → HOLD | 29/31 → 30/31 | D → D (January 6 only) | N P C → U N P C |
| 10083 | HOLD → HOLD | 31/31 → 31/31 | R → none | N P C → U N P C |
| 10085 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10087 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10089 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10094 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10099 | HOLD → HOLD | 30/31 → 31/31 | D → none | N P C → U N P C |
| 10106 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |
| 10108 | HOLD → HOLD | 31/31 → 31/31 | none → none | N P C → U N P C |

All nine otherwise-complete local months now have completeness PASS. The fleet
median period remains January 1 07:00 to February 1 07:00 UTC. For each site,
the expected start and end are its nearest interval-lattice boundaries (ties
go later), anchored by an observed start and the inferred step. For 10000,
those boundaries are January 1 06:00 to February 1 06:00 UTC. No observation
is relabelled or apportioned across dates. Missing first/last whole intervals
and irregular spacing still hold. This measures coverage on the site's grid,
not exact coverage of an arbitrary UTC window or subdaily measurement quality.

**10081 still HOLDs on a real gap:** exactly one internal interval, January 6,
is absent. Its share rises from 29/31 to 30/31 (96.774%), but the missing-interval
finding independently holds it even above the unchanged 95% share threshold.
Its individual run also remains 30/31 and HOLD. No second boundary gap is alleged.

**10083 no longer has a repeated-profile data finding.** The two 17.199 kWh
totals remain untouched. With one interval per day, the check returns
NOT_APPLICABLE, promoted by the fleet to HOLD with `could_not_check: true` and
the reason “Only one interval per day: equal daily totals cannot establish an
identical daily profile. Subdaily readings are needed for this check.” The
same resolution limit applies to the nineteen other daily files, including
those with no equal totals; a non-match at daily resolution is no longer PASS.

**10046/10058's identical raw daily series still require identity review.**
Their completeness now passes, so the existing 12-active-reading fallback
beside an incomplete file no longer applies to this pair. The normal requirement
is still 48 shared productive readings; these files have only 31. COPIED_SERIES
therefore reports unavailable evidence instead of a match. The independent
audit still finds their 31/31 equal totals and maxima, and the probable
10020/10022 alias pair. These are known unresolved identity questions, not
evidence that the now-uncompared pairs differ. No copy threshold was changed
to recover a diagnosis. Matches that do run now say “Identical series: check
whether these are the same installation,” without alleging fabrication.

CLI tables, the fleet Markdown report and the browser demo now separate
“Data problem found” from “Evidence unavailable.” JSON adds `findings` for
screening findings, keeps unavailable evidence in `not_checked` and marks the
individual check `could_not_check`; the combined `reasons` list is retained.
Fleet CSV appends `data_problems_found`, retaining previous column positions.
The rerun audit counts **one data finding (DATA_COMPLETENESS at 10081)** and
**20 unavailable results each for repeated profiles, night, peer and copy**.
Weather remains unconfigured. None of these results establishes physical truth,
meter custody, PASS safety, monetary performance or stronger assurance.

### Regression and threshold evidence

The seven tests in `packages/constraint-core/test/pvdaq-trial-fixes.test.mjs`
were run **before implementation changes**, against merged base `4ab81a7`;
the failing tests were then committed as `0c3a171`. Command:

```sh
node --test packages/constraint-core/test/pvdaq-trial-fixes.test.mjs
```

| Regression / control | Base | Fixed |
| --- | --- | --- |
| 10083-shaped equal totals: profile evidence unavailable | FAIL (HOLD finding) | PASS |
| Different daily totals: profile evidence still unavailable | FAIL (PASS) | PASS |
| Fleet daily check marked `could_not_check` | FAIL (flag absent) | PASS |
| 10000-shaped complete local periods across five UTC offsets | FAIL (completeness HOLD) | PASS |
| 10081-shaped missing January 6 counts only one gap | FAIL (7/9, extra boundary loss) | PASS (8/9, real gap HOLD) |
| Missing leading or trailing whole day still holds | PASS | PASS |
| Subdaily 0.00049 / 0.00051 kWh differences around tolerance | PASS | PASS |

Base: **5 fail, 2 pass**. Fixed: **7 pass**. The existing
`context-checks.test.mjs` and `fleet-screen.test.mjs` also pass unchanged,
including productive identical subdaily profiles and planted copied days.
Two package tests exercise both CLI output formats, the real-gap/unavailable
distinction and copy identity wording. The offline tarball installation and
generated-demo parity tests pass as well.

Relevant implementation diff (unchanged default arguments shown as context):

```diff
 export function checkRepeatedDays(intervals, { capacityKw, intervalsPerDay = 48, minKwhPerKw = 0.1, toleranceKwh = 0.0005 } = {}) {
   const id = 'REPEATED_DAYS';
+  if (intervalsPerDay <= 1) return result(id, 'NOT_APPLICABLE', null, 0, 'Only one interval per day: equal daily totals cannot establish an identical daily profile. Subdaily readings are needed for this check.');
 export function checkDataCompleteness(intervals, step, period, { minShare = 0.95 } = {}) {
-  const expected = Math.round((period.end - period.start) / step);
-  const present = intervals.filter((iv) => iv.window_start >= period.start && iv.window_start < period.end).length;
+  const anchor = intervals[0].window_start;
+  const onLattice = time => anchor + Math.round((time - anchor) / step) * step;
+  const start = onLattice(period.start), end = onLattice(period.end);
+  const expected = Math.round((end - start) / step);
+  const present = intervals.filter((iv) => iv.window_start >= start && iv.window_start < end).length;
```

The repeated-day matching loop is unchanged. Night allowance `0.2 / 30.4`,
peer ratio `1.397`, 10 peers, copy tolerance `0.0005`, copy agreement `0.9`,
48-active normal / 12-active incomplete-file comparison, flatline minimum 6,
and all calibration/warning factors are unchanged. Before/after JSON threshold
objects and **every per-site check threshold** compare equal. No token/SPK
implementation was edited.

Validation: **219 core, 57 package, 157 frontend tests pass**; surface integrity,
preflight, all 98 manifest hashes and `git diff --check` pass. The exact scheduler
check command below was also run successfully, with temporary files and npm
cache directed inside this worktree:

```sh
node --test packages/constraint-core/test/*.test.mjs >/dev/null && npm --prefix packages/policy-lab test >/dev/null && cd frontend && npx vitest run >/dev/null 2>&1
```

## Reproduction and limits

From the checkout, Python 3 with zoneinfo and Node/npm are sufficient. All writes
below stay in the ignored download folder except the derived ledgers/reports.
The original first run used the pre-fix guide; these reproduction steps include
the installation correction. Download URLs and bytes are pinned in the manifest;
the script refuses a cached or newly fetched response with a conflicting hash.
Network failure raises an error; there is no synthetic fallback.

```sh
mkdir -p downloads/pvdaq-trial/first-shell downloads/pvdaq-trial/tmp
export TMPDIR="$PWD/downloads/pvdaq-trial/tmp"
export npm_config_cache="$PWD/downloads/pvdaq-trial/npm-cache"
npm pack ./packages/policy-lab --pack-destination downloads/pvdaq-trial
(
  cd downloads/pvdaq-trial/first-shell
  npm init -y
  npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.1.tgz
)
python3 scripts/pvdaq_trial.py prepare
python3 scripts/pvdaq_trial.py screen
python3 scripts/pvdaq_trial.py audit
```

`screen` executes the packed installed `policy-lab screen` binary for the fleet
and 20 individual CSVs, preserving both exit status and JSON. `verify` hashes
all 98 locally saved responses, including optional discovery probes; on a fresh
download `prepare` retrieves the source subset needed for the actual cohort.
Use the manifest's `get`/`list` URLs to reproduce optional probes if desired.

This is a **public-rollup operability and guide trial**. It does not establish
how well subdaily screens detect real stuck meters, night generation, copied
profiles or clock shifts. Daily totals erase those patterns; absence of zeros
or missing dates does not prove raw measurement completeness. No weather check
ran, no site had ten peers in its one-degree cell, Australian thresholds were
not calibrated to these US systems, and the sample is an ascending-ID cohort
with probable duplicate identities, not a random independent fleet. No owner
labels, meter inspection or underlying subdaily series resolve physical truth.
No PASS safety, monetary performance, R4 evidence or assurance upgrade follows.

Validation: `policy-lab:surface`, `policy-lab:preflight`, manifest verification
(98 files) and `git diff --check` passed. The required command passed with exit
0 after restoring the worktree dependency link removed by the original guide's
failed install. The initial suite attempt failed only on missing `ethers` from
that removed link; no test or production code was changed to address it.
Test temporary directories and npm cache were directed inside the worktree.

```sh
test -s docs/PVDAQ_TRIAL.md && node --test packages/constraint-core/test/*.test.mjs >/dev/null && npm --prefix packages/policy-lab test >/dev/null
```
