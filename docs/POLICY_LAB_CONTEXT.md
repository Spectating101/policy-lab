# Policy Lab and SolarPunk: consolidated context

Written 2026-11-24 from the repository's own documents and code on the
consolidation branch, and from the owner's direction in conversation. It is
orientation for people and agents. Runtime truth remains `CURRENT_SURFACE.json`
and the executable sources it names (see `AGENTS.md`).

## The idea in one sentence

**No claim is acted on unless checked evidence supports it, and every decision
leaves a receipt that anyone can replay.**

## How the pieces stack

The owner's framing (2026-11-24): **Policy Lab is the foundation; the SolarPunk
coin (SPK) is the product built on it.** Other products can be built on the same
foundation. Hardware Splicer (a separate repository) is the engineering shop that
designs the physical things such products need.

| Layer | What it is | Where |
| --- | --- | --- |
| **Decision core** | Deterministic engine: case → evidence + context → versioned policy → admission gates → quantity ceilings → decision → bounded claim → settlement result → receipt | `packages/constraint-core/src/workbench.js`, schemas in `protocol/schema/`, policies in `protocol/policies-v2/` |
| **Application foundation** | The general form of that engine. Each application has five parts: a source adapter brings evidence in; a domain module says what it supports; the foundation applies common gates and limits and issues receipts; an execution adapter turns an admitted decision into an action; an execution system enforces it | `packages/policy-foundation/` |
| **Applications** | Domain modules on the foundation: crypto-lab (community and energy rewards), hardware-policy (reviews Hardware Splicer design evidence against product targets), owned-jobs | `applications/` |
| **Evidence screens** | Checks on the evidence itself. The fleet/CSV screen returns PASS or HOLD per site for missing data, copied days, frozen meters, night output, the capacity bound and peer yield. It can be installed as the `policy-lab` v0.1 package | `packages/constraint-core/src/fleetScreen.js`, `screenCsv.js`, `packages/policy-lab/`, guide `docs/TRY_IT.md` |
| **SPK product** | Energy-anchored token: verified energy surplus → SPK (about 1 kWh per SPK). The current mint system has a site registry, an energy-claim registry, mint permits signed by M of N attestors, a timelock and a sale module locked behind legal sign-off. Older v1 contracts are live on Sepolia | `contracts/mint/`, `contracts/protocol/`, `docs/foundation/MONETARY_FOUNDATION.md` |
| **Public workbench** | Static web app with controlled cases, case comparison, receipts and studies, deployed to GitHub Pages | `frontend/`, `.github/workflows/deploy.yml`, live at <https://spectating101.github.io/solarpunk-coin/demo/> |

## What has been measured, and the limits stated

- **Outside-data case `PUB-AUSGRID-001P`.** The same public Ausgrid evidence is
  admitted with a 33.066 kWh ceiling under the open policy and blocked under the
  pilot policy, because signed evidence and minimum provenance are missing. A 40%
  settlement stress test covers 13.2264 kWh and leaves 19.8396 kWh short. The
  evidence is L0: public data, not confirmed by the operator.
- **Claim-readiness benchmark** on 300 real Ausgrid homes (pre-registered). Free
  public-data checks fix copied days, night output and swaps. A shared registry
  catches cross-site copies (30% → 99%). Only an independent record stops uniform
  inflation of 10–25%.
- **Screen on real NREL PVDAQ files with planted faults:**
  - caught: copied days, frozen meters and night output;
  - missed: clocks shifted 30–60 minutes, five days at half output, and small
    uniform inflation.
- **Sun-position and witness research** (`docs/solar-position-checks/`,
  `docs/witness-node/`):
  - declared panel orientation largely removes the clock ambiguity;
  - the remaining gaps need an independent, signed measurement, which is the
    witness device;
  - its design passes Hardware Splicer's checks, and its firmware compiles but has
    not run on a board.
- **Stated limits.** A receipt proves lineage and reproduction, not physical truth,
  legal authority, reserves or money. R4 (monetary performance) is UNTESTED. There
  is no independent external evaluation yet.

## State as of 2026-11-24

- **`main` dates from 2026-10-12.** Everything since has been on stacked draft
  branches:
  - the v0.1 screen;
  - the PVDAQ trials and fixes;
  - planted faults;
  - SPK mint v4;
  - the reviewer kit and pilot;
  - the Hardware Splicer link;
  - the witness research.

  Branch `consolidate/policy-lab-into-main-20261124` combines them.
- **Checks on that branch, run locally:**
  - constraint-core 249/249, policy-lab 68/68, foundation and hardware-policy 33/33;
  - `test-node` 531 pass, 0 fail, 2 skipped, serially and in parallel, with no
    files rewritten;
  - Hardhat, frontend tests, preflight, current-surface check and frontend build
    all pass.
- **GitHub Actions run again** (the scheduled live smoke test passed on 2026-11-23),
  so merging to `main` redeploys the public site.
- **Merge resolution.** Both lines had added a capacity check. The combined branch
  keeps `CAPACITY_BOUND` (1.5 × the DC/AC margin), which was measured on the PVDAQ
  controls and planted faults. It drops `PHYSICAL_CAPACITY` (1.1 ×), which was not.

## Decisions still open (owner)

1. **SPK's status in the repo's own rules.**
   - `AGENTS.md`, `CURRENT_STATUS.md` and the site label SPK "historical"; the
     currency section is titled "Currency lab (historical)".
   - The owner's framing makes SPK the product on Policy Lab.
   - Changing the identity means updating `CURRENT_SURFACE.json`, `AGENTS.md` and
     `scripts/check_current_surface.mjs` together.
2. **The front page.** The combined branch carries the ledger-style redesign
   (#153), which the owner disliked on 2026-11-07. Merging publishes it unless it
   is reverted or the deploy is paused.
3. **Release labelling.** `CITATION.cff` still says `0.3.0-alpha` (2026-10-12). A
   release should update the tag, the release notes and the citation together.

## Rules that stay in force

- **SPK:** no sale and no mainnet without counsel. Taiwan's Virtual Asset Service
  Act applies from Q1 2027, and the sale module refuses to deploy without
  `deploy/LEGAL_SIGNOFF.json`.
- **Evidence:** do not promote fixtures, public data, receipts or chain state into
  stronger evidence than their source supports.
- **Repository:** do not touch `IE-JDE/`; it is a separate project.
