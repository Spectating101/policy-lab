# Policy Lab backtest on the Ausgrid 2012-13 data

Status: research note, 2026-10-11. Script: `scripts/policy_lab_backtest_ausgrid.mjs`. Results: `docs/research/backtest/ausgrid-2012-13-backtest-summary.json`.

## Short answer

This backtest did **not** move a dataset above L0, and public data cannot. Under the repo's own rules a public mirror stays L0, and no operator, signature or custody exists to promote it. What it does is run 15,426 real customer-weeks through the real engine and test what the data can show.

| Question | Answer |
|---|---|
| Does the engine do what the policies declare? | Yes. 123,472 evaluations, 0 mismatches between engine output and the declared multipliers. |
| Do the L1-L4 multipliers hold up against a known outcome? | Not testable with this data. See "What this cannot show". |
| If the admitted maximum were read as a forecast of next week, would it hold? | Only L1 (0.40). L4 (0.95) over-claims about half the time. |
| Does the engine react to the dataset's own quality labels? | No. 79% of the surplus in windows with estimated rows was admitted at full weight. |
| Does any physical-plausibility problem matter? | No. Night readings and over-nameplate readings exist but do not move the quantity. |

## What was run

- **Data.** Ausgrid Solar Home Electricity Data 2012-13, 300 customers, the pinned mirror archive (SHA-256 `6949ffee...a11cd1a11`, verified before use and bound to the CSV member by the same check the public case uses).
- **Windows.** Each customer-year cut into 52 consecutive 7-day windows. 15,426 complete windows. 110 were skipped for missing days. 64 more contain rows Ausgrid labels Non-Actual and are analysed separately.
- **Surplus.** Per half-hour `max(GG - (GC + CL), 0)`, summed. Same definition as case `PUB-AUSGRID-001P`. It is derived, not metered export.
- **Engine.** Each window goes through `evaluateCaseDecision` from `@solarpunk/constraint-core`:
  - at its actual assurance (L0) under `LAB-CASE-OPEN-004`, and under the pilot policy to show the block;
  - under **hypothetical** L1-L4 for `ENERGY-CASE-PILOT-005` and `ENERGY-CASE-STRICT-006`. These rows show what the declared policy does if that level were ever supplied. They are not evidence of any level.
- **Forward holdout.** The policy is fixed and nothing is fitted. For window k, base = its surplus; outcome = the same meter's surplus in week k+1, or the mean of weeks k+1 to k+4.
- **Uncertainty.** The 300 customers share Sydney weather, so the effective sample is about 51 transition weeks, not 15,000. Confidence intervals resample whole weeks (B = 2000, seed 20261011).

An independent Python recomputation from the output CSV reproduces the next-week over-claim rates and the coverage quantiles exactly.

## Results

### Engine decisions (15,426 windows)

| Setting | Admitted | Blocked | Binding rule | Admitted kWh |
|---|---:|---:|---|---:|
| Open policy, actual L0 | 15,002 | 424 | evidence-backed capacity | 305,089 |
| Pilot policy, L0 or L1 | 0 | 15,426 | minimum provenance (and signed evidence at L0) | 0 |
| Pilot policy, hypothetical L2 | 15,002 | 424 | provenance capacity | 213,562 (70.0%) |
| Pilot policy, hypothetical L3 | 15,002 | 424 | provenance capacity | 268,479 (88.0%) |
| Pilot policy, hypothetical L4 | 15,002 | 424 | provenance capacity | 289,835 (95.0%) |
| Strict policy, L3 | 0 | 15,426 | minimum provenance + corroboration | 0 |
| Strict policy, L4 | 15,002 | 424 | provenance capacity | 289,835 |

The 424 blocked windows have no positive surplus. The resource-context ceiling and the absolute caps never bound in any window.

### Forward holdout: would the admitted maximum have been backed next week?

Share of customer-weeks where `multiplier x base` exceeded the surplus the same meter produced the following week. 14,688 pairs.

| Multiplier | Over-claim rate | 95% CI (week bootstrap) | Mean unbacked share of the admitted quantity |
|---|---:|---|---:|
| 0.40 (L1) | 4.6% | 2.7% to 7.2% | 1.9% |
| 0.70 (L2) | 21.2% | 15.0% to 28.0% | 6.1% |
| 0.88 (L3) | 40.0% | 31.7% to 48.5% | 11.0% |
| 0.95 (L4) | 48.2% | 39.4% to 57.0% | 13.4% |
| 1.00 (no haircut) | 53.7% | 44.6% to 62.4% | 15.3% |

