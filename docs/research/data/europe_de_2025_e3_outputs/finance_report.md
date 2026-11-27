# Policy Lab E3 — 2025 Germany illustrative solar and storage project finance

**Status:** RESEARCH-ONLY SCENARIO; not investment advice, a project valuation, an asset quote, a forecast or a bankable debt-service case.

**Observed inputs:** 8,760 hours from 2025 SMARD price (DE-LU) and German photovoltaic generation (DE). E3 requires this complete annual snapshot; a June-only file is rejected. All projected years reuse the *same 2025 hourly price/production pattern*, subject only to declared scalars. That replay is not a forecast.

The physical generation of a hypothetical 1 MW plant is constructed by dividing each historic nationwide solar-production hour by the **maximum nationwide solar-production hour of 2025**, then multiplying by 1 MW. This is a modeled aggregate-shaped proxy, **not a measured project**. Market price capture for real projects can differ strongly.

## Year-1 merchant economics and project-wide unlevered scenario

| Metric | Solar alone | Solar plus solar-charged battery |
|---|---:|---:|
| Initial modeled CAPEX (EUR) | 1,050,000 | 2,250,000 |
| 2025-shaped year-1 merchant gross revenue (EUR) | 69,858.0343 | 100,476.4732 |
| Year-1 pretax cash after stated OPEX (EUR) | 51,858.0343 | 57,087.5317 |
| Illustrative pretax unlevered NPV (EUR) | -562,145.2835 | -2,221,973.4743 |
| Illustrative unlevered IRR (decimal; n/a = no conventional IRR) | 0.0015 | n/a |
| Undiscounted payback year (n/a = not reached) | 25 | n/a |
| Fixed-dispatch breakeven export-price uplift (EUR/MWh) | 51.0811 | 191.9525 |

**Incremental storage project NPV versus solar alone:** EUR -1,659,828.1908. This is **not** realized investment value, and no investment recommendation is implied by its sign.

## Explicit illustrative assumptions

| Driver | Assumption |
|---|---:|
| Project horizon | 25 years |
| Hypothetical solar peak scale | 1 MW |
| Battery size and maximum output | 2 MWh / 1 MW |
| Grid export limit | 2 MW |
| Solar turnkey CAPEX | EUR 1050/kW |
| Battery installed CAPEX | EUR 600/kWh |
| PV fixed OPEX | EUR 18/kW/year |
| Battery fixed OPEX | EUR 12/kWh/year |
| Battery discharge cycling expense | EUR 5/MWh |
| PV annual degradation | 0.005 |
| Storage annual usable-energy fade | 0.025 |
| Battery replacement | end of every 12 years except final year; fraction 0.65 of initial battery CAPEX |
| Round-trip efficiency | 0.88 |
| Merchant price multiplier, year 1 | 1 |
| Annual future nominal price escalation | 0 |
| Annual nominal OPEX escalation | 0.02 |
| Nominal unlevered discount rate | 0.08 |
| Debt share, interest, tenor | 0 / 0.06 / 12 years |
| Dispatch: charge threshold / discharge threshold | EUR 35 / EUR 95 per MWh |

These EUR cost inputs are **analyst-set numerical examples, not calibrated to a 2025 German contract quote**. For orientation only, the 2024 Fraunhofer ISE German LCOE study describes broad storage investment-cost heterogeneity (EUR 400–1,000/kWh), while IRENA 2025 global LCOE results cannot be treated as Germany-specific delivered-revenue estimates.

## Sensitivity, standalone project NPVs (EUR)

| Counterfactual | Solar only | Solar + storage | Storage incremental NPV |
|---|---:|---:|---:|
| Baseline (flat 2025 market price repetition) | -562,145.2835 | -2,221,973.4743 | -1,659,828.1908 |
| Merchant hourly prices 25% lower | -741,142.1239 | -2,464,999.4397 | -1,723,857.3159 |
| Both project CAPEX components 20% higher | -772,145.2835 | -2,758,524.3173 | -1,986,379.0338 |
| Both CAPEX +20%, merchant prices -25% | -951,142.1239 | -3,001,550.2827 | -2,050,408.1588 |

## Finance treatment and excluded costs

- NPV uses **nominal pretax unlevered free cash flows** = simulated gross exported-energy revenue minus declared variable cycling costs, fixed OPEX and explicitly modeled battery replacements, discounted at the declared nominal hurdle. Initial CAPEX is spent at t=0.
- IRR appears only with one conventional cash-flow sign transition and a numerical root. A null IRR is **not zero**; it means there is no suitable conventional positive return found.
- The *required breakeven uplift* is a financial present-value price addition **on already exported MWh only**, held without redispatch. It is not a verified PPA quote or CfD eligibility.
- Debt share defaults to zero. When nonzero, interest and annuity debt repayment are modeled, but the resulting debt-coverage value is **pretax cash-coverage proxy, NOT lender-approved DSCR**. Real CFADS requires taxes, working capital, reserve accounts and lender covenants.
- **Excluded:** site weather, radiation and orientation; actual MWac/MWdc sizing, transmission and grid development CAPEX, balancing/capture basis, price cannibalization caused by the project, PPA/CfD terms, subsidies and tax policy, insurance not expressly included in OPEX, ancillary-market revenues, capacity revenues, sales taxes and income tax, residual asset values and decommissioning.
- Neither merchant 2025 repetition nor costs here are a 2027–2050 prediction. The comparison tests declared economic sensitivities, **not a decision to finance or build a real asset**.

## Source and reproduction

- Market: Bundesnetzagentur SMARD.de, historical 2025 German solar and DE-LU day-ahead hourly market series, CC BY 4.0. See pinned annual dataset manifest for 4 quarter hashes and source URLs.
- Finance context: Fraunhofer ISE, 2024 German LCOE study: https://www.ise.fraunhofer.de/en/press-media/press-releases/2024/photovoltaic-plants-with-battery-cheaper-than-conventional-power-plants.html
- Cost-market context: IRENA, Renewable Power Generation Costs in 2025 (published July 2026): https://www.irena.org/Publications/2026/Jul/Renewable-Power-Generation-Costs-in-2025
- Command: npm run research:europe:finance (or pass --assumptions=FILE to run a new validated JSON scenario).
- Annual snapshot SHA-256: 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6
