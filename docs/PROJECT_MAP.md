# Project map

**SolarPunk Policy Lab, as of 2026-11-26.** One project in four layers, built bottom-up:
- **Policy Lab** is the foundation. It checks evidence against versioned rules and records
  decisions that anyone can replay.
- **Applications** are rule modules built on that foundation.
- **Products** are applications that issue value. SolarPunk (SPK) is the first.
- **Hardware Splicer (HS)** supplies the measuring equipment that real evidence has to come from.

`CURRENT_SURFACE.json` stays the machine-declared authority for what the public site exposes. This
page is the human map of everything else.

## The layers

| Layer | What it is | Where | Check it |
| --- | --- | --- | --- |
| **1. Foundation** | Decision engine: evidence, then policy, then admission checks, then a quantity ceiling, then a receipt | `packages/constraint-core/` | `node --test packages/constraint-core/test/*.test.mjs` |
| | Application registry and replay (`evaluateApplication`, `verifyApplicationAssessment`) | `packages/policy-foundation/` | `node --test packages/policy-foundation/test/*.test.mjs` |
| | **Product standard**: the 11 principles every product must meet | `packages/policy-foundation/src/productStandard.js`, [`docs/standard/`](standard/POLICY_LAB_PRODUCT_STANDARD.md) | `node scripts/check_product.mjs` |
| | Schemas, versioned policies, controlled case packs | `protocol/` | current-surface check |
| **2. Applications** | Energy claims: proof, attribute and value layers; issuance; hourly pools; retirement | `applications/energy-claims/` | `node --test applications/energy-claims/test/*.test.mjs` |
| | Hardware engineering evidence and product rules | `applications/hardware-policy/` | its `test/` |
| | Mechanical fixture review; witness-station operating envelope | `applications/mechanical-fixture-policy/`, `applications/witness-envelope/` | their `test/` |
| | Example modules and job store used by the foundation's own tests | `applications/crypto-lab/`, `applications/owned-jobs/` | `packages/policy-foundation/test/` |
| **3. Products** | **SolarPunk SPK v2**: 1 SPK = 1 kWh of verified clean generation, minted as the producer's reward and retired against AI compute energy | `products/solarpunk/product.json`, [`docs/economics/`](economics/SPK_ECONOMIC_FRAMEWORK.md) | `node scripts/check_product.mjs` |
| | SPK mint v4 contracts: site registry, claim registry, M-of-N mint controller, timelock, legally gated sale, and `SpkHourPools` (hourly backing and retirement on chain) | `contracts/mint/`, [`docs/protocol/SPK_MINT_V4_SPEC.md`](protocol/SPK_MINT_V4_SPEC.md) | `npx hardhat test` |
| **4. Hardware link** | HS measurement equipment and bench intake, and engineering investigations | `docs/equipment-infrastructure/`, `scripts/equipment/` | `test-node/dc_bench_capture.test.mjs`, `test-node/engineering_investigation.test.mjs` |

**Ways in:**

