# E5d — German 2025 EEG workbook ↔ PDF source audit

**Research checkpoint: 20 October 2026.** Independently inspected the original official German four-transmission-system-operator (4-TSO) annual EEG 2025 spreadsheet against the companion published PDF. Both source files are SHA-256-pinned. This is a source-number verification, not a third-party financial audit or legal interpretation certification.

## Verified result

**275 checks pass:** 200 original XLSX cached numeric cells match independently extracted PDF entries; 25 technology row totals; 40 four-TSO column totals; 10 independent cross-tab references between source Anlagen 1a/1b and the all-technology regional summary in Anlage 1h. The five major report categories cover 4 transmission operators, the original published sum, 7 generation technologies and their all-technology total. No substantive published-precision discrepancy was detected.

| 2025 solar-specific category | Published sum cell | Official quantity | Unit |
|---|---|---:|---|
| Feed-in remuneration energy | Anlage 1a, H11 | 39,078,150,815 | kWh |
| Feed-in remuneration payments | Anlage 1a, H22 | 8,928,349,025.53 | EUR |
| Floating market-premium payments ONLY | Anlage 1b, H12 | 1,776,316,928.14 | EUR |
| Market-premium eligible energy | Anlage 1b, H23 | 23,942,099,936 | kWh |
| **Other direct-marketing solar energy** | Anlage 1b, H35 | **5,885,544,088** | **kWh** |

The first four reproduce the E5c solar financial categories independently at source-cell level. The fifth is **new contextual evidence**: 5.886 TWh of solar electricity under *sonstige Direktvermarktung* (other direct marketing) is a distinct marketing category, **not an additional floating market-premium support payment**.

**Important:** Adding the three solar kWh categories does **not** establish a complete national physically injected solar-electricity volume. The source feed-in section includes certain legacy self-consumed PV remuneration (pre-2012 law), and category definitions/reporting coverage differ. Similarly, the two E5c gross support payments cannot be mechanically equated to total new-solar investment costs, German federal EEG budget cash, retail customer expenditure or producer gross revenue.

## Methodology

The source extractor reads the Office Open XML ZIP package using the Python standard-library zipfile and xml.etree modules, without changing the spreadsheet or using a formula recalculation engine. It separately reads the official PDF pages 1–2 using Poppler pdftotext, parses the 5 documented source tables, and checks row/column identities. It verifies publisher-byte SHA-256 against the E5c frozen original source registry, then computes and saves each transmission operator's category totals and every audit count.

Original official source:
https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen

Artifacts:
- Pinned evidence: docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json
- Offline summary: docs/research/data/europe_eeg_xlsx_audit_outputs/eeg_xlsx_verification.json
- Offline report: docs/research/data/europe_eeg_xlsx_audit_outputs/eeg_xlsx_review_report.md
- Primary-source extractor: scripts/renewables_eeg_xlsx_audit.py
- Offline validator: scripts/lib/renewables_eeg_xlsx_audit.mjs
- Report runner: scripts/renewables_eeg_xlsx_audit.mjs
- Tests: test-node/renewables_eeg_xlsx_audit.test.js

Original XLSX and PDF source files are **not** mirrored in this repository. Their hashes, URLs and sizes remain pinned to the E5c primary-source registry. Repeat the source verification after downloading both publisher originals:

    python3 scripts/renewables_eeg_xlsx_audit.py --xlsx=/path/to/2025.xlsx --pdf=/path/to/2025.pdf --out=/tmp/source_recheck.json

Then offline Node.js v22:

    npm run research:europe:eeg-xlsx-audit
    npm run research:europe:eeg-xlsx-audit-test

**Not covered:** recalculation of all Excel formulas, the entire 2,592-row corrections/adjustments ledger, complete federal-account bridge, system-wide solar generation, electricity end-customer pass-through, fiscal/tax incidence, country investment-return rankings or social-welfare causality. Independent external legal/source review and GitHub-hosted CI confirmation remain required.

**Decision:** The specific E5c original-workbook-vs-PDF source-number gate now passes. No Policy Lab R4 monetary validation, merge or deployment is implied.
