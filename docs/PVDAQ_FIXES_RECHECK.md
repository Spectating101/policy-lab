# PVDAQ recheck after PR #176

**The frozen 12 systems remain 12 HOLD / 0 PASS, individually and in their four
fleets. No system gains a data finding or a new check-level HOLD.** Across the
larger replay, all 52 screenable real system IDs remain HOLD, and every new
CAPACITY_BOUND check passes. There are **20 new evidence-unavailable PEER_YIELD
HOLDs** in the earlier subdaily fleet; their actual source gaps are traced below.
They introduce no data finding and change no overall verdict.

**1.5 leaves observed headroom:** the largest interval ratio is **1.338976626**
on PVDAQ-14694. A reading would have to increase another **12.03%** to reach
1.5, with capacity unchanged. That system already has unresolved clock/capacity
context and other findings; this is an observed bound on these files, not a
healthy-equipment calibration or an estimated false-alarm rate.

The original plants still give **6 caught / 6 missed**. One additional fault
type, **all power ×1000 together with capacity_kw ×1000**, was tested on both
bases: **both missed**. The expanded ledger is 6 caught / 8 missed across 14
altered files. Overall HOLD from unavailable evidence is not a fault catch.
The original caught/missed claims in [TRY_IT](TRY_IT.md) and
OUTREACH_DRAFT therefore remain unchanged; neither file was
edited. No `src/`, package behavior, or threshold was changed for this study.

Study run: **2026-11-17 UTC**, Node **v24.18.0**, npm **11.16.0**.
Source attribution: Chris Deline, Kirsten Perry, Michael Deceglie, Matthew
Muller, William Sekulic and Dirk Jordan, NREL, *Photovoltaic Data Acquisition
(PVDAQ) Public Datasets*, [DOI 10.25984/1846021](https://doi.org/10.25984/1846021).

## Baselines, frozen inputs, and hash checks

“Before” below is **e1167c44db448ceea0d0ba4bb35c50504a174b6c**, immediately
before PR #176's executable changes. “After” is this branch's executable base,
**067ae0bcfcf60cb32bbb031468530f4a307869a9**. The recheck changes documentation
and study helpers only. To distinguish the earlier precision fix, the original
[REAL_PASS_CHECK](REAL_PASS_CHECK.md) baseline
**592ff5340c83d265eb709dd958d267db94a24d9e** was also executed: all **16** original
CLI reports' `results` arrays reproduce the frozen ledger exactly (12 individual
files and four fleet files).

The acquisition replay verified **198 required response objects, 358,767,079
bytes**, against the committed manifests. Existing matching local objects were
reused; remaining objects were copied from read-only sibling study archives or
retrieved by their exact public URLs. Both byte lengths and SHA-256 values were
checked. This is restoration of pinned historical inputs, not a claim that all
1,210 objects in the original discovery manifest were re-downloaded or verified.
No original manifest, selection rule, clock convention, channel or value was
updated, and no changed remote response was accepted.

- The 12-system [PRE_SCREEN.json](real-pass-check/PRE_SCREEN.json) reproduces
  **12 mapped CSV hashes, 12 row-lineage hashes, and four fleet hashes**.
  The original `real_pass_check.py` mapping function was reused.
- The earlier 20-system subdaily preparation reproduces **20 CSV hashes and one
  fleet hash** with the original preparation function, including negative cells
  and its four original blank-cell omissions. Thus **49 frozen mapped/lineage
  hashes** were checked in total.
- The 20 daily systems use hash-matching source CSVs and metadata plus the exact
  frozen date/row lineage and mapping. That study did not publish prepared-CSV
  hashes; the new mapped hashes are recorded as new hashes, not alleged frozen
  hashes.
- PR #174's original runner, supplemental placement and independent raw audit
  were reused, redirecting only imports/root/evidence-output paths. All **24
  control/plant input hashes** match its ledger. Its audit verifies all **46,125
  base source cells**, all 12 original transformations and 25 installed CLI
  reports, including the example. The new scale plants were additionally audited
  cell by cell; timestamps, gaps and all non-target fields stay unchanged.

