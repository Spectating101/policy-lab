# E5f — Germany 2025 EEG support and correction crosswalk

**Primary-source-verified annual accounting, not an individual bank-transfer reconciliation.**

The earlier E5e research found a €920,872,047.82 difference between Germany's 2025 EEG bank-account support outflows and the later 2025 annual payment-category amounts. E5f includes the additional recipient support categories and formally reported retrospective corrections from the complete annual statement.

## Verified numerical bridge

| German 2025 EEG financial measure | EUR |
|---|---:|
| Feed-in remuneration | 9,459,423,967.75 |
| Floating market premium | 8,132,317,940.45 |
| **Old two-category comparison** | **17,591,741,908.20** |
| Other net current-year categories and deductions | −53,503,220.28 |
| **Annual entitlement before corrections** | **17,538,238,687.92** |
| Retrospective §20 EnFG corrections | +250,676,349.71 |
| **Final adjusted annual support amount** | **17,788,915,037.63** |
| Earlier 2025 bank-account principal support cash outflows | 18,512,613,956.02 |
| **Remaining cross-report difference** | **723,698,918.39** |

The expanded annual-recipient statement narrows the prior €920,872,047.82 numerical comparison difference by **€197,173,129.43** (**21.41%**). This is an **arithmetic comparison of published totals**, not proof that these additional annual-recipient categories correspond to specific 2025 bank-account transfers. The December 2025 EEG cash-account snapshot (released January 2026) and annual entitlements compiled July 2026 and published September 2026 have different cash-versus-entitlement bases, vintages and coverage.

## What the original official data reveal

The [official German EEG 2025 annual financial statement](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen), PDF page 20 and workbook Anlage 1h rows 864 and 1727, explicitly itemizes eight money categories: feed-in remuneration, market premium, tenant solar, flexibility, municipal participation, project-security contributions, penalties and avoided grid fees. Penalties and avoided network charges are deducted from the base sum. A penalty adjustment in the retrospective row has a negative sign; this changes the signed sum and must not be converted to a positive disbursement.

The source extractor checks every category and both subtotal formulas from **two independent readings**: original publisher PDF page-20 printed values and original official XLSX cached cells, with hashes pinned to E5d. Original E5e earlier bank-account cash figures are separately pinned. All arithmetic is computed in exact integer EUR cents.

Germany's [EnFG §19](https://www.gesetze-im-internet.de/enfg/__19.html) covers annual settlements and [§20](https://www.gesetze-im-internet.de/enfg/__20.html) later corrections. Their timing provides an important reason not to interpret the two reports as same-date bank records. It does **not** show which recipient was paid on which date.

## Research deliverables

- Source-pinned original-document crosswalk: docs/research/data/europe_de_2025_eeg_adjustment_e5f_registry.json
- Offline validated machine summary: docs/research/data/europe_de_2025_eeg_adjustment_e5f_outputs/eeg_adjustment_crosswalk.json
- Offline reported comparison: docs/research/data/europe_de_2025_eeg_adjustment_e5f_outputs/eeg_adjustment_crosswalk.md
- Python original-document reader: scripts/renewables_eeg_adjustment_e5f.py
- Node crosswalk validator: scripts/lib/renewables_eeg_adjustment_e5f.mjs
- Node report CLI: scripts/renewables_eeg_adjustment_e5f.mjs
- Unit/integrity tests: test-node/renewables_eeg_adjustment_e5f.test.js

To re-extract source values, download the original official 2025 PDF and XLSX from the operator above and run:

    python3 scripts/renewables_eeg_adjustment_e5f.py --annual-pdf=/path/to/annual_2025.pdf --annual-xlsx=/path/to/annual_2025.xlsx --out=/tmp/reextract_e5f.json

Run the offline review under Node 22:

    npm run research:europe:eeg-adjustment
    npm run research:europe:eeg-adjustment-test

The original PDF/XLSX source documents are not redistributed. The original source digest comparison, sign handling, annual adjustment arithmetic and blocked interpretation are reproducible.

## Interpretation and remaining gate

**The €723.70 million remaining discrepancy is not an identified expenditure, subsidy recipient or fiscal loss.** The 2025 bank-account principal payment line and later entitlement/retrospective statement may differ through cash timing, contractual coverage, corrections or reporting basis. The present source evidence does not assign that difference among these possibilities.

A true E5g transaction reconciliation would require matched monthly cash-remittance references, §6 EnFG account true-ups, counterparty settlements, eligibility years and full producer-level payment detail. Until then, do not claim German solar investment bankability, taxpayer or retail-bill incidence, social-welfare effects, money missing or any Policy Lab R4 monetary certification. No merge or deployment is implied.
