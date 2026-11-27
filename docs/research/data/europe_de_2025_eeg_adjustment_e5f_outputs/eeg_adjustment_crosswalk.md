# E5f — Germany EEG 2025: §20 recipient adjustments versus earlier bank-account cash outlays

**Official reported amounts. NOT a transaction-level cash reconciliation.** Two different reporting vintages summarize 2025 cash outlays and recipient-year support entitlements.

## Complete annual recipient-side adjustment arithmetic

| Annual statement category | Observed EUR |
|---|---:|
| Feed-in remuneration plus floating market premium | 17,591,741,908.20 |
| Net additional support categories less deductions | -53,503,220.28 |
| **Recipient-year support before retrospective corrections** | **17,538,238,687.92** |
| §20 EnFG retrospective support adjustments | +250,676,349.71 |
| **Final adjusted recipient-year support** | **17,788,915,037.63** |

Original 2025 four-TSO annual EEG PDF page 20, Excel Anlage 1h rows 864 and 1727, independently parsed and verified to the cent. Original source: https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen.

The additional categories include tenant solar, flexibility, municipal participation, project-security support, penalties and avoided network fees. The corresponding retrospective corrections have their own sign convention, which is preserved.

## Early account versus later corrected annual statement

| Cross-publication comparison | EUR |
|---|---:|
| Earlier 2025 EEG bank-account principal support cash expenses | 18,512,613,956.02 |
| Minus simple two-category recipient annual total | −17,591,741,908.20 |
| **Original gap in E5e** | **920,872,047.82** |
| Extra amount visible with full adjusted annual recipient statement | −197,173,129.43 |
| **Unmatched amount between the two published account totals** | **723,698,918.39** |

The apparent difference narrows by 21.41% after replacing the incomplete two-category denominator with the actual adjusted annual total. This comparison is **arithmetic only**: the amount narrowing the difference has not been traced to the identical earlier-year bank transfers.

The original 2025 EEG account was published January 2026; the recipient-year EEG report was compiled from 30 July 2026 audit notes and published September 2026. German EnFG [§19](https://www.gesetze-im-internet.de/enfg/__19.html) and [§20](https://www.gesetze-im-internet.de/enfg/__20.html) establish distinct annual reconciliation and later adjustment procedures. Different publication cutoff, cash/entitlement timing and recipients prevent asserting an exact transaction bridge.

**STOP:** The EUR 723,698,918.39 remaining difference is NOT proven fraud, spending on a named generator, public cash savings or an amount specifically attributable to PV support. It is an accounting-scope/period gap until individual remittances and adjustment schedules are reconciled.

## Reproduction

Original annual PDF/XLSX and E5e cash-source hashes are verified against frozen publisher digests. The full source PDFs and workbook are not copied into Git. Run:

    python3 scripts/renewables_eeg_adjustment_e5f.py --annual-pdf=/path/annual_2025.pdf --annual-xlsx=/path/annual_2025.xlsx --out=/tmp/reextracted_e5f.json

    npm run research:europe:eeg-adjustment
    npm run research:europe:eeg-adjustment-test

This report does not establish taxpayer or income-group tax incidence, final electricity-bill pass-through, actual solar project ROI, social welfare, a missing-beneficiary identity or eligibility of any Policy Lab R4 claim. Continue only with source-backed individual payment references, correction timing and federal budget titles.
