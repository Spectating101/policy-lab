# E5b — Actual German/Spanish solar auction awards and Spanish REER settlement

**Research checkpoint as of 19 October 2026.** This case is sourced from official published auction results and, for Spain, actual OMIE market-operator settlement data. It is NOT a comparison of equal-vintage investments, a national cost-efficiency ranking, an audit of real plant cash flows, proof of a retail bill reduction, or a fiscal/public-welfare valuation. Policy Lab's R1–R4 claim-admission regime remains unchanged.

## What is empirically established?

**Germany: actual solar auction awards, not disbursements.** Bundesnetzagentur publishes separate ground-mounted first-segment and rooftop second-segment solar tender outcomes. Each auction's pay-as-bid awarded capacity (MW) and capacity-weighted award value (originally eurocents per kWh) were extracted and converted by the correct factor, **1 ct/kWh = EUR 10/MWh**.

The **three 2025 ground-mounted auction rounds** (March, July, December) averaged **EUR 46.60, 48.40 and 50.00/MWh** respectively. Across those three rounds, the awarded 7,250.630 MW and weighted round-level average approximately EUR 48.26/MWh are derived from published rounded averages; they are not a raw bid-level official aggregate and do not indicate commissioned capacity. The three 2025 rooftop rounds averaged **EUR 91.00, 92.20 and 96.60/MWh** (853.169 MW, derived weighted average ~EUR 93.20/MWh). The registry also includes the two published 2026 ground-mounted rounds (March EUR 49.40, July EUR 47.90) and rooftop rounds (February EUR 95.60, June EUR 97.20). An October 2026 rooftop award result was not included at this freeze because it had not been published.

Primary official tables:
- https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/Ausschreibungen/Solaranlagen1/BeendeteAusschreibungen/start.html
- https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/Ausschreibungen/Solaranlagen2/BeendeteAusschreibungen/start.html

**Spain: historic REER auction awards, not contemporaneous German alternatives.** MITECO's January 26, 2021 solar auction awarded 2,036 MW of photovoltaics at a capacity-weighted EUR 24.47/MWh (EUR 14.89–28.90 range). The separate October 19, 2021 round, reported in the MITECO release dated October 20, awarded 866 MW photovoltaics and reported EUR 31.65/MWh for PV. Different bid types, vintages, financing conditions, regional solar resources and revenue rules prohibit an equal-condition EUR/MWh Germany–Spain comparison.

Primary official releases:
- https://www.miteco.gob.es/es/prensa/ultimas-noticias/2021/01/el_miteco_celebralaprimerasubastarenovabledelperiodo2020-2025par.html
- https://www.miteco.gob.es/content/dam/miteco/es/prensa/211020elmitecoadjudica3124mwderenovablesquerebajaranlafacturadelaelectricidadyfacilitaranlaaccionclimatica1_tcm30-531951.pdf

**Spain: 2025 observed actual REER financial settlement.** The market operator OMIE states in its annual 2025 electricity-market report that settlement with the first registered operating REER installations began on March 15, 2025. OMIE explicitly records **EUR 1,391,881 of REER settlement income for participating generating installations** and **EUR 335,490 of settlement deficit allocated among Spanish domestic purchasing units** according to their final programmes. This is the report's 2025 scope, not the whole capacity awarded in 2021. The two published monetary quantities have distinct descriptions; do not invent an unreported counterparty or an artificial accounting equality by subtraction. The deficit allocation is an operator market mechanism and **must not automatically be labeled direct government tax-funded expenditure**. Household tariff pass-through is not measured.

OMIE annual report: https://www.omie.es/sites/default/files/2026-03/informe-anual-2025_2.pdf (PDF page 9, printed page 7, visually verified). Its executive summary also confirms that the 2025 intraday/day-ahead markets began shifting toward 15-minute trading intervals. This study does not mistakenly convert 2025 settlement values into hourly time series.

## Real policy design is not E5a's hypothetical full two-way CfD

**Germany EEG 2023** Annex 1 defines the sliding market-premium calculation for eligible direct-marketed renewable generation. For the relevant annual-market-value vintages: market premium per eligible kWh = max(0, applicable reference/award value minus technology-specific annual solar market value). Earlier vintages may have monthly references, and §51 negative-price and transitional exceptions condition eligibility. This mechanism is not equivalent to an unconditional symmetric two-way CfD that automatically returns all upside to government.

