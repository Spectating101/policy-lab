# E4a — European renewables: comparable flexibility and storage-service benchmark

**Status:** Reproducible *exploratory* historical-spot-price research. **Not a German industrial-site study, not realized energy-bill savings, not an optimized battery business case, and not a social-cost-benefit result.** No promotion of Policy Lab R1–R4 claims or investor decision is justified.

## Why test this before speculative generation technology?

E1 observed Germany's solar-weighted market-value gap. E2 demonstrated that electricity systems may have different timing and frequency of negative wholesale prices. E3 showed a stylized solar-charged BESS earning incremental merchant gross revenue while remaining negative-NPV under its explicit installation and operating assumptions.

E4a addresses the *separate* and tractable research question: **If electricity is needed to do useful work, should the consumer shift that work to cheap-price hours, or build a battery to supply the original working hour?** Both alternatives must provide identical energy service under an explicit deadline. Comparing otherwise unrelated revenue streams is not a valid economic ranking.

European regulatory motivation: [ACER 2025 barriers to demand response](https://www.acer.europa.eu/monitoring/MMR/barriers-demand-response-2025) identifies contracts, metering and aggregator access as constraints. The [ACER 2026 retail market monitoring](https://www.acer.europa.eu/monitoring/energy-retail-2026) reports that most retail customers still lack wholesale-hourly pricing exposure; it highlights possible cost saving from flexibility *conditional on contracts and behavior*. Those EU-wide household statistics do not validate this artificial 1 MWh German industrial task.

## Identical service definition

One **hypothetical 1 MWh task** must be completed once per UTC day (365 days, including weekends). In the reference case it runs entirely **18:00–19:00 UTC**. Alternative A runs the same 1 MWh task earlier, within one permitted hourly slot before the 18:00 deadline; earlier completion has **zero** modeled downtime/production penalty. Alternative B keeps the load's original 18:00 time but procures energy in an earlier permissible hour and stores it in a grid-charged battery; fixed service is supplied either via one daily battery cycle or direct grid bypass, whichever minimizes **observed wholesale commodity expenditure after declared variable cycling cost**.

Both alternatives are modeled with ex-post knowledge of the whole UTC day's observed hourly prices, which is **an upper-bound market-hour selection benchmark**, not a verified available scheduling product or forecast. Both share exactly one daily service obligation; batteries do not sell energy back to the grid, provide balancing services, or move SOC across days. The baseline does not add a demand-scheduling penalty and therefore does **not** establish that industrial work really can be moved without loss.

The research directly tests access to time rather than incorrectly comparing gross revenue from an energy producer with cost avoided by an energy consumer.

### Distinct operating-hour access scenarios

| Case | Flexible demand may operate (UTC hour) | Battery may grid-charge (UTC hour) | Is access-window comparison symmetrical? |
|---|---|---|---|
| Narrow | 16–18 | 16–17 | Yes, with charge necessarily preceding fixed delivery |
| Medium | 12–18 | 12–17 | Yes |
| Broad | 08–18 | 08–17 | Yes |
| Extended battery window | 08–18 | 00–17 | **No**: deliberate additional battery market access |

The fourth case is diagnostic: if storage performs better with night charging, it is partly from **greater market-hour access**, not intrinsically superior efficiency.

UTC clock convention is fixed for transparent alignment with the SMARD archive, but is not a Germany local clock or industrial work-shift schedule. A real German site must map Europe/Berlin time and handle its DST transition days properly.

## Price and data integrity

The strictly pinned input is the existing [SMARD German annual hourly archive](data/smard_de_2025_hourly.csv) and [annual source manifest](data/smard_de_2025_annual_manifest.json): 2025-01-01 00:00 to 2026-01-01 00:00 UTC, 8,760 hourly readings, SMARD filter 4169 DE-LU day-ahead price. SMARD filter 4068 solar production is present in the stored data, but E4a uses **only prices**, thus does not claim plant-level generation or causally attribute observed prices to solar PV.

The runner validates the annual source SHA-256, strictly increasing contiguous UTC hours and complete calendar coverage; it refuses to extrapolate the June snapshot by 12. Daily individual chosen hours, all source-related evidence classes, and the full year of cash quantities are retained in [machine-readable results](data/europe_de_2025_e4a_outputs/flexibility_results.json). The [human-readable report](data/europe_de_2025_e4a_outputs/flexibility_report.md) states the 4 comparison results and costs.

All total annual savings correspond to **cost at 18:00 minus the cost under each counterfactual**, using the same hourly wholesale-price input. No retail power supplier, tariff charges or industrial operating expense evidence is included.

## Battery dispatch assumptions and financial test

- Battery energy nameplate 1.2 MWh; grid charging power 1.5 MW; discharging power 1 MW; same-day start/end empty.
- 88% round-trip efficiency; input MWh to serve 1 MWh = 1 / 0.88 = 1.13636 MWh; symmetric one-way loss factor sqrt(0.88) with physical energy-capacity feasibility validation.
- Fixed battery cycling penalty: EUR 5 per MWh delivered.
- Battery buys in the minimum-priced permitted earlier hour (ex-post); direct-grid bypass if wholesale purchase plus cycling penalty would cost more than direct purchase at 18:00.
- Capex placeholder EUR 600/kWh (so 1.2 MWh × 1,000 × EUR 600/kWh = EUR 720,000); fixed operating expense placeholder EUR 12/kWh-year (EUR 14,400/year). These are **assumed values from the preceding research framework, not a site-specific cost quote**. See [Fraunhofer ISE's 2024 German PV–storage study](https://www.ise.fraunhofer.de/en/press-media/press-releases/2024/photovoltaic-plants-with-battery-cheaper-than-conventional-power-plants.html) for broad cost heterogeneity; no claim that this exact installed price or technical design is commercially optimal.
- Illustrative *10-year* flat annual 2025 commodity savings, **8% nominal discount rate**, zero future price escalation. E4a does not predict price spreads over the next 10 years, age the battery or price replacements. Consequently, any simple battery NPV is **optimistically incomplete** if storage usable life, warranty limits, taxes, metering and maintenance exceed stated costs.
- Flexible-demand automation capital and annual expense are set to **zero by default strictly to expose the maximum available headroom for these costs**. This is **not** a finding that demand response is free to deploy.
- Maximum supportable upfront cost is the discounted annuity of modeled annual commodity savings less annual assumed fixed OPEX:
  \[
  C_{\max} = \left(S_{\mathrm{commodity}}-O_{\mathrm{annual}}\right)
  \times
  \begin{cases}
  T & r=0\\
  (1-(1+r)^{-T})/r & r>0
  \end{cases}
  \]
  This is a fixed-price-pattern hypothetical *budget constraint*, not a valid contract or bankable NPV. Negative maximum supportable spend means the hypothetical annual operating margin is negative; it does **not** mean an investor can collect a negative-cost subsidy.

## Preliminary research interpretation

With broader permissible operating windows, shifting useful demand into cheaper hours can capture more of the **electricity timing spread** than forcing the original task to rely on a grid battery, because the latter must buy more electricity to cover round-trip losses, pay cycling expense and install costly equipment. The fourth case shows how more generous battery charging access can narrow the gap, reinforcing the necessity of **identical task/service and market-access definitions**.

The market-hour result must never be generalized as a claim that demand response is always economically better than batteries. Some processes must operate on schedule, batteries can arbitrage across days and sell balancing services, and the negative-price periods in 2025 could even favor consuming **more** energy under some wholesale arrangements. E4a deliberately excludes these.

A commodity wholesale-cost proxy of EUR 34,000 cannot be represented as a customer's actual annual bill saving absent the customer's eligible dynamic tariff and pass-through mechanics. If the task is on an immutable flat tariff with no contractual flexibility payments, shifting its time would not automatically yield the calculated commodity saving.

## Reproduce

Run from repo root under Node.js v22:

    npm run research:europe:flexibility
    npm run research:europe:flexibility-test

For custom declared assumptions create a JSON file containing recognized keys, e.g.:

~~~json
{
  "daily_service_mwh": 1,
  "battery_capex_eur_kwh": 450,
  "flexible_load_fixed_opex_eur_year": 2000,
  "evaluation_years": 10,
  "nominal_discount_rate": 0.08
}
~~~

Then run:

    node scripts/renewables_demand_flexibility.mjs --assumptions=/path/to/assumptions.json --out=/path/to/output

The four scenario definitions override the operating-window keys in any custom input. Unknown parameter names, nonfinite numbers, impossible battery capacity/power, and incomplete annual data are rejected. The tests cover equal-energy-service arithmetic, negative-price effects, increasing flexibility-domain properties, opt-out, economic present value, annual source checksums, date integrity, scenarios and CLI replay.

## Integration boundary and subsequent research gates

This is an **independent, candidate economic evidence module**, not a Policy Lab claim-admission event or monetary performance receipt. It should be integrated into Policy Lab's super-semantic problem graph as a node for **electricity demand timing and cost/value capture**, linked to other evidence nodes on tariffs, metering, grid congestion and contractual market access; it must preserve qualifiers attached to each node. The inferred constraint is conditional: lack of flexible electricity consumption may increase exposure to high-price hours, while opportunities can be prevented by industrial process rigidity or market rules. The node should **not** be promoted into a verified deployment or individual electricity customer's financial outcome.

Before policymakers or investors use it, E4b needs actual load-trace and retailer tariffs, scheduling limits, actual industrial process costs, matched power/energy units, inter-annual uncertainty and evidence for forecastable schedules. For broader **system welfare**, E5 needs bid formation/counterfactual dispatch, transmission constraints, emissions, price endogeneity, congestion rent, and distributional treatment of utilities, generators and consumers.
