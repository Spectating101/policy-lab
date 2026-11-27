# Policy Lab — Germany–Spain synchronized electricity market comparison (E2)

**Scope:** 2025-06-01T00:00:00.000Z to 2025-07-01T00:00:00.000Z (UTC, end exclusive); 720 paired observed market hours.

| Descriptive statistic | Germany (DE-LU price / DE photovoltaic) | Spain (ES OMIE price / ES solar aggregate) |
|---|---:|---:|
| Hourly unweighted average EUR/MWh | 64.02752778 | 72.80863889 |
| System generation-weighted capture-price proxy EUR/MWh | 20.06969366 | 37.76479547 |
| Capture / average-price ratio | 0.31345414 | 0.51868564 |
| Negative-price hours | 141 | 55 |
| Negative-price hour share | 0.19583333 | 0.07638889 |
| Share of source solar energy in negative-price hours | 0.46940624 | 0.14285824 |

### Synchronized prices

- Both markets negative: 45 UTC hours
- Germany only negative: 96 UTC hours
- Spain only negative: 10 UTC hours
- Neither market negative: 569 UTC hours
- Hourly price Pearson correlation within this specific window: 0.68628943

### Source handling and limitations

- **Germany:** SMARD German national photovoltaic power and DE-LU bidding-zone price are not exactly identical geographical coverage.
- **Spain:** OMIE ES day-ahead *hourly* civil-period prices are converted from Europe/Madrid to UTC. Fraunhofer Energy-Charts *quarter-hourly MW* aggregate solar is integrated into hourly MWh. The source does **not** establish PV-only output (may include solar thermal), so capture prices cannot be read as a harmonized PV-specific performance contest.
- Price series from two different operators are matched at exact UTC hours; not at local clock hour.
- Capture price = sum(hourly price * corresponding solar-generation MWh) / sum(solar-generation MWh). This is a **system price exposure proxy**, not realized generator payment.
- **Single-month descriptive result:** not an annual forecast, not a test of policy causality, not an investment ranking, and not evidence of project bankability.
- Snapshot SHA-256 and source URLs are stored in the two manifests; digests verify local identity, not origin authenticity or unchanged remote sources.
- OMIE source files are accessible at https://www.omie.es/en/file-access-list?realdir=marginalpdbc ; Fraunhofer Energy-Charts API documentation at https://api.energy-charts.info/ ; Bundesnetzagentur SMARD data at https://www.smard.de/en.

### Audit and replay

Run: npm run research:europe:compare

Source CSV SHA-256 DE: ae6e2e2a6d5d2c6083eea0624f59facd93708eeb422f739ade6548a7ccc6b96b

Source CSV SHA-256 ES: b00f483ac23cf0dedab82836bd5c363ea8fc2a70816c054123908afc9bff0225
