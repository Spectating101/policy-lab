# E4b — German industrial 2016 measured shapes under 2025 market-hour and tariff counterfactuals

**RESEARCH COUNTERFACTUAL ONLY.** OPSD provides **2016 cumulative metering** for submetered equipment in a small German industrial/research-institute building. This study differences consecutive meter readings to produce 2016 hourly consumption (kWh), excludes differences with flagged interpolation at either endpoint, and derives a month × weekday/weekend × Europe/Berlin hour average. It places that **historical shape, not actual observed 2025 consumption**, onto 2025 calendar days and prices. No measured 2025 industrial response or customer bill is claimed.

OPSD valid derived hourly observations: 8730. Excluded for flagged interpolation: 54. 2016 is a leap year. The difference between cumulative readings at t and t+1 is assigned to the interval **starting at t**, not the following hour. Europe/Berlin local days have 23, 24 or 25 hours; the scheduler preserves those time differences instead of assuming uniform local days. The UTC year window contains two **partial Berlin-local boundary days**, which are deliberately excluded from daily scheduling rather than claimed as complete service days.

## Illustrative constrained scheduling outcomes

| Contract access | Equipment submeter | Constructed 2025 consumption (kWh) | Shifted energy (kWh) | Gross spot saving (EUR) | Net declared benefit (EUR) |
|---|---|---:|---:|---:|---:|
| 100% wholesale spot price pass-through | compressor_kwh | 31,092.41 | 1,649.53 | 90.58 | 90.58 |
| 100% wholesale spot price pass-through | cooling_aggregate_kwh | 56,292.87 | 3,628.63 | 246.75 | 246.75 |
| 100% wholesale spot price pass-through | cooling_pumps_kwh | 112,751.22 | 4,957.27 | 288.55 | 288.55 |
| 100% wholesale spot price pass-through | ventilation_kwh | 116,351.11 | 5,730.91 | 299.49 | 299.49 |
| 100% spot pass-through, EUR 20/MWh shifting cost | compressor_kwh | 31,092.41 | 1,160.32 | 86.33 | 63.13 |
| 100% spot pass-through, EUR 20/MWh shifting cost | cooling_aggregate_kwh | 56,292.87 | 2,852.13 | 240.52 | 183.48 |
| 100% spot pass-through, EUR 20/MWh shifting cost | cooling_pumps_kwh | 112,751.22 | 3,587.13 | 276.35 | 204.61 |
| 100% spot pass-through, EUR 20/MWh shifting cost | ventilation_kwh | 116,351.11 | 3,979.81 | 283.64 | 204.04 |
| 50% spot pass-through, EUR 20/MWh shifting cost, EUR 50/kW-year incremental peak cost | compressor_kwh | 31,092.41 | 848.77 | 77.09 | -39.26 |
| 50% spot pass-through, EUR 20/MWh shifting cost, EUR 50/kW-year incremental peak cost | cooling_aggregate_kwh | 56,292.87 | 2,369.74 | 225.93 | -167.13 |
| 50% spot pass-through, EUR 20/MWh shifting cost, EUR 50/kW-year incremental peak cost | cooling_pumps_kwh | 112,751.22 | 2,687.55 | 249.53 | -60.25 |
| 50% spot pass-through, EUR 20/MWh shifting cost, EUR 50/kW-year incremental peak cost | ventilation_kwh | 116,351.11 | 2,806.17 | 248.94 | -251.81 |
| Flat energy price, 0% hourly wholesale pass-through | compressor_kwh | 31,092.41 | 0 | 0 | 0 |
| Flat energy price, 0% hourly wholesale pass-through | cooling_aggregate_kwh | 56,292.87 | 0 | 0 | 0 |
| Flat energy price, 0% hourly wholesale pass-through | cooling_pumps_kwh | 112,751.22 | 0 | 0 | 0 |
| Flat energy price, 0% hourly wholesale pass-through | ventilation_kwh | 116,351.11 | 0 | 0 | 0 |

## What the scenarios change

Twenty percent of the original submeter demand in each eligible donor hour (12:00–20:00 Germany local) is assumed movable earlier by at most four actual elapsed hours, to an eligible earlier hour starting at 08:00 local. The receiving hour cannot exceed 115% of the original local-day submeter peak. Shifts never move across a local day, add electricity consumption, or reschedule an hour that did not exist. Greedy shifting prioritizes larger positive net price differences; it is not a globally optimized or operationally validated schedule. In particular, there is no evidence that the observed compressors or cooling equipment can safely run earlier without production loss.

The tariff-switch scenarios deliberately separate wholesale commodity value from customer access. A flat retail/industrial energy-price agreement does not transmit the SMARD hourly spread to the customer; zero-pass-through yields no modeled energy saving. Half pass-through, EUR 20/MWh shifting friction, and EUR 50/kW-year incremental peak charge are **numerical what-ifs**, NOT actual negotiated industrial electricity prices or German approved 2029 network charges. The peak charge is applied only to an increase in the modeled *submeter* annual peak; actual grid charging can depend on contracted facility capacity, voltage and system coincidence.

Germany electricity network reform: Bundesnetzagentur began a consultation on 6 August 2026 for the proposed AgNes general tariff reform. It anticipated a decision late in 2026 and transition in 2029; the draft is NOT presently enacted as a final rule. Source: https://www.bundesnetzagentur.de/SharedDocs/Pressemitteilungen/EN/2026/20260806_Agnes.html . Real industrial pilots do not validate these modeled tariffs.

## Sources, provenance and reproducibility

- OPSD, Household Data, release 2020-04-15, CoSSMic, CC BY International, primary original 2016 small-business/research institute meters: https://data.open-power-system-data.org/household_data/2020-04-15 . Publisher notes linear/previous-day filling and interpolation; flagged intervals are removed, but unflagged data limitations can remain.
- Source original 60-minute multichannel CSV is **not committed** (about 15.7MB). Download from the OPSD dataset and reproduce derived cumulative differences using Python scripts/renewables_opsd_extract.py. The local provenance manifest pins full original SHA-256, derivative SHA-256 and all column labels.
- German DE-LU 2025 SMARD hourly day-ahead prices (E3 pinned full-year 8,760-hour archive); the 2016 load pattern is paired against 2025 wholesale observations **across different years as a hypothetical scenario**.
- Run npm run research:europe:industrial-flex, npm run research:europe:industrial-flex-test under Node.js 22, with Python 3.9+ for source re-extraction.

OPSD derived snapshot SHA-256: 716ccb416f03578bd184737788bf90b25b352386df83e9d6823f6f042c647bef
SMARD 2025 snapshot SHA-256: 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6

## Explicit exclusion and next evidence gate

This module is a research-only *technical-potential diagnostic*, not a private investment valuation, realized tariff saving, 2025 actual load, process control proof, representative population inference, avoided congestion/CO2 claim, economic welfare estimate, or verified Policy Lab R4 monetary claim. To promote it, obtain actual contemporary facility intervals, verified controllable-load buffers, qualified retailer price pass-through and grid charges, process opportunity costs and independent observations of the response to incentives.