The [evidence ledger](pvdaq-fixes-recheck/evidence.json) records source URLs,
expected/observed hashes, raw peak row traces and capacity metadata, check metrics,
before/after summaries, and hashes/paths of full local reports. Full meter files,
reports and logs stay under ignored `downloads/`. The new helper scripts are
research scripts, outside all product `src/` directories.

## Every frozen real system: before and after

Finding abbreviations: **I** = DATA_READINGS (unusable submitted readings),
**C** = DATA_COMPLETENESS, **N** = NIGHT_OUTPUT. “None” means no data finding,
not a health label. The findings column applies to both individual and family
fleet runs, before and after PR #176. Each row's overall result is also the same
in both scopes. **CAPACITY_BOUND is newly run and PASS on every row.**

| PVDAQ ID | Frozen month / minutes | DC capacity, kW | Maximum ratio | Overall before → after | Findings before → after | Fleet eligible peers before → after |
| --- | --- | ---: | ---: | --- | --- | --- |
| 4901 | 2017-09 / 1 | 242.5 | 0.926598 | HOLD → HOLD | C → C | 2 → 0 |
| 4902 | 2017-09 / 1 | 270.7 | 0.945327 | HOLD → HOLD | I, C → I, C | 2 → 0 |
| 4903 | 2017-09 / 1 | 73.7 | 0.935142 | HOLD → HOLD | I, C → I, C | 2 → 0 |
| 2107 | 2023-10 / 15 | 893 | 0.766137 | HOLD → HOLD | None → None | 0 → 0 |
| 9068 | 2023-10 / 5 | 4738 | 0.735965 | HOLD → HOLD | I, C, N → I, C, N | 0 → 0 |
| 14200 | 2022-10 / 5 | 1000 | 0.656233 | HOLD → HOLD | I, C → I, C | 1 → 0 |
| 14201 | 2022-10 / 5 | 1340 | 0.735494 | HOLD → HOLD | I, C → I, C | 1 → 0 |
| 14596 | 2017-05 / 5 | 98.62 | 1.034324 | HOLD → HOLD | C, N → C, N | 4 → 0 |
| 14598 | 2017-05 / 5 | 251.27 | 0.996876 | HOLD → HOLD | I, C, N → I, C, N | 4 → 0 |
| 14602 | 2017-05 / 5 | 96.98 | 0.942565 | HOLD → HOLD | C, N → C, N | 4 → 0 |
| 14694 | 2017-05 / 5 | 352.96 | 1.338977 | HOLD → HOLD | I, C, N → I, C, N | 4 → 0 |
| 14697 | 2017-05 / 5 | 455.27 | 1.100852 | HOLD → HOLD | I, C, N → I, C, N | 4 → 0 |

All individual peer counts remain 0/10. Every family fleet already lacked ten
eligible peers before #176; the reduced peer counts therefore create no new
check-level HOLD in these 12 files. The 4901 and 2107 planted-study bases are
these same frozen files, not two additional independent real systems.

Relative to **the original #172 run**, 4903 also loses its known
DAYLIGHT_FLATLINE false alarm: longest run **10 / HOLD → 3 / PASS**, and findings
**I, C, DAYLIGHT_FLATLINE → I, C**. That change predates #176 and was already
documented in [VERDICT_SPLIT_CHECK](VERDICT_SPLIT_CHECK.md). SAS-14200/14201's
flatline metrics likewise changed 2 → 1 before #176, remaining PASS. The other
11 systems' original finding sets match the current sets. No old precision
false alarm is presented as a new capacity-bound result.

