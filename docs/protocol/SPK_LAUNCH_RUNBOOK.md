# SPK launch runbook

Everything below is built and tested. A launch is a sequence of decisions and operations, not new engineering.

## What exists

| Part | Where | Verified by |
|---|---|---|
| Token, site registry, shared claim registry, mint controller, timelock | `contracts/mint/` | 37 mint tests; Slither clean; randomised invariants |
| Issuance rule (evidence-scaled) | `MintController` defaults, [spec](SPK_MINT_V4_SPEC.md) | Benchmark v2; mint-leakage benchmark: at most 0.93 SPK per real kWh in any scenario |
| Attestor decision rules | `scripts/lib/spk_attestor.mjs` | End-to-end test on real public data |
| Fleet screen for incoming sites | `npm run fleet:screen` | Unit and end-to-end tests, fails closed |
| Production deployment with governance | `scripts/deploy_spk_mint_v4.js` | Governance tests; local rehearsal |
| Sale module and its legal gate | `contracts/mint/SpkSaleModule.sol`, `scripts/deploy_spk_sale.js` | 8 tests; gate refuses production without sign-off |
| Threat model | [SPK_MINT_V4_THREAT_MODEL.md](SPK_MINT_V4_THREAT_MODEL.md) | |

## Steps to a live mint

1. **Choose the network.** A low-fee L2 suits per-site monthly claims (about 173k gas per 30-day mint).
2. **Set up the people and keys.**
   - Proposer multisig and guardian multisig, with separate signers.
   - At least two attestor organisations, each running the attestor rules independently with keys in an HSM.
   - A site registrar.
3. **Rehearse on that L2's testnet.** Run `deploy_spk_mint_v4.js`, register a test site, mint through two attestors, then pause and unpause through the timelock.
4. **Commission an independent audit** of `contracts/mint`, and fix any findings.
5. **Deploy to production:**

   ```sh
   SPK_ALLOW_PRODUCTION=yes SPK_GUARDIAN=… SPK_PROPOSERS=… SPK_ATTESTORS=… SPK_REGISTRAR=… \
   npx hardhat run scripts/deploy_spk_mint_v4.js --network <production>
   ```

6. **Onboard sites.**
   - Register each one with a dossier hash and a meter key.
   - Screen each period with the fleet screen.
   - Attestors sign; anyone relays the permit.
7. **Invite other schemes** to write their claims to the shared registry. This is what makes double-counting protection real.

## Steps to a sale (the switch)

1. Get counsel's written opinion, using [SPK_LEGAL_SIGNOFF_TEMPLATE.md](SPK_LEGAL_SIGNOFF_TEMPLATE.md) as the brief.
2. Write `deploy/LEGAL_SIGNOFF.json` with the owner's approval and counsel's conditions.
3. Run `scripts/deploy_spk_sale.js` with the price, window, cap and roles.
4. The seller deposits already-minted SPK into the sale module, and the allowlister adds buyers who passed KYC.
5. The sale opens at the configured start time; the seller withdraws proceeds after the end.

## What still depends on the world, not the code

- Real solar sites, and an independent record for each (utility data or bills).
- Independent attestor operators.
- Counsel's opinion.
- An audit.
