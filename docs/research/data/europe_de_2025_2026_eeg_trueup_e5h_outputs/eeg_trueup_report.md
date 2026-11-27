# E5h — Actual September 2026 EEG statutory settlement cash-window analysis

**PRIMARY-SOURCE VERIFIED CASH ACCOUNTING. NOT a recipient-to-bank transaction reconciliation.**

Two original official TSO EEG-account statements (December 2025, September 2026) were extracted directly, their PDF SHA-256 fingerprints checked, and their month-level entries validated as exact integer euro-cents. Published 9 October 2026, the later account provides **January–September 2026 only**, not a full-year 2026 result.

## Legally timed settlement cash window

According to [EnFG §19](https://www.gesetze-im-internet.de/enfg/__19.html), preceding-year TSO/DSO and TSO/TSO annual settlements occur by **31 August 2026** and the related settlement payment claims are due by **15 September 2026** for calendar-year 2025. EnFG §20 governs subsequent corrections and EnFG Annex 1 classifies separate account receipts and disbursements.

| September 2026 observed public EEG-account category | EUR | Account-side direction |
|---|---:|---|
| Combined §18 clawbacks, §19 claims and §20 correction receipts | 1,251,876,789.53 | Inflow |
| Payments due to corrections under §20 EnFG | 273,136,075.85 | Outflow |
| TSO repayments under §19 EnFG | 543,939,280.00 | Outflow |
| **Net of only these three mixed categories** | **+434,801,433.68** | Derived arithmetic, NOT net 2025 settlements |

**No identification:** The receipts line explicitly combines several different statutory bases, potentially encompassing different settlement or correction years. The matching payments are national four-TSO totals with no payer/payee, original year, bank posting ID or true-up invoice. The near-15-September cash surge is consistent with the statutory settlement window, but the source does **not** allocate it to the €723.70m difference between E5e/E5f accounting reports.

## Actual repayment to the federal government

| Observed cash/balance fact | EUR |
|---|---:|
| 2025 EEG account balance, original December report | 1,539,322,043.94 |
| 2025 audited original-balance correction | +680,947.78 |
| **2025 year-end audited EEG balance** | **1,540,002,991.72** |
| **May 2026 payment by TSOs back to federal government under §§6/7** | **1,540,265,654.47** |
| May refund minus audited prior-year balance (unexplained) | +262,662.75 |

Under [EnFG §6](https://www.gesetze-im-internet.de/enfg/__6.html), when the EEG account ends a year in surplus, the federal government may receive a legally defined settlement payment. The May 2026 reported payment closely resembles the prior-year audited balance, but **differs by €262,662.75**. We do not label that difference interest, a reconciliation fee or an error without an original settlement calculation or transfer note.

The January–September 2026 general EEG account records **+769,700,501.60 net cash movement**. Adding that to the original end-2025 account book balance yields the **reported September 2026 book balance of €2,309,022,545.54**, verified against the source. The audited prior-year adjustment is reported separately; do not double-count it as new 2026 income.

## All-nine-month cash-account selection

| Month | §18/19/20 mixed receipts € | §20 correction out € | §19 EnFG repayment out € | §6/7 federal refund out € | Total EEG account net movement € |
|---|---:|---:|---:|---:|---:|
| 2026-01 | 0.00 | 0.00 | 0.00 | 0.00 | -358,726,715.62 |
| 2026-02 | 0.00 | 941,755.38 | -5,938.93 | 0.00 | -25,287,248.98 |
| 2026-03 | 928,916.68 | 136,705.49 | 568,976.21 | 0.00 | -53,787,339.59 |
| 2026-04 | 363,186.27 | 0.00 | 64,130.14 | 0.00 | 7,510,099.38 |
| 2026-05 | 523,428.63 | 628,979.28 | 2,392,606.23 | 1,540,265,654.47 | -173,841,577.90 |
| 2026-06 | 850,149.36 | 0.00 | 892,997.67 | 0.00 | 171,646,018.09 |
| 2026-07 | 70,841.21 | 0.00 | 0.00 | 0.00 | 88,107,986.96 |
| 2026-08 | 8,063,729.60 | 45.20 | 114,251.91 | 0.00 | 367,777,601.66 |
| 2026-09 | 1,251,876,789.53 | 273,136,075.85 | 543,939,280.00 | 0.00 | 746,301,677.60 |

## What is and is not identified

- **Observed:** 2026 month-aggregated signed receipts and outgoings by statutory account category; May return to federal government; original 2025 year-end audited balance; September account cash stock.
- **Derived:** selected September inflows net of outflows and May refund less audited year-end balance (neither is a true-up transaction ID).
- **Not established:** countrywide operator/DSO counterparty mapping, eligibility-year matches, journal posting references, which 2026 §19/20 entries relate to **2025** or earlier, individual beneficiary payouts, final taxpayers, consumer bills, causal welfare or solar investment returns.
- **Original E5f €723,698,918.39 difference:** unchanged and **unallocated**. It cannot be resolved by subtracting unrelated published aggregates.

## Evidence provenance

Original official sources: [Netztransparenz EEG account overview](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/Transparenzanforderungen/EEG-Konten%C3%BCbersicht) and the underlying original 2025 and Sep-2026 operator PDFs. Both original source SHA-256s are verified and their raw PDF files are not duplicated in the repository.

Re-extract from original downloaded source documents:

    python3 scripts/renewables_eeg_trueup_e5h.py --pdf2025=/path/dec_2025.pdf --pdf2026=/path/sep_2026.pdf --out=/tmp/e5h_reextract.json

Validate original frozen source accounting and regenerate this report under Node 22:

    npm run research:europe:eeg-trueup
    npm run research:europe:eeg-trueup-test

The [E5h settlement evidence request specification](../../EU_EEG_TRUEUP_SOURCE_REQUEST_E5H.md) lists the redacted operator/counterparty/payment metadata needed for a genuine date-and-vintage bridge. **Do not assert that such underlying records have been obtained or that any external request has been sent.**

No live Power Lab/Public Lab on-chain claims, product code, investment decisions, production rollouts, license checks, or tax-beneficiary conclusions are altered or authorized.