**New-alarm classification for the frozen cohort:** zero new overall HOLDs,
zero new check-level HOLDs, zero new data findings. There is no newly triggered
false alarm, confirmed new defect, or unresolved new alarm to name in these
12 systems. Existing gaps, signed/placeholder readings and night/clock issues
remain; unaltered was never assumed healthy. The acquisition's ≥98% measured
availability rule did not mean gap-free nonnegative generation: only 2107 and
9068 were fully measured, and 9068 contains signed negatives.

## Capacity ratio definition and distribution

For every usable nonnegative interval, compute
`r = interval energy kWh / (declared capacity kW × interval hours)` and retain
the maximum per system/file. For average-kW input, this is equivalently
`published average AC kW / declared capacity kW`; the normal kW-to-kWh conversion
and interval duration cancel. Missing and negative cells supply no interval
energy and are excluded, without zero substitution. Python independently traced
every reported maximum to its pinned raw source cell and metadata and verified
the arithmetic with `Decimal`; the maxima also match the new engine metrics.

**The denominator is DC, not AC inverter capacity.** The
[publisher's `pvdaq_system` dictionary](https://raw.githubusercontent.com/openEDI/documentation/main/pvdaq.md)
defines `System.power` as calculated/nameplate DC array power in kW. The Bounty
metadata explicitly calls it `power(kW DC)` (893 for 2107; 4738 for 9068).
`capacity_kw` is the screen's mapped column, not a separately verified PVDAQ
AC rating. For example, 4901 declares 242.5 kW DC while its inverter model is
“PVP 260kW”; the bound uses 242.5, not 260. The code's name
`DC_AC_CAPACITY_MARGIN` does not turn this denominator into an AC rating or
measure an installation's DC/AC design ratio. Here 1.5 permits average AC output
up to 150% of the declared DC array rating.

Quantiles below use linear interpolation at `(n−1) × p` (type 7). Each system
has equal weight in the first three rows. Interval rows pool observed usable
records and therefore weight one-minute files more heavily. Distinct public
IDs do not independently establish distinct physical installations.

| Distribution | n | Minimum | P25 | Median | P75 | P90 | P95 | Maximum | >1.5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All screenable system maxima | 52 | 0.088789 | 0.191478 | 0.910542 | 1.026098 | 1.100515 | 1.178418 | 1.338977 | 0 |
| Subdaily system maxima | 32 | 0.656233 | 0.937188 | 0.991496 | 1.074758 | 1.158859 | 1.216730 | 1.338977 | 0 |
| Daily-rollup system maxima | 20 | 0.088789 | 0.121351 | 0.168741 | 0.196491 | 0.205773 | 0.232735 | 0.249734 | 0 |
| Subdaily intervals | 265,376 | 0 | 0.000545 | 0.160367 | 0.496641 | 0.760483 | 0.850840 | 1.338977 | 0 |
| Daily intervals | 619 | 0.000014 | 0.039005 | 0.100919 | 0.151776 | 0.191264 | 0.207472 | 0.249734 | 0 |

![Empirical cumulative distributions of system maxima, with the 1.5 bound](pvdaq-fixes-recheck/capacity-maxima.svg)

Daily-rollup ratios divide a full day's energy by `DC capacity × 24 hours`.
They cannot resolve short power spikes and should not be treated as another
20 subdaily validations of 1.5. The published `daily_sum` provenance limitation
from [PVDAQ_TRIAL](PVDAQ_TRIAL.md) also remains.

### Trace of the worst observed real ratio

PVDAQ-14694's mapped row **1967** comes from physical source CSV row **35851**:
`measured_on=2017-05-07 19:45:00`, `ac_power_inv_31111=472.60519` kW.
The pinned metadata declares `System.power=352.96`, average AC power in kW,
scale 1, offset 0, inverter `L` alignment and `America/Los_Angeles`.
The original mapping is retained at UTC−7.

| Source row | Raw clock | Published AC kW |
| ---: | --- | ---: |
| 35849 | 2017-05-07 19:35:00 | 186.8 |
| 35850 | 2017-05-07 19:40:00 | 396.465 |
| 35851 | 2017-05-07 19:45:00 | 472.60519 |
| 35852 | 2017-05-07 19:50:00 | 439.98499 |
| 35853 | 2017-05-07 19:55:00 | 277.29001 |

Thus `39.3837658333 kWh / (352.96 kW × 5/60 h) = 1.33897662625`.
The 1.5 limit is **44.12 kWh / interval**, leaving **4.736234167 kWh**,
or **0.161023374 ratio units**. The maximum occupies **89.265%** of the limit;
it can increase **12.026%** before reaching it (equality itself is not held).

The raw source SHA-256 is
`37e6f441c18a064faf8559c653b93ae0acfcdee5d0b183fbd4140fb0d77043fa`;
the metadata SHA-256 is
`3ea1faff84da275e52aa17667018109992983d77a280daaec5cfc32ad598b286`.
Their URLs and the other 51 peak traces are in the evidence ledger.

**Classification: unresolved source/capacity context, already held; not a new
false alarm.** The original study's large night output disappears under a
diagnostic UTC interpretation, suggesting a source clock-label conflict. No
such clock repair is applied here. The metadata has no module inventory and
an unknown/unspecified inverter model, so actual installed capacity cannot be
independently reconstructed. These observations establish the source values
and the declared denominator, not whether the peak is physically valid, a
scaling defect or stale capacity metadata. There are 390 intervals above 1.0
on this file and none above 1.5. Keeping the existing unresolved observation
does not calibrate a safe equipment envelope.

## Earlier trials: all recovered IDs and new peer HOLD review

The two earlier CSV-screen trial selections contain **40 distinct IDs**:
20 native subdaily systems and 20 daily systems. All their source CSVs and
capacity metadata were restored with matching hashes and all were screened
both individually and in their original fleets. The additional earlier
System 4 research input is considered separately below, accounting for the
41st earlier ID without inventing interval alignment.

### Twenty subdaily systems, May 2019, five-minute cadence

Every row has overall **HOLD → HOLD**, individually and in the fleet, with the
listed **data findings unchanged**. All capacity checks pass. Each single-site
peer check remains unavailable. In the fleet, every row's peer check changes
**PASS → HOLD / could_not_check**, from 19 eligible neighbours to 0, while
its old peer ratio (0.925–1.177) was below 1.397.

| ID | DC kW | Maximum ratio | Overall before → after | Data findings before = after |
| --- | ---: | ---: | --- | --- |
| 14515 | 5.30 | 0.963849 | HOLD → HOLD | I, C, N |
| 14517 | 5.13 | 0.960078 | HOLD → HOLD | I, C, N |
| 14522 | 10.56 | 0.959981 | HOLD → HOLD | C, N |
| 14523 | 6.91 | 0.894486 | HOLD → HOLD | I, C, N |
| 14527 | 4.88 | 1.241455 | HOLD → HOLD | I, C, N |
| 14530 | 6.94 | 1.023040 | HOLD → HOLD | I, C, N |
| 14531 | 5.40 | 0.937870 | HOLD → HOLD | I, C, N |
| 14532 | 3.77 | 1.066658 | HOLD → HOLD | I, C, N |
| 14535 | 7.21 | 0.986117 | HOLD → HOLD | I, C, N |
| 14536 | 7.86 | 1.196501 | HOLD → HOLD | C, N |
| 14539 | 8.11 | 0.835746 | HOLD → HOLD | C, N |
| 14540 | 8.05 | 1.081031 | HOLD → HOLD | C, N |
| 14544 | 3.78 | 1.061323 | HOLD → HOLD | I, C, N |
| 14546 | 5.06 | 1.115988 | HOLD → HOLD | C, N |
| 14550 | 2.86 | 1.097483 | HOLD → HOLD | I, C, N |
| 14552 | 10.71 | 0.939683 | HOLD → HOLD | I, C, N |
| 14556 | 3.00 | 1.072667 | HOLD → HOLD | C, N |
| 14557 | 5.24 | 1.048664 | HOLD → HOLD | I, C, N |
| 14559 | 2.95 | 1.023356 | HOLD → HOLD | I, C, N |
| 14562 | 2.54 | 1.163622 | HOLD → HOLD | I, C, N |

Each new peer HOLD was treated as a candidate alarm and checked against the
hash-matching raw file and capacity metadata. The audit below gives a raw
timestamp gap per ID (physical row numbers include the header), together with
all unusable/absent slots in the unchanged 8,928-slot month. It is based on raw
readings, not inferred from “unaltered” or from the new HOLD alone.

| ID | Usable / 8,928 | Absent or unusable slots | Raw rows spanning first gap | May day and raw clock jump | Missing slots in that gap |
| --- | ---: | ---: | --- | --- | ---: |
| 14515 | 5,217 | 3,711 | 16766 → 16767 | 01: 02:40 → 12:55 | 122 |
| 14517 | 5,160 | 3,768 | 16763 → 16764 | 01: 02:40 → 13:00 | 123 |
| 14522 | 5,110 | 3,818 | 16416 → 16417 | 01: 02:35 → 13:05 | 125 |
| 14523 | 5,394 | 3,534 | 17239 → 17240 | 01: 02:50 → 12:45 | 118 |
| 14527 | 5,356 | 3,572 | 17278 → 17279 | 01: 02:50 → 12:45 | 118 |
| 14530 | 5,232 | 3,696 | 16852 → 16853 | 01: 02:40 → 12:55 | 122 |
| 14531 | 5,370 | 3,558 | 17346 → 17347 | 01: 02:50 → 12:45 | 118 |
| 14532 | 5,319 | 3,609 | 17059 → 17060 | 01: 02:50 → 12:55 | 120 |
| 14535 | 5,233 | 3,695 | 16881 → 16882 | 01: 02:40 → 12:55 | 122 |
| 14536 | 5,052 | 3,876 | 16230 → 16231 | 01: 02:30 → 02:40 | 1 |
| 14539 | 5,104 | 3,824 | 16401 → 16402 | 01: 02:35 → 13:10 | 126 |
| 14540 | 5,053 | 3,875 | 16215 → 16216 | 01: 02:35 → 13:10 | 126 |
| 14544 | 4,827 | 4,101 | 17428 → 17429 | 01: 02:50 → 12:50 | 119 |
| 14546 | 5,203 | 3,725 | 16608 → 16609 | 01: 02:40 → 13:00 | 123 |
| 14550 | 5,298 | 3,630 | 17069 → 17070 | 01: 02:50 → 12:55 | 120 |
| 14552 | 5,055 | 3,873 | 16174 → 16175 | 01: 02:30 → 02:40 | 1 |
| 14556 | 4,987 | 3,941 | 15928 → 15929 | 01: 02:35 → 13:25 | 129 |
| 14557 | 5,375 | 3,553 | 17246 → 17247 | 01: 02:50 → 12:45 | 118 |
| 14559 | 5,159 | 3,769 | 17060 → 17061 | 01: 02:50 → 12:55 | 120 |
| 14562 | 5,138 | 3,790 | 16526 → 16527 | 01: 02:35 → 13:00 | 124 |

**Classification for each of these 20 new check-level HOLDs:** evidence
unavailable because of **confirmed input coverage defects** in its peer cohort,
not a newly asserted physical fault or a new yield false alarm. Every potential
neighbour fails DATA_COMPLETENESS on its actual missing/unusable records. Across
the fleet there are **74,918 absent/unusable slots out of 178,560**, including
90 negative sentinel cells; four additional blank source cells were already
omitted by the original mapper (two each on 14523 and 14562). Negative cells
stay in the mapped CSVs and remain unusable at intake. The source clock/physical
causes and existing night-output findings remain unresolved. Capacity fields
match the pinned metadata for every ID; changing capacity would not supply any
missing interval. There are **zero newly added data findings**. These evidence
holds should not be counted as 20 confirmed physical-fault detections, or as
20 false positives on independently healthy systems.

### Twenty daily-rollup systems, January 2025, 1,440-minute cadence

Every row remains HOLD individually and in the fleet. Findings are unchanged,
CAPACITY_BOUND passes, and the insufficient peer comparisons remain unavailable.
Repeated-day/night/copy evidence is also insufficient at this resolution; no
finding is not a healthy-system label.

| ID | DC kW | Maximum daily ratio | Overall before → after | Data findings before = after |
| --- | ---: | ---: | --- | --- |
| 10000 | 5.85 | 0.100078 | HOLD → HOLD | None |
| 10014 | 6.00 | 0.231840 | HOLD → HOLD | None |
| 10017 | 7.20 | 0.121950 | HOLD → HOLD | None |
| 10020 | 6.525 | 0.119553 | HOLD → HOLD | None |
| 10021 | 6.72 | 0.202877 | HOLD → HOLD | None |
| 10022 | 6.525 | 0.119553 | HOLD → HOLD | None |
| 10034 | 4.41 | 0.134146 | HOLD → HOLD | None |
| 10046 | 8.82 | 0.171807 | HOLD → HOLD | None |
| 10053 | 6.58 | 0.144921 | HOLD → HOLD | None |
| 10058 | 8.10 | 0.187078 | HOLD → HOLD | None |
| 10060 | 2.25 | 0.186148 | HOLD → HOLD | None |
| 10081 | 4.40 | 0.192945 | HOLD → HOLD | C |
| 10083 | 4.59 | 0.199664 | HOLD → HOLD | None |
| 10085 | 6.72 | 0.198202 | HOLD → HOLD | None |
| 10087 | 4.335 | 0.151730 | HOLD → HOLD | None |
| 10089 | 14.40 | 0.249734 | HOLD → HOLD | None |
| 10094 | 6.37 | 0.088789 | HOLD → HOLD | None |
| 10099 | 4.14 | 0.101610 | HOLD → HOLD | None |
| 10106 | 5.04 | 0.165675 | HOLD → HOLD | None |
| 10108 | 8.16 | 0.195920 | HOLD → HOLD | None |

### Earlier System 4 reference: not a fully specified screen input

The committed [paired one-minute source data](research/data/external_engines/e6e_pvdaq_system4_paired_minutes.csv.gz)
contains 19,693 selected paired averages from June 10–16 in 2019 and 2020.
Its gzip and decompressed SHA-256 values match the committed source manifest:
`72528cd50414ed26315a2939c069645acfaeb9a27d0aa5d51e67c4022cf929c5` and
`e31588fca7cbd4a23094b8468261e3a5b4098eeb4bb75f5c74ebdc64a7daaa49`.
No re-download of this committed input is needed. The original dictionary's AC
metric 315 is an average in W; the maximum in this **paired subset** is
**948.8238 W**, at **2019-06-11 19:10 UTC**, divided by the documented **1.0 kW
DC** array gives **0.9488238**. Its five 200 W modules support that DC definition.

The original inverter metadata leaves interval alignment blank. No interval-start
convention, full native month, or completeness is invented for a CLI verdict.
Thus System 4 is **not screened**, with no old/new status asserted, and its
paired-subset ratio is excluded from both the 52-system distribution and the
32-system native-subdaily distribution. This is a disclosed input limitation,
not an attempted screen that passed. The selection-only paired subset also
cannot establish the maximum of all original AC observations at System 4.

## Planted faults: catches and misses

The original plant bytes and pre-#176 results reproduce PR #174 exactly. A
catch requires a **new data finding relative to that base's unchanged control**.
The existing 4901 completeness finding, missing peers, unavailable copied-series
comparison and overall HOLD never count as catches. Neither base gains a
CAPACITY_BOUND finding; maxima remain 0.766137 (2107) and 0.926598 (4901) in all
the tested variants. All old/new overall statuses are HOLD → HOLD.

| Fault type | 2107 placement | 4901 placement | Before on each → after on each | New finding on each |
| --- | --- | --- | --- | --- |
| Copied day | Oct 1 → Oct 2; 96 readings | Sep 4 → Sep 9; 1,440 readings | Caught → Caught | REPEATED_DAYS, metric 1 |
| Positive stuck meter, 2 h | Oct 1 08:00–10:00; 8 readings | Sep 4 06:37–08:37; 120 readings | Caught → Caught | DAYLIGHT_FLATLINE, longest run 8 / 120 |
| Positive stuck meter, 6 h | Oct 1 08:00–14:00; 24 readings | Sep 4 06:37–12:37; 360 readings | Caught → Caught | DAYLIGHT_FLATLINE, longest run 24 / 360 |
| Clock +30 min | All 2,976 timestamps | All 43,149 timestamps | Missed → Missed | None |
| Clock +60 min | All 2,976 timestamps | All 43,149 timestamps | Missed → Missed | None |
| Output −50%, five days | Oct 1–5; 480 readings | Sep 1–5; 7,189 readings, 11 gaps retained | Missed → Missed | None |
| **Added: whole file power ×1000 and capacity ×1000** | All 2,976 rows; 893 → 893,000 kW | All 43,149 rows; 242.5 → 242,500 kW | **Missed → Missed** | **None** |

The additional fault type scales the `kw` column, and hence every interval's
energy, together with `capacity_kw`; it changes no time, cadence, coordinate or
missing interval. The 2107 scaled file still has no data finding. The scaled
4901 file still has only its original 51-gap completeness finding. Exact
metrics, file hashes and classification comparisons are in `plant_comparisons`
in the evidence ledger.

**Demonstrated limit:** the new capacity bound cannot detect a shared scale
error in reported generation and declared capacity. Both normalized capacity
ratios remain unchanged (apart from floating-point rounding), and these
single-site profiles create no new flatline, repeated-day or night finding.
Neither file is cleared overall, but nothing identifies this planted unit error.
Trusted independent capacity/unit provenance is absent from this screen. Peer
and weather evidence for the added case were unavailable/unconfigured; their
ability to resolve this error was not tested.

## Reproduce the study

Run from this checkout root with Node 22+, Python 3 and Matplotlib for the
optional static figure. All writes below stay in this checkout. Omit the
`--archive-root` arguments when archives are unavailable: the restore script
then downloads only missing required objects and rejects any hash mismatch.
It never refreshes the original manifests or selects substitute systems.

```sh
mkdir -p downloads/pvdaq-fixes-recheck/before downloads/pvdaq-fixes-recheck/original
mkdir -p downloads/planted-faults/installed dist/research/tmp
export npm_config_cache="$PWD/downloads/planted-faults/npm-cache"
export TMPDIR="$PWD/dist/research/tmp"
export MPLCONFIGDIR="$PWD/downloads/pvdaq-fixes-recheck/mpl-cache"

git archive e1167c44db448ceea0d0ba4bb35c50504a174b6c \
  packages/constraint-core/src packages/policy-lab/bin | \
  tar -x -C downloads/pvdaq-fixes-recheck/before
git archive 592ff5340c83d265eb709dd958d267db94a24d9e \
  packages/constraint-core/src packages/policy-lab/bin | \
  tar -x -C downloads/pvdaq-fixes-recheck/original

python3 docs/pvdaq-fixes-recheck/restore.py \
  --archive-root ../pl-real-pass-check \
  --archive-root ../pl-pvdaq-subdaily \
  --archive-root ../pl-pvdaq-trial
npm pack ./packages/policy-lab --pack-destination downloads/planted-faults
(
  cd downloads/planted-faults/installed
  npm init -y
  npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.1.tgz
)
python3 docs/pvdaq-fixes-recheck/plants.py
node docs/pvdaq-fixes-recheck/replay.mjs
python3 docs/pvdaq-fixes-recheck/audit.py
python3 docs/pvdaq-fixes-recheck/summarize.py
```

The plant wrapper runs the original installed CLI commands:
`npx --no-install policy-lab screen INPUT.csv --out REPORT.json`.
The comparison runner executes each archived/current source CLI as
`node CHECKOUT/packages/policy-lab/bin/screen.mjs INPUT.csv --out REPORT.json`.
It runs 52 individual and six fleet comparisons, the 16 original-cohort
reproductions, 12 original plant comparisons and two added plant comparisons.
Every comparison invocation writes a report and returns exit 2; the installed
example retains 10 PASS / 2 HOLD. Output paths, hashes and metrics are retained
in the evidence. Commands were invoked through the required RTK proxy; this
does not change the underlying commands above.

## Validation and remaining limits

Surface integrity and project preflight **pass**. The core suite passes
**249/249**, the package suite **65/65**, and `test-node/*.test.mjs` **72/72**.
The `.js` node suite has **453 pass, 3 fail, 2 optional skips** out of 458.
The raw-source/plant audits and all study assertions pass. Report table values
for all 52 systems were checked against the audited evidence.

**The complete requested check exits 1 under this job's worktree-only write
restriction.** With `TMPDIR="$PWD/dist/research/tmp"`, three existing
`test-node/espi_import.test.js` tests fail because
`policy_lab_espi_import.py` refuses private-reading output anywhere inside the
source-code distribution. The tests normally use an external OS temporary
directory. No external temporary files were created to bypass the job's write
restriction; no test, source guard or threshold was relaxed. This is a
validation-environment limitation, not an asserted passing scheduler check.

Initially the root dependencies were absent. `npm ci --no-audit --no-fund`
restored the committed lockfile dependencies and applied the repository's
existing pinned dependency backports, without changing tracked package files.
The first in-worktree temporary root (`.dispatch/tmp`) also triggered the
private-evidence tests' location guard; using their permitted ignored
`dist/research/tmp` resolves those failures, leaving the three ESPI failures.
The scheduler can independently evaluate the unchanged test command under its
own temporary-directory policy.

The exact required command was run (after exporting the in-worktree `TMPDIR`
and npm cache described above):

```sh
node --test packages/constraint-core/test/*.test.mjs >/dev/null && npm --prefix packages/policy-lab test >/dev/null && node --test test-node/*.test.js >/dev/null && node --test test-node/*.test.mjs >/dev/null && test -s docs/PVDAQ_FIXES_RECHECK.md && git diff --quiet origin/auto/pl-bad-pass-fixes-20261113 -- packages/constraint-core/src
```

The source-diff and nonempty-report checks also pass when run independently.

No configured threshold was tuned. Existing threshold objects, existing check
thresholds, and threshold review fields reproduce before/after; the only new
review row is the already-implemented fixed `dc_ac_capacity_margin=1.5`.
The completeness minimum remains 0.95 with zero missing intervals required,
flatline length 6, peer ratio 1.397, minimum peers 10, night allowance
`0.2/30.4` kWh/kW/day and weather unconfigured. No canonical project surface
changed, so no surface-definition update is warranted.

These selected, partly defective exports supply **observed headroom**, not
calibration of 1.5 over independently healthy equipment. There are no new
capacity alarms to adjudicate, no physical health labels, and no new qualifying
ten-complete-peer real fleet. The real-data replay therefore does not establish
precision, population sensitivity, a false-alarm probability, healthy-system
coverage across seasons, or real-field fault detection. Existing source time
ambiguity, signed AC versus gross generation and daily-rollup provenance remain
unresolved. R4 monetary performance remains UNTESTED.

No owner decision is needed to record the empirical results. A passing full
test run needs a scheduler/owner-approved temporary-output policy compatible
with the ESPI tests; this unattended run does not authorize outside-worktree
writes. Establishing a calibrated
margin, independently verified capacity/units, resolved source clocks or a
different peer/evidence policy would require separate evidence and separate
work; this replay makes no such change.
