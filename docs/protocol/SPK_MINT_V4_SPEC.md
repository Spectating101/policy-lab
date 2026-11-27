# SPK mint v4: specification

**Goal.** Issue SPK only for solar energy that the evidence can vouch for, with every part of the system built, tested and rehearsed. Opening distribution then becomes a decision, not an engineering project.

**What stays a human decision.** The system does not do any of the following by itself:
- Deploying to a production network.
- Moving the admin role to a multisig and timelock.
- Turning on any sale or distribution. The sale module's deploy script refuses to run without a signed legal sign-off file (`deploy/LEGAL_SIGNOFF.json`).

## 1. The issuance rule: evidence-scaled minting

One whole SPK is minted per kWh of eligible energy, multiplied by the **mint factor of the evidence level** behind the claim. Mint factors come from the claim-readiness benchmark v2 (`docs/research/claim_readiness_benchmark_v2`). Each factor is the reciprocal of the inflation that usually still passes at that evidence level, so expected issuance never exceeds the energy that exists:

| Level | Evidence | Benchmark finding | Default mint factor |
|---|---|---|---|
| 0 | The claimant's file only | Clumsy fakes pass | **Not mintable** |
| 1 | File, free public-data checks and shared-registry check | +25% uniform inflation usually passes (62%) | **80.00%** (1/1.25) |
| 2 | Level 1 plus an independent record (bill, utility or grid-operator data, or a second meter) | +5% passes about half the time; +10% is caught 99.3% of the time | **95.238%** (1/1.05, rounded down) |
| 3 | Level 2, measured by a signed meter the claimant does not control, with site verification | Not measured by the benchmark | **95.238%** until measured; governance may raise it with evidence |

Mint factors are stored in parts per million and always rounded down, so rounding can never mint more than the energy that exists. They are governance parameters, capped at 100%, and can be changed only through the timelock. The difference between claimed energy and minted SPK is not lost: it is the safety margin that keeps the currency's backing honest.

## 2. Contracts

| Contract | Responsibility |
|---|---|
| `SpkToken` | ERC-20 with EIP-2612 permit, burnable, hard supply cap. Only the `MINTER_ROLE` (the mint controller) can mint. There is no other issuance path. |
| `SiteRegistry` | Registered sites: owner, capacity (W), commissioning day, cross-scheme site key, highest allowed evidence level, active flag. Registrar role adds and updates sites; revocation is immediate. |
| `EnergyClaimRegistry` | The shared, cross-scheme registry. Claims are recorded per site key per day per basis (generation, export, self-use). Any authorised scheme writes claims, including other programmes. Overlapping claims are refused: generation conflicts with everything, and export and self-use conflict with themselves and with generation. |
| `MintController` | Verifies an EIP-712 `MintPermit` signed by at least `threshold` distinct attestors. Checks the site, the day range, the capacity bound and the evidence level. Records the claim in the registry, applies the mint factor and the fee, enforces a per-epoch global cap, and mints. |
| `SpkGovernance` (deploy-time) | OpenZeppelin `TimelockController`. It holds the admin roles in production. A guardian may pause; only the timelock may unpause or change parameters. |
| `SpkSaleModule` (phase 4) | Fixed-price, capped distribution with an allowlist. Its deploy is gated by the legal sign-off file. |

### MintPermit (EIP-712, domain "SPK Mint", version "4")

`siteId, startDay, endDay, basis, energyWh, evidenceLevel, readinessId, policyVersion, recipient, deadline, nonce`

- **Days.** Days are counted since 1970-01-01 UTC. `endDay` is exclusive, and a range is at most 366 days.
- **Capacity bound.** `energyWh` must be at most `capacityW × 24 × (endDay − startDay) × 1.1`. The same 10% margin as the readiness check: no site makes more than its capacity can.
- **Evidence level.** `evidenceLevel` must be at least 1, no higher than the site's allowed maximum, and must have a mint factor greater than 0.
- **Nonces and signatures.** Nonces are single-use. Signatures must come from distinct attestors and be sorted by signer address.
- **Readiness ID.** `readinessId` is the SHA-256 of the Policy Lab readiness result that justified the permit. It is stored in the event, so every token traces back to a decision record.

### Limits

- `epochMintCap`: maximum SPK minted per epoch (default one day). It bounds the damage from compromised attestor keys.
- `feeBps`: mint fee to the treasury, at most 200 (2%).
- `MAX_SUPPLY` is fixed in the token.

## 3. Off-chain attestor (phase 2)

For each claim the attestor does the following, then signs only if nothing blocks:
1. Loads the site file and site record.
2. Runs the five readiness checks and the context checks (fleet screen).
3. Decides the evidence level from what was supplied.

The attestor's signing key is abstracted, so an HSM or KMS can replace an environment key without code changes. Every decision is logged with its readiness ID.

**Implemented (2026-11-27):**
- `applications/energy-claims/pipeline.mjs` runs steps 1–3 over a fleet and writes one `MintPermit`
  per site, sized so `quote` never exceeds the admitted whole SPK.
- `applications/energy-claims/ledger.mjs` is the shared registry it runs against.
- `scripts/spk_pipeline_chain.js` and `test/SpkPipelineChain.test.js` mint the permits on these
  contracts.
- Signing still uses local test accounts. The HSM or KMS abstraction is not built.

## 4. Verification program

- Unit tests for every contract path, including every revert.
- Randomised invariant tests:
  - supply never exceeds the cap;
  - minted never exceeds energy × factor;
  - no two overlapping claims ever both succeed;
  - a signature can never be reused.
- **Mint-leakage benchmark** (`docs/research/spk_mint_leakage_v1`). Every benchmark fault, pushed through the attestor and the issuance formula, measuring SPK minted per kWh that truly exists. Result on 7,197 test home-months: no scenario above 0.93; honest claims with a record earn 0.925 SPK per real kWh, against 0.798 for the best fraud tested. Single claims can still be over-paid (84,473 SPK across all faults), which is what records, epoch caps and audits are for.
- Slither static analysis with no unresolved high or medium findings, plus a threat model, gas report and deployment rehearsal on a testnet and a mainnet fork.

## 5. What the chain cannot know

Contracts enforce the rules on what attestors sign. They cannot see the physical world. The protection against a dishonest site is the attestors' checks and the evidence level. The protection against dishonest attestors is the threshold of distinct signers, the epoch cap, the guardian pause, and the public trail of readiness IDs.
