# Policy Lab

**Can real-world evidence justify a financial claim? Policy Lab checks evidence against versioned rules, decides how much of a claim the evidence supports, and records the decision so that anyone can replay it.** It is the foundation of SolarPunk: products built on it issue value only against what the evidence proves.

![Policy Lab — overview of the live workbench](docs/media/policy-lab-overview.jpg)

**The whole project on one page:** [`docs/PROJECT_MAP.md`](docs/PROJECT_MAP.md) covers the layers, where each piece lives, how they connect and the open gaps. The machine-declared public surface is [`CURRENT_SURFACE.json`](./CURRENT_SURFACE.json); [`docs/SOURCE_OF_TRUTH.md`](docs/SOURCE_OF_TRUTH.md) says which files are authority.

| Layer | What | Where |
| --- | --- | --- |
| Foundation | Decision engine, application registry with replay, and the 11-principle product standard | `packages/constraint-core/`, `packages/policy-foundation/`, `protocol/` |
| Applications | Energy claims (proof, green attribute, value), hardware evidence, fixture and witness reviews | `applications/` |
| Products | **SolarPunk SPK v2**, the first product built on the standard | `products/solarpunk/`, `contracts/mint/` |
| Hardware link | Hardware Splicer measurement equipment and bench intake | `docs/equipment-infrastructure/`, `scripts/equipment/` |

## Try it

