# Policy Lab — Germany renewable economics v0.1

**Research classification:** observed public market aggregates plus modeled 1 MW PV/battery scenario. No empirical project investment assessment.

**Source label:** Bundesnetzagentur | SMARD.de (CC BY 4.0), local manifest digest checked. This script expects a DE-LU market-price and DE aggregate-generation schema. Time series uses UTC hourly intervals; source digest: `ae6e2e2a6d5d2c6083eea0624f59facd93708eeb422f739ade6548a7ccc6b96b`.

## Observed-market measures (2025-06-01T00:00:00.000Z to 2025-07-01T00:00:00.000Z, end exclusive)

| Measure | Result |
|---|---:|
| Complete hourly observations | 720 |
| Average wholesale price (EUR/MWh) | 64.0275 |
| PV-weighted capture-price proxy (EUR/MWh) | 20.06969366 |
| PV capture / average-price ratio | 0.31345414 |
| Negative-price hours | 141 (19.5833%) |
| PV output share during negative-price hours | 0.46940624 |
| Aggregate German solar generation (MWh) | 10,536,192.99 |

*Capture-price proxy weights Germany-wide hourly solar production by DE-LU prices; this is not a particular solar generator's realized revenue.*

## Declared dispatch counterfactual

The source system's highest observed PV hour is scaled to an illustrative 1 MW maximum output; that creates an **artificial plant profile**, not an observed site, forecast, or capacity-factor estimate.

| Assumption | Value |
|---|---:|
| Storage energy / power | 2 MWh / 1 MW |
| Grid export limit (MW) | 2 |
| Round-trip efficiency | 0.88 |
| Charge only from solar when price <= | EUR 35/MWh |
| Discharge when price >= | EUR 95/MWh |
| Curtail solar when price below | EUR 0/MWh |
| Incremental variable cycling cost | EUR 0/MWh discharged |

| Result over observed window | EUR / MWh as marked |
|---|---:|
| Solar alone revenue (EUR) | 5,241.3583 |
| Solar + battery gross revenue (EUR) | 10,979.5331 |
| Incremental gross revenue (EUR) | 5,738.1748 |
| Storage discharged (MWh) | 50.7299 |
| Storage terminal state of charge (MWh) | 0 |
| Discharge hours constrained by export headroom | 0 |
| Incremental margin before fixed costs (EUR) | 5,738.1748 |

**No investment verdict.** The battery rules are deterministic thresholds, not an optimized bidding strategy or price forecast. No grid-charging, additional network congestion constraints, network fees, CAPEX, finance charges, fixed OPEX, subsidies, merchant risk, ancillary revenue, or bankability is modeled. Terminal stored energy is not liquidated or assigned value. The snapshot period is not annualized.

**Data limitations:** price region DE-LU and generation region DE do not match exactly. Aggregate system generation must not be represented as actual plant measurements or proof of asset profitability. Published data may be revised. An independently verifiable hash demonstrates local file identity, not publisher authentication.

**Reproduce:** `node scripts/renewables_economics.mjs --csv=docs/research/data/smard_de_2025_06_hourly.csv --manifest=docs/research/data/smard_de_2025_06_manifest.json --out=out/europe-renewables`