German statute and §51:
- https://www.gesetze-im-internet.de/eeg_2014/anlage_1.html
- https://www.gesetze-im-internet.de/eeg_2014/__51.html

**Spain REER under Real Decreto 960/2020** Articles 18 and 23 establishes recognised auction prices and conditional market-price adjustments. OMIE settles relevant day-ahead/intraday market differences and redistributes REER surpluses or deficits across eligible domestic electricity-acquisition units. Article 18(4) generally excludes zero-and-negative-price market periods from qualifying auction energy, subject to auction-specific exemptions. Actual real-world contracts and eligible volume are required before computing an individual installation settlement.

Spanish statute: https://www.boe.es/buscar/act.php?id=BOE-A-2020-13591

**EU electricity market reform Regulation (EU) 2024/1747** Article 19d establishes prospective two-way CfD or equivalent direct-price support for covered new investment contracts from 17 July 2027, with specified later offshore hybrid cases. It did not retroactively turn the above 2021/2025 national schemes into the artificial E5a full-injection €90/MWh model. Legal source: https://eur-lex.europa.eu/eli/reg/2024/1747/oj/eng .

## Machine-readable evidence and reproducibility

- Pinned primary evidence registry: docs/research/data/europe_policy_real_auctions_e5b_registry.json
- Offline derived summary: docs/research/data/europe_policy_real_auctions_e5b_outputs/e5b_verified_evidence_summary.json
- Offline human report: docs/research/data/europe_policy_real_auctions_e5b_outputs/e5b_real_auctions_report.md
- Original source extractor: scripts/renewables_policy_real_awards_e5b.py
- Read-only analytical validator/aggregator: scripts/lib/renewables_policy_real_awards_e5b.mjs
- Tests: test-node/renewables_policy_real_awards_e5b.test.js

The five official original HTML/PDF documents are NOT committed due to reuse/size concerns. URLs, exact source document hashes, byte sizes, units and extraction period are pinned in the registry. The German auction tables evolve with time, so refreshes legitimately change SHA-256 even if past round values are unchanged. A refresh should create a new observed evidence release, not overwrite the old source's provenance.

To reproduce source extraction, download the five official publisher files to accessible paths and execute:

    python3 scripts/renewables_policy_real_awards_e5b.py --de-ground=/tmp/de_pv_ground.html --de-rooftop=/tmp/de_rooftop.html --es-jan=/tmp/es_pv_jan.html --es-oct=/tmp/es_oct_2021.pdf --omie-2025=/tmp/omie_annual_2025.pdf --out=/tmp/real_policy_awards.json

Requires Python 3, BeautifulSoup4 and the system Poppler pdftotext tool. The extractor validates required table columns, ranges, source text markers, and official OMIE 2025 reported monetary figures. If the PDF has garbled glyph spacing, extraction matches the numeric values and visually inspected context rather than inventing OCR results.

Offline under Node v22:

    npm run research:europe:real-awards
    npm run research:europe:real-awards-test

The offline validator distinguishes awarded capacity, published mean price, documented programme mechanism and actual operator settlements. It prohibits inferred plant operation, equal-year country cost comparisons and fictitious public fiscal arithmetic. This is a **research evidence-source checkpoint**, not a Policy Lab R4 claim of independently validated real-world cash receipts.

## E5c empirical gate — where to go further

To compare who actually gained and paid, we need actual, **date-aligned operational payment series**:
1. More granular OMIE REER settlement tables with real energy units and applicable REER plants/cohorts, not only the 2025 annual total.
2. German EEG support accounts (real payments, government financing, market premium reference) for a matching year and eligible project cohort.
3. Measured site electricity generated/delivered, generator revenue sources, legal exemption hours, auction reference prices, balancing and system-grid fees.
4. Evidence of onward pass-through by the electricity acquisition units to final consumers and the distribution across vulnerable/other customer groups.

Until these are obtained, **no claim that Germany or Spain has the more efficient subsidy, stronger consumer protection or higher societal return is supported**. Direct fiscal outlay, merchant contract settlement, bill incidence and resource savings must remain distinct.
