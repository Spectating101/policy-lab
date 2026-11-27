# E6c — Same-year German solar weather, wholesale capture and hypothetical offtake

**2026-10-20, isolated research candidate. Source-pinned, executed with PySAM; not a named operator/site or commercial launch.**

## What changes from E6b

The previous E6b first-party PySAM model used **fabricated yearly irradiance**. E6c replaces this with actual **2025 ERA5 historical meteorological reanalysis**, retrieved via the Open-Meteo historical weather API for an unnamed 50°N, 10°E representative German grid cell, including hourly GHI, DNI, DHI, 2m temperature and 10m wind. The input source includes all 2025 hourly data plus 1 January 2026 to correctly align *trailing-hour* irradiance values to their original 2025 intervals.

This is real historical **weather reanalysis**, which itself is an estimated weather field built from assimilation/modeling; it is **not actual measured on-site solar irradiance or project electricity output**. No physical power system is named, owner contacted, private records requested, or original capital structure known.

German 2025 wholesale **SMARD 4169 DE-LU** day-ahead prices are independently source-pinned, and 2025 German actual solar production remains the aggregate SMARD series for context, not an individual project calibration.

### Publisher data provenance

- Source Open-Meteo historical API: https://open-meteo.com/en/docs/historical-weather-api
- ERA5 API request:
  https://archive-api.open-meteo.com/v1/archive?latitude=50&longitude=10&start_date=2025-01-01&end_date=2026-01-01&hourly=shortwave_radiation%2Cdirect_normal_irradiance%2Cdiffuse_radiation%2Ctemperature_2m%2Cwind_speed_10m&timezone=GMT&models=era5&wind_speed_unit=ms
- Retrieved 8784 source hours (2025 plus 2026 Jan 1, all populated); 8760 hourly market intervals aligned; 2025-01-01 00:00 market hour takes the ERA5 2025-01-01 01:00 reading because its irradiance is a preceding-hour mean.
- Exact frozen original JSON: docs/research/data/external_engines/e6c_open_meteo_era5_2025_raw.json
- SHA-256: c04dd6c1be5f94a97d2c8e4a0544d8497cb711a7892bd46709c7b04946e1ed85
- SMARD 2025 original CSV: docs/research/data/smard_de_2025_hourly.csv
- SHA-256: 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6
- Raw ERA5 provider model ERA5 via Open-Meteo historical API. **Weather data by Open-Meteo.com, CC BY 4.0 data**. API free use is expressly for noncommercial projects; **commercial access and reuse are not assumed**. First-party source code MIT does not replace weather source/API terms.

## Actually executed, source-matched 2025 model

PySAM 7.1.1.post1 PVWatts8, hypothetical **1 MW** grid-cell installation, default generic module/tilt/loss configuration **not calibrated to an installed plant**, with assumed UTC weather time base. No observed owner cash, commissioning date, degradation, curtailment, balancing cost or transmission adjustment. Finance cases are explicit arithmetic sensitivities, not market quotes.

| Measure | E6b synthetic sunlight | **E6c ERA5 historical reanalysis** |
|---|---:|---:|
| Modeled PV 2025 generation | 1,248,300.72 kWh | **1,088,742.51 kWh** |
| Yearly cost at illustrative CAPEX €1.2m, FCR 8%, annual fixed O&M €15k | €111,000 | **€111,000** |
| Simple FCR cost EUR/MWh | €88.92 | **€101.95** |
| E6c annual 2025 PV output-weighted German day-ahead market price | n/a | **€47.07/MWh** |
| E6c annual model PV × historical spot gross exposure | n/a | **€51,247.16** |
| E6c modeled PV energy in negative wholesale-price hours | n/a | **24.44%** |

The **roughly 12.8% difference in modeled annual energy** produces a **roughly 14.7% increase in the simple modeled cost per MWh**, with all else fixed. This is a site/weather assumption sensitivity, not proof that the new model predicts a real German solar plant more accurately.

The 2025 **wholesale-weighted model capture €47.07/MWh** is considerably below **€101.95/MWh** simple modeled cost under these assumptions. This **does not establish** actual solar project NPV, profitability, subsidy-adjusted revenue, or the economics of other installations.

### Illustrative fixed take-as-produced offtake

Assume *all* modeled output is purchased at one invented constant price; no shaping/hedging costs, price-dependent dispatch, basis risk, network fees, taxes, debt, negative-price clauses or subsidy.

