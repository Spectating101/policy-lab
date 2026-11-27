# E6f — PVDAQ System 4 external ERA5 weather-only, different-season held-out test

**20 October 2026 · Draft research, not deployed or merged, no operator-signed metering/financing certification.**

## The question

The E6e research achieved a +2.44% held-out energy bias when predicting 2020 June AC output from **the installation's own contemporaneously measured plane-of-array irradiance and module temperature**. That validated only PVWatts electrical conversion conditional on the actual sensors; it did not validate independent weather-based photovoltaic yield prediction.

**E6f removes those on-site physical inputs.** The same fixed 1 kW PV system is modeled using **external retrospective ERA5 weather reanalysis only**, then scored against the real original PVDAQ inverter AC observations. We choose a newly unseen **September 10–16, 2020** week to test a different season.

This test deliberately allows a negative result.

## Protocol integrity and independence

- **Separate frozen protocol git commit da79fb7**, created before retrieving or examining PVDAQ September 2020 AC data. Protocol: docs/research/PVDAQ_SYSTEM4_WEATHER_ONLY_PROTOCOL_E6F.md.
- Prior June 10–16, 2020 data **already examined under E6e** and used only as a reference comparison, not for refitting.
- Site: official DOE/NLR PVDAQ System 4 (NREL x-Si-1), Golden Colorado, 39.7406 N, -105.1774 W, elevation 1795.3 m, five Sanyo 200W modules, fixed south at 40 degrees, 1kW DC.
- Exact original source daily Parquet: fourteen original DOE/OEDI files, seven dates in June and seven in September 2020, stored only outside Git at /tmp/policylab-e6f-weather-only/pvdaq. All S3 object paths, original byte sizes and SHA-256 values are in docs/research/data/external_engines/e6f_pvdaq_weather_inputs/source_manifest.json.
- Original source **AC power only** (PVDAQ metric 315) extracted as 1-minute readings with exact source UTC timestamps; matched source-derived deterministic compressed gzip CSV stored in this branch. Site POA (313), module temperature (321), DC power (314) never used in prediction.
- Historical weather: Open-Meteo ERA5 retrospective reanalysis, two original frozen API response JSONs, hourly **GHI, DNI, DHI, 2m ambient air temperature and 10m wind**, originally requested at official 39.7406 N, -105.1774 W, weather source grid reported rounded 39.75/-105.25. **ERA5 is not a day-ahead forecast and is not a physical onsite pyranometer**. Solar radiation values represent *the preceding hour*: weather h+1 pairs with the PVDAQ interval beginning h.
- Open-Meteo historical weather documentation: https://open-meteo.com/en/docs/historical-weather-api . Attribution: Weather data by Open-Meteo.com; CC BY 4.0 data, free-tier API non-commercial. Source ownership and commercial reuse permissions must be reviewed separately.
- PVDAQ official source: https://data.openei.org/submissions/4568 . Public data availability does not establish an independently signed utility revenue meter.

### Actual source coverage

| Held period | Expected 1-minute AC readings | Original measured readings | Coverage | Invented/interpolated |
|---|---:|---:|---:|---|
| **2020 June 10–16 (seen comparator)** | 10,080 | 9,653 | **95.7639%** | **0** |
| **2020 September 10–16 (untouched season holdout)** | 10,080 | 10,080 | **100.0000%** | **0** |

All 14 original source Parquet object SHA values and two original weather JSON SHA values are pinned. Source manifest SHA-256 cce66d9158686c9c378480c3a45b611f9544860befce0f1b6100a131c0844e81. Original frozen weather June SHA-256 883f26921ba7e0b823406a263efae2805d28546971469be9607659a81f0441e6 and September ded0d4480b64aab4338eef91c7da50ca63c335e86c91184d1eecfc1048692c7a. Measured minute gzip June SHA-256 e6194084f705981617a87376f803a84add032a4c15490e4f3be1f05e06e9ad0a; September 2775c4b65f6eef625eb9d2eef22c500c23d0d500573ab1083266304d94aa57cf.

The original daily Parquet is not bundled with the repo; independent re-download requires external source access. The source extracts, hashes, downloaded original weather JSON and replaying model code are committed.

## Exactly frozen physical model

Using pvlib 0.13.1:
1. Compute site solar position at the midpoint of each UTC clock hour.
2. Transpose ERA5 hourly DNI, DHI and GHI to 40-degree south-facing plane-of-array irradiance using isotropic sky assumptions.
3. Estimate cell temperature from **ERA5 air temperature and wind** with fixed Faiman coefficients u0=25, u1=6.84, not measured facility module temperature.
4. PVWatts DC: capacity 1000 W, temperature coefficient −0.0045 per °C. PVWatts inverter: nominal η=96%, assumed nameplate 1000 W.
5. **Primary reference loss 14.0757% unchanged from E6e**; mandatory **zero-loss** alternative reported separately.
6. Compare modeled hourly AC W, constant across each source hour, on **exact original minute timestamps** carrying recorded AC power. Sum both modeled and observed AC minute watts /60000 to matched-minute kWh. Do not impute outages and do not extrapolate to a full year.
7. Daylight metric: mean absolute error on original recorded minutes when external ERA5 GHI for that matched hour is >=50 W/m², not site sensor irradiance. No training, source-value lookups or holdout-dependent coefficient selection.

