# Policy Lab — Germany–Spain electricity-market comparison (E2)

**Scope:** Frozen-data descriptive research extension. Nothing here changes Policy Lab's claim admission, R1–R4 evidence boundaries, financial products or public app.

**Period:** June 1 through June 30, 2025 UTC (720 complete synchronized hours), exclusive end July 1 00:00 UTC. This window avoids the European daylight-saving transition.

Read the [E2 report](data/europe_de_es_2025_06_outputs/report.md), [machine-readable results](data/europe_de_es_2025_06_outputs/results.json), and [E1 source methodology](EU_RENEWABLE_ECONOMICS_V1.md).

## Two actual published input pipelines

| Market | Price evidence | Solar evidence |
|---|---|---|
| Germany | Bundesnetzagentur SMARD DE-LU day-ahead, hourly EUR/MWh, filter 4169 | SMARD German PV production, hourly MWh, filter 4068 |
| Spain | Official OMIE MARGINALPDBC Spain day-ahead prices, hourly and locally indexed | Fraunhofer ISE Energy-Charts v2 Spain public_power aggregate solar, 15-minute MW |

Original Spanish price source: [OMIE](https://www.omie.es/en/file-access-list?realdir=marginalpdbc). The ES price is the **sixth semicolon-delimited field**, after the Portuguese price. There are 24 1-based historical local delivery-hour periods per day in this June sample.

Original solar source: [Energy-Charts API](https://api.energy-charts.info/), published by Fraunhofer ISE under **CC BY 4.0** (attribute Energy-Charts). Its category is aggregate **solar**, **not independently validated as PV-only**. Potential solar thermal output and coverage differences prevent labeling the entire figure photovoltaic revenue.

The German CSV/manifest from E1 are unchanged. The Spanish snapshot includes a joined hourly CSV and a manifest with 31 OMIE file URLs plus raw SHA-256 digests, Energy-Charts source URL and body digest, retrieval metadata, and the transformed CSV digest. **No original OMIE day files or raw 1.5 MB Energy-Charts body are committed.** The data file is transformed research data, not an original-file mirror.

OMIE's blanket redistribution licence was **not independently established**. Confirm reuse rights before making the repo public again or commercializing this data. CC BY 4.0 attribution applies to Energy-Charts, not automatically to OMIE.

## Reproduction

Requires Node.js 22. Offline replay from frozen snapshots requires no API access.

    npm run research:europe:compare
    npm run research:europe:compare-test

Optional fresh Spain data pull (network access required):

    node scripts/renewables_spain_fetch.mjs --start=2025-06-01 --end=2025-07-01 --csv=docs/research/data/omie_energycharts_es_2025_06_hourly.csv --manifest=docs/research/data/omie_energycharts_es_2025_06_manifest.json

**Do not silently replace a published snapshot.** For a different time window, save a new period-specific CSV and manifest, review any revisions, and compare the new digest. A hash proves local content identity, not source authentication.

## Time zone and unit rules

1. Each UTC hour is mapped through IANA **Europe/Madrid** to the OMIE local calendar day and period. June 1 00:00 UTC maps to June 1 period 3; June 30 22:00 UTC maps to July 1 period 1. These are *not* aligned by local clock labels.
2. Four validated 15-minute Energy-Charts **MW** samples are integrated into each hourly **MWh** interval by sum(MW × 0.25 hours), with no missing, duplicate, negative or nonnumeric inputs allowed.
3. Both harmonized CSVs require exactly matching UTC hours; rows and ranges are validated against period and digest manifest.
4. **DST-transition days are outside this first adapter's supported scope** because OMIE local days can have 23/25 periods. The adapter fails rather than guessing a 24-hour mapping. Add separate DST tests and support before expansion to those dates.

## Findings from the June 2025 sample only

| Descriptive metric | Germany | Spain |
|---|---:|---:|
| Average day-ahead electricity price (EUR/MWh) | 64.02752778 | 72.80863889 |
| Source solar-generation-weighted price proxy (EUR/MWh) | 20.06969366 | 37.76479547 |
| Solar capture price / arithmetic price ratio | 0.31345414 | 0.51868564 |
| Negative wholesale-price hours | 141 | 55 |

There were **45 UTC hours with negative prices in both markets**, 96 in Germany alone, 10 in Spain alone, and 569 in neither. Correlation of same-hour day-ahead prices was **0.68628943** in this window.

These are **descriptive price exposure statistics**. The solar definitions, price bidding zones, and generation geographies are not identical. The result is **not** an apples-to-apples PV yield, investment ranking, causal policy comparison, project profitability, site capacity factor, or annual forecast. No asset receives or is guaranteed these prices.

### Independent OMIE calendar-month cross-check

OMIE's official [June 2025 monthly market report](https://www.omie.es/sites/default/files/2025-07/informe-mensual_062025_es.pdf), executive summary p. 3 (PDF page 5), states the Spanish day-ahead arithmetic price mean as **EUR 72.60/MWh** for the local June calendar month. Reconstructing local-month prices from the same OMIE day records gives **EUR 72.5972083/MWh**, which rounds to that published figure. The synchronized **UTC** June window instead averages **EUR 72.8086389/MWh**: it excludes June 1 local hours 00:00–01:59 (EUR 60, EUR 36.07) and includes July 1 local hours 00:00–01:59 (EUR 129.98, EUR 118.32). This is a clock-boundary definition difference, not an unexplained data discrepancy.

The E1 stylized storage simulation is **not** promoted into a country-versus-country financial-return comparison; its inputs and technology definitions are not suitable for that inference.

## Review gates

- Check the Spain OMIE period mapping against official historical documentation and monthly price summaries.
- Establish Energy-Charts source technology definition and whether solar thermal enters the dataset; harmonize PV explicitly before claiming a PV-specific comparison.
- Reconcile Spain geography (peninsular vs mainland+islands) and Germany solar versus DE-LU price coverage.
- Check OMIE reuse rights and preserved attribution, with the repository's private/public publication boundaries.
- Add daylight-saving transition fixtures before multi-season work.
- Preserve the boundary separating descriptive market data from Policy Lab financial claim authorization.

**E3** project economics would require project-specific CAPEX, OPEX, observed generation, degradation, grid constraints, financing and contract terms. **E4** technology assessment would require independent evidence on cost, lifetime, readiness and real-world performance for tandem solar, batteries, geothermal and flexible loads. Neither E3 nor E4 has been delivered by this E2 study.
