# Policy Lab RC1 — one coherent Evidence Readiness offering

**Prepared:** 20 October 2026. **Status:** REVIEW CANDIDATE ONLY. Not merged to main; not a paid service, accredited audit, production release, utility-meter verification, human-validation exercise or approved institution data processor.

## What it is

> **Evidence Readiness by Policy Lab** — *Can the evidence in this renewable-energy file actually support the claim someone is making?*

One complete review flow:

**Question → source identity and measurement type → basic integrity checks → exact research-policy decisions → missing proof → readable report / reviewer handoff.**

A newcomer uses the existing `#check` interface. They may try a **clearly fictional** rule example, inspect a **publicly published inverter** example that correctly refuses unsupported export claims, or supply their own supported file **locally in the browser**. These are distinct categories, not interchangeable evidence of real physical/financial rights.

An advanced technical user can use the **E19 local private dossier** on *supported zone-qualified generic interval-kWh input* through E20's controlled operator workflow. The E19 dossier does **not** yet support the public inverter-style source directly. We do not fabricate site load, export readings or ownership to bypass this mismatch.

## Product surfaces

| Surface | Concrete user-facing result | Source/assurance boundary |
|---|---|---|
| Beginner fictional sample | 3-policy explanation, Markdown/JSON export | Entirely invented, hypothetical OPEN result; never an issuance |
| Public inverter evidence example (new RC1) | Two actual anonymized PV inverter-source 48-hour windows; production quantities; 3 blocked research decisions and missing evidence | Publisher-released, sha-pinned, **L0**; neither independently signed export meter nor site-load balance |
| Self-uploaded local browser CSV | Generic interval kWh, Huawei-style hourly inverter power kW, directional utility Wh formats | User-supplied, not source-authenticated; strict supported schemas only |
| Local private dossier (E19/E20/E21) | Three independently re-computed policy case bundles with source/evidence/policy SHA identities; default coarse redacted two-file summary | Generic interval kWh only; operator declares authorization, full dossier contains sensitive original data |
| Organizational paid/compliance operations | **NOT AVAILABLE** | Independent source custody, encryption, key controls, backup and incident governance, actual buyer value unverified |

## What the new real-source test found

See [frozen benchmark protocol](BENCHMARK_PROTOCOL_FROZEN.json), [source-hashed findings](results.json), [readable report](report.md), and [seven-file public review ZIP](../../../frontend/public/kits/policy-lab-rc1-public-evidence.zip).

