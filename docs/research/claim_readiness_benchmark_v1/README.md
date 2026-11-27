# Claim-readiness benchmark v1: 300 real solar homes, 16 planted faults

**6 November 2026 · pre-registered · real public meter data, synthetic faults, simulated second document.**

The question: when someone claims energy from a household solar meter file (for a certificate, a tariff, or a token mint), how often do Policy Lab's five readiness checks stop a bad claim, how often do they wrongly stop a good one, and how much does one independent document, such as a bill or meter reading, change that?

## How it was run

- **Data.** Ausgrid's public solar home dataset: 300 gross-metered homes in New South Wales, half-hourly solar generation and household consumption, July 2010 to June 2013 (Ratnam et al. 2017). Archive SHA-256 `5a766f52…5d82`; the runner checks each annual file against its pin. Raw rows are not committed.
- **Cases.** One case per home per month: **10,797** home-months (3 excluded for missing days), **410,286** assessments.
- **Two conditions.** R0: the claimant supplies no independent record. R1: one simulated meter-register reading for the month (true total ±2%). The dataset has no second document, so R1 is simulated from the unaltered data; faults never touch it.
- **Pre-registration.** [`FROZEN_PROTOCOL.json`](FROZEN_PROTOCOL.json) fixed the cases, faults and eleven predictions, and was pushed (commit `5b0c9d9`) before the runner (`628a839`) was written. Two predictions failed; they are reported as failed.

## Results (share of cases blocked)

| Scenario | No record (R0) | With record (R1) | Check that caught it |
|---|---:|---:|---|
| Honest claim (should pass) | 1.3% | 1.3% | capacity (see below) |
| Honest split claim with a declared tariff on the other half (should pass) | 1.3% | 1.3% | capacity |
| Other claims not declared (must never pass) | never passes | never passes | reported as missing evidence |
| Claim 1%, 5% or 20% above the file | 99.4% | 99.4% | amount in file |
| Same energy already under a feed-in tariff (10% or 100%) | 99.4% | 99.4% | already claimed |
| Household use presented as solar output (swap) | 94.7% | 99.7% | capacity; record |
| Every reading scaled ×1.05 | 1.8% | 50.7% | record (at its 5% tolerance) |
| ×1.10 | 2.6% | 99.4% | record |
| ×1.25 | 22.3% | 99.4% | record; capacity |
| ×1.50 | 73.2% | 99.4% | record; capacity |
| ×2.00 | 95.5% | 99.4% | capacity; record |
| Best day copied over every day | 1.2% | 99.4% | record |
| Another home's output spliced in | 30.4% | 94.1% | record; capacity |
| Half the real capacity declared | 95.5% | 95.5% | capacity |
| Readings from before the install date | 100% | 100% | site records |
| Fake night-time output (declared gap) | 1.3% | 100% | record |

Without a record, the overall result is never PASS (it is "missing evidence" at best), so a token gate that requires PASS refuses every R0 claim.

**The 0.6% left at 99.4%** is 66 home-months in which the meter recorded no solar output at all. Inflating or scaling zero gives zero, so there was nothing to catch; on every other month these faults were caught 100% of the time.

## Predictions

| | Prediction | Result |
|---|---|---|
| P1 | Honest claims blocked in under 1% of cases (R1) | **Failed: 1.3%** |
| P2 | Without a record, honest claims are "missing evidence", not PASS | Confirmed |
| P3 | A properly declared split claim blocks no more than an honest one | Confirmed |
| P4 | Undeclared other claims never pass | Confirmed |
| P5 | Inflated and double claims caught at least 99% of the time | Confirmed (99.4%) |
| P6 | Swaps caught under 50% without a record, at least 95% with one | **Failed: 94.7% without a record** (99.7% with) |
| P7 | ×1.10 inflation caught under 25% without a record, at least 95% with | Confirmed (2.6% / 99.4%) |
| P8 | ×1.05 sits at the tolerance boundary (10–90% with a record) | Confirmed (50.7%) |
| P9 | Best-day replay caught under 25% without a record | Confirmed (1.2%) |
| P10 | Backdated readings caught at least 99% of the time | Confirmed (100%) |
| P11 | Night-time injection caught under 25% without a record | Confirmed (1.3%: a real gap) |

## What the two failures show ([`EXPLORATORY.json`](EXPLORATORY.json), not pre-registered)

- **The honest-claim blocks are bad capacity records, not a noisy check.** All 142 come from 18 of the 300 homes; ten homes account for 94% and six are blocked in 12 or more months. Their peak half-hour output is 1.10 to 1.65 times the capacity on their connection application, which points to systems that were enlarged or misrecorded. A claim from these homes should be held until the capacity is documented, which is what the check asks for.
- **Swaps are caught without a record only when panels are small.** Household use often exceeds what a small system can produce in half an hour. Detection without a record falls from 99% for 1–1.5 kWp systems to 62% for systems of 3 kWp or more. Systems installed today are typically larger than this 2010 sample (median 1.5 kWp), so the second document matters more, not less.

An independent Python reimplementation of the inclusion rule and capacity screen reproduces the runner's counts exactly (142 honest-claim blocks, 66 zero months, 10,228 swaps caught without a record).

## What this does and does not show

It shows how the five checks behave on real household data against specific, planted faults, and that a single independent document turns the faults a file cannot reveal (scaling, replayed days, spliced data, night-time output) from mostly missed to almost always caught. It does **not** show how often real fraud happens or what it looks like, how real bills differ from meter files, or that declarations (dates, permits, other claims) are true: the checks test declarations for consistency, not authenticity. Export claims are not tested, because these homes had no export register.

## Reproduce

```sh
# download and verify the archive (SHA-256 5a766f52b6c8b3b72730380f4422e478934bc94640a4b089dd0e0e3c055c5d82)
mkdir -p dist/research/readiness-benchmark/source && cd dist/research/readiness-benchmark/source
curl -LO https://pierreh.eu/downloads/Ausgrid_solar_home_data.zip && unzip Ausgrid_solar_home_data.zip && cd -
node scripts/claim_readiness_benchmark.mjs --source dist/research/readiness-benchmark/source   # about 35 minutes
python3 -I scripts/claim_readiness_benchmark_explore.py dist/research/readiness-benchmark/source dist/research/readiness-benchmark/run/EXPLORATORY.json
node --test test-node/claim_readiness_benchmark.test.js
```

`CASE_HASHES.csv` lists the SHA-256 of every derived home-month file, so a re-run can be compared case by case.