| Hypothetical off-take EUR/MWh | Model annual gross EUR | Gross minus simple €111k yearly FCR/O&M |
|---|---:|---:|
| €35 | €38,105.99 | −€72,894.01 |
| €55 | €59,880.84 | −€51,119.16 |
| €75 | €81,655.69 | −€29,344.31 |
| Unhedged 2025 historical spot shape | €51,247.16 | −€59,752.84 |

**These are not verified PPA prices or actual investment cash flows.** They deliberately exclude subsidies, finance, taxes, tax shields, losses, negative-price amendments and local revenue constraints.

### Hour-end alignment sensitivity

Open-Meteo documents solar radiation as an **average over the preceding hour**. Correct mapping of irradiance at 01:00 UTC to 00:00–01:00 market hour makes the modeled PV capture price €47.070043/MWh. A naive unshifted interpretation yields €47.704528/MWh, an upward difference **€0.634485/MWh**, plus a separate annual modeled energy difference. This is why source time semantics are part of the auditable modeling input.

## Actual Policy Lab evidence/decision integration

The executable E6c adapter validates SHA-256 for (1) the original ERA5 API response, (2) original SMARD 2025 snapshot, (3) executed PySAM runner and (4) resulting model JSON. It independently verifies arithmetic and declared no-real-income boundaries.

It creates a genuine **NON-METERED** EvidenceEnvelope with zero eligible kWh, one BLOCK diagnostic and **L0** provenance. Two contexts contain the reanalysis-driven generation/capture statistics and the explicitly hypothetical contract/FCR sensitivities, with code/data/model hashes and declared spatial/time semantics.

The **real constraint-core** evaluates all three policies and creates reproducible DecisionResults and receipts:

| Policy | Actual decision | Admitted physical kWh | Why |
|---|---|---:|---|
| LAB-CASE-OPEN-004 | BLOCKED | 0 | No eligible metered surplus; explicit source diagnostic |
| ENERGY-CASE-PILOT-005 | BLOCKED | 0 | Both above plus no signed hardware/assurance |
| ENERGY-CASE-STRICT-006 | BLOCKED | 0 | Pilot blockers plus missing independent corroboration |

Any attempt to create a physical energy claim from these blocked decisions fails. Hash tampering of source/model/context/evidence is rejected. A fixed replay timestamp on receipts is used for deterministic testing, not actual source acquisition or energy-settlement time.

### Usable branch-only research workbench

Open **Verification Hub → 2025 weather** in this *development branch* to:
- inspect ERA5 model energy, market capture, negative price exposure and FCR-based cost;
- **change a hypothetical PPA price** to see scenario arithmetic (a local scratch change, never a new receipt or verified quote);
- select among the three **actually evaluated** blocked Policy Lab policies;
- inspect original evidence/decision/receipt objects in the interactive graph and JSON inspector.

This is **not a new site-data uploader, real contract finance analyzer, production modeling worker or live operator pilot**. Core claim/settlement and on-chain code are unchanged.

## Reproduction

Requires Node 22; Python 3.13 in a separate optional virtual environment with versions from experiments/external_engines/requirements.txt.

    python3 -m venv /tmp/policylab-reanalysis
    /tmp/policylab-reanalysis/bin/python -m pip install -r experiments/external_engines/requirements.txt
    /tmp/policylab-reanalysis/bin/python experiments/external_engines/weather_contract_e6c.py --out /tmp/e6c-physical-replay.json
    cmp /tmp/e6c-physical-replay.json docs/research/data/external_engines/e6c_pv_weather_contract_results.json

    npm run research:external-engines:weather
    npm run research:external-engines:weather-test
    npm --prefix frontend run build
    npm --prefix frontend run test:run

The Node runner regenerates docs/research/data/external_engines/e6c_weather_policy_decisions.json. Only the Python run independently recreates physical and financial modeled outputs. The Node adapter is a source-pinned audit and real Policy Lab evaluator, *not* a Python engine executor.

**Research stop rules:** no site-calibrated PV prediction, actual metered generation, cash contract, customer bill, project ROI, carbon additionality, policy welfare or settlement transaction claimed. The separate German EEG E5 €723,698,918.39 cash-versus-entitlement reporting difference remains unallocated. No correspondence, public deployment, main merge or claim authorization.