**Publisher:** Linca and colleagues, [PV-Generation-Dataset](https://github.com/upb-nlp/PV-Generation-Dataset) (dataset publisher's CC BY 4.0 declaration). Exact original commit and per-file SHA-256 are in the frozen protocol. Source is anonymized hourly PV inverter AC power, not revenue-grade meter data. Some original annual data was already used in E6d: this is a *newly selected product test window*, **not a pristine scientifically blinded holdout**.

| Source | Frozen 2025-08-18/19 readings | Gross AC approximation | L0 rules | Mutations |
|---|---:|---:|---|---|
| Published site A | 48 | 366.2526 kWh | OPEN / PILOT / STRICT all BLOCK | impossible power and missing hour REJECT |
| Published site B | 48 | 354.4947 kWh | OPEN / PILOT / STRICT all BLOCK | same two mutations REJECT |
| OPSD Germany 2018 national solar | 48 aggregate MW observations | Not comparable to single-site inverter | E19 REJECTS as site meter | no invented conversion |

The gross-energy calculation matches the simple spreadsheet baseline **exactly** on both sites. Numeric arithmetic differentiation: **none demonstrated**. The measurable additional Policy Lab output is source-bounded, versioned rule decisions, source identity/receipt references, and explicit requirements for independent meter/export/load evidence. The latter is *internal artifact value*, not measured human efficiency, observed user decisions or willingness to pay.

**No source-custodian meter signatures or independent export/load readings**; no actual surplus, certificate, trading entitlement, financing return, or revenue inference follows. The frozen E6f **failed** weather-only holdout remains part of the unchanged research record.

## One entry, two audiences

**Newcomer:** `#check` → fictional example / inspect real public inverter evidence / check their supported CSV locally → understand blocked or hypothetical result → save simple brief → optional full technical receipt graph.

**Technical analyst:** same claim/result → downloaded reviewed public exemplar and pinned protocol → local E19/E20 independent compute replay **when input is generic interval-kWh** → authorized private record under E20/E21 workflow; no enterprise accounts/payment or automatic source attestation.

**Do not promise a universal reviewer dossier from the inverter example.** Its current public browser result is traceable but is not packaged by E19's generic-kWh CLI without a purpose-built generation-only dossier adapter.

## Minimal delivery package

- The existing **3-file beginner fictional kit** is still the simplest starting point.
- **7-file public research example ZIP** supplies both real CSV extracts, citation and limitations, frozen selection, model outputs, a source-derived decision brief, and provenance/receipt boundaries. The ZIP contains no private customer readings and is byte-stable for the frozen inputs.
- **Technical README / reviewer notes** at this path and the product positioning specification.
- Native online `#check` route, no duplicate branded website built.
- Legacy SolarPunk price bands, token finance claims and unapproved offers are not carried onto RC1.

## Structural consolidation and what has NOT happened

RC1 is a **single, reviewable branch** based on the most recent E21 head, containing the E6–E21 dependency chain plus this public-source benchmark and product entry. It is not a production/main merge. Parked **E9 human-recruitment/cohort PR #118 remains excluded** (not an RC1 ancestor). The E6f empirical model failure is still present. The existing individual draft PRs are not silently marked merged or closed.

For an external branch reviewer, use the RC1 draft PR with **base = main**, which presents the consolidated candidate without requiring them to visit 20+ successive PRs. Prior stacked PRs remain as engineering provenance.

## Reproducibility

From repo root, Node 22 and Python 3:

```bash
npm run research:rc1:benchmark
npm run research:rc1:package
npm run research:rc1:test
npm run research:dossier:authorized:test
npm run research:dossier:lifecycle:test
npm run research:dossier:governance:test
npm run research:integrity:parity
npm run policy-lab:test-core
npm run policy-lab:build
(cd frontend && npx vitest run --maxWorkers=1 --reporter=dot)
```

The pinned benchmark output is in `docs/product/rc1/results.json`; runtime scratch output goes under ignored `dist/research/rc1/public-data`. Tested complete original file fingerprints are in the protocol.

## Current release decision

**RC1_ENGINEERING_REVIEW_READY**, subject to clean-clone checks and protected-preview smoke. **Not** `MAIN_MERGED`, `PUBLIC_LAUNCHED`, `CERTIFIED_ENERGY`, `PAID_SERVICE_READY` or `COMMERCIAL_VALUE_VALIDATED`.

Next action after technical review: *owner approval* to consolidate/merge/deploy preview, then externally sourced nonhuman evidence expansion or an owner-approved value evaluation. Human recruitment is still paused. If qualified users later find the dossier indistinguishable from existing scripts, reconsider a standalone commercial venture and retain the reusable constraint/provenance core as a Refinery capability.

For the analyst-facing example, use [the actual Policy Lab-generated Site A decision brief](PUBLIC_SITE_A_DECISION_BRIEF.md). It is a source-referenced Markdown report, not an independently replayable package or attestation.

**First-offer packaging:** analyst-focused buyer/job-to-be-done and precise deliverables, including the source-derived decision brief, three distinct entry routes, and a seven-file public kit. No sales or pricing activation.

**Post-RC1 product continuation:** native published inverter power full local replay and analyst workflow add a *separate L0 generation-only* dossier, keeping the E19 generic interval-kWh and its E20/E21 managed lifecycle boundaries unchanged. The source-pinned public example is verified from its original rows and actual existing E12 research policies; all 3 surplus claims remain blocked.