| For | Use |
| --- | --- |
| Anyone with a solar file | [The site](https://spectating101.github.io/solarpunk-coin/demo/), or `node scripts/policy_lab_assess.mjs --csv your.csv --capacity-kw 5 --out out/` |
| An installable toolkit | `packages/policy-lab/` (`policy-lab screen`, `readiness`, `fleet`), see [`docs/TRY_IT.md`](TRY_IT.md) |
| AI agents | `packages/policy-lab-mcp/`, a read-only MCP server over the constraint core |
| Builders | The *Build on it* page and `packages/policy-foundation/README.md` |

**Research behind it:**

| Study | Where |
| --- | --- |
| Claim-readiness benchmark v2 (what each check buys) | `docs/research/claim_readiness_benchmark_v2/` |
| Mint-leakage benchmark (at most 0.93 SPK per real kWh under every tested fault) | `docs/research/spk_mint_leakage_v1/` |
| Real-data trials (PVDAQ, sub-daily, real passes, planted faults) | `docs/pvdaq-*`, `docs/real-pass-check/`, `docs/planted-faults/` |
| Outside-data checkpoint and its provenance gaps | `docs/research/ausgrid_provenance_gap_v1/` |
| Sun-position checks | `docs/solar-position-checks/` |
| Witness-node demand research | `docs/witness-node/` |
| Pilots: the energy cost of AI, GB market capture, the physical-economy ledger | `research/pilots/` |
| European renewables economics | `research/renewables/`, `docs/research/` |
| Frozen HS × Policy Lab research baseline | `docs/research/freezes/hs-pl-physical-economy-2026-11-20/` |
| **Paper outline:** what each verification step buys, priced into issuance | [`docs/research/PAPER_OUTLINE_VERIFICATION_GATED_ISSUANCE.md`](research/PAPER_OUTLINE_VERIFICATION_GATED_ISSUANCE.md) |

## How the pieces connect: one command runs all of it

```text
fleet of meter files ─► fleet screen ─► per site: readiness ─► evidence level ─► generation-proof ─► spk-issuance
+ claim per site        (free checks:     (core file checks)    0 held / 1 / 2     proven kWh          against the ledger
                        copies, night,                                                                    │
                        peers, capacity)                                                                  ▼
AI compute ◄─ clean-compute retirement ◄─ hour pools summed across sites and runs ◄─ mint permit per site ─► MintController
workloads                                                                                (2-of-2 EIP-712)      (mint v4)
                                   every run appends to the ledger; every bundle replays
```

```sh
npm run spk:pipeline:demo     # 12-site fictional fleet + AI workload, against out/spk-ledger -> out/spk-pipeline-demo/bundle.json
npm run spk:pipeline:ledger   # verify every ledger entry and print the state
npm run spk:pipeline:chain    # mint every passing site and burn the retired SPK on the mint v4 contracts (local Hardhat)
npm run verify                # every suite in the repository (npm run verify:fast for the seconds-long subset)
```

`applications/energy-claims/pipeline.mjs` is the off-chain attestor that section 3 of the mint v4
specification calls for. It runs the readiness checks *and* the context checks (the fleet screen),
decides the evidence level, and writes one permit per site. The levels follow what the mint factors
were measured on (claim-readiness benchmark v2):
- **Level 1 (screening only, mints nothing):** the file checks, the free public-data checks and the
  shared registry, with no record or only one the claimant typed in. A fabricated site built from
  public sunshine data passes all of these, so level 1 cannot mint (changed 2026-11-28; it was 80%).
- **Level 2 (95.238%):** level 1 plus a matching independent record that is **authenticated**: its
  signature recovers to a registered utility, grid operator, licensed retailer or metering authority
  (`examples/fleet/record_issuers.json`) whose key the claimant does not hold. Every record the claim
  supplies must pass, and each must:
  - be signed in a supported scheme (secp256k1/EIP-191, or ES256 as utility PKI keys sign);
  - be signed with a key valid over the record's period (not before `valid_from`, after
    `valid_until` or after `revoked_at`);
  - be an actual read, not an estimate;
  - cover exactly the claim period.

  The signed payload is domain-tagged (`policylab.independent_record.v1`). It binds the issuer,
  site, meter id, period, figures and interval digest. A bundle is verified against the trusted
  issuer registry and sunshine source, never against its own copies.
- **Level 0:** a site the screen holds, including one it could not check. A lone site has no
  neighbours to compare with, so it never mints.

`applications/energy-claims/ledger.mjs` is that shared registry. Each run reads it and appends one
entry, and the state is a fold over the entries:
- earlier claims make a second mint on the same energy fail;
- hour pools add up across sites and runs;
- a compute record is never covered beyond its energy.

On the demo fleet:
- **Screen:** it holds COPY-DAY and NIGHT-OUTPUT, so neither mints.
- **Level 2:** five sites with a second-meter statement signed by the (fictional) network operator
  mint 56 SPK each. That includes SYNTH-04, whose T-REC coexists, and SYNTH-03, whose witness meter
  lifts it to level 3.
- **Level 1:** four sites are screened but mint nothing: SYNTH-09..11 have no record, and SYNTH-08's
  owner typed in a bill nobody signed.
