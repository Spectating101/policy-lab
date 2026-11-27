# Policy Lab — European renewables economics, first research slice

**Status:** experimental, reproducible research add-on; no change to Policy Lab's canonical case-assessment engine, R1–R4 claims, Sepolia, or public browser UI.
**Initial dataset:** Germany / DE-LU price and German solar generation, June 2025 (720 complete UTC hours).
**Snapshot:** [CSV](data/smard_de_2025_06_hourly.csv) · [retrieval and attribution manifest](data/smard_de_2025_06_manifest.json) · [report](data/smard_de_2025_06_outputs/report.md) · [machine-readable analysis](data/smard_de_2025_06_outputs/results.json).

## Why this exists

Evidence that renewable energy can be generated is not evidence that a project earns money. Variable renewables increasingly produce during hours of weak or negative wholesale prices. A transparent economics investigation needs to separate:

1. **Observed market:** time-weighted day-ahead price, renewable-generation-weighted capture price, negative-price exposure.
2. **Constructed project proxy:** scaling a national hourly generation shape to a stylized maximum MW. Not any individual site.
3. **Declared dispatch policy:** whether the plant curtails, charges a co-located battery, or discharges it, with physical battery bounds.
4. **Derived results:** scenario revenue and window-only incremental gross contribution.
5. **Unanswered investment decision:** no project-specific CAPEX, OPEX, tariffs, PPA/CfD settlement, basis risk, degradation, taxes, merchant forecasts, or site information means *no credible NPV or return on investment*.

This is a separate economics workstream; it does **not** change existing Policy Lab assurance grades, evidence authorization, SPK or monetary claims. Its outputs should not be presented as Policy Lab's existing claim-assessment decisions.

## Empirical observation, Germany June 2025

Run the checked-in snapshot and review its generated report rather than copying numbers from an upstream press article:

```bash
node scripts/renewables_economics.mjs \
  --csv=docs/research/data/smard_de_2025_06_hourly.csv \
  --manifest=docs/research/data/smard_de_2025_06_manifest.json \
  --out=out/europe-renewables
```

The snapshot has 720 hourly observations; observed average day-ahead price was approximately **EUR 64.03/MWh**, while the *German-system-wide solar-production-weighted price proxy* was approximately **EUR 20.07/MWh**. There were **141 negative-price hours**. These are one-month descriptive measurements, not a trend estimate. Price is for the **DE-LU bidding zone**; generation is the **DE aggregate**, so regions are not identical.

The observed energy data are national aggregates. They cannot establish any particular plant's true production, transaction terms, balancing exposure, or physical curtailment.

## Stylized solar–storage counterfactual

The baseline scales each hour's German aggregate solar output by the maximum observed June generation to create a **1 MW peak-matched proxy**. The term *1 MW* is a scaling convention, **not** measured site capacity or predicted output. This constructed profile does not reproduce site weather, solar asset orientation, actual capacity factor, or individual-plant bidding.

Default grid export limit is **2 MW** for the combined plant and battery (declared headroom, not measured interconnection). Default battery: **2 MWh / 1 MW**; round-trip efficiency **88%**, symmetrically split into charging and discharging efficiency. Starts empty, cannot grid-charge, and charges only from available proxy solar when price is at most **EUR 35/MWh**; discharges when price is at least **EUR 95/MWh**. Solar is curtailed below **EUR 0/MWh**. There is no optimization, perfect foresight, or control-system forecast; thresholds are analyst assumptions. Initial and terminal stored energy are reported; terminal energy is not monetized.

The resulting gross revenue difference is **not battery profit**. It excludes all fixed and investment costs and accounts for variable cycling costs only when supplied. A negative-price curtailment assumption is a modeling choice, not a claim about actual subsidies or an operator's dispatch rights.

Change assumptions to reproduce sensitivities:

