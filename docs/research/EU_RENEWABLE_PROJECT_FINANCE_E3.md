# E3 — Renewable project finance, exploratory scenario engine (Germany 2025)

## Executable evidence and scope

**E3 is a finance *scenario* with fully declared assumptions, NOT empirical project underwriting, actual asset valuation, forecast or legal investment advice.** It extends the E1 German and E2 Germany–Spain renewable-economics work; neither their evidence classes nor the canonical Policy Lab R1–R4 / claim-admission engine is modified. The E3 model does not represent physical meter provenance, independently verified site cash flow, or verified returns.

The first E3 run uses 2025 full-calendar-year German public market data: **8,760 synchronized UTC hours** of SMARD DE-LU day-ahead wholesale prices and SMARD DE aggregate PV generation. [Annual hourly snapshot](data/smard_de_2025_hourly.csv), [annual data manifest](data/smard_de_2025_annual_manifest.json), [machine finance results](data/europe_de_2025_e3_outputs/finance_results.json), and [full human-readable report](data/europe_de_2025_e3_outputs/finance_report.md).

The annual manifest includes four non-overlapping, SHA-256-verified quarterly snapshots and their raw SMARD source URLs (all source series and historical prices attributed to **Bundesnetzagentur SMARD**, **CC BY 4.0**). It records exact year coverage and the full annual CSV SHA-256. The CSV can be read and reproduced completely offline; a monthly E1 dataset is rejected rather than multiplied by 12.

## Why financial assessment is a different question

**Electricity produced ≠ electricity sold at a profitable price.** E1/E2 demonstrated that wholesale prices during solar-heavy hours diverge from simple averages. E3 tests whether a purely hypothetical project that experiences a similarly shaped market, faces declared CAPEX and OPEX and uses an illustrative battery dispatch heuristic, earns enough over a finance horizon to cover its investment.

The model asks three related but different questions:

1. Does solar-only produce positive nominal operating cash under the deliberately specified historical-replay merchant scenario?
2. Does adding a solar-charged battery improve **gross revenue** or **risk-adjusted investment value** after separate battery CAPEX, service costs, aging and replacement?
3. Under lower market prices or higher CAPEX, what happens to discounted cash flow, IRR and an explicit modeled breakeven export-price uplift?

The first question can be positive while the second is negative. A plant may generate positive operational cash flow yet fail to recoup its upfront cost at the required nominal discount rate.

## Fully declared default — not a German 2025 procurement quote

- PV peak scaling: national German 2025 system PV output divided by its maximum hourly reading, multiplied by an illustrative **1 MW**. This is **not** an observed local PV capacity factor, metered plant, forecast or a weather-normalized plant production simulation.
- Battery co-located with PV: **2 MWh / 1 MW**, 2 MW grid export headroom, no grid charging, 88% round-trip efficiency. Charges solar below EUR 35/MWh, discharges above EUR 95/MWh, curtails PV below EUR 0/MWh. This is a deterministic threshold policy, not optimized bidding.
- CAPEX: **EUR 1,050/kW PV** and **EUR 600/kWh BESS**, treated as all-in investment placeholders. Model has no independent site-specific engineering, grid development, or EPC bid. Battery cost falls inside a broad historical Fraunhofer ISE Germany battery-cost range; it is **not** a verified 2025 installed price.
- OPEX: EUR 18/kW-year PV, EUR 12/kWh-year BESS; EUR 5/MWh battery-discharge variable cycling expense; 2% annual nominal OPEX escalation.
- 25-year nominal horizon, 8% nominal discount rate; 0% merchant-price escalation, so the **2025 market-price hourly sequence repeats every future year**. Prices are not forecast.
- PV energy potential declines 0.5% annually; modeled BESS usable storage energy declines 2.5% annually, restored to new-battery capacity following replacement. Battery replaced at year-end 12 and 24 at 65% of initial nominal battery CAPEX. End-of-horizon residual value is zero.
- Default debt share **0**: baseline NPV and IRR are nominal pretax, *unlevered*, independent of how an investor might finance the project. Optional debt share, constant annuity repayments, declared rate and tenor are available as a financial arithmetic check, not an official bankable debt plan.

Caution: the year-24 replacement yields only the last project year of service in this simple interval-based default. It is deliberately explicit, but users should run alternative replacement schedules and technical useful-life configurations. A rational real-world repowering, partial augmentation and terminal value model is still missing.

**Cost context:**