- **Blocked:** SYNTH-12, because another token already holds its energy.
- **Holdback:** each level-2 mint holds back 2 SPK.
  - SYNTH-05's annual statement confirms its energy, so its 2 SPK are released.
  - SYNTH-06's statement confirms 50 kWh against 56 SPK minted, so its holdback is forfeited and
    the site flagged.
  - Fixtures: `examples/fleet/reconciliations.json`, built by
    `scripts/build_fleet_reconciliations.mjs`.
- **Total:** 280 SPK. The fleet's pools cover 9 kWh in each midday compute hour, and the night hour
  is refused.
- **Second run:** run the demo again and it mints nothing, because the ledger remembers.

On chain, the five sites mint 279.99972 SPK for 280 admitted. The contract refuses a replayed
permit, an overlapping claim and a single signature, and the 36 retired SPK are burned.

Every product is described by a manifest and checked by `scripts/check_product.mjs`; the pipeline
runs that check too.

## What is measured, and what is still open

**Measured:**
- The checks have known catch and miss rates on real and planted data.
- Issuance leakage is bounded.
- Decisions replay.
- SPK v2 passes all 11 principles.

**Open, in order of how much each unlocks:**

| # | Gap | What closes it | Who |
| --- | --- | --- | --- |
| 1 | **No real site has been checked end to end** | Data from a university (requested), MCUT, Pecan Street or Heriot-Watt, run through the full proof → mint → pools flow | Owner sends follow-ups; agent runs the flow |
| 2 | Real SPK issuance needs real signed evidence | Measured 2026-11-28: 99.4% of fabricated sites pass the free checks (`docs/research/fabricated_site_benchmark_v1/`), so level 1 mints nothing and issuance needs a record signed by a registered utility, grid operator or retailer (level 2, built), or a signed meter the claimant does not control (level 3, built). What's missing is a real issuer or real meters signing real readings: a utility or retailer partner, HS witness hardware | Owner (partner) + HS |
| 3 | The weather check is calibrated only for Sydney | The pipeline runs it on real NASA POWER sunshine at the benchmark's seasonal thresholds (Sydney calibration). Other climates need their own calibration (`calibrateFleet`). The earlier weather-only holdout (+15.79% against 15%) still stands | Agent, with real fleet data |
| 4 | SPK's price is not held by any real retailer | `retailer-redemption` is built: capacity comes only from delivered energy, and every run publishes the redeemable share. A licensed retailer has to sign on | Owner approaches a retailer |
| 5 | Night-time compute depends on storage that nobody has metered yet | Storage accounting is built (`storage-shift` 1.1.0, and `SpkHourPools.shiftBacking` on chain). A battery moves backing to the hours it discharges in, after losses and within its capacity. Its operator burns SPK for what it does not return, and is paid a declared fee (cap 2 SPK/kWh) by whoever retires against its backing. The missing piece is a real battery's metered flows, ideally signed like the level 3 meter | HS + site partner |
| 6 | No outside project uses the standard | Offer "check before mint" to one energy-token or crypto-infrastructure project | Owner |
| 7 | The EUR 723.70m EEG cash-versus-entitlement gap is unexplained | Settlement-data follow-up in the European research | Agent |
| 8 | GitHub Actions is billing-blocked | Fix billing, or publish the clean public `policy-lab` export, where Actions is free | Owner |

Funding route on record: fiscal hosting through Taiwan's Open Culture Foundation first, with LF Energy
as the ecosystem target (`docs/ideas/CHATGPT_IDEAS_2026-11.md`).

## What is not part of this project

- **`IE-JDE/`, `thesis_package/` and the thesis files** belong to separate research projects
  (Invisible Ledger, Fiscal Choke Points, the thesis). They are kept here but are not part of the
  Policy Lab build.
- **Earlier iterations** are kept, not deleted:
  - `archive/legacy/` holds old launch, grant and deployment documents.
  - `contracts/protocol/` holds the SPK v1 contracts.
  - Every pruned branch is tagged `archive/<branch>`. `archive/BRANCH_ARCHIVE.md`
    lists them and says how to bring one back.