- **In the browser, nothing to install:** <https://spectating101.github.io/solarpunk-coin/demo/>
- **On your own data:** `node scripts/policy_lab_assess.mjs --csv your.csv --capacity-kw 5 --out out/` gives a decision, a receipt and a plain-language report. It needs Node 22 and nothing else. See [`docs/product/PLUG_IN_GUIDE.md`](docs/product/PLUG_IN_GUIDE.md).
- **Screen a solar CSV in 15 minutes:** [`docs/TRY_IT.md`](docs/TRY_IT.md) uses the installable toolkit in [`packages/policy-lab/`](packages/policy-lab/README.md) (`policy-lab screen`, `readiness`, `fleet`).
- **Measure extra use of spare power:** `node scripts/surplus_measure.mjs --csv examples/surplus/offered.csv --compare examples/surplus/comparison.csv` works out how much more people used while power was spare, compares them with homes that got no offer, tests it against chance, and says how many test coins it allows. See [`examples/surplus/`](examples/surplus/README.md), or [try it in a browser](https://spectating101.github.io/solarpunk/measure/).
- **From an AI agent:** [`packages/policy-lab-mcp/`](packages/policy-lab-mcp/README.md) is a read-only MCP server over the decision engine.
- **Run the whole SolarPunk flow:** `npm run spk:pipeline:demo` takes a 12-site fleet through:
  - the fleet screen;
  - readiness, the evidence level, proof and issuance, against a persistent ledger;
  - hourly pools and AI-compute retirement;

  into one replayable bundle. In the source repository, `npm run spk:pipeline:chain` then mints and burns it on the mint v4 contracts (local Hardhat); the contracts are not part of the public release yet. See [How the pieces connect](docs/PROJECT_MAP.md#how-the-pieces-connect-one-command-runs-all-of-it).
- **Check a product against the standard:** `node scripts/check_product.mjs products/solarpunk/product.json`.
- **Verify the whole repository:** `npm run verify` runs every suite one after another; `npm run verify:fast` takes seconds.

## SolarPunk SPK v2: the first product

SPK is the unit of an energy-based currency system. 1 SPK stands for 1 kWh of verified clean generation:
- **Minted as the producer's reward:** proven kWh times a measured evidence factor of at most 0.952. Producing clean energy is the mining.
- **Retired against energy use:** AI compute burns SPK against hourly pools of SPK-backed generation from the same hour.
- **No green claim of its own:** it never carries the environmental claim that a certificate scheme such as T-REC holds.
- **Not pegged to any fiat currency.**

The design, the evidence behind it and its limits are in [`docs/economics/SPK_ECONOMIC_FRAMEWORK.md`](docs/economics/SPK_ECONOMIC_FRAMEWORK.md), and the rules it meets in [`docs/standard/POLICY_LAB_PRODUCT_STANDARD.md`](docs/standard/POLICY_LAB_PRODUCT_STANDARD.md). It runs on a test network only, nothing is offered for sale, and distribution is gated by a legal sign-off that the code itself checks.

## What the screen catches and misses

Results on real and planted data, with each study's numbers, are in [`docs/PROJECT_MAP.md`](docs/PROJECT_MAP.md#the-layers) and the linked research folders. Two limits found earlier were closed on 2026-11-28:
- **S2 (closed):** REPEATED_DAYS compared whole local days only, so a copied partial day could be missed. Partial days are now compared slot by slot with every other day (`findPartialDayCopies`); output flattened at the inverter limit is not counted as evidence.
- **S3 (closed):** the screen examines the fleet's common period, so a day most files lack was never checked. Each result now names its `screened_period`, and the pipeline holds a claim that reaches outside it.

The free checks screen; they do not prove a site exists. A fabricated site built from public sunshine data passes them, which is why issuance needs an authenticated record or a signed meter (evidence level 2 or 3).

PASS does not certify measurements or capacity metadata. The bundled example gives **10 PASS / 2 HOLD**, a controlled regression result rather than measured field detection performance.

## Decision model

```text
case
  ↓
evidence + modeled context
  ↓
assurance classification
  ↓
versioned policy
  ↓
admission gates
  ↓
quantity ceilings
  ↓
deterministic decision
  ↓
settlement stress
  ↓
receipt / lineage / portable assessment package
```

The implementation stages are deliberately separate from the research boundaries R1–R4. Passing one stage or boundary never automatically upgrades the next.

## Two evidence classes are intentionally separate

### Controlled interactive case pack

The browser workbench currently exposes five controlled mechanism cases:

- `TYN-001`
- `AUS-001`
- `PHX-001`
- `OPS-001`
- `CPT-001`

The pack declares `empirical_claim: false`. These cases test decision structure, policy divergence, assurance counterfactuals, quantity ceilings, settlement behavior, receipts, and reproduction. They are not independent empirical validation.

### Outside-data checkpoint

`PUB-AUSGRID-001P` is a separate externally sourced public-data checkpoint executed in CI. It is **not** silently promoted into the controlled browser case pack.

Current frozen checkpoint facts include:

- actual assurance: `L0`;
- 336 half-hour intervals;
- 33.066 kWh eligible derived surplus;
- open policy: `ADMIT_WITH_LIMIT` at 33.066 `ENERGY_CLAIM_UNIT`;
- pilot policy: `BLOCKED`;
- 40% settlement stress: `PARTIAL`, 13.2264 covered / 19.8396 shortfall;
- closed-world decision reproduction: `PASS`;
- R4 monetary performance: `UNTESTED`.

This demonstrates bounded outside-data operability and reproducibility. It does not establish owner/operator confirmation, physical meter truth, legal issuance authority, production pricing, governance adequacy, or monetary adoption.

## Portable claim assessment

The external-case workflow also builds and independently verifies:

```text
policylab.claim_assessment_package.v0.1
profile: policylab.energy_linked_claim.v0
```

The package preserves evidence identity, policy identity, structured rule evaluations, bounded quantity, optional settlement, explicit non-claims, and research-boundary projection. It has separate semantic `assessment_id` and complete `package_content_id` identities.

CI requires:

1. agreement with the closed source artifacts;
2. deterministic identity reproduction;
3. exact human-report rendering from the machine package;
4. byte-identical package and report rebuilds.

The package is a portable rendering of Policy Lab results. Packaging does not create new evidence authority.

## Canonical commands

The root Node package is intentionally private. Current entry commands are:

```bash
npm run policy-lab:surface
npm run policy-lab:preflight
npm run policy-lab:test-core
npm run policy-lab:test-frontend
npm run policy-lab:build
```

For interactive development:

```bash
cd frontend
npm install
npm run dev
```

The repository still contains many older `spk:*`, `foundation:*`, `product:*`, `thesis:*`, contract, meter, and pilot commands. They are preserved for historical reproduction and reference work; they do not define the current Policy Lab release path.

## Governance, privacy, security, and public interest

The current Policy Lab public-governance surface is explicit and machine-declared:

- [`GOVERNANCE.md`](./GOVERNANCE.md) — ownership, maintainership, contribution and release authority;
- [`PRIVACY.md`](./PRIVACY.md) — browser-local evidence handling, PII boundaries, hosting, and legal scope;
- [`SECURITY.md`](./SECURITY.md) — supported security surface and sensitive reporting path;
- [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) — contributor/community safety and moderation;
- [`PUBLIC_INTEREST.md`](./PUBLIC_INTEREST.md) — SDG relevance, do-no-harm controls, and impact non-claims.

These documents describe the **current research-software surface**. They do not turn historical reference code into production infrastructure and do not claim that Policy Lab has already been recognized by an external public-good registry.

A separate integrity check, `scripts/check_public_governance.mjs`, tests material privacy/ownership/safety statements against the current runtime and citation metadata.

## Research and release history

Earlier experiments, each with its own write-up. They are part of the research lineage, not the current surface.

| Track | Write-up |
| --- | --- |
| European renewable-economics research, consolidated release | [`docs/research/RENEWABLES_CONSOLIDATED_RELEASE.md`](docs/research/RENEWABLES_CONSOLIDATED_RELEASE.md) |
| Source-aware formats, cross-source reconciliation, first-run UX, beginner check (E12–E15) | [E12](docs/product/E12_SOURCE_AWARE_FORMATS.md), [E13](docs/product/E13_CROSS_SOURCE_RECONCILIATION.md), E14, E15 |
| Claim dossier, conversion readiness, shared evidence, local intake, lifecycle, deployment governance (E16–E21) | E16, E17, E18, E19, E20, E21 |
| Product positioning candidate (October 2026) | `docs/product/positioning_v1/` |
| RC1 Evidence Readiness offer and analyst package | [`docs/product/rc1/`](docs/product/rc1/README.md), `docs/product/offer_v1/` |
| Inverter replay dossier; utility-channel and directional-export benchmarks | replay, v2, v3 |
| SPK reference tracks PLRS-1 to PLRS-5 | PLRS-1, PLRS-2, PLRS-3 (adversarial recheck), PLRS-4, PLRS-5 |
| Green Button ESPI XML intake (November 2026) | [`docs/research/ESPI_SOURCE_INTAKE_PILOT_20261109.md`](docs/research/ESPI_SOURCE_INTAKE_PILOT_20261109.md) |
| Submission and gauntlet package | `docs/submission/README.md` |

## Historical SolarPunk / SPK material

SPK v1, its Sepolia contracts, currency experiments, Foundation/operator machinery, thesis tooling, and older product experiments remain in the repository because they are part of the research lineage and may still be useful for reproduction.

SolarPunk itself continues as SPK v2 (above), built on the product standard. The older material is secondary/reference. Old launch, grant and deployment documents are in `archive/legacy/`. Historical scheduled writers, legacy deploy workflows, and the old `spk-derivatives` release publisher have been removed from active GitHub Actions and archived under `archive/github-workflows/`.

The live app retains explicit historical/reference routes where those systems can still be inspected without redefining the current project.

## Non-claims

Policy Lab does not currently claim:

- source-holder or operator validation for the public Ausgrid case;
- physical meter truth from derived public data;
- legal issuance or redemption authority;
- production-grade custody, pricing, or governance;
- certification or regulatory approval;
- product-market fit or commercial demand;
- circulation, liquidity, medium-of-exchange acceptance, or monetary status for SPK, which is a design running on a test network;
- that a retailer redeems SPK or that its price is held (it is stable in quantity only).

A receipt proves deterministic lineage. A package proves reproducible packaging. Neither proves the real-world fact or legal authority represented by the underlying evidence.

## Repository rule

When code, generated artifacts, workflows, and old prose disagree, investigate the executable objects first. Update `CURRENT_SURFACE.json` and its integrity checks when the canonical surface genuinely changes.
