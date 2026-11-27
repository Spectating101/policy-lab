# SPK mint-leakage benchmark v1: is the currency backed?

**7 November 2026 · derived from claim-readiness benchmark v2 · 7,197 real home-months · no new thresholds.**

The question for an energy-backed currency: **if everyone submitted the claims in the benchmark, honest and fraudulent, how many SPK would the v4 mint issue per kWh that truly exists?**

Every honest and planted-fault claim from benchmark v2 goes through the full v4 pipeline:
1. the five readiness checks and the free context checks, using the thresholds published in v2 and calibrated on 2010-11;
2. the attestor's decision rules (`scripts/lib/spk_attestor.mjs`), which refuse, hold, or sign at level 1 (no record) or level 2 (matching record);
3. the contract's issuance formula (`MintController.quote`): 80% of claimed energy at level 1, and 1/1.05 rounded down at level 2.

The end-to-end test (`test/SpkMintV4EndToEnd.test.js`) confirms on a local chain that a signed claim mints exactly this formula. An attacker may choose whether to supply a record, so the *attacker's best* column takes the better of the two.

## Results: SPK issued per kWh that truly exists

| Claims submitted | No record | With record | Attacker's best | Claims over-issued |
|---|---:|---:|---:|---:|
| **Honest** | 0.777 | **0.925** | 0.925 | 0 |
| Honest split claim | 0.777 | 0.925 | 0.925 | 0 |
| Claim 1–20% above the file | 0 | 0 | 0 | 0 |
| Energy already sold elsewhere | 0 | 0 | 0 | 0 |
| Household use passed off as solar | 0 | 0 | 0 | 0 |
| Every reading +5% | 0.795 | 0.475 | 0.795 | 0 |
| **Every reading +10%** | **0.798** | 0 | **0.798** | 0 |
| Every reading +25% | 0.551 | 0 | 0.551 | 0 |
| Every reading +50% | 0.126 | 0 | 0.126 | 1,114 |
| Every reading doubled | 0.015 | 0 | 0.015 | 171 |
| Best day copied across the month | 0 | 0 | 0 | 30 |
| Best day copied with ±3% noise | 0.294 | 0 | 0.294 | 2,203 |
| Another home's readings | 0 | 0 | 0 | 0 |
| Capacity understated | 0.007 | 0.009 | 0.009 | 0 |
| Readings before installation | 0 | 0 | 0 | 0 |
| Fake night output | 0 | 0 | 0 | 0 |

"Claims over-issued" counts single claims that minted more SPK than their real energy (84,473 SPK in total across all faults).

## What it shows

1. **The supply stays backed.** No scenario, honest or fraudulent, issues more than 0.93 SPK per kWh that exists. The gap below 1 is the safety margin the mint factors buy.
2. **Honesty with a record pays best.**
   - An honest claim with an independent record earns 0.925 SPK per real kWh.
   - The most profitable fraud tested (inflating every reading 10% and supplying no record) earns 0.798.
   - So a rational claimant's best strategy is to tell the truth and bring a bill.
3. **Without a record, mild fraud beats honesty slightly.** +10% inflation without a record earns 0.798 against 0.777 for an honest claim without one: a 2.7% edge. This is why the record matters and why the level-1 factor should not be raised.
4. **Single claims can still be over-paid.**
   - Noisy copies of the best day (2,203 claims) and 50% inflation (1,114 claims) sometimes pass the free checks.
   - When they do, those single claims mint more than their real energy, even though the totals stay below 1 because most such claims are refused or held.
   - The guards against this are a record (none of these over-issue at level 2), the per-epoch cap, and audits.

## Limits

These are the benchmark's limits plus the following:
- The record is simulated.
- Each claim is scored as if submitted once; repeated attempts are blocked on chain by the claim registry and by single-use nonces.
- Gas, network and key-management risks are not measured here.

## Reproduce

```sh
node scripts/spk_mint_leakage_benchmark.mjs --source dist/research/readiness-benchmark/source \
  --context dist/research/readiness-benchmark-v2/context/CONTEXT.json   # about 30 minutes
npx hardhat test test/SpkMintV4EndToEnd.test.js
```
