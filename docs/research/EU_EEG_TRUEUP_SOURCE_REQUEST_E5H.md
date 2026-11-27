# E5h — Data requirements for a true EEG cash-to-entitlement bridge

**Evidence request specification only. No external request has been sent, and no nonpublic TSO settlement records have been accessed.**

## What the public statements already establish

The actual EEG 2025 principal support cash outflow was €18,512,613,956.02. The later official 2025 adjusted recipient support total is €17,788,915,037.63, leaving a **€723,698,918.39 gap between different accounting scopes**.

Official 2026 September monthly accounts show §18/§19/§20 combined receipts of €1,251,876,789.53, §20 correction outflows of €273,136,075.85 and EnFG §19 repayment outflows of €543,939,280.00. The government also received €1,540,265,654.47 in May 2026, **€262,662.75 more** than the published audited 2025 year-end account balance. These are original source-dated account categories, but their **entitlement year and counterparty allocation are missing**.

## Preferred request: minimal privacy, maximum reconciliation value

| Priority | Required source | Minimal fields | Reconciliation question |
|---|---|---|---|
| P1 | Certified 2025 EnFG §6 EEG account-to-government remittance schedule | audited balance; calculation adjustments; accounting/settlement reference; remittance date; signed euro-cents | What explains the **€262,662.75** difference? |
| P1 | 2025 EEG producer-support cash-outflow classification | EEG/EnFG legal line; TSO; payee class; original eligibility year; booking year/month; support type; prepayment/settlement indicator; signed EUR | Which amounts in the **€18.5126bn** cash account are comparable with 2025 adjusted entitlements? |
| P1 | 2025 annual entitlement-to-cash true-up, EnFG §§19–20 | TSO; entitlement year; adjustment vintage; source settlement batch; accounting class; booking date; reversal/advance flag; signed amount | Which 2025 entitlements were paid during 2026? |
| P2 | 2026 September statutory settlement breakdown | EnFG §18/§19/§20 subsection, counterparty class, original eligibility year, signed amount, source financial account and payment date | How much of the **€1.252bn mixed recovery** and §19/§20 outflows belongs to the 2025 entitlement year? |
| P2 | Original annual recipient-account corrections | Source TSO; energy/source category; performance year; correction vintage; signed gross and net changes | What explains the precise difference between annual eligible support and cash postings? |
| P3 | Pseudonymized audited counterparty confirmations | TSO, shared anonymous settlement-batch ID, class, eligibility year, booking date, amount | Only if aggregate statements cannot fully reconcile; **no personal plant or bank identifiers requested** |
| P3 | Federal budget EEG account/title transfer reconciliation | title, EnFG legal basis, cash date, government recipient/paid amount, EEG account posting | Confirm fiscal channel before calculating any taxpayer incidence |

## Exact matching methodology

1. Treat early 2025 EEG cash-account postings and later 2025 recipient-year entitlement records as **different populations**. Explicitly separate **EEG §§19/50 plant support** from **EnFG §19 year-end financial settlement**.
2. Use only operator-supplied or auditor-confirmed date and vintage fields. Do not reinterpret the plant movement data's reference month as a bank date.
3. Aggregate over a matched grain: TSO × entitlement year × support class × adjustment vintage × anonymous settlement batch. Check the signed cash and entitlement sides with a documented opening balance / entitlement / correction / payment / closing balance identity.
4. Match 2025-origin transactions paid during **2026** separately from 2025 payments settling earlier entitlement years; link adjustments and reversals to their actual origination years, avoiding duplicate cash counting.
5. Independently reconcile the May federal EEG surplus transfer with the **2025 audited year-end balance** under EnFG §6. Do not presume the €262,662.75 variance is interest or a fee.
6. Reconcile the **2025 cash source €18.5126bn** and **adjusted annual recipient €17.7889bn** only after matching recipient/settlement categories and entitlement years. Never force numerical closure by assigning unmatched differences to arbitrary transfers.
7. Retain an explicit **UNALLOCATED** amount and an evidence provenance log for unmatched journal rows.

## Redaction and authorization

Prefer aggregated tables grouped by legal category, entitlement year and posting month. If an anonymous common transaction reference is necessary, generate it within the TSO's authorized environment; do **not** request household owner names, postal addresses, bank account numbers, residential MaStR IDs or other private identifying information.

**Not established:** exact 2025 beneficiary-to-cash matching; amount allocated from the €723.70m gap; explanation for the €262,662.75 federal refund difference; consumer/taxpayer incidence; government savings; policy welfare or photovoltaic asset economics.

This document **does not send a data request**. Contacting operators or regulators requires a separately authorized user action and an available sending channel. If primary records are inaccessible, the defensible scientific output is a known nonidentifiability limit, not a fabricated transfer trail.
