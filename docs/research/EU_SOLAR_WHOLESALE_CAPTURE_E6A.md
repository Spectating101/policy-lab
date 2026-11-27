# E6a — Germany 2025 solar capture economics: actual wholesale-price exposure

**Primary source: 8,760 observed SMARD UTC-hour records from 2025.** Unlike E5i, this research requires no email correspondence or restricted financial journal. This evidence is **descriptive hourly wholesale accounting**, NOT PV plant revenue, policy causality, social welfare or project investment performance.

## Actual observed source result

| Metric | Germany, calendar 2025 |
|---|---:|
| Mean day-ahead wholesale price (arithmetic hours) | €89.3283/MWh |
| PV-output-weighted day-ahead wholesale price | **€46.0717/MWh** |
| PV capture-to-mean-price ratio | **51.58%** |
| Observed German PV electricity (frozen hourly series) | 73.784 TWh |
| Hours with strictly negative day-ahead prices | 573 / 8,760 = 6.54% |
| Actual PV generation in negative-price hours | **17.807 TWh** |
| PV generation share exposed to negative-hour spot prices | **24.13%** |
| Signed negative-hour PV output × spot price | **−€242.51 million** |

The primary finding is that **6.54% of hours contained 24.13% of recorded photovoltaic output**. That is market-price concentration: increasing clean annual megawatt-hours does not guarantee the same market capture price.

**Source:** Bundesnetzagentur SMARD filter 4169 DE-LU hourly day-ahead EUR/MWh, joined to SMARD filter 4068 DE hourly actual PV MWh. Original full-year CSV is source-pinned at SHA-256 **0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6**. The already-committed manifest contains all four quarterly API URLs. DE production and DE-LU market geography are similar but not strictly identical. Prices and grid-injected generation can be revised after publication.

Germany's [official BNetzA 2025 market statement](https://www.bundesnetzagentur.de/SharedDocs/Pressemitteilungen/EN/2026/20260104_SMARD.html) independently confirms 573 negative-price hours, an approximately €89.32/MWh wholesale mean and 74.1 TWh of grid-fed solar, whereas the present pinned API vintage has 73.784 TWh and €89.3283/MWh. These differences in revision/aggregation definitions are acknowledged and not forced to agree.

## Observed seasonal variation

| UTC 2025 month | Negative-price hours | PV energy in negative-price hours | PV weighted capture €/MWh |
|---|---:|---:|---:|
| January | 14 | 3.48% | 115.56 |
| February | 0 | 0.00% | 110.87 |
| March | 30 | 13.39% | 50.80 |
| April | 75 | 32.59% | 31.36 |
| May | 129 | **43.66%** | **21.67** |
| June | 141 | **46.94%** | **20.07** |
| July | 12 | 5.17% | 59.83 |
| August | 64 | 22.15% | 39.08 |
| September | 60 | 24.48% | 44.29 |
| October | 48 | 8.66% | 71.73 |
| November | 0 | 0.00% | 92.04 |
| December | 0 | 0.00% | 94.51 |

May and June show exceptionally concentrated low-price exposure. July's capture-price rebound despite substantial PV generation warns against inferring a deterministic capacity-to-capture relationship from one weather-dependent year.

## Do not confuse signed price exposure and realizable curtailment savings

PV-output-weighted wholesale-price valuation is the sum of PV MWh times hourly *day-ahead* price. It is not observed cash received by German installations under FIT/MP/CfD/PPA or other contracts; recipients differ by policy vintage, hedge, curtailment eligibility and grid location.

If every 2025 PV MWh in negative-price hours were deleted from this fixed historical price array, **17.807 TWh** of grid generation would be lost from the fictitious accounting vector and a **−€242.51m** signed price-times-energy term would disappear. It would be **incorrect to call the accounting change an achievable trading profit or a social saving**: prices would respond to supply changes; market volume, demand, replacement generation, balancing and the displaced renewable electricity's opportunity value all matter. No actual curtailment, battery dispatch, price feedback, subsidies or emissions effects are modeled.

The entire source is the actually recorded hourly PV generation, not unconstrained solar potential. Negative prices do not prove energy was wasted, nor that all PV generators were paid negative prices.

## Cross-country comparability

The earlier E2 Germany–Spain results cover June 2025 only. Their Spanish source is Fraunhofer Energy-Charts *aggregate solar* rather than verified photovoltaic-only production, and the Spanish market price source is OMIE. Therefore the full-year 2025 Germany PV metrics cannot yet fairly be compared with a one-month Spanish solar figure, or interpreted as market-design causality.

## Code and source audit

- Retained primary hourly CSV: docs/research/data/smard_de_2025_hourly.csv
- Retained manifest with publisher URLs, license and source acquisition: docs/research/data/smard_de_2025_annual_manifest.json
- New strict source validator: scripts/lib/renewables_solar_capture_e6a.mjs
- Reproducible report: scripts/renewables_solar_capture_e6a.mjs
- Outputs: docs/research/data/europe_de_2025_e6a_capture_outputs/solar_capture_2025.json and solar_capture_report.md
- Tests: test-node/renewables_solar_capture_e6a.test.js

Under Node.js 22, use:

    npm run research:europe:solar-capture
    npm run research:europe:solar-capture-test

Checks include original CSV digest, year/coverage, exactly 8,760 UTC hours, independent existing E1 market analyzer cross-check, monthly/quarterly and price-bin closure, signed positive/negative value identity, and rejection of source tampering, time omissions and unsupported causal claims.

**Research disposition:** market-value risk is observable with public sources. A causal effect of renewable deployment on prices, household distributional incidence, storage profitability, marginal system value or PV bankability is **not established**.

**Next public-data stage:** gather same-definition 2024 hourly prices and PV output and compare 2024–2025 capture changes, with weather and installed generation-capacity as confounders. The E5 financial cash/recipient difference of **€723.70 million remains unallocated**, and proceeding on E6 does not require sending any messages about E5.
