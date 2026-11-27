# Policy Lab changelog

A record of changes since the previous tag, `v0.2.0-field-ready-alpha` (2026-07-20). It is a change record, not a certification or an endorsement. The deterministic SDK keeps its own version in `packages/constraint-core/package.json` (`0.1.0-alpha.1`).

## 0.3.0-alpha — 2026-10-12

Boundaries unchanged by this release: the five controlled cases are non-empirical; the public Ausgrid checkpoint is actual L0; R4 monetary performance is untested; the project has not been recognized as a Digital Public Good. `CURRENT_SURFACE.json` and its checker give the executable identity.

### Added

- **Bring your own data.** `scripts/policy_lab_assess.mjs` turns an interval CSV into a decision, receipt, plain-language report and an unsigned in-toto statement; `scripts/policy_lab_verify_assessment.mjs` re-derives and checks such a folder; `scripts/policy_lab_paired_calibration.mjs` tests the declared haircut multipliers against paired measurements. Guide: `docs/product/PLUG_IN_GUIDE.md` (#88).
- **`QUALITY_FILTERED_CAPACITY`** calculator and an example policy (`examples/policies/`) that excludes surplus from intervals the source scored as estimates. The three built-in policies are unchanged and their manifest hashes are pinned by a test (#88).
- **Ausgrid backtest.** 15,426 customer-weeks through the real engine, with a forward holdout and a test of the dataset's own estimated-row flag. It cannot calibrate the multipliers and does not move any data above L0 (#86, `docs/research/POLICY_LAB_AUSGRID_BACKTEST_2026-10-11.md`).
- **CPT-001** Cape Town case with fail-closed negative controls; the controlled pack now has five cases (655c51e).
- **Specialized Gauntlet runner** (#79), **read-only MCP capsule-verify adapter** (#78), **release provenance inventory and a frontend production-audit gate** (#80).
- **Visual, accessibility and privacy hardening** of the workbench, a state crawler, print styles and a load-performance guard (2026-10-05 to 2026-10-07; `docs/ops/UI_VISUAL_REFINEMENT_2026-10-06.md`).

### Changed

- The historical SolarPunk backend is labelled as a historical reference: no pricing section, no deployed-service claims, and `/health` no longer reports a filesystem path (#81).
- The `.env.oracle` `NASA_API_KEY` value is an obvious placeholder (#76).
- The README opens with the research question, a screenshot and the live link (adf1437). Remaining "four-case" wording in `AGENTS.md` and the submission readiness checklist now says five (#75).

### Fixed

- Repository audit findings across evidence, contracts and the backend (`docs/ops/AUDIT_REPAIRS_2026-10-05.md`, 41a241d).
- The specialized Gauntlet runner no longer deletes its output directory and checks that required evidence paths exist (#79).

### Documentation and process

- Consolidation handoff, 89-branch inventory and Phase 2 report (#75); archive index (#77); held-branch review (#85); Hardhat 3 versus maintained backports ADR (#82); CI hygiene assessment (#84).
- `AI_USAGE_DISCLOSURE.md`: a verified record from commit trailers, with the maintainer's attestation still pending.
- The claims boundary and its machine copy remain bound to the revision they name; see `docs/CLAIMS_BOUNDARY.md`.

### Known issues

- `energy_derivatives/requirements-lock.txt` is a system-wide pip freeze that cannot be installed from scratch.
- The verifier cannot detect an assessment folder whose evidence was edited and every hash regenerated, unless the evidence or policy hash is pinned.
- No Rego/OPA export; no Zenodo DOI yet.