The research decision threshold, frozen with the dates and code parameters, is **absolute seven-day energy bias <=15% AND nameplate-normalized daylight MAE <=15%**, subject to >=90% total coverage and at least 6/7 days >=85% coverage. These are researcher-chosen diagnostic thresholds, not PV industry model certification or commercial-financing standards.

### Actual results: original primary, no weather-hour shift

| Model and period | Observed AC kWh, actual sampled minutes | Weather-only modeled AC kWh, same minutes | Bias | Daylight MAE | Screen |
|---|---:|---:|---:|---:|---|
| 2020 June seen, fixed 14.0757% loss | **35.381** | **37.994** | **+7.38%** | **87.14 W** | Pass |
| 2020 June seen, zero-loss sensitivity | 35.381 | 44.244 | **+25.05%** | 107.00 W | Fail |
| **2020 September untouched season, fixed 14.0757% loss** | **34.745** | **40.232** | **+15.79%** | **113.72 W** | **FAIL** |
| 2020 September untouched, zero-loss sensitivity | 34.745 | 46.757 | **+34.57%** | 153.25 W | Fail |

**The original committed primary September scenario fails the frozen 15% absolute energy-bias limit.** Do not call this a successful independent weather-based generalization test. It misses the criterion by 0.79 percentage points. The 113.72 W daylight MAE is 11.37% of nameplate and meets that separate error criterion; both are required.

**Timing sensitivity, NOT model tuning:** A retrospective shift of the hourly weather alignment by minus one hour reduces September energy bias to **+12.47%** and produces a passing research screen. A +one-hour shift produces **+14.49%**. These are **diagnostic alternatives**, calculated after the primary result. They cannot retroactively replace the committed h+1 preceding-hour primary alignment or be used to claim the holdout passed. In fact the minus-one-hour model's daylight MAE worsens from 113.72 W to **120.59 W**; shift effects are not an unconditional improvement.

### Comparison to earlier evidence

- E6e (2020 June, actual source irradiance + actual source module temperature): fixed-loss **+2.44% energy bias**, 21.04 W daylight MAE across its original sensor-paired sample.
- E6f (2020 June, external ERA5 reconstructive weather only): **+7.38% energy bias**, 87.14 W daylight MAE across original measured AC minutes.
- E6f **new September**: **+15.79%**, 113.72 W daylight MAE. There is no prior separately frozen E6e sensor-conditioned September score.

Direct MAE comparisons between E6e and E6f have different daylight filter definitions and matched-source populations; treat relative values as directional, **not a mathematically exact controlled decomposition** of error.

This separation shows where product capability still falls short: *electrical conversion with measured facility inputs is easier than reconstructing site irradiance from independent gridded weather.* Site-level uncertainty, ERA5 spatial grid, transposition and cloud fields, temperature, module health and clipping may drive discrepancies. There is no evidence from these two seven-day windows alone that any single factor explains the miss.

## Real Policy Lab accountability and workbench

The E6f source and output undergo original SHA-256 validation and unit checks; the real constraint-core creates a research-only **EvidenceEnvelope** with:
- **L0 provenance**, **0 eligible energy kWh**, two BLOCK diagnostics (external-weather September model validation fail; no signed source/contract), one warning (retrospective ERA5 and missing June minutes);
- two independent context manifests, one per evaluated month, preserving original source object hashes, modeled/observed energy and timestamp sensitivities;
- actual canonical **LAB-CASE-OPEN-004, ENERGY-CASE-PILOT-005, ENERGY-CASE-STRICT-006** decisions, all **BLOCKED** at zero eligible energy, and original deterministic receipts.

Changing a model or result hash, modifying an evidence/context after hash creation, or attempting energy-claim issuance from a blocked decision is rejected.

Read-only frontend on isolated branch: **Verification Hub → Weather-only holdout**. Displays June/September, primary/zero-loss/±1h alternatives, original source minute counts, error and research screen, explicit failed holdout status, original policy blockers, evidence graph and receipt JSON. No live asset imports, claim issuing or public deployment.

## Reproduction

From repo root, Python 3.13 isolated environment containing pvlib 0.13.1 (same as E6e):

    /tmp/policylab-extengines-py313/bin/python experiments/external_engines/pvdaq_e6f_weather_only.py --out /tmp/e6f-physics-replay.json
    cmp /tmp/e6f-physics-replay.json docs/research/data/external_engines/e6f_pvdaq_weather_only_results.json

    npm run research:external-engines:pvdaq-weather
    npm run research:external-engines:pvdaq-weather-test
    /tmp/policylab-extengines-py313/bin/python -m unittest discover -s experiments/external_engines -p 'pvdaq_e6f_weather_only_test.py'

To re-download and verify all original external API and raw OEDI daily Parquet files (noncommercial source usage; raw outside Git):

    /tmp/policylab-extengines-py313/bin/python experiments/external_engines/pvdaq_e6f_acquire.py

Re-acquisition of the same API endpoints may yield different server serialization or ERA5 updates; compare original saved source SHA fingerprints and disclose drift rather than replace the pinned historical result.

**No merged code, site-owner contact, on-chain issuance, source-license clearance, actual cash receipts, bankable financial return, or official approval.** The earlier German EEG €723.70m cross-basis accounting difference remains separately unresolved.
