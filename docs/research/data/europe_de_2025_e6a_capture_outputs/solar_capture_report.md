# E6a — Actual 2025 German photovoltaic wholesale-value exposure

**Observed public 8,760-hour Bundesnetzagentur/SMARD data. Descriptive, noncausal, and NOT generator bank receipts.**

The year-long 2025 SMARD feed provides actual German PV generation (SMARD 4068 DE) and day-ahead price (SMARD 4169 DE-LU) for every UTC hour. The price and generation have related but **not identical geographical coverage**, and both may be revised after publication. Original observation snapshot SHA-256 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6.

## Main 2025 numerical finding

| System measure | Value |
|---|---:|
| Yearly hours of observed source | 8,760 |
| Average day-ahead price | €89.33/MWh |
| PV-generation-weighted day-ahead price | **€46.07/MWh** |
| PV capture price / average price | **51.58%** |
| PV grid-reporting total in analyzed hourly snapshot | 73.784 TWh |
| Day-ahead negative-price hours | 573 (6.54%) |
| PV electricity generated during negative-price hours | 17.807 TWh |
| Share of PV source energy in those hours | **24.13%** |
| Ex-post negative-hour PV × price exposure | €-242,512,932.29 |

Hourly price exposure is Σ(hourly day-ahead € per MWh × actual hourly German solar MWh), not sale proceeds, subsidies, customer bills or the cash economics of individual plants.

## Seasonal decomposition (UTC month)

| UTC month | Negative-price hours | PV energy TWh | PV energy in negative hours | PV capture €/MWh | Average market €/MWh |
|---|---:|---:|---:|---:|---:|
| 2025-01 | 14 | 1.627 | 3.48% | 115.56 | 114.32 |
| 2025-02 | 0 | 3.019 | 0.00% | 110.87 | 128.51 |
| 2025-03 | 30 | 6.906 | 13.39% | 50.80 | 94.69 |
| 2025-04 | 75 | 8.951 | 32.59% | 31.36 | 77.93 |
| 2025-05 | 129 | 10.217 | 43.66% | 21.67 | 67.32 |
| 2025-06 | 141 | 10.536 | 46.94% | 20.07 | 64.03 |
| 2025-07 | 12 | 9.056 | 5.17% | 59.83 | 87.79 |
| 2025-08 | 64 | 9.672 | 22.15% | 39.08 | 76.94 |
| 2025-09 | 60 | 6.436 | 24.48% | 44.29 | 83.53 |
| 2025-10 | 48 | 3.643 | 8.66% | 71.73 | 84.35 |
| 2025-11 | 0 | 2.211 | 0.00% | 92.04 | 101.93 |
| 2025-12 | 0 | 1.509 | 0.00% | 94.51 | 93.43 |

## Wholesale-price condition — partition of the same source hours

| Price band | Hours | PV energy TWh | Source PV×price market exposure (€) |
|---|---:|---:|---:|
| negative | 573 | 17.807 | -242,512,932.29 |
| zero_to_25 | 638 | 13.729 | 87,423,561.95 |
| 25_to_50 | 307 | 5.463 | 206,288,574.54 |
| 50_to_100 | 3732 | 25.904 | 2,008,926,222.06 |
| 100_plus | 3510 | 10.881 | 1,339,218,151.23 |

## Why this matters — and why it cannot be used as a financial claim

Negative wholesale prices occupied only 6.54% of hours, but represented 24.13% of the measured PV energy volume. This is a **generation-price coincidence measurement**, indicating solar market-value concentration risk and helping frame flexibility research. It does **not** prove the incremental cost of another PV installation or a causal relationship between solar penetration and price.

A simple ex-post screen dropping every PV MWh during negative-price hours would omit 17.807 TWh of electricity and mechanically remove €242,512,932.29 of negative signed market valuation. This is **only an accounting thought experiment at fixed historical prices**. It is *not* dispatchable storage, wind/PV curtailment actually observed, a realizable profit opportunity, or society saving those euros. Any such action changes system-wide output and potentially prices and creates energy-opportunity costs.

Crucially, the 2025 German market statistic can be cross-checked with the Bundesnetzagentur’s official annual report: it published **573 negative-price hours**, an average 2025 day-ahead price around €89.32/MWh, and **about 74.1 TWh** of PV grid feed-in, while this separately frozen API vintage contains 73.784 TWh. The small difference reflects potentially differing source vintages/coverage and must not be artificially normalized away. Official report: https://www.bundesnetzagentur.de/SharedDocs/Pressemitteilungen/EN/2026/20260104_SMARD.html

## Existing cross-country comparison restriction

E2 already examined **June 2025 Germany versus Spain** and found that the Spanish market capture comparison uses Fraunhofer Energy-Charts *aggregate solar*, not independently verified PV-only, and covers only one month. We therefore **do not** compare 2025 full-year German PV capture against a June Spanish figure or infer market design causality. A later Spain 2025 full-year same-definition study is a separate data-sourcing gate.

## Source replay, data and verification

- Inputs: docs/research/data/smard_de_2025_hourly.csv and smard_de_2025_annual_manifest.json (source-pinned 8,760 UTC hours).
- Calculations: scripts/lib/renewables_solar_capture_e6a.mjs, runner scripts/renewables_solar_capture_e6a.mjs.
- Output JSON: docs/research/data/europe_de_2025_e6a_capture_outputs/solar_capture_2025.json, this report beside it.
- Tests include record validity, strict SHA-256, full UTC hour continuity, independent capture/stat checks, source bounds, partition closure and explicit non-inferences.

    npm run research:europe:solar-capture
    npm run research:europe:solar-capture-test

**No §51 EEG subsidy entitlement, dispatch, plant-level realized financial return, additionality, carbon impact, market-price causation, or R4 monetary claim is established.** The frozen source data, while real 2025 observations, are not a market-equilibrium simulator.
