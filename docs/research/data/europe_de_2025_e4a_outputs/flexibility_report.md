# E4a — Germany 2025: earlier flexible electricity consumption versus battery-supplied fixed demand

**Interpretation: ex-post wholesale-cost counterfactual, NOT observed bill saving, actual capacity value, or recommended capital investment.**

Each of the 365 UTC days contains a synthetic **1 MWh** electricity-consuming task originally required at **18:00 UTC**. The workload may instead be finished earlier before that deadline, or an AC-coupled grid battery may charge earlier and deliver the 1 MWh at 18:00. All three cases supply identical energy service; no avoided demand or battery grid exports are counted.

Historical price series: SMARD DE-LU **2025 hourly day-ahead wholesale prices**, **8,760 UTC hours**, pinned annual CSV and manifest. The data contain system PV generation too, but this case deliberately does not infer any plant-level renewable output.

## Market-hour comparison

| Scheduling domain | Baseline cost EUR | Flexible cost EUR | Flexible annual saving EUR | Battery cost EUR | Battery annual saving EUR | Battery used (days) |
|---|---:|---:|---:|---:|---:|---:|
| Narrow task 16:00–18:00 UTC; charging 16:00–17:00 | 50,124.48 | 41,176.96 | 8,947.52 | 44,722.41 | 5,402.07 | 149 |
| Medium task 12:00–18:00 UTC; charging 12:00–17:00 | 50,124.48 | 16,711.89 | 33,412.59 | 20,164.67 | 29,959.81 | 318 |
| Broad task 08:00–18:00 UTC; charging 08:00–17:00 | 50,124.48 | 15,757.76 | 34,366.72 | 19,182.48 | 30,942 | 323 |
| Flex 08:00–18:00 UTC; battery additionally charges from 00:00 (not equal operating windows) | 50,124.48 | 15,757.76 | 34,366.72 | 16,617.09 | 33,507.39 | 348 |

## Stylized financial hurdle (2025 repeated; 10 years, 8% nominal discount)

| Case | Max supportable upfront cost: load flexibility (EUR) | Max supportable upfront cost: battery (EUR) | Battery NPV at placeholder CAPEX + OPEX (EUR) |
|---|---:|---:|---:|
| Narrow task 16:00–18:00 UTC; charging 16:00–17:00 | 60,038.59 | -60,376.82 | -780,376.82 |
| Medium task 12:00–18:00 UTC; charging 12:00–17:00 | 224,201.2 | 104,407.62 | -615,592.38 |
| Broad task 08:00–18:00 UTC; charging 08:00–17:00 | 230,603.49 | 110,998.15 | -609,001.85 |
| Flex 08:00–18:00 UTC; battery additionally charges from 00:00 (not equal operating windows) | 230,603.49 | 128,212.13 | -591,787.87 |

**Negative-price timing in broad case:** 573 total observed negative wholesale-price hours; 0 fixed-service days in negative-priced hours; 100 flexible-service days in negative-priced hours; 98 actual battery-charging days in negative-priced hours. Negative wholesale prices are **not** equivalent to household/industrial payments to consume electricity.

**Daily task:** 1 MWh, one hourly service interval daily, all days including weekends. **Task finish deadline:** 18:00 UTC. This is a synthetic industrial/flexible-load duty, not observed plant scheduling. All historical hours use fixed UTC clock rather than Germany local working shifts (DST differences unmodeled).

**Battery:** 1.2 MWh energy, 1.5 MW grid charge, 1 MW discharge, 0.88 AC-to-AC round-trip efficiency, EUR 5/MWh delivered battery cycling penalty. Battery may choose to *bypass* and buy at the fixed hour if cycling is not beneficial. It is reset empty each UTC day; there is no cross-day dispatch, electricity resale or ancillary-service stacking.

**CAPEX/OPEX placeholders:** battery EUR 600/kWh × 1200 kWh = EUR 720,000; annual battery fixed OPEX EUR 12/kWh-year. Illustrative flexible-load upfront CAPEX and annual OPEX default to EUR 0 to expose the **gross economic headroom** only. This is emphatically **not evidence that demand-flexibility installation is free**. The maximum supportable upfront expenditure is the PV of yearly saved wholesale energy cost minus declared fixed OPEX, not a market price or funding entitlement.

All 2025 observed prices are chosen **with hindsight** at the cheapest permitted hour. Price spreads are not a guaranteed customer price signal; retailer pass-through, taxes, grid charges, demand charges, metering and access limitations are not modeled. In practice no energy-cost savings arise from spot-price shifting on a genuinely flat-price tariff absent a separate flexibility contract.

Even comparing battery and flexible demand at the same deadline does NOT imply equivalent industrial feasibility: changing production time may incur labor, inventory, quality, convenience and process costs. The fourth scenario deliberately grants the battery greater charging-window access and must not be treated as a head-to-head technology effect.

## Assumptions, external evidence and Policy Lab status

- Public source: Bundesnetzagentur SMARD DE-LU day-ahead history, CC BY 4.0; all source API URLs and digests in frozen annual manifest.
- Regulatory context: ACER 2025 demand-response barriers report, https://www.acer.europa.eu/monitoring/MMR/barriers-demand-response-2025 (need for dynamic prices, smart meters and aggregators).
- Retail context: ACER 2026 monitoring, https://www.acer.europa.eu/monitoring/energy-retail-2026 (wholesale price incentives are not automatically passed to consumers).
- Cost context: Fraunhofer ISE 2024 German PV and battery LCOE study, https://www.ise.fraunhofer.de/en/press-media/press-releases/2024/photovoltaic-plants-with-battery-cheaper-than-conventional-power-plants.html . E4a EUR 600/kWh is a placeholder, not a 2025–2026 vendor quote.
- This E4a research **does not alter or validate E1–E3 findings** and does not promote Policy Lab R1–R4 claims or establish a European system-welfare conclusion.

## Reproduction

From the project root with Node v22:

    npm run research:europe:flexibility
    npm run research:europe:flexibility-test

Custom strictly validated JSON parameters may be passed to the runner with --assumptions=FILE and --out=DIR. Output includes all 365 UTC daily choices for every case, to audit date-by-date calculations.

Annual SMARD CSV SHA-256: 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6

## Evidence needed before making real choices

Actual industrial duty cycles and earliest/latest admissible timing; day-ahead scheduling lead times; dynamic retail tariff settlement and metering; contracted battery cost and battery life; non-energy revenues; demand-shift lost output or inconvenience; system-wide consequential effects on wholesale prices and network constraints; multiple years and weather/technology scenarios. This single historical year is not an estimate of 2030 electricity economics.
