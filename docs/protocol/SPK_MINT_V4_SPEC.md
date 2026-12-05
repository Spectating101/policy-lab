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
| 1 | File, free public-data checks and shared-registry check, with no record or only a declared one | +25% uniform inflation usually passes (62%); a fabricated site built from public sunshine data and a PV model passes every check | **Not mintable** (screening only; was 80% until 2026-11-28) |
| 2 | Level 1 plus an independent record that is **authenticated**: signed by a registered utility, grid operator, licensed retailer or metering authority whose key the claimant does not hold | +5% passes about half the time; +10% is caught 99.3% of the time | **95.238%** (1/1.05, rounded down) |
| 3 | Level 2, measured by a signed meter the claimant does not control, with site verification | Not measured by the benchmark | **95.238%** until measured; governance may raise it with evidence |

**Why level 1 does not mint (2026-11-28).** The benchmark measured inflation of real meters. It did not measure a site that does not exist: readings generated from NASA POWER sunshine and a physical PV model, with realistic noise, under a fresh site key. Such a site passes the file checks, every free check (no copied days, no night output, sunshine and neighbours agree) and the registry (its key is new). At 80% it would mint 0.8 SPK per imaginary kWh at no hardware cost. A declared bill does not help, because the attacker can type one. So level 1 is a screening grade only, and issuance needs a record someone independent signed, or a signed meter. The test `a fabricated rooftop passes every free check` in `applications/energy-claims/test/pipeline.test.mjs` builds such a site and shows it passes the screen and mints nothing.

Mint factors are stored in parts per million and always rounded down, so rounding can never mint more than the energy that exists. They are governance parameters, capped at 100%, and can be changed only through the timelock. The difference between claimed energy and minted SPK is **held, not destroyed** (since 2026-11-29):

- **At mint.** `MintController` records it per readiness result (`heldOf`), with a deadline 400 days after the claim period ends. Its hourly backing is fixed at mint, in the same shape as the mint.
- **Release.** After an authenticated reconciliation statement, such as an annual or quarterly utility or retailer statement signed by a registered issuer, the attestors sign a `ReleasePermit`. It mints the held SPK only up to the energy the statement confirms, so liquid plus released never exceeds verified kWh.
  - The statement carries one reading per claim, for exactly that claim's period, and each claim is reconciled against its own reading.
  - One month's slack can therefore never fund or hide another month's over-issuance. Version 1.0.0 compared a quarterly total, and the economics simulation (`docs/research/holdback_economics_v1/`) showed that leaked SPK to inflators.
  - The SPK goes to the site's current owner.
  - Each holdback is reconciled once; whatever is not released is forfeited.
  - `SpkHourPools` records the released backing as a new pool part, never beyond what was minted.
- **Over-issuance or no statement.** If a reading shows the liquid SPK already exceeded the verified energy, or no statement arrives by the deadline, the holdback is forfeited. Anyone may call `forfeit`.
- **Flags (TOLERANT policy, chosen by simulation, tightened after a Gemini Neon review).** A site is flagged when any of these holds:
  - **A single claim was over-issued by more than 2%.**
  - **Cumulative bias.** Over its last 12 reconciled claims, with at least 3, the liquid SPK exceeds the verified energy by more than 0.5%. Zero-mean meter noise averages out; steady inflation just under the 2% line does not.
  - **Repeated misses.** Two of its last four reconciliation outcomes are misses. Outcomes are counted per statement and per calendar quarter, so one missing quarterly statement is one miss however many monthly claims it covered, and one small reconciliation cannot reset the count.

  A flagged site mints nothing until reviewed: the registrar deactivates it in `SiteRegistry`.
  - **Why not flag on any shortfall:** flagging on any shortfall or any single missed statement flagged 32–43% of honest producers in the simulation. TOLERANT flags about 1% of them, and every producer inflating by 10%.
- **Epoch cap.** At mint, the cap counts the full energy, held share included, so a release never competes with new mints and cannot be blocked into expiry.
- **Statement issue date.** A statement carries a signed issue date. It must fall after its period and before evaluation, and the issuer's key must have been in service on that date, so a statement signed after a key rotation still verifies.

The margin still protects backing against inflation that passes the record check, while an honest producer with a later statement recovers it. This answers the objection that a permanent 4.76% haircut taxes honest producers.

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
