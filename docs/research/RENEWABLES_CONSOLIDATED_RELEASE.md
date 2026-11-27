# European Renewables Research — consolidated release E1–E6a

**Policy Lab research bundle v2026-10-20 — independent research, not a public-product deployment**

This release replaces the operational need to manage a 16-PR stacked renewable research chain (#92–#107). It **does not erase original branch history or merge the old PRs into main**; it captures their combined source content and packages it under a single review gate.

## One-entry-point workflow

In the parent Policy Lab repo (Node.js 22):

    npm run research:europe:release:verify
    npm run research:europe:release:pack

The first command verifies the frozen source hashes and executes all 17 research test suites, the eight-stage independent E1–E5c byte-replay gate, Policy Lab core tests, public-surface, preflight and governance. The second builds a **deterministic fully offline distributable archive**, extracts it into a fresh temporary location, verifies every distributed file SHA-256, and reruns all renewable tests inside that extracted package. Expected artifact: dist/research/policy-lab-europe-renewables-e1-e6a-2026-10-20.tar.gz with adjacent .sha256 checksum.

In the standalone extracted archive (no network, no dependency install):

    npm test
    npm run verify

The release gate intentionally separates validation of bundled, source-pinned research from certification of operator records, actual social welfare, financial product issuance, and commercial source reuse.

## What is packaged

| Research cluster | Stages | Data / method | What this proves — and does not prove |
|---|---|---|---|
| Market value and comparability | **E1, E2, E6a** | Actual SMARD 2025 hourly German PV/prices; Spain June OMIE + Energy-Charts; full 2025 capture | Time-weighted price/production statistics, **not actual PV owner revenue**, Spain-Germany PV-only project ranking or market causality |
| Investment and flexibility scenarios | **E3, E4a, E4b** | Historic prices, hypothetical PV and battery investments, ex-post service-shifting; real *2016* metered industrial profiles applied to *2025* prices | Controlled hypothetical returns and tariff sensitivity, **not bankable IRR** or actual 2025 industrial savings |
| Auction and subsidy accounting | **E5a, E5b, E5c** | Illustrative CfD/PPA flow ledger; primary German/Spanish awarded prices; OMIE Spanish REER and 2025 German EEG actual support categories | What published auction/support channels report, **not matched country-level fiscal burden or household bills** |
| Original-source forensic accounting | **E5d, E5e, E5f** | Independently checked original TSO 2025 Excel/PDF, signed EEG account cashflow, §20 support adjustments | Support statement arithmetic, budget transfer channel, **not an entitlement-to-bank transfer match** |
| Recipient records, true-up timing and evidence requests | **E5g, E5h, E5i** | 9.3M original support movement records aggregated and source-hashed, 2026 September settlement cash, published DSO annual records | The source population, statutory cash period and missing reconciliation fields — **not a completed matching ledger** |

There are **15 empirical/research stages**, plus a dedicated E1–E5c cross-case integrity gate and this consolidation infrastructure. The original stage papers, source registries, public-input snapshots and all derived source artifacts remain intact. Source audit scripts for original *publisher* documents are included, **but the source documents themselves are not mirrored**: to rerun those scrapers against the publisher originals, obtain the files from the cited official publishers and check the SHA-256 pin.

## Frozen, inspectable findings

- E6a: **2025 German PV weighted spot exposure €46.07/MWh** versus arithmetic price **€89.33/MWh**; **573 negative-price hours**; **24.13%** of actual PV source generation fell in those hours. No realized PV owner receipt or lost system value is inferred.
- E5c–E5i: primary source category consistency in national EEG accounting, including original source spreadsheet/PDF and 9.3 million movement records. **€723,698,918.39 is still unallocated** between the 2025 bank-cash and later 2025-entitlement support reporting populations. Sept 2026 settlement receipts are **mixed legal-year aggregates**, not an explanation for that difference.
- Earlier E3/E4 investment and demand shifting are **parameterized hypothetical counterfactuals** and remain explicitly segregated from E5 financial observations and E6 real spot prices.

## Evidence architecture and file layout

- research/renewables/RELEASE.json — exact 15-stage machine catalog and study-level evidentiary qualification.
- research/renewables/SOURCE_FILES.json — approved file-by-file SHA-256 + exact byte count of source code, published-input snapshots, research outputs and papers.
- scripts/renewables_research_release.mjs — inspect, verify, pack and intentional lock-regeneration controls.
- scripts/lib/renewables_research_release.mjs — strict catalog/source hash and stage-boundary validation.
- docs/research/EU_*.md — original study papers, not replaced by summary-only claims.
- docs/research/data/ — original locally pinned public CSV snapshots, original-document source digests, and reproducible modeled/operator aggregate outputs.
- scripts/lib/renewables*.mjs and scripts/renewables*.mjs/.py — analytic, replay and source-verification code.
- test-node/renewables*.test.js — 17 combined research suites.

### Release integrity

The packer refuses missing, altered, nonallowlisted or symlinked original source files. It constructs a stable sorted/normalized-source tarball (fixed archive metadata, fixed gzip timestamp), produces a verification checksum, extracts the archive and validates the **actual packaged bytes** before optionally rerunning all tests in isolation. No module download, remote contact or secret is required.

Its SHA-256 lock is intentionally **not auto-updated during normal verification**. To change a file in a subsequent authorized research release, explicitly regenerate the lock with:

    node scripts/renewables_research_release.mjs lock

This requires review; a changed data hash changes the evidentiary basis. New files must be explicitly approved for inclusion.

## Scope and stop rules

1. **Canonical Policy Lab untouched.** No contracts, wallet/deployment code, front-end, decision engine or research-assurance policy is changed by the consolidated research branch.
2. **No production approval.** Passing tests is internal reproducibility, not independent operator attestation, energy-sector regulatory certification, market-clearing counterfactual proof or audit of original publisher processes.
3. **No simulated-to-observed promotion.** Modeling assumptions remain modeled; buyer incidence and welfare remain unknown.
4. **No claims about the E5 financial gap.** €723.70m remains unmatched; no fraud, missing funds, savings, or subsidy recipient attribution.
5. **No external requests.** E5i drafts stay dormant; no emails are sent.
6. **No third-party license overstatement.** Attribution, data rights and external use require source-specific assessment. Root MIT licensing covers first-party code, not automatic publisher redistribution rights.
7. **Hosted CI remains separate.** GitHub account-level Actions billing/spending-limit restrictions require remediation before cloud status can be considered green.

## Reviewer acceptance checklist

- Release manifest enumerates **exactly 15** original empirical stages; no unpublished stage quietly invented.
- All approved source hashes match SOURCE_FILES.json; no private bank data or original publisher ZIP/PDF bundled.
- No source artifacts are corrupted or missing; bundled E1–E5c byte replay and E5d–E6a tests pass.
- Source claims and stop rules preserve the original accounting and causal limits.
- Extracted archive passes SHA256SUMS and research tests without installing dependencies.
- The Public Lab canonical decision engine and site behavior remain unchanged.
- There is **one** consolidated direct-to-main draft PR; source PRs are kept for full history and marked superseded only after acceptance, rather than silently merging the 16 dependent branches.

## Next product work — deliberately NOT inside this release

Convert E6a or E5c evidence into a policy-assessment case that runs through existing evidence → policy → admission → decision → export, retaining unsupported financial claims as blocked. That separate product-integration branch is the meaningful commercial conversion stage. The research consolidation alone does not justify admitting monetary performance claims.
