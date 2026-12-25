# Policy Lab changelog

A record of changes since the previous tag, `v0.2.0-field-ready-alpha` (2026-07-20). It is a change record, not a certification or an endorsement. The deterministic SDK keeps its own version in `packages/constraint-core/package.json` (`0.1.0-alpha.1`).

## 0.7.0 — 2026-12-25

Test units only: SPK has no monetary value and is not for sale.

### Changed

- **`surplus-spend` 4.0.0 no longer overpays people whose ordinary use fell.** On London homes that really were offered cheap hours, version 3 said 6.9% extra where flat-price homes suggested 3.8%. People's use must now also be held to a comparison group that got no offer, from at least 28 days before the first offer, and each month counts the smaller answer: 2.8%. Claims for people's use without a comparison group are refused. A machine that is normally off needs none, so the first public run is unchanged.
- **The chance test** redraws the homes on both sides 200 times. Groups of 50 that were offered nothing were never wrongly clear in 100 tries. It is cautious: a 5% rise was clear in only 23 of 100.

### Added

- `scripts/surplus_measure.mjs --compare` takes the comparison homes. `examples/surplus/` has a made-up pair of files where the right answer is known.

## 0.6.0 — 2026-12-25

Test units only: SPK has no monetary value and is not for sale.

### Added

- **Coins for spending spare power** (`surplus-spend` in `applications/energy-claims/`): test coins are allowed only for energy that had no buyer, was used in the same hour, and came on top of what that meter usually uses. Both sides need an outside record, and stored energy does not count until it is used.
- **`scripts/surplus_measure.mjs`**: measures extra use from a meter file, tests it against chance, and writes a report, a replayable decision and, where allowed, a mint permit. The same file runs in a browser at <https://spectating101.github.io/solarpunk/measure/>.
- **`docs/research/surplus_spend_v1/`**: what was tested, what it gets wrong, and the first public run on the Sepolia test network. The spare power in that run is real and the machine using it is modelled.

## 0.5.0 — 2026-12-06

Boundaries unchanged: the controlled cases are non-empirical, the public Ausgrid checkpoint is actual L0, and no result here is evidence that a real site exists or that a claim has monetary value.

### Added

- **Fabricated-site benchmark v1** (`docs/research/fabricated_site_benchmark_v1/`): 2,880 invented solar sites built from public sunshine data, run through the free public-data checks. By the protocol's definition 99.0% of them pass, against 96.0% of real home-months. Includes a learned-detector baseline and a correlation copy check, with their limits.
- **Holdback economics** (`docs/research/holdback_economics_v1/`): a simulation of what honest and inflating producers receive under each reconciliation rule, and which inflators each rule flags.
- **Authenticated records**: an independent record counts only when its signature recovers to a registered issuer, its period equals the claim period, its reads are actual, and the issuer's key was valid at the time (`examples/fleet/record_issuers.json`).
- **Storage and reconciliation** in the energy-claims pipeline: storage losses are burned to the Wh, night coverage carries a capped fee, and the fixed haircut became a holdback that later records can release.
- Command line: `--bounded-gap` accepts a file with a stated share of readings missing.

### Changed

- **Evidence level 1 is screening only and issues nothing.** A fabricated site passes every free check, so the file checks, public-data checks and shared registry cannot justify issuance without an authenticated record.
- Screen limits for copied partial days and unscreened periods are closed.
- The site publishes only the demo and the documents on the public-release list.

### Removed

- The neighbourless weather fallback. Measured, it passed 99.2% of fabricated sites when one other file was present.

### Fixed

- Issue templates and the try-it guide pointed readers at a private repository.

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