- [Fraunhofer ISE German LCOE and PV-plus-battery study, 2024](https://www.ise.fraunhofer.de/en/press-media/press-releases/2024/photovoltaic-plants-with-battery-cheaper-than-conventional-power-plants.html): large variation by technology and site; reported Germany storage investment-cost range EUR 400–1,000/kWh. This study does not validate the E3 assumed cost for a specific 2025 development.
- [IRENA Renewable Power Generation Costs in 2025, July 2026](https://www.irena.org/Publications/2026/Jul/Renewable-Power-Generation-Costs-in-2025): global renewables cost and LCOE context. **Global USD/MWh LCOE is not a German merchant capture price**, and should never be directly compared with German observed EUR/MWh without assessing financing, geography, technology and currency.

## Reproduce the entire scenario offline

Requires Node.js v22. From repository root:

    npm run research:europe:finance
    npm run research:europe:finance-test

It runs from the committed annual SMARD snapshot and writes a JSON trace with each year's revenue, fixed and variable operating costs, replacement charges, unlevered cash flows and (optional) loan repayments, alongside a human report. The report presents four counterfactuals: base; merchant prices -25%; PV and battery initial CAPEX +20%; and both stresses together.

**Custom analysis** is accepted as a strict JSON object with exactly the supported, explicitly typed numerical assumptions:

    node scripts/renewables_project_finance.mjs --assumptions=/path/to/inputs.json --out=/path/to/output

Example:

~~~json
{
  "merchant_price_multiplier": 0.75,
  "debt_share": 0.5,
  "debt_interest_rate": 0.055,
  "debt_term_years": 15,
  "battery_replacement_interval_years": 15
}
~~~

This custom-input facility **does not independently verify user-supplied financial numbers**. Unknown inputs are rejected. NPV is a simple net present value of declared cash flows; IRR is given only for conventional single sign-transition cash flows and otherwise reported as null. Null is not 0. Debt coverage is a **pretax cash-flow proxy, NOT lender DSCR**.

### Refresh 2025 source data instead of trusting memory

Fetch 2025 as four consecutive quarterly SMARD ranges using the existing E1 fetcher:

    node scripts/renewables_smard_fetch.mjs --start=2025-01-01 --end=2025-04-01 --csv=/tmp/q1.csv --manifest=/tmp/q1.json
    node scripts/renewables_smard_fetch.mjs --start=2025-04-01 --end=2025-07-01 --csv=/tmp/q2.csv --manifest=/tmp/q2.json
    node scripts/renewables_smard_fetch.mjs --start=2025-07-01 --end=2025-10-01 --csv=/tmp/q3.csv --manifest=/tmp/q3.json
    node scripts/renewables_smard_fetch.mjs --start=2025-10-01 --end=2026-01-01 --csv=/tmp/q4.csv --manifest=/tmp/q4.json

Place the four CSV and manifest pairs in one directory as q1.csv/q1.json through q4.csv/q4.json, then:

    node scripts/renewables_smard_annualize.mjs --year=2025 --quarter-dir=/tmp/myquarters --csv=/tmp/my2025.csv --manifest=/tmp/my2025.json

The annual builder fails on missing or mismatched quarter digests, coverage, or intervals; refreshes may legitimately produce updated source data and therefore a **new hash**. Don't silently replace the frozen research reference. The absolute paths above are merely examples and do not name the files under which this study was retrieved.

## Observations from the default hypothetical project

With all listed assumptions, the frozen run reports:

| Result | Solar alone | Solar + storage |
|---|---:|---:|
| Hypothetical initial CAPEX | EUR 1,050,000 | EUR 2,250,000 |
| Year-1 historical-pattern merchant gross sales | EUR 69,858 | EUR 100,476 |
| Year-1 pretax cash after operating costs | EUR 51,858 | EUR 57,088 |
| Pretax 25-year unlevered NPV at 8% | EUR -562,145 | EUR -2,221,973 |

The incremental storage investment NPV under these *specific* rules is EUR **-1,659,828**. It demonstrates why higher merchant sales do not necessarily make storage cost effective. The modeled **solar-only IRR is ~0.15%**, far below the declared 8% nominal hurdle. Solar-plus-storage does **not** have a conventional positive-return IRR under the default; do not report a negative NPV as a measured investment loss or guaranteed market outcome.

Interpretation is **conditional, not a real project verdict**. Alternative site irradiance, electricity contracts, batteries with grid charging, ancillary revenues, different costs, tax treatment, subsidies and tailored controls may materially change results. No claim is made that German solar or batteries overall are unprofitable or that any country's technologies are inherently superior.

## Completion gate and unmodeled features

**Completed:** annual source provenance, full UTC hourly reproducibility, separate CAPEX/OPEX and storage replacement, merchant dispatch, nominal NPV/IRR for a hypothetical replay, optional debt cash-flow arithmetic, price and CAPEX sensitivity, explanation of unresolved claims, and automated tests.

**Not completed:** any real asset underwriting, actual project off-take / CfD / PPA data, predictive price scenarios, tax/depreciation accounting, policy-induced value or subsidy attribution, contractual capacity/ancillary markets, grid feasibility, calibrated irradiance or battery dispatch, operational reserve and lender-covenant mechanics, full bankable DSCR, scope 3 equipment / embedded carbon, E4 technology benchmarking and E5 policy-causal modeling.

Do not merge E3 into Policy Lab's existing R1–R4 research claims and do not publish its scenarios as verified evidence. The research pathway toward actual project viability requires site-specific PV yield, real financing contracts, independently sourced CAPEX, permitting, offtake arrangements, and modeled tail risks before an actual capital-allocation decision.