The multiplier that would have been backed 90%, 95% and 99% of the time next week is 0.53, 0.42 and 0.10. Against the mean of the next four weeks it is 0.62, 0.51 and 0.28; there L1 over-claims 2.2% and L4 44.2%. Winter is the most stable season; autumn is the least. A single weather week moves every customer together: the all-customer weekly ratio ranged from 0.40 to 2.95.

### The dataset's own quality label

Ausgrid marks 431 rows `NA`, meaning some or all half-hour values are estimates or substitutes. They fall in 64 windows (0.4% of complete windows). Those windows were passed to the engine with `quality_score = 0` on the affected days.

- The engine admitted 63 of the 64 (the other has zero surplus), at exactly the full surplus.
- 1,080 of the 1,363 kWh of surplus in those windows (79%) comes from the estimated rows.
- No diagnostic fired. `quality_score` is stored in the evidence envelope but no gate or ceiling reads it.
- Scale: 1,080 kWh is 0.35% of all surplus here. The finding is that the policy has no rule for the case, not that this dataset is badly affected.

### Physical plausibility

- **Night readings.** 14,388 intervals ending 22:00 to 04:30 show generation above 0.005 kWh. The largest is 0.013 kWh, which looks like meter or inverter standby noise. They add 0.164 kWh of surplus in total (one millionth of the total).
- **Over-nameplate readings.** 5,283 intervals in 318 windows exceed the recorded kWp for a half hour. The median is 1.11 times nameplate, 11 intervals exceed 1.5 times and the maximum is 1.65 times. That range is consistent with cold, clear conditions or an under-recorded system size; it is not an error signal.
- No rule inspects either, and neither affects the admitted quantity materially.

## What this shows

1. **The engine is a reliable implementation of its declared policies.** Admitted quantity equals surplus times the declared multiplier in every admitted window at L2-L4, and the blocking rules fire as written. This is a regression anchor, not evidence of value.
2. **The admitted maximum must not be read as a forward delivery guarantee.** The multipliers sit far above what week-to-week variation allows. Any wording that lets a reader take the cap as capacity to deliver next week would be wrong; the cap bounds a quantity backed by an observed window.
3. **The policy has a concrete blind spot on real data.** It cannot act on a data holder's own estimate flag. A quality rule (exclude or down-weight flagged intervals, or block above a flagged share) is a small, testable addition. It is not made here.
4. **The resource ceiling is loose on this data.** The nameplate upper bound (capacity x 24 x 7) is at least 3.9 times a window's surplus and 17 times at the median, so it never binds. It would only catch a gross overstatement.

## What this cannot show

- **The L0-L4 multipliers are not calibrated by this test.** They are meant to cover measurement and custody error. Ausgrid is gross-metered with no export channel, no reference meter and no evidence-tier variation, so no outcome here says how wrong a tier-L evidence source tends to be. The forward holdout measures week-to-week variability, a different thing.
- **Nothing above L0.** A real backtest above L0 needs the same sites measured by two chains of different assurance (for example a primary meter and an independent reference) with the disagreement recorded. That data is not in this repo.
- **Representativeness.** Ausgrid chose customers with a full actual record for 2010-11 and removed those at the high and low ends of consumption and generation. The sample is cleaner than a typical portfolio. It is one region and one year.
- **Time zone.** Windows use a fixed +10:00 offset. Ausgrid times follow daylight saving. Surplus does not depend on the offset.
- **Process.** The policy and multipliers were fixed before the data was read. The script was changed once after a 3-customer smoke run, to add the estimated-rows arm after seeing the `NA` label.

## Reproduce

```bash
# archive URL and hash are in .github/workflows/external-case-001p-ausgrid.yml
cd frontend
npx vite-node ../scripts/policy_lab_backtest_ausgrid.mjs \
  --csv="<unpacked>/2012-2013 Solar home electricity data v2.csv" \
  --archive="<source.zip>" --out=<output dir>
```

The run took about 15 minutes. The windows CSV it writes has SHA-256 `ea4849da...6433544`, recorded in the summary JSON as `windows_csv_sha256`. The script resolves `vite-node` through `npx`, as the Ausgrid public-case workflow does.

## Suggested follow-ups

1. Add a quality rule to the policy engine and rerun this arm. The 64 windows are the test set.
2. Add a sentence to the scope statement that the admitted maximum bounds an observed, past quantity and is not a forecast of future delivery. Check whether any current surface text implies otherwise.
3. Find or obtain a paired-measurement dataset (two chains, different assurance) and rerun with the same script structure. That is the backtest the competitive research asked for.
