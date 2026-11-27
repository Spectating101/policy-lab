# HS × Policy Lab — Physical-Economy Research Freeze

**ID:** `HS-PL-PHYSICAL-ECONOMY-2026-11-20`
**Status:** FROZEN RESEARCH SNAPSHOT — NOT MERGED, NOT A PRODUCTION RELEASE
**Source of truth:** [`BASELINE.json`](./BASELINE.json), exact pinned Git objects, original file hashes and reproducible tests. This document is the interpretation guide, not empirical evidence itself.

## 1. Frozen sources

| Scope | Immutable source | Draft PR | Findings |
| --- | --- | --- | --- |
| HS witness G0–G4 | [`db2bfe41`](https://github.com/Spectating101/hardware-splicer/commit/db2bfe41e02943e5c46e8bfa5bca9a64b53c2291) | [HS #369](https://github.com/Spectating101/hardware-splicer/pull/369) | Modeled load candidate with original source pinned; software-only evidence acceptance; physical HOLD |
| Policy Lab GB energy economics | [`0339ad41`](https://github.com/Spectating101/solarpunk-coin/commit/0339ad41c9948f0f0f53894b5f94e34ec9db0ce3) | [PL #187](https://github.com/Spectating101/solarpunk-coin/pull/187) | Real operator-published fuel-generation outturn joined to public market-index prices, not realized revenue |

Annotated research tags:

- HS: [`research-snapshot-20261120-hs-witness-g0g4`](https://github.com/Spectating101/hardware-splicer/tree/research-snapshot-20261120-hs-witness-g0g4).
- Policy Lab: [`research-snapshot-20261120-pl-gb-capture`](https://github.com/Spectating101/solarpunk-coin/tree/research-snapshot-20261120-pl-gb-capture).

The tags are **unsigned Git pointers**, not signed attestations or a claim that these branches are protected against rewriting. The 40-character commit IDs and 64-character SHA-256 source fingerprints in the baseline are the actual identity checks.

## 2. Scientific status — do not collapse the categories

**Hardware Splicer:** Original 10 Ω load violates the 2.5 W design limit at corner conditions. The **13 Ω ±1%** candidate (`13R_1pct_TE355013RFT`) has 2.14160839 W modeled worst normal-load power and passes the declared numerical constraints. This does **not** qualify a physical part, thermal mount, source/fuse protection, grounding, calibration or permitted power-on.

| Gate | Status | Missing external evidence |
| --- | --- | --- |
| G0 | `DIGITAL_MODEL_PASS_PHYSICAL_BUILD_HOLD` | Selected and verified actual load, supply, DC fuse+holder, overcurrent/overvoltage and thermal safety |
| G1 | `HOLD_NO_PHYSICAL_EVIDENCE` | Authorized operator, identified instrument serials, independent reference, original acquisition/custody |
| G2 | `HOLD_UNCALIBRATED_REFERENCE` | Shunt/meter traceability, uncertainty budget around 3.58 mV, timebase and valid physical comparison tolerance |
| G3 | `SOFTWARE_FIXTURE_ONLY` | Authenticated G1/G2 observations before a new real-evidence Policy Lab intake |
| G4 | `NOT_ASSESSED` | Actual useful output, electricity costs, invoices, transactions or enforceable rights |

The 183 INA228 rows tested in the HS→Policy Lab link are **synthetic**, not real metrology. The source-coherence false PASS was found and repaired in [HS #365](https://github.com/Spectating101/hardware-splicer/pull/365); internal register-vs-CSV reproducibility does not independently authenticate the device or operator.

**Policy Lab:** 1,490 Great Britain half-hourly settlement periods from 1–31 October 2026, including 50 on the October 25 clock-change day. Published NESO/Elexon FUELHH operational-meter-based aggregate WIND and CCGT production were joined to Elexon APXMIDP price/volume observations.

| Output-weighted market-index statistic | GBP/MWh |
| --- | ---: |
| Equal-period average APX index | **151.409557** |
| Wind-weighted APX index | **138.677208** |
| Gas-CCGT-weighted APX index | **173.613545** |

Wind exposure is **−8.409211%** versus the same-period flat benchmark; CCGT exposure is **+14.664852%**. These are descriptive **market-index exposures, not actual generator sale prices or revenue**. Elexon/NESO's aggregates omit some embedded/non-operationally-metered generation. No claim of causality, asset backing, HS measurement, or independently certified source calibration is justified.

**Source attribution:** Contains BMRS data © Elexon Limited copyright and database right 2026. See [the Elexon BMRS data licence](https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/) and [PL #187 source notice](https://github.com/Spectating101/solarpunk-coin/blob/0339ad41c9948f0f0f53894b5f94e34ec9db0ce3/research/pilots/gb-market-capture/NOTICE.md).

## 3. Related drafts and dependency boundaries

The HS primary dependency chain is **#356 → #358 → #360 → #365 → #369**. The 13 Ω ngspice study [HS #359](https://github.com/Spectating101/hardware-splicer/pull/359) is a **sibling**, not part of that merged chain. Do not silently merge its changes.

[Policy Lab #180](https://github.com/Spectating101/solarpunk-coin/pull/180) is the fixture-intake integration used for the HS→PLRS-6 synthetic replay. [Policy Lab #184](https://github.com/Spectating101/solarpunk-coin/pull/184) is a **synthetic** physical-to-economic accounting pilot; [#182](https://github.com/Spectating101/solarpunk-coin/pull/182) is a provider-reported L0 AI disclosure study. Neither is the external observation used by #187.

All these PRs remain draft/unmerged. No production `CURRENT_SURFACE.json`, runtime protocol, historical SolarPunk token claim or HS operating service is modified by this consolidation.

## 4. Repeatable verification

Nine SHA-256 file fingerprints are pinned in `BASELINE.json` (HS design/campaign/results and PL Elexon original source manifest, normalized CSV and assessment engine/report).

On the Optiplex, against the **exact tagged original checkouts**, the following results were confirmed:

- HS: **19/19** G0–G4 focused checks plus **20/20** raw-register G2 coherence tests; previously **32/32** full witness fixture tests.
- PL Elexon: **15/15** offline source/UTC coverage, price matching, duplicate conflict, tampering, and exact replay tests.
- HS→PLRS-6 historical replay: **183 synthetic** rows, fixture-only result, root `8207a99b8696bad5640764fc1d33333fa8f5fe0c375174776d5bece7b2bb3f38`.
- Both previous specialized PR GitHub Actions workflows passed.
- A separate repository-wide Policy Lab Gitleaks scan had a GitHub **HTTP 403 integration permission error**, not a reported secret. That workflow is **not repaired** by this freeze.

Re-run cross-repository evidence verification *without downloading fresh live data or modifying source objects*:

```bash
python3 docs/research/freezes/hs-pl-physical-economy-2026-11-20/verify_freeze.py --self-check

python3 docs/research/freezes/hs-pl-physical-economy-2026-11-20/verify_freeze.py \
  --hs /PATH/TO/HS-AT-db2bfe41 \
  --pl /PATH/TO/PL-AT-0339ad41 \
  --run-tests
```

`--self-check` validates the **manifest's declared scope and non-promotion constraints only**; it does not inspect source repositories. The second command checks the Git commit/tag identities, each of nine source-file hashes, frozen decision semantics, published GB figures, and runs all applicable offline tests and receipt replays. Neither command controls hardware or establishes external source authenticity.

## 5. Freeze policy / next handoff

1. **Do not edit frozen inputs or mutate original receipts.** A later data revision or physical measurement is a new versioned case and source digest.
2. **Do not auto-merge stacked/sibling PRs or promote a draft into production.** Review hardware protection, calibration, schema compatibility and license attribution separately.
3. **Do not call synthetic data physically measured.** Source hashes are file integrity, not device attestation.
4. **Do not equate the GB market-index calculation with actual sales or causality.** PPA, hedging, dispatch, market structure, curtailment and transaction records remain absent.
5. **Stop generating new synthetic readiness cases for this milestone without a specific new falsification target.** The next substantive HS validation requires a selected qualified instrument and safe bench operator; the next financial-economics validation requires authenticated site-level measurements **and** actual accounting/transaction evidence.

**Overall disposition:** freeze completed as a bounded, reproducible research crosswalk, **not** proof of the energy-as-currency thesis and **not** certification of any physical or financial instrument.
