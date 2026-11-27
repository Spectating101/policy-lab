# Claim-readiness benchmark v2: what each verification step buys

**7 November 2026 · pre-registered · same 300 real homes as v1, synthetic faults, simulated second record.**

The question for anyone who pays or mints against household solar claims: what do you get from each extra verification step, in faults stopped and honest owners held up? Four steps are compared:

- **F0:** the v1 file checks alone.
- **F1:** F0 plus four free automatic checks that use only public data:
  - copied days
  - output while the sun is down at the home's postcode
  - output against that month's sunshine (NASA POWER)
  - output against neighbouring homes
- **P:** a shared registry in which other claims for the same month can be compared reading by reading.
- **R:** one independent record of the month's total, such as a bill or second meter.

For the operator-facing summary, see [`DECISION_BRIEF.md`](DECISION_BRIEF.md).

## How it was run

- **Data:**
  - Ausgrid solar homes as in v1: 10,797 home-months, 3 excluded.
  - Locations are postcode centroids (GeoNames, CC BY 4.0).
  - Weather is NASA POWER daily irradiance on 1-degree cells; the 300 homes fall in five cells.
  - The context file is pinned by SHA-256 `aa23d05b…` and rebuilt by [`claim_readiness_benchmark_v2_context.py`](../../../scripts/claim_readiness_benchmark_v2_context.py).
- **Split:** thresholds were set on honest 2010-11 months, at the 99.5th percentile. Every rate below is on the **7,197 test home-months of 2011-13**.
- **Pre-registration:**
  - [`FROZEN_PROTOCOL.json`](FROZEN_PROTOCOL.json) (SHA-256 `e2057b58…`) was committed and pushed as `5c31a94` before the runner (`20f1db6`) existed.
  - A 20-home smoke run after the freeze was used to debug the runner, and the protocol was not changed after it.
  - Two of the eleven predictions failed.

## Results: share of test cases held or blocked

| Scenario | F0 file only | F1 + free checks | F1 + shared registry | R record |
|---|---:|---:|---:|---:|
| **Honest month (should pass)** | 1.5% | 2.2% | 2.2% | 1.5% |
| Claim 1–20% above the file | 99.3% | 99.3% | 99.3% | 99.3% |
| Same energy already sold | 99.3% | 99.3% | 99.3% | 99.3% |
| Household use passed off as solar | 94.6% | **99.96%** | 99.96% | 99.6% |
| Best day copied across the month | 1.3% | **98.8%** | 98.8% | 99.3% |
| Best day copied, with ±3% noise added | 1.5% | **68.0%** | 68.0% | 99.3% |
| Fake night-time output | 1.5% | **100%** | 100% | 100% |
| Another home's readings claimed | 30.2% | 34.1% | **98.7%** | 94.3% |
| Capacity understated by half | 95.2% | 96.9% | 96.9% | 95.2% |
| Readings before the install date | 100% | 100% | 100% | 100% |
| Every reading ×1.05 | 2.0% | 3.8% | 3.8% | 50.6% |
| ×1.10 | 2.7% | 7.4% | 7.4% | **99.3%** |
| ×1.25 | 21.5% | 38.0% | 38.0% | **99.3%** |
| ×1.50 | 72.4% | 83.8% | 83.8% | 99.3% |
| ×2.00 | 95.2% | 96.9% | 96.9% | 99.3% |

The 0.7% left at 99.3% is months with no solar output at all. Adding all steps together (F1 + P + R) catches every fault above at 99.3–100% except 5% inflation, which is still caught only 51% of the time, and it holds 2.2% of honest months.

## What it means

1. **The free checks are worth turning on.**
   - They need only the file, the declared capacity and the postcode.
   - They turn copied days, fake night output and swapped channels from almost never caught to almost always caught.
   - They raise honest holds from 1.5% to 2.2%.
2. **A shared registry is what catches copied data.** A home claiming another home's readings goes from 30% caught to 98.7% when schemes compare claims. This is the case for schemes sharing reading fingerprints.
3. **Nothing free stops quiet, uniform inflation.**
   - Scaling every reading up 10% passes the free checks 93% of the time, and 25% passes 62% of the time.
   - Only an independent record catches it (99.3% at 10%).
   - Against the attacker who inflates as far as usually passes, about 15.5 kWh per 100 honest kWh are paid out wrongly with the free checks, against 19.6 with the file alone.
   - A record cuts this to about 2.5 kWh, from 5% inflation, which it catches only half the time.

## Predictions

| | Prediction | Result |
|---|---|---|
| V1 | Copied-day check holds at most 0.1% of honest months | Confirmed (0%) |
| V2 | Night check holds at most 1% of honest months | Confirmed (0.2%) |
| V3 | Free checks hold at most 3% of honest months in total | Confirmed (2.2%) |
| V4 | Best-day replay caught at least 98% with free checks | Confirmed (98.8%) |
| V5 | Night injection caught at least 98% with free checks | Confirmed (100%) |
| V6 | ×1.10 inflation caught under 25% with free checks | Confirmed (7.4%) |
| V7 | ×1.50 inflation caught at least 90% with free checks | **Failed: 83.8%** |
| V8 | Replay with noise caught at least 50% with free checks | Confirmed (68.0%) |
| V9 | Another home's readings: at least 98% with the registry, under 60% without | Confirmed (98.7% / 34.1%) |
| V10 | Neighbour check beats weather check on ×1.25 | Confirmed (18.6% vs 18.4%: a near tie) |
| V11 | Inflation that usually passes: file only ×1.25, free checks ×1.10, record ×1.05 | **Failed: free checks ×1.25** (they did not lower it); **record ×1.00** (it caught even 5% half the time) |

## What the failures and the details show (not pre-registered)

- **Out-of-sample drift.** Each calibrated check was set to hold 0.5% of honest calibration months. On the test years they held 0.2% (night), 0.8% (weather) and 1.0% (neighbours). A fleet should recalibrate each year rather than trust one year's thresholds.
- **Weather is coarse.** With one irradiance value per 100 km cell per day, the sunshine check works about as well as comparing with neighbours, and not better. Exact coordinates and local irradiance would tighten both; this benchmark cannot say by how much.
- **The ×1.50 miss** comes from homes whose output per kW is naturally low: half again on a poor performer still looks normal.

## What this does and does not show

It shows what free public data, a shared registry and one record each add, on real household data against planted faults, with thresholds set on a different year from the one scored. It does not show:

- how often real fraud happens;
- how well real bills or utility data work as the second record (the record here is simulated);
- any of the frauds that leave the data looking normal, such as a forged installation date, an older site claimed as new, or an installer who was never there.

Those need imagery, registry history or audits.

## Reproduce

```sh
python3 -I scripts/claim_readiness_benchmark_v2_context.py dist/research/readiness-benchmark/source dist/research/readiness-benchmark-v2/context
node scripts/claim_readiness_benchmark_v2.mjs --source dist/research/readiness-benchmark/source \
  --context dist/research/readiness-benchmark-v2/context/CONTEXT.json      # about 40 minutes
```

The runner refuses source or context files whose SHA-256 does not match the pins. Cases are built by the v1 code, so v1's [`CASE_HASHES.csv`](../claim_readiness_benchmark_v1/CASE_HASHES.csv) applies.