```bash
node scripts/renewables_economics.mjs \
  --csv=docs/research/data/smard_de_2025_06_hourly.csv \
  --manifest=docs/research/data/smard_de_2025_06_manifest.json \
  --out=out/europe-storage-sensitivity \
  --battery-mwh=4 --battery-mw=1 --export-mw=1 --round-trip-efficiency=0.85 \
  --charge-below=25 --discharge-above=110 --cycling-cost=12
```

For a **different** observed period, refresh to a new pair of snapshot filenames, compare and review rather than silently overwrite:

```bash
node scripts/renewables_smard_fetch.mjs \
  --start=2025-06-01 --end=2025-07-01 \
  --csv=docs/research/data/smard_de_2025_06_hourly.csv \
  --manifest=docs/research/data/smard_de_2025_06_manifest.json
```

The fetcher requires 100% synchronized hourly coverage, rejects missing/null values and overlapping intervals, and caps requests at 93 UTC days. The CSV has exact UTC hour starts and units `EUR/MWh` and `MWh per hourly interval`; the manifest records its retrieval time, source request URLs, and a SHA-256 of the complete CSV. Offline replay verifies the hash when the manifest is supplied. **Hashes prove local file identity, not independent physical source authentication.** The publisher can revise historical series.

## Data licence, source attribution, and market interpretation

Data reproduced here from **Bundesnetzagentur | SMARD.de**, used under **CC BY 4.0** with attribution and modifications (hourly synchronization and reformatting). Source: https://www.smard.de/en/datennutzung

- SMARD official download: https://www.smard.de/en/downloadcenter/download-market-data
- Chart-data API documentation (third-party documented interface): https://github.com/bundesAPI/smard-api/blob/main/openapi.yaml
- Price series: SMARD filter `4169`, region `DE-LU`, resolution `hour`.
- Solar: SMARD filter `4068`, region `DE`, resolution `hour`.
- European market interpretation: ACER market report, https://www.acer.europa.eu/monitoring/electricity-gas-key-developments-2026

Price capture is `sum(hourly PV MWh × market EUR/MWh) / sum(hourly PV MWh)`. Comparing it to a time-average price illustrates temporal value rather than a revenue contract; generation-weighting does not account for preferential tariffs, subsidy support, traded volumes, hedging, negative-price support rules, balancing or grid congestion.

## Research sequence and evidence gates

| Gate | Next inquiry | Completion criterion |
|---|---|---|
| E1 (landed) | Reproducible Germany one-month observed price/capture + bounded threshold dispatch | Published snapshot, digest, code, tests, report, no site-profit claim |
| E2 | Multi-season Germany + Spain comparison | Licensed verifiable Spanish series from OMIE/REE or ENTSO-E; explicit time zone, bidding zone, units, coverage; harmonized comparison |
| E3 | Bankable solar/storage project cases | Project-specific CAPEX/OPEX, tax/tariff model, duration, degradation, contracted vs merchant split and sensitivity ranges; no overclaim |
| E4 | New technology assessment | Tandem PV, long-duration storage, grid-forming inverters, geothermal evaluated on maturity, observable cost, performance, evidence confidence |
| E5 | Grid and policy constraints | Congestion, curtailment, CfD/PPA rules and ancillary markets; explicitly model counterfactual policies separate from enacted law |
| E6 | Integration | Only once reproducibility and review pass, decide if a separate frontend research route adds useful inspection; don't mutate claim-assessment semantics |

Candidate authoritative datasets for E2/E5: Germany SMARD, Spain OMIE (https://www.omie.es/es/market-results), ENTSO-E Transparency Platform (https://transparency.entsoe.eu/), European Commission/ACER. **Spain is not implemented or compared in E1.** Do not infer geographical superiority from E1.

## Validation

```bash
node --test test-node/renewables_economics.test.js
npm run policy-lab:surface
npm run policy-lab:preflight
```

The module uses only Node standard-library APIs and does not modify the existing `constraint-core` engine. The CSV, manifest and outputs are intentionally tracked research evidence, not secrets or credentials.
