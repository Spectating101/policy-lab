# E4b — Measured industrial electricity shapes, flexible operating constraints, and tariff access

**Status:** Independent reproducible research, **not evidence of realized 2025 industrial demand response**, confirmed plant-controllability, bankability, a validated German tariff, or avoided grid emissions. All Policy Lab R1–R4 monetary claim gates remain unchanged and closed to these modeled results.

## Evidence and methods

Prior E4a compared an artificial daily 1 MWh task with battery-served demand under unconstrained/limited service windows. Its result measured conditional wholesale-price arbitrage but said nothing about actual industrial equipment scale, technical feasibility or whether a consumer could capture a wholesale hourly signal.

E4b addresses that gap **partially**, by grounding equipment **demand shapes** in historically measured submeter consumption, then exposing the many separate assumptions required for a meaningful flexibility case:

**Measured source:** Open Power System Data, [Household Data release 2020-04-15](https://data.open-power-system-data.org/household_data/2020-04-15), CoSSMic small German industrial/research institute building (industrial3). We use four named equipment submeter channels: compressor, cooling aggregate, cooling pumps, and ventilation. **The observations are in calendar year 2016**, NOT 2025. OPSD source reports CC BY International. The original CSV records **cumulative kWh meter readings**, not hourly consumption. Its published gap filling/interpolation may compromise exact readings.

The deterministic Python extractor computes hourly energy as **meter(t+1) − meter(t)** and attributes it to the interval **starting at t**, not the right-hand meter timestamp. It rejects any interval whose two cumulative endpoints are flagged as interpolated for any of the four channels. Out of **8,784 hours in leap-year 2016, 8,730 derived hourly multichannel intervals pass**, and 54 are excluded due to publisher interpolation flags. Unflagged quality issues may remain; flags were only one of the publisher's caveats.

The raw 15.7MB original archive is not in GitHub. The repo commits [hourly 2016 derived observations](data/opsd_de_industrial3_2016_hourly.csv) with a [manifest](data/opsd_de_industrial3_2016_manifest.json) recording the raw original SHA-256, derivative SHA-256, licence, original column names, units, time zone and quality exclusions. Do not silently change either frozen source. Extraction checks 2016 continuous source observation coverage and rejects negative or unreasonably large counter movements.

The derived hourly 2016 equipment usage is averaged by **Europe/Berlin-local month × weekday/weekend × hour** (576 bins). We then apply those *historic patterns* to each matching 2025 local-clock hour and join Germany SMARD's **2025 8,760-hour DE-LU wholesale price** series from E3. This is **synthetic cross-year pairing**, not a contemporaneously observed pairing. It is not a 2025 site-meter value, genuine contract cash flow, representative industrial population profile, or weather-normalized generation/consumption forecast.

Calendar treatment uses IANA Europe/Berlin: spring DST day has 23 hours, autumn DST day has 25. The frozen 2025 price year is UTC-bound; on the Berlin clock, the first and last local dates are incomplete. Those two boundary fragments are excluded from local-day scheduling, leaving **364 complete Berlin-local study days and 8,736 analyzed hours**. No time shift crosses those local-day boundaries. All original 8,760 hourly price readings remain source-validated.

## What the scheduler tests

Within each local day, the model assumes only **20% of the measured-shaped equipment's load at a given eligible hour can be moved**, from 12:00–20:00 local to an earlier local hour starting 08:00, with a maximum advance of **four actual elapsed hours**. The receiving hour cannot exceed **115% of that day's original equipment peak**. Greedy candidates favor the largest positive difference in **eligible passed-through wholesale price minus operating shifting friction**; it never intentionally increases the stated energy commodity cost before a separate annual peak penalty. Exactly the original useful kWh is preserved across all eligible hours.

These constraints are illustrative, **not derived from verified compressed-air buffer, industrial process thermal storage, ventilation comfort tolerance, quality control, maintenance windows or employer work shifts**. They demonstrate the sensitivity of the opportunity to controllability and peak headroom. No batteries are included in this E4b module; E4a separately tests their stylized cost.

A flat energy tariff may yield zero customer commodity savings despite genuine system price swings. Therefore E4b has **four explicit contractual what-ifs**, not quotes:

1. Full wholesale-price pass-through, zero shift inconvenience/cost, zero incremental capacity charge.
2. Full pass-through and a declared EUR 20/MWh moved operating penalty.
3. Half wholesale-price pass-through, EUR 20/MWh shift penalty and EUR 50/kW-year on any *increase* in the modeled equipment's annual peak.
4. Flat energy charge, no hourly wholesale-price exposure and no independent flexibility payment.

Only differences in the energy component are tested. Constant per-kWh fixed grid surcharges cancel when the total energy is unchanged. Actual industrial network charges may be assessed against facility-wide ordered capacity, energy, coin­cident system peak, voltage level and contract-specific reductions. **The EUR 50/kW-year component is an invented sensitivity parameter, not the applicable German industrial rate**, and the greedy algorithm chooses hourly shifts before computing the annual capacity penalty, so negative net savings are possible. It is not a globally optimal complete retail contract dispatch.

## Preliminary modeled outcomes

| Channel (small 2016 institute submeter shape) | Full wholesale pass-through savings (EUR/yr) | Partial pass-through + shifting cost + modeled incremental peak charge net (EUR/yr) |
|---|---:|---:|
| Compressor | 90.58 | -39.26 |
| Cooling aggregate | 246.75 | -167.13 |
| Cooling pumps | 288.55 | -60.25 |
| Ventilation | 299.49 | -251.81 |

These are **2025-price-recontextualized counterfactual values**, not industrial customer savings in 2016 or 2025; no actual field-validated process dispatch, tariffs, contract or project CAPEX is available. Crucially, the modeled results are small compared with the much larger artificial service assumption in E4a. This comparison **cannot prove flexible demand is uneconomic across Germany**: equipment scale, process storage, electricity price rights, seasonal weather, and the time windows are all different.

For the fourth scenario with a flat time-invariant energy tariff, *all four channels show zero modeled customer price savings*. That result is a direct accounting implication of a fixed energy price (no observed customer contract inferred).

## Current German policy and market status

Germany's Bundesnetzagentur launched the AgNes electricity-network tariff reform consultation on **6 August 2026**. It envisages changing industrial capacity charges and providing flexibility-compatible incentives; the draft was to be finalized by the end of 2026, with the new tariff framework due to begin in 2029. **As of 19 October 2026, the cited AgNes publication describes a consultation draft, not a final determination**. Source: [Bundesnetzagentur, 6 August 2026](https://www.bundesnetzagentur.de/SharedDocs/Pressemitteilungen/EN/2026/20260806_Agnes.html).

§14a EnWG controls and low-voltage flexible-load tariff modules are a **different regulatory mechanism** and must not be directly assigned to this industrial-submeter site: [statute](https://www.gesetze-im-internet.de/enwg_2005/__14a.html), [Bundesnetzagentur modules](https://bundesnetzagentur.de/DE/Beschlusskammern/BK08/BK8_06_Netzentgelte/68_Para14a_EnWG/BK8_14a_EnWG.html). The institute's supplier contract, metering access, applicable network operator and taxes are not known.

The BDEW published revised **2025 standard load profiles** for commercial, industrial and other customer groups. These are standardized profiles used in balancing, not measured individual customers; they are useful reference comparators for future E4c robustness checks, but E4b instead uses actual historical submeters and labels temporal extrapolation explicitly: [BDEW 2025 load profiles](https://www.bdew.de/energie/standardlastprofile-strom/).

## Reproducibility

Use Node.js 22+ and Python 3.9+ with zoneinfo. Default replay is offline:

    npm run research:europe:industrial-flex
    npm run research:europe:industrial-flex-test

For source re-extraction, download the original OPSD release's 60min singleindex CSV, then run:

    python3 scripts/renewables_opsd_extract.py --input=/path/to/household_data_60min_singleindex.csv --csv=/tmp/derived_2016.csv --manifest=/tmp/derived_2016_manifest.json

The source original SHA-256 in the committed manifest is required for exact source-byte reproducibility; minor publisher revisions would produce a new manifest and should be reviewed rather than treated as an unchanged dataset. The research-case runner accepts a strict JSON parameter set at --assumptions=PATH. It generates a machine-structured trace of each local day's **energy, wholesale cost, shifted kWh and peak-power bounds** for every test channel and hypothetical tariff condition: [results](data/europe_de_2016_measured_shape_2025_e4b_outputs/industrial_flex_results.json), [human report](data/europe_de_2016_measured_shape_2025_e4b_outputs/industrial_flex_report.md).

## Next evidence gates

This case closes a narrow **reproducibility** gate: measurements transformed faithfully from cumulative data, correct local hour and UTC interval edges, and an explicit future-year scenario. It does **not** close any real-world economic impact gate.

For an actual industrial-policy assessment: obtain comparable 2025–2026 industrial interval demand, dispatchable load specifications and safe shift/hold times, load-shift operating costs, smart-meter settlement and tariff pass-through rights, and full site peak demand and connection charges. Use ex-ante dispatch rules under observable price information, independent operational validation and multiple market years. For any societal claim, model wholesale price response, constrained grid nodes, emissions and transfer incidence. Maintain the distinction between **societal value**, **retail savings**, and **project/technology investor return** and never promote modelled monetary values into Policy Lab R4 without their underlying evidence.
