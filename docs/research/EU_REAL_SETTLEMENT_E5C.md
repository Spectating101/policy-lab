# E5c: Observed 2025 renewable-energy support accounts and financial incidence

**Source-pinned research checkpoint, 19 October 2026.** E5c tests what we can genuinely reconcile between Germany's 2025 EEG payments and Spain's 2025 REER settlements. It is **not** a comparison of equal-technology/equal-vintage projects, national policy cost-effectiveness, customer electricity bills, fiscal burden by household or social welfare.

## Actual 2025 accounts, not E5a's hypothetical strike prices

**Germany:** the four transmission-system operators published their 2025 EEG annual accounting on 4 September 2026. In Anlage 1.1 (original PDF pages 1–2), qualifying solar feed-in remuneration relates to **39,078,150,815 kWh** and **EUR 8,928,349,025.53**. The solar floating-premium category covers **23,942,099,936 kWh** and **EUR 1,776,316,928.14** of **premium payments**, not total realized electricity-sale revenue. The two gross support categories together cover **63,020,250,751 kWh and EUR 10,704,665,953.67**. This does not equal federal annual net financing and cannot be equated to one new PV cohort or German solar project LCOE.

Original sources and 2025 official XLSX: https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen

**Germany federal financing:** The German Ministry of Finance's provisional federal budget closing figures reported approximately **EUR 16.5 billion** in 2025 federal EEG support funding **for all technologies**; EEG support financing shifted into the federal core budget from January 2025. This is a rounded provisional federal funding account, **not a financial double-entry match to solar-only TSO categories**. The consumer EEG levy was removed starting in 2023.

Official ministry: https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2026/01/Inhalte/Kapitel-2-Analysen/2-1-abschluss-bundeshaushalt-ktf-svik-2025.html

**Spain:** OMIE's 2025 annual report Section 4.5 (PDF page 37 / printed page 35) contains monthly market settlement for operating REER participants from March to December 2025. Reported annual totals: **26,433 MWh auction-eligible energy, 3,917 MWh energy in market-price exemption periods, 30,350 MWh total settled; EUR 1,391,881 reported REER settlement income to participating producers; EUR 335,490 net REER deficit allocated among domestic acquiring-unit holders, across 189,443,474 MWh of acquiring demand**. The reported annual allocation burden was **EUR 0.001771 per MWh of domestic acquiring-unit demand**. This denominator is **not** the REER plants' produced energy; it is not a verified customer retail bill charge or direct tax expenditure.

Original OMIE report: https://www.omie.es/sites/default/files/2026-03/informe-anual-2025_2.pdf

## Why these numbers must not be directly ranked

Germany EEG encompasses a large stock of legacy subsidized installations over many years; the 2025 solar feed-in category includes legacy and eligible own-consumption arrangements. Germany's within-category feed-in remuneration averages EUR 228.47/MWh of that category's electricity; its separate floating-market-premium averages EUR 74.19/MWh, *excluding* spot-market proceeds. Neither figure is the capex, LCOE, or required contract price of a new German solar facility.

Spain's REER programme reported settlement for its **first operating projects from March 2025**. The EU-wide and Germany-wide legacy EEG volumes, public budget financing, OMIE REER participant settlement flows, and demand allocation cannot be placed in one financial denominator. Even though the *reporting year* is aligned, the **contract cohorts, supported-energy eligibility, institutional payers, and accounting scopes differ substantially**.

As printed, Spain's independently rounded monthly producer-income figures sum **EUR 1 above** the published annual total; the monthly settled-energy observations sum **1 MWh above** the published annual total. The official annual total is retained rather than assigning fictitious corrections to any given month. Since the OMIE PDF's glyph positioning interleaves some digit sequences, monthly values are explicitly **manually transcribed and checked** against the published annual totals and monthly unit allocations rather than misleadingly described as fully automatic extraction.

## Deliverables

- Source-backed E5c dataset: docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json
- Derived 2025 operator/counterparty reconciliation: docs/research/data/europe_policy_actual_settlement_2025_e5c_outputs/e5c_account_reconciliation.json
- Full month-by-month report: docs/research/data/europe_policy_actual_settlement_2025_e5c_outputs/e5c_actual_settlement_report.md
- Python source digest and PDF parser: scripts/renewables_policy_real_settlement_e5c.py
- Offline Node validation/report pipeline: scripts/lib/renewables_policy_real_settlement_e5c.mjs and scripts/renewables_policy_real_settlement_e5c.mjs
- Tests: test-node/renewables_policy_real_settlement_e5c.test.js

All three official source files are **not mirrored** in the repo. The source manifest pins both source PDF byte hashes and the German official XLSX hash. The German PDF provides independently parsed four-operator aggregate values; the official XLSX is saved as **source cross-reference only**, not represented as programmatically analyzed cell data. The Spanish PDF's printed table is transcribed to a source-pinned registry and can be audited against PDF Section 4.5. Any upstream content update must start a new research-source vintage rather than overwrite the frozen source hash.

Re-extract original official PDF source documents with Python 3 and Poppler pdftotext using scripts/renewables_policy_real_settlement_e5c.py. Then run:

    npm run research:europe:real-settlement
    npm run research:europe:real-settlement-test

These findings constitute **official reported payment and allocation evidence**, not proof of individual project bankability, customer bills, fiscal regressivity, extra renewable investment, carbon savings, GDP impact or Policy Lab R4 assurance.

## Next gate: E6 system welfare and final customer incidence

We need actual German public financing-source reconciliation to individual eligible generators, Spain suppliers' onward pass-through to retail rates, eligible installation-level 2025 generation, contracted cash receipts and a defensible economic counterfactual without policy. Social-welfare effects also require resource costs, electricity generation additions, reliability, market-price response, transmission constraints and marginal emissions. Neither the aggregate EEG expenditure nor REER transfer can establish these on its own.
