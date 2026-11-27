# European renewable economics E1–E5c: cross-case release-integrity gate

**Date:** 20 October 2026, internal research freeze
**Repository:** Spectating101/solarpunk-coin (Policy Lab)
**Branches:** research/europe-renewables-economics-v1 (#92) → research/europe-spain-germany-e2 (#93) → research/europe-project-finance-e3 (#94) → research/europe-demand-flexibility-e4a (#95) → research/europe-industrial-flex-e4b (#96) → research/europe-cfd-incidence-e5a (#97) → research/europe-real-auctions-e5b (#98) → research/europe-real-settlement-e5c (#99).

**Review verdict: PASS for frozen research replay and cross-case internal consistency; NOT certified, NOT deployment-ready, NOT a validated investor or policy-welfare evaluation.** All eight preceding branches are currently open draft pull requests based on one another; the branch ancestry is linear and review order matters. This audit itself is intended as an additional *stacked draft*, not an authorization to merge.

## What the new release audit verifies

The deterministic audit in scripts/renewables_release_audit.mjs checks all eight stage outputs with Node.js 22 in fresh temporary directories. Every model stage is executed with its original declared source inputs and saves JSON, CSV or Markdown outputs. The replay verifies exact **byte-for-byte equality for 17 frozen report/data artifacts**, with a digest for each generated file. It never overwrites the original committed outputs and deletes only its temporary replay artifacts. It validates original input-CSV SHA-256 against source manifests, including German 720-hour June data, German 8,760-hour 2025 annual data, Spanish June data and 2016 OPSD 8,730-hour measured-derived dataset.

The cross-case assertions specifically establish that the identical 720 June German rows appear within the full-year German 2025 dataset; German E1 and E2 market observations are identical; E3, E4a, E4b and E5a use the same annual market-price SHA-256; and E3 year-one solar-only market revenues approximately match E5a's hypothetical merchant PV settlement (below €0.0001 difference from per-hour rounding). Crucially, *matching hypothetical outputs does not authenticate the underlying site-level plant*, and the 2016 OPSD industrial equipment measurement remains distinct from the 2025 German wholesale price observations.

The actual **Spain 2025 REER income/deficit** amounts in E5b are checked against E5c's longer official accounting series; E5c's German 2025 two different support categories are summed in euros and MWh separately, with their within-category euro-per-MWh labels not promoted to current PV LCOE. Spain's €0.001771/MWh allocation is divided across **189.44 million MWh of domestic acquiring-unit purchasing demand**, not 30,350 MWh of REER participant energy or PV installed capacity.

There are **12 executable cross-case invariants and seven independent integrity-module tests**, including a corruption test that fails if June data differ from the corresponding annual 2025 rows. The broader upstream renewable suite still comprises **70 tests** as of E5c; the original Policy Lab core suite comprises **115 tests**. This gate does not replace those tests, source archival policy, code review or CI.

## Review matrix and stop rules

| Gate | Current status | Required to move further |
|---|---|---|
| G1 Frozen data SHA-256 and coverage | PASS | Publication license and independent upstream source authenticity review |
| G2 Cross-case source/unit/financial compatibility | PASS | Second independent reviewer of methodology |
| G3 Output reproducibility of E1–E5c | PASS | None for frozen models (repeat before each future merge) |
| G4 Real published award/settlement evidence | QUALIFIED | Review original OMIE annual PDF monthly Section 4.5 against manually transcribed rows; cross-check German annual EEG XLSX cells with PDF |
| G5 Actual site finance and investment viability | BLOCKED | Site-validated generation/load, export constraints, costs, debt covenants, customer tariffs and long-horizon price uncertainty |
| G6 Final consumer/taxpayer burden | BLOCKED | Taxes by group, supplier cost pass-through, consumers' metered retail bills, or rigorous statutory incidence |
| G7 Societal cost-benefit/causality | BLOCKED | Policy-free counterfactual, grid dispatch, marginal emissions, reliability, additional renewable investment and financing response |
| G8 Hosted CI / independent approval / source licensing | UNVERIFIED | Resolve GitHub-hosted CI availability and obtain independent code, primary-source and legal review |

There is **no valid single scalar that ranks Germany versus Spain on subsidy efficiency** from this evidence: the German 2025 EEG population is a mature all-vintage supported fleet, while Spain's 2025 REER participant population entered settlement during 2025. Their eligibility, energy volume, support mechanism and first payer are not the same.

The calculations also do not justify treating E4a's synthetic flexible load or E4b's 2016 equipment shapes as evidence of real 2025 consumer bill reductions. E3's 25-year modeled NPV relies on one historical year's repeated price pattern and national maximum-normalized output that is not a site-specific irradiance/power trace. E5a's public CfD and private PPA transfers are explicitly **hypothetical** and must not be confused with E5c's operator-published financing amounts.

**Observed monetary facts are not automatically validated economic effects.** The 2025 four-TSO German report shows €8.928bn gross solar feed-in remuneration plus €1.776bn of solar market-premium support; their aggregate €10.705bn is not the German 2025 total EEG fiscal-financing cost, and the federal ministry's approximate €16.5bn **all EEG** budget cost is a separate scope. Spain's actual €335,490 REER net deficit was allocated by OMIE to domestic acquiring units, with no observed proof of customer cost pass-through. Using any one of these figures as consumer welfare, profitability or national policy causal effect would exceed the evidence.

## Data-source fidelity and limitations

- SMARD historical hourly 2025 DE-LU day-ahead price vs German nationwide PV production: bid-zone/population geographic mismatch retained.
- Energy Charts Spanish aggregate solar in E2 is not independently established as PV-only, so the Germany/Spain generation-weighted solar-price ratios are not clean technology-matched project metrics.
- OPSD E4b real 2016 submeter cumulative readings are differenced and interpolated source hours excluded; applying month/weekend/hour archetypes to 2025 remains a cross-year scenario.
- E5b includes real 2021 Spanish REER PV auction awards and 2025–2026 German PV awards from different vintages, *not* equal-year matched realized profitability.
- E5c OMIE Section 4.5 original PDF has glyph-ordering problems under pdftotext. Monthly rows were manually transcribed with tests for eligibility, totals and acquisition-unit cost; **a new **assistant visual check of the official rendered PDF page 37 on 20 October 2026 matched all ten monthly rows**; this is not a third-party independent certification, and rerunning the extractor itself remains insufficient**. Month-level printed totals differ from annual published totals by €1 / 1 MWh of rounding.
- E5c German official annual XLSX is source-pinned for cross-reference; the current extraction reads the official PDF's reported total rows and does **not** assert a cell-by-cell independent comparison to the XLSX.
- Source licensing has not been legally certified for public redistribution or commercial reuse. No third-party raw official PDFs/XLSX are newly redistributed by this audit.

## How to reproduce

Under Node.js 22.21.1 or compatible:

    npm run research:europe:release-audit
    npm run research:europe:release-audit-test
    npm run research:europe:real-settlement-test
    npm run policy-lab:test-core
    npm run policy-lab:surface
    npm run policy-lab:preflight
    node scripts/check_public_governance.mjs

The audit's machine-generated artifacts are:
- docs/research/data/europe_e1_e5c_release_gate_outputs/integrity_results.json
- docs/research/data/europe_e1_e5c_release_gate_outputs/integrity_report.md

The runner supports --replay=false for diagnostic checks, but using that option does **not satisfy reproducibility G3**. The results carry the blocked claim status in machine-readable form, allowing later evidence-governance integration without silently promoting these studies to production or certified claim level.

## Decision and next work

The responsible next step is to correct material modeling and provenance problems before E6: obtain an independent second-person review of original OMIE monthly cells, cross-check published German XLSX support tables, restore hosted CI, verify third-party source licenses and review independent project-finance assumptions. Next, start E6 only after acquiring credible final-consumer incidence and dispatch-system counterfactual inputs, rather than filling missing data with unsupported national welfare calculations.

Nothing in this audit changes existing on-chain Public Lab / Policy Lab claim-admission invariants, merges open PRs, or authorizes operational electricity investments.
