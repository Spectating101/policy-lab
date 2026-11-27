# SPK mint v4: threat model

What can go wrong, what stops it, and what is left for people to handle. Contracts: `contracts/mint/`. Specification: [SPK_MINT_V4_SPEC.md](SPK_MINT_V4_SPEC.md).

## Actors and their powers after deployment

| Actor | Can | Cannot |
|---|---|---|
| Deployer | Nothing, after the deploy script runs (tested) | Mint, change parameters, grant roles |
| Timelock (proposer multisig + delay, default 2 days) | Every parameter, role and attestor change, after the delay; unpause | Mint directly; act before the delay |
| Guardian | Pause minting; deactivate a site | Unpause; change parameters |
| Attestors (M-of-N) | Sign MintPermits | Mint alone below the threshold; exceed the capacity bound, epoch cap or claim registry |
| Site registrar | Register and update sites | Mint; change a site's commissioning day or meter key |
| Claimant | Submit files and records to attestors | Receive SPK without signatures; claim the same day twice; receive SPK at another address |
| Other schemes (SCHEME_ROLE) | Record their claims in the shared registry | Mint SPK |

## Threats

| # | Threat | Defences | Residual risk |
|---|---|---|---|
| 1 | **Inflated or fake production data** | Readiness and context checks; mint factor below 1; record required for level 2; capacity bound on chain | Uniform inflation of 10–25% without a record passes the free checks often. The level-1 factor absorbs it in aggregate (mint-leakage benchmark: at most 0.80 SPK per real kWh), but single claims can be over-paid |
| 2 | **Same energy claimed twice** (twice in SPK, or in SPK and another scheme) | Shared EnergyClaimRegistry with day-by-basis conflict rules; single-use nonces; deterministic nonce per readiness decision | Schemes that do not write to the registry are invisible to it. Its value grows with each scheme that joins |
| 3 | **Fake or duplicated site** | Registrar checks the dossier; each meter key can be registered once; attestors check location and neighbours | Forged installation dates and pre-existing sites need audits or imagery (the Glow 2024 case). Level 3 should require site verification |
| 4 | **Compromised attestor key** | M-of-N threshold of distinct signers; production deploys refuse a threshold below 2; epoch cap bounds damage per day; guardian pause; timelocked removal | Collusion of `threshold` attestors can mint up to the epoch cap per day until paused. Attestors should be independent organisations with keys in HSMs |
| 5 | **Compromised proposer multisig** | Timelock delay makes every change visible before it executes; guardian can pause during the delay | A malicious change that the community does not notice within the delay. Monitor the timelock's `CallScheduled` events |
| 6 | **Compromised guardian** | Guardian can only pause and deactivate sites | Denial of service until the timelock rotates the guardian |
| 7 | **Signature replay or tampering** | EIP-712 domain bound to chain and contract; every permit field signed; nonces single-use; deadline | None known |
| 8 | **Rounding that mints more than energy** | Mint factors stored in ppm and rounded down; a test caught 1/1.05 rounding up and fixed it | None known |
| 9 | **Front-running a permit** | The recipient must be the registered site owner, so a relayer cannot redirect tokens | A relayer can submit first; harmless |
| 10 | **Gas exhaustion on long claims** | Range capped at 366 days; days packed 32 to a storage word (30-day claim about 173k gas, 90-day about 235k) | None at these bounds |
| 11 | **Oracle of physical truth** | None on chain: the chain cannot see meters | The system is exactly as honest as its attestors' checks and evidence. This is stated, not hidden |

## Verification done

- 229 Hardhat tests across the repository; 45 for the mint and sale (`SpkMintV4*.test.js`, `EnergyClaimRegistry.test.js`, `SpkSaleModule.test.js`), including:
  - randomised invariants: supply reconciles, minted ≤ energy × factor, no day claimed twice;
  - registry packing against a day-by-day model;
  - every revert;
  - governance hand-off.
- Slither on `contracts/mint`: no findings. Block-timestamp use is reviewed and suppressed with a reason.
- End-to-end test on real public data, from readiness to on-chain mint.
- Mint-leakage benchmark on 7,197 real home-months.

## Before any production deployment

1. An independent security audit of `contracts/mint`.
2. Attestors operated by at least two independent organisations, with keys in HSMs.
3. A proposer multisig and guardian multisig with separate signers.
4. Monitoring of `Minted`, `CallScheduled` and `ClaimRecorded` events.
5. A legal opinion on SPK's status in each target jurisdiction, before any distribution or sale.
