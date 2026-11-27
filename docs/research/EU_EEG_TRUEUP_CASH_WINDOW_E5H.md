# E5h — EEG 2025→September 2026 statutory true-up and federal repayment

**Checkpoint, 20 October 2026. Source-verifiable EEG cash-account movements; no individual counterparty or 2025-eligible-payment match.**

## Research problem

E5f left **€723,698,918.39** unmatched between (i) the principal 2025 cash outlay booked to the EEG account in the January-2026 published statement, and (ii) the later September-2026 published *2025 recipient/entitlement-year* adjusted payment statement. E5g independently aggregated **9,318,523** original 2025 EEG movement rows and verified the annual recipient market-premium total, but those rows contain *reference months*, not bank transfer dates.

E5h changes the time dimension: it independently reads the latest official **September 2026 EEG account** (published 9 October 2026), because the statutory year-end settlements for **2025** occur in 2026.

## Sources and legal dates

- [German four-TSO EEG cash-account overview](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/Transparenzanforderungen/EEG-Konten%C3%BCbersicht) — 2025 December report, released **12 January 2026**, and January–September 2026 report, released **9 October 2026**. Original PDFs are SHA-256 pinned.
- [EnFG §19](https://www.gesetze-im-internet.de/enfg/__19.html): preceding-year TSO/DSO settlement by **31 August 2026** and payment claims by **15 September 2026**.
- [EnFG §20](https://www.gesetze-im-internet.de/enfg/__20.html): subsequent eligibility-year corrections and their separate settlements.
- [EnFG §6](https://www.gesetze-im-internet.de/enfg/__6.html): a positive year-end EEG account balance can give the German federal government a claim to return of the surplus, subject to statutory restrictions.
- [EnFG Annex 1](https://www.gesetze-im-internet.de/enfg/anlage_1.html): the general-income channel for recoveries, corrections and §19 claims is **one mixed source category**; expenditures for §20 corrections and §19 repayments are separate statutory categories.

The 2026 account data must **not** be described as 2026 full-year realized figures: the source is cumulative through **September 30, 2026** only.

## Actual statutory settlement cash-window observations

| Reported EEG cash-account category | September 2026 (€) | Evidentiary status |
|---|---:|---|
| Inbound recoveries/claims under **§18, §19 and §20 EnFG combined** | **1,251,876,789.53** | Observed mixed-source cash-account line |
| Outbound subsequent corrections under **§20 EnFG** | **273,136,075.85** | Observed outflow |
| Outbound TSO repayments under **§19 EnFG** | **543,939,280.00** | Observed outflow |
| Net among these **three** selected channels | **+434,801,433.68** | Arithmetic only, **not** a net 2025 support true-up |
| Principal plant support outlays under **EEG §§19/50** | **1,617,040,418.60** | Separate EEG producer-support source line — NOT EnFG §19 settlement |

The material **September spike** coincides with the statutory calendar for reconciling the previous year's accounts. But the source does not disclose underlying payment IDs, originating entitlement years, individual TSO/DSO counterparties or earlier audit-revision schedules. **None of these amounts is yet a traceable allocation of the €723.70m residual from E5f.**

### Audited account balance and actual remittance back to government

The original December-2025 account showed **€1,539,322,043.94**. The subsequently reported audited account correction of **€680,947.78** raises the 2025 closing stock to **€1,540,002,991.72**.

The September-2026 cash source directly reports **€1,540,265,654.47** repaid by TSOs to the **federal government in May 2026**, in a separate account-outflow category referring to EnFG §§6–7. This is close to the audited prior-year surplus, as expected from the statutory mechanism. It is **€262,662.75 higher than the audited balance**. Do not assign this extra amount to interest, annual fees, retained budget receipts or adjustments without the underlying §6 calculation/payment advice.

The January–September account records total cash income of **€16,654,025,966.58** and outflows of **€15,884,325,464.98**, for a **€769,700,501.60** year-to-date account increase. Added to the *original, unadjusted* 2025 account opening stock, this yields the published September 2026 book balance **€2,309,022,545.54**. The audited 2025 balance difference is a separate published adjustment and is **not** counted as another 2026 receipt.

## Independent extraction and arithmetic methodology

Source parser reads original publisher December-2025 and September-2026 PDFs, SHA-validates the full bytes to their previously pinned reference digest, extracts page-one actual cash data using Poppler's column-preserving extraction and parses all **12 month columns plus YTD** (October–December 2026 are *not observed* and printed as zero placeholders). The parser asserts:

1. Unique official source row labels distinguishing **EEG §19 support outflow** from **EnFG §19 annual settlement repayment**.
2. All nine observed 2026 months: total receipts minus total expenditures equals the printed cash net movement, at euro-cent precision.
3. Printed 2026 YTD totals match the sum of the reported month cells, with maximum cent rounding tolerance only where required.
4. Published original 2025 unadjusted and audited balances match the E5e source; May and September source line amounts have not changed.
5. Original prior-2025 account category totals remain distinct from cash flow recorded in September 2026.
6. A retained negative adjudication gate: **no actual 2025 beneficiary or cash-transfer ID has been linked** to the later-year statutory month/category amounts.

All money is stored as integer EUR cents. The source PDFs themselves are **not mirrored into Git**.

## Files and reproduction

- Pinned 2025 and 2026 original source/account registry: docs/research/data/europe_de_2025_2026_eeg_trueup_e5h_registry.json
- Machine-verifiable source/category and signed cashflow summary: docs/research/data/europe_de_2025_2026_eeg_trueup_e5h_outputs/eeg_trueup_cash_window.json
- Human-readable nine-month account and statutory timing report: docs/research/data/europe_de_2025_2026_eeg_trueup_e5h_outputs/eeg_trueup_report.md
- Original official account extractor: scripts/renewables_eeg_trueup_e5h.py
- CI-safe integrity validator and report: scripts/lib/renewables_eeg_trueup_e5h.mjs and scripts/renewables_eeg_trueup_e5h.mjs
- Test cases: test-node/renewables_eeg_trueup_e5h.test.js
- Restricted/data-minimizing [E5h source-request specifications](EU_EEG_TRUEUP_SOURCE_REQUEST_E5H.md)

On original PDF downloads held outside the repository:

    python3 scripts/renewables_eeg_trueup_e5h.py --pdf2025=/path/dec2025.pdf --pdf2026=/path/sep2026.pdf --out=/tmp/e5h_reextracted.json

Then with Node.js 22:

    npm run research:europe:eeg-trueup
    npm run research:europe:eeg-trueup-test

## Decision

**PASS:** all observed source cash entries, real 2026 settlement window, and the May federal repayment account channel are numerically reproducible and anchored to an explicit statutory calendar.

**BLOCKED:** exact 2025 cash-versus-entitlement reconciliation, the allocation of the €723.70m difference, the €262,662.75 federal-return difference, consumer/taxpayer distribution, and investment/causal policy valuation. The missing capability is **dated, counterparty-linked source payments and original entitlement-vintage references**, not another national annual aggregate.

No Policy Lab R1–R4 claim admission, merge, public release, legal-source reuse certification or actual payment/information request is authorized by this PR.
