# E5b — Official renewable auctions and observed REER settlement in Germany and Spain

**Evidence registry:** Germany 2025–2026 auction awards; Spain 2021 REER PV auction awards; 2025 OMIE *actual REER settlement aggregate*. Different dates, programme rules, plant cohorts, and settlement scope. These are not directly comparable project prices or public fiscal spending and do not establish causal consumer welfare impacts.

## Germany: actual published solar auction awards

| Auction | Date | Solar segment | Awarded MW | Weighted mean awarded price €/MWh |
|---|---|---|---:|---:|
| DE_rooftop_2025_02 | 2025-02-01 | rooftop | 316.964 | 91 |
| DE_ground_mounted_2025_03 | 2025-03-01 | ground_mounted | 2,638.389 | 46.6 |
| DE_rooftop_2025_06 | 2025-06-01 | rooftop | 255.367 | 92.2 |
| DE_ground_mounted_2025_07 | 2025-07-01 | ground_mounted | 2,271.476 | 48.4 |
| DE_rooftop_2025_10 | 2025-10-01 | rooftop | 280.838 | 96.6 |
| DE_ground_mounted_2025_12 | 2025-12-01 | ground_mounted | 2,340.765 | 50 |
| DE_rooftop_2026_02 | 2026-02-01 | rooftop | 155.08 | 95.6 |
| DE_ground_mounted_2026_03 | 2026-03-01 | ground_mounted | 2,299.28 | 49.4 |
| DE_rooftop_2026_06 | 2026-06-01 | rooftop | 208.572 | 97.2 |
| DE_ground_mounted_2026_07 | 2026-07-01 | ground_mounted | 2,134.657 | 47.9 |

**Within-year/within-segment calculations only:**
- 2025 ground_mounted: 3 rounds, 7,250.63 MW awards, ~48.26 €/MWh rounded-input weighted award mean. This quantity weights published already-rounded auction averages by awarded MW; it is **not** a per-project bid-level official national average.
- 2025 rooftop: 3 rounds, 853.17 MW awards, ~93.2 €/MWh rounded-input weighted award mean. This quantity weights published already-rounded auction averages by awarded MW; it is **not** a per-project bid-level official national average.
- 2026 ground_mounted: 2 rounds, 4,433.94 MW awards, ~48.68 €/MWh rounded-input weighted award mean. This quantity weights published already-rounded auction averages by awarded MW; it is **not** a per-project bid-level official national average.
- 2026 rooftop: 2 rounds, 363.65 MW awards, ~96.52 €/MWh rounded-input weighted award mean. This quantity weights published already-rounded auction averages by awarded MW; it is **not** a per-project bid-level official national average.

## Spain: actual published REER PV auction awards

| Date | Auction scope | Awarded solar capacity MW | Reported weighted solar award €/MWh |
|---|---|---:|---:|
| 2021-01-26 | REER_2021_01_all_PV | 2,036 | 24.47 |
| 2021-10-19 | REER_2021_10_solar_multiple_reservations | 866 | 31.65 |

Spain REER awards are **2021**, not 2025. The auction allocations alone do not prove all awarded projects began delivering energy on schedule; no per-plant metered generation volume has been imported. Spain January's all-PV weighted mean and October's mixed PV reservation mean do not contain the same individual project set.

## Operator-confirmed Spain REER 2025 monetary settlement — actual data

| Recorded OMIE annual-report item | Reported EUR | Interpretation |
|---|---:|---|
| Settlement income for REER participating producers | 1,391,881 | Reported settlement income, **not** total electricity-sale proceeds or the value of all awarded capacity |
| Deficit allocated to domestic electricity acquisition units | 335,490 | OMIE-reported REER market deficit allocated via domestic purchasing units, **not** asserted to be direct national taxpayer expenditure |

OMIE says its first operating REER plants started market settlements on **15 March 2025**. The two separately published 2025 EUR quantities must NOT be forced to match or subtracted to infer an uncited financial category. Neither is the amount of consumer electricity-bill savings. Report: https://www.omie.es/sites/default/files/2026-03/informe-anual-2025_2.pdf, PDF page 9 (printed page 7).

## Mechanisms: why award prices do not equal observed paid prices

- **Germany EEG 2023:** a sliding market premium is generally based on an applicable auction award / deemed value minus the relevant *technology-specific annual or monthly market value*, floored at zero (Annex 1). The eligibility and negative-price conditions in §51 and vintage provisions matter. It is not the automatically symmetric two-way public CfD of E5a. Germany ground-mounted and rooftop auctions are separate categories. Source: https://www.gesetze-im-internet.de/eeg_2014/anlage_1.html and https://www.gesetze-im-internet.de/eeg_2014/__51.html
- **Spain REER:** Royal Decree 960/2020 Articles 18 and 23 sets auction-price-derived plant remuneration plus market-referencing mechanisms and regulates day-ahead/intraday market settlement through OMIE, allocating surplus/deficit across domestic market acquisition units. Art 18(4) ordinarily excludes energy in periods where market price is ≤€0/MWh from the auction-supported energy volume, instead paying the market price. This is distinct from a single generic strike-price CfD on every MWh. Source: https://www.boe.es/buscar/act.php?id=BOE-A-2020-13591
- **EU Article 19d prospective mandate:** Regulation (EU) 2024/1747 anticipates certain *new direct state price-support investments* under two-way CfDs or equivalents for contracts starting 17 July 2027, with specific offshore hybrid exception. That reform does not automatically reclassify Spain's 2021 REER awards or Germany's 2025 EEG market premiums into one homogeneous public contract. Source: https://eur-lex.europa.eu/eli/reg/2024/1747/oj/eng

## Reproduce original evidence and integrity checks

The extract is derived from **five** official publisher documents (two German Bundesnetzagentur auctions tables, the MITECO 2021 January release HTML, its October 2021 official press PDF, and OMIE 2025 annual market PDF). Each original source URL, file byte length and SHA-256 is recorded in the pinned JSON registry. Original complete HTML/PDF documents are not mirrored in the repo. If publishers update a page, compare hashes and review changed rows instead of overwriting the freeze.

Node.js v22: npm run research:europe:real-awards && npm run research:europe:real-awards-test. Python 3 plus BeautifulSoup4 and system pdftotext re-extracts original source documents: python3 scripts/renewables_policy_real_awards_e5b.py --de-ground=... --de-rooftop=... --es-jan=... --es-oct=... --omie-2025=... --out=...

## Source-coverage gaps and STOP rules

- **DE 2025 actual EEG support cash settled:** no audited comparable country-wide 2025 subsidy amount included. Do not claim German fiscal outlay per awarded MW.
- **ES 2025 per-installation operating capacity, metered volume and hourly REER settlements:** not available in this imported evidence; aggregate REER settlement does not establish delivered energy from the 2021 award winners.
- **Electricity purchasing-unit pass-through to households and vulnerable consumers:** not measured, so any government *or* consumer windfall is unverified.
- **Germany–Spain policy superiority:** not inferable from mismatched years, designs, gross award prices, energy-market conditions, tax and grid differences.
- **Investment underwriting and social welfare:** no actual plant capex, site irradiance, full PPA, income distribution, carbon damages, wholesale dispatch or interconnection effects are observed.

Next E5c gate: machine-readable monthly OMIE REER surplus/deficit breakdown and matched German EEG support/financing accounts, plus volume-weighted cohort production and national spot-market timing for actual installed plants. Keep E5a hypothetical signed-ledger outputs separate from E5b primary published settlement figures. No promotion into R4 monetary evidence based only on award values.
