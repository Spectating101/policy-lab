# E5e — German 2025 EEG federal funding and bank-account reconciliation

**Scope: actual 2025 cash accounting, published 12 January 2026.** This study extends E5c–E5d from 2025 support *recipient categories* to the **complete four-transmission-system-operator EEG account** (EnFG Annex 1 reporting). It verifies cash receipts, outlays, month-end movements, prior-year corrections and their relationship with the German Finance Ministry's independently reported 2025 federal EEG budget payment.

This is NOT a taxpayer welfare evaluation, an accounting bridge to individual installations, consumer bill pass-through, an investment underwriting claim, or a fiscal attribution of the 2025 solar cohort.

## What new primary source was used?

The German four-TSO EEG account overview publishes a **full December 2025 PDF** with **monthly and annual revenues, expenses and balances** for the EEG mechanism under EnFG Annex 1. The report is dated **31 December 2025** and was published by the operators on **12 January 2026**. It explicitly warns that monthly entries represent the information recorded by month-end and disclaims responsibility for perfect substantive accuracy. This is a source different from the operator's subsequently published 2025 *annual plant-payment categories* in E5c (released **4 September 2026**).

- [Official EEG account overview](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/Transparenzanforderungen/EEG-Konten%C3%BCbersicht)
- [Original December 2025 operator account PDF](https://www.netztransparenz.de/cdn/files/a8bfef12-df90-47bd-d485-08dea9a89783/aktuelle_daten_zu_den_einnahmen-_und_ausgabenpositionen_nach_enfg_ivm_%20eeg_dezember_2025.pdf)
- [German Finance Ministry's provisional 2025 federal budget account](https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2026/01/Inhalte/Kapitel-2-Analysen/2-1-abschluss-bundeshaushalt-ktf-svik-2025.html)

## Audited account cashflow, actual 2025

| Full EEG account cash category (all technologies) | Observed EUR | Methodological treatment |
|---|---:|---|
| Federal payments to TSO EEG account, §6/§7 EnFG | **16,487,839,456.95** | Official published 2025 cash income |
| TSO earnings from marketing EEG electricity, §2 EEV | 2,250,891,551.60 | Official income, not total solar earnings |
| Other EEG account revenue | 1,653,551,832.25 | Arithmetic residual of total income, no attribution claimed |
| **All income** | **20,392,282,840.80** | Published total, verified every month |
| EEG main financial support expenses under §19/§50 and transitional provisions | **18,512,613,956.02** | Official account principal outgoing cost |
| Other EEG account expenses | 1,051,838,719.90 | Arithmetic residual of total expenses, no beneficiary attribution |
| **All expenses** | **19,564,452,675.92** | Published total, verified every month |
| **Net movement in the EEG account during 2025** | **+827,830,164.88** | Actual signed bank-account movement, NOT fiscal profit |

All monetary source numbers are stored as **integer euro-cents**. Each of the twelve months passes the identity **income minus expenditure = net account movement**, and month-level sums reconcile to the independently published calendar-year total.

### A bank balance is not social savings

The report identifies **€711,491,879.06** for the originally published EEG balance at end-2024. The signed 2025 movement of **+€827,830,164.88** brings the **unadjusted end-2025 balance to €1,539,322,043.94**. The separately published review-correction column reports **+€275,148.26** on income and **−€405,799.52** on expenses; their net effect adds **€680,947.78** to the restated closing balance of **€1,540,002,991.72**.

Those reviewed previous-year correction entries are **not 2025 operating income**. The account balance and 2025 net inflow do not indicate profit, investor return, a fiscal windfall, subsidy effectiveness or hypothetical money available for general tax cuts.

### Confirmed independent federal-budget alignment

Germany's Finance Ministry reported **approximately €16.5bn** of EEG financing in the federal **core budget** for 2025. The directly published operator accounting reports **€16,487,839,456.95** of federal cash transfers into the EEG account for the same year. They agree at the ministry's one-decimal-billion precision.

This is the strongest cross-source financing connection in the series so far. It establishes **public-budget provision of funds to the EEG financial mechanism**. It does NOT identify which households, firms, incomes or generations ultimately finance that expense through taxation, deficit financing or offsets to other public spending. Such *economic incidence* cannot be read directly from the EEG account.

### Why a difference still exists from E5c/E5d

The **first-period EEG account report** gives principal EEG-support cash expenses of **€18,512,613,956.02**. E5c/E5d's **subsequently published 2025 annual recipient/generation statement** has **€9,459,423,967.75** of all-renewable feed-in remuneration plus **€8,132,317,940.45** of all-renewable floating-market-premium payments: combined **€17,591,741,908.20**.

Therefore **€920,872,047.82** is the difference between the two officially reported amounts. This is an **unallocated cross-report difference**, not proof of an omitted producer payout, accounting error, administrative overhead, settlement loss or fraudulent expenditure. The two documents differ in reporting time, cash versus recipient/eligibility grouping and category scope. We have not traced adjustment schedules or individual recipient records sufficiently to classify the €920.87m difference.

These sums are ALL-technology. E5c's **solar-only** gross remuneration (€8.928bn + €1.776bn = €10.705bn) must NOT be subtracted from the all-technology federal account to estimate the non-solar remainder of taxes or producer cost.

## Source provenance, code and reproducibility

- [Derived official 2025 EEG cash-account registry](data/europe_de_2025_eeg_financing_bridge_e5e_registry.json) stores the publisher's original file SHA-256, 12 monthly records for six accounting lines, annual signed euro-cent sums, opening/closing balance, separately adjusted balance and explicit non-claims.
- [Audited machine accounting summary](data/europe_de_2025_eeg_financing_bridge_e5e_outputs/eeg_financing_bridge.json) provides a complete account identity, monthly report, cross-source federal alignment and the unresolved E5c/E5d gap.
- [Human readable monthly account/reconciliation report](data/europe_de_2025_eeg_financing_bridge_e5e_outputs/eeg_financing_report.md).
- Source parser scripts/renewables_eeg_financing_bridge_e5e.py reads the original PDF page 1 with Poppler's pdftotext and validates the publisher's file SHA-256 exactly. It checks every reported monthly amount, its annual total, the signed cash-account movements, opening/closing balance and corrections.
- Offline reproducibility: scripts/lib/renewables_eeg_financing_bridge_e5e.mjs and scripts/renewables_eeg_financing_bridge_e5e.mjs.
- Tests: test-node/renewables_eeg_financing_bridge_e5e.test.js.

The published PDF is **not mirrored** in Git. Reproduce its extraction locally:

    python3 scripts/renewables_eeg_financing_bridge_e5e.py \
      --pdf=/path/to/netztransparenz-eeg-dezember-2025.pdf \
      --out=/tmp/e5e_source_recheck.json

Then for Node.js 22 run:

    npm run research:europe:eeg-financing
    npm run research:europe:eeg-financing-test

### Evidence classification and forward gate

**Observed, source-verifiable:** TSO EEG 2025 cash inflows/outflows, 2025 federal transfer, EEG market electricity proceeds, main expenditure, twelve monthly financial balances, preceding-year cash corrections, and rough alignment with separately published BMF budget outlay.

**Derived, but not an identified distributional flow:** other revenues/other expenses by subtraction, and €920.87m early cash-account versus later annual-category difference.

**Still unknown:** exact correspondence of prepayment/advance/true-up by individual EEG recipients, entitlement timing, solar-only federal share, supplier/retail customer taxes and tariff pass-through, the distributional burden by income and the economic opportunity costs. No causal welfare, system dispatch efficiency, emissions benefits, new installed renewable additions or bankable asset value are inferred.

**Next empirical gate:** trace the legal/transaction categories explaining the €920.87m cash-versus-later-recipient report difference with full correction schedules, then link the Bundestag's actual 2025 budget-title appropriation and German taxes/transfers to income groups. Avoid declaring a national policy preference until the associated real-world consumer and generator counterfactuals exist.

Policy Lab R1–R4 proofs remain unchanged. This report belongs to the research layer and is **not** approval of production code, deployment or realized-impact claims.
