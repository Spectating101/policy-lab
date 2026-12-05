# Fabricated-site benchmark v1: do free checks stop a site that does not exist?

**28 November 2026 · protocol fixed before the run.** The protocol (`FROZEN_PROTOCOL.json`, SHA-256 `194f6741…`) was
committed 15 minutes before the runner and results were committed, with no external
timestamp. Gemini Neon reviewed it before it was frozen. Real data: the
same 300 Ausgrid homes as claim-readiness v2.

## The answer

**No.** Of 2,880 fabricated sites built by four realistic forgers, **99.4% pass** every free
public-data check and the copy check (month-clustered 95% interval 99.0–99.7%).

Under the rule in force until 28 November 2026 (evidence level 1 mints 80%), they would have
received **0.79 SPK per fabricated kWh**, every unit unbacked. Real homes on the same checks are held
2.2% of the time, so the fakes pass slightly *more* often than honest sites do.

That is why level 1 is now screening only, and why issuance needs a record signed by a registered
independent issuer, or a signed meter.

## How it was run

- **Fleet:** each fake is screened beside the real homes of its weather cell, in a real test month
  (July 2011 to June 2013), and against a registry of every real home's month.
- **Thresholds:** the claim-readiness v2 thresholds, unchanged.
- **What the forger knows:** public data (NASA POWER, solar geometry) and the calibration year's
  statistics (2010–11). G3 and G4 also hold real files from the month they fake, as a forger who
  owns, buys or leaks a neighbour's data would. G5 holds a real file from the year before.
- **Sample:** 10 fakes per generator per cell-month, giving 720 per generator. Two of the five cells
  have only one real home and are skipped.

| Forger | What it needs | Passes F1 (free checks) | Passes F1P (+ copy check) |
| --- | --- | ---: | ---: |
| G1 clear sky | nothing: a clear-day curve at the cell's typical yield | 98.6% | 98.6% |
| G2 sunshine-scaled | NASA POWER daily sunshine and a performance ratio | **100%** | **100%** |
| G3 neighbour template | one real neighbour's file, rescaled, ±3% noise | 98.5% | 98.5% |
| G4 neighbour blend | two real files, averaged, ±3% noise | **100%** | **100%** |
| G5 last-year replay | a real home's file from the year before, rescaled by this year's sunshine | 99.0% | 99.0% |

**What little was caught** (F0, the file checks, held 1.5% of honest homes and no fakes):
- **G1:** 1.4%, by copied days.
- **G3:** weather (1.1%), neighbours (1.0%) and night output (0.1%).
- **G5:** night output (0.4%) and neighbours (0.6%).
- **The copy check** caught nothing: it looks for exact copies, and ±3% noise defeats it.
- **The file checks (F0)** held none.

## Predictions

| | Prediction | Observed | |
| --- | --- | ---: | --- |
| Q1 | G1 clear sky: F1 holds ≥ 90% | 1.4% | **falsified** |
| Q2 | G2: F1 and F1P hold ≤ 10% | 0% / 0% | held |
| Q3 | G3: F1P holds ≤ 10% | 1.5% | held |
| Q4 | G4: F1P holds ≤ 10% | 0% | held |
| Q5 | G2–G5 pooled, issuance at the retired factor ≥ 0.70 SPK per fabricated kWh | 0.794 | held |
| Q6 | G5: F1P holds ≤ 10% | 1.0% | held |
| Q7 | Honest homes: F1P holds 1.2–3.2% (v2 reported 2.2%) | 2.2% | held |

**Q1 failed, and the reason matters.** The copied-days check needs every half-hour of two days to
agree within 0.0005 kWh. Even a forger with no weather at all escapes it, because the sun's path
shifts a little each day. Read plainly, the free checks do not stop even the naive forger.

## Batch of fakes (appendix)

The protocol's appendix adds G2 fakes equal to 20% of a cell's real homes all at once:
- **Fakes:** all 1,440 still pass.
- **Real homes:** the hold rate stays at 2.2%.

At this share, a batch neither exposes itself nor pushes honest homes out.

## A deviation from the protocol (found 4 December 2026)

The protocol says a hold means any check returns HOLD, and that a check that **cannot run also
holds**. The runner's F1 and F1P tiers count only checks that returned HOLD; the protocol's
definition is in the `*_STRICT` tiers of `RESULTS.json`. The figures above are the former. Under the
protocol's own definition:

| | Above | Protocol's definition |
| --- | ---: | ---: |
| Fabricated G2–G5 passing F1P | 99.4% | 99.0% |
| Real home months passing F1P | 97.8% | 96.0% |
| Predictions that held | 6 of 7 | 5 of 7 (Q7: 4.0% of real homes held, predicted 1.2–3.2%) |

The conclusion is unchanged, and fakes still pass more often than real homes. No result file was
edited.

## What this does and does not show

- **The generators are simple.** A determined forger does better, so these pass rates are a lower
  bound.
- **One network and one period.** The fleet is Sydney 2011–13, with postcode centroids and 1-degree
  daily sunshine; sharper location and weather data would sharpen the checks somewhat.
- **The comparison with honest homes is not like for like.** Fakes aimed at the fleet's typical
  output sit where honest homes are densest. Checks tuned to the tails of the honest spread let such
  fakes through more often than they hold real homes, which have shading, faults and clock errors.
  That is the point of the result, but the 2.2% is a cost on honest homes, not a detection rate.
- **Matched honest rate:** on only the cell-months where fakes were placed, honest homes are held
  2.2% (F1P), the same as overall.
- **Where intervals are quoted:** at a 100% pass rate the month-bootstrap interval collapses to
  [1, 1]. Quote the Wilson interval there (99.5–100% for G2 and G4).
- **The 300 homes are a cleaned set.** Ausgrid selected them for clean data, so honest spread is
  narrow, which favours the checks. On a messier fleet fakes would pass more easily.
- **Context file:** it was rebuilt on 28 Nov 2026 from GeoNames and NASA POWER (SHA-256
  `7203a2ba…`). It differs from the v2 pin because those public sources changed. The honest hold rate
  came out the same as in v2 (2.22%), so the change does not move the result.
- **Not measured: authenticated records and signed meters.** A fake gets no record from an honest
  issuer, because no honest issuer signs for a site that does not exist. Signing moves the risk to
  other places:
  - a colluding or compromised issuer (key revocation now; issuer governance later);
  - a fraudulently registered site or meter;
  - tampered metering hardware.

  These are smaller attack surfaces with named, accountable parties, but they are not zero.

## After review (post hoc, not pre-registered)

Gemini Neon reviewed the results and asked whether the checks run on fakes at all, and whether
stricter thresholds or one more public-data check would close the gap. These analyses were added
after the pre-registered run. They use the same 3,600 fakes (identical series hashes), and the
pre-registered numbers above are unchanged.

- **Positive control:** the same G2 fakes inflated ×1.5 are held 90.3% of the time, mainly by the
  neighbour check (83%) and the weather check (75%). The checks score fakes; realistic fakes just
  sit inside them.
- **Stricter thresholds:** tighten the weather or neighbour threshold until it holds 20% of honest
  homes, and 78–99% of fakes still pass. Even at that cost, no threshold separates them.
- **A new check, weather coherence:**
  - **What it measures:** whether a site's half-hourly ups and downs follow its neighbours'
    clouds. It correlates the day-to-day deviations, with each half-hour slot's monthly mean
    removed, against the other real homes of the cell.
  - **Result:** cut at the honest 5th percentile (7% of honest homes held, together with the existing
    checks), it stops every no-weather fake (G1) and 69% of the
    last-year replays (G5). But 98% of sunshine-scaled fakes, 94% of one-neighbour templates and
    99.9% of two-neighbour blends still pass.

| Honest homes held | G1 pass | G2 pass | G3 pass | G4 pass | G5 pass |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2.8% (coherence cut at 0) | 60% | 100% | 98% | 100% | 99% |
| 7.0% | 0% | 98% | 94% | 100% | 31% |
| 11.9% | 0% | 82% | 90% | 98% | 2% |

**Reading:** the weather-coherence check could fairly join the screen, because it catches forgers
who skip the weather. A forger who uses public sunshine, or anyone's real file, still passes. The
conclusion stands: public data can screen, but cannot authorise issuance.

## Learned-detector baseline (3 December 2026, exploratory)

To test whether a learned detector (comparable to irradiance-fused ML in Chen et al., *IEEE Trans.
Smart Grid* 2026, `arXiv:2605.17039`) closes the fabricated-site gap, we extracted 18 physical,
irradiance, intraday-dynamics, and peer-context features for every real and fabricated site-month
(`10,749` rows across the 24 test months, exact protocol generators/seeds) and evaluated four models
under a strict temporal split (train `2011-07` to `2012-06`, test `2012-07` to `2013-06`). Results
are in `LEARNED_DETECTOR_RESULTS.json`.

**Pass rates at matched 2.2% honest FPR (full 18 features, dense Sydney peers):**

| Regime / Model | G1 | G2 | G3 | G4 | G5 | Pooled G2–G5 (AUC) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rule-based F1P (baseline) | 98.6% | 100.0% | 98.5% | 100.0% | 99.0% | **99.4%** (n/a) |
| Unsupervised `IsolationForest` (honest-only train) | 2.8% | 100.0% | 98.3% | 100.0% | 99.2% | **99.4%** (0.755) |
| Supervised `HistGradientBoosting` (all 5 known) | 0.0% | 0.0% | 7.5% | 39.2% | 3.9% | **12.6%** (0.982) |
| Supervised `RandomForest` (all 5 known) | 0.0% | 0.0% | 13.1% | 45.3% | 3.6% | **15.5%** (0.975) |
| Supervised `MLP` (all 5 known) | 3.6% | 0.0% | 37.2% | 44.4% | 2.2% | **21.0%** (0.969) |
| Unseen forger (LOGO `HGB`, train on 4, test on 5th) | 38.9% | 0.0% | **94.4%** | **95.8%** | **100.0%** | — |

**Without dense peer series (`single_site_irradiance`, 13 features — matching sparse real fleets):**
- Supervised `HGB` / `RF` / `MLP` still let **62.4% / 61.3% / 59.0%** of pooled G2–G5 fakes pass at
  2.2% honest FPR (**97.2%–97.5%** of G3 templates).
- Unsupervised `IsolationForest` lets **99.3%** pass; unseen-forger LOGO `HGB` lets **96.7%–97.8%**
  of G3/G4/G5 pass.

**Takeaway:** Supervised ML with dense peers reaches ~0.98 AUC when trained on the exact attack
family (reconciling with Chen et al. 2026) and cleanly stops parametric curves (`G1`, `G2`), making
it useful as an auxiliary screen. It still fails to authorise issuance under unsupervised deployment
(99.4% pass), unseen file-copying attack families (`G3`–`G5` left out of training: 94–100% pass,
while an unseen `G2` is still stopped entirely and 38.9% of an unseen `G1` passes), sparse fleets
without dense peers (59–62% pass), or two-neighbour blends (`G4`, 39–45% pass even in the oracle
setting).

## Weather fallback with too few neighbours (4 December 2026, exploratory)

An opt-in was tried in `screenFleet` on 3 December: when a site has fewer than 10 neighbours, a
passing weather check clears the neighbour check. This asks what that does to a site that does not
exist. The measurement removed the option. Every fake (all 3,600, each series matched to `FAKE_HASHES.csv`) and every real home
month went through the product screen with claim-readiness v2 seasonal weather thresholds. Results
are in `LONE_SITE_FALLBACK_RESULTS.json`.

| Files in the run | Rule | Real home months passing | Fabricated G2–G5 passing |
| --- | --- | ---: | ---: |
| 1 (the site alone) | strict or fallback | 0.0% | 0.0% |
| 2 (one other real home) | strict | 0.0% | 0.0% |
| 2 (one other real home) | fallback | 97.6% | **99.2%** |

- **One file never passes, with or without the option:** the copy check cannot run, and a check that
  could not run holds the site.
- **With one other file, the option passes fakes at least as often as real homes:** G2
  (sunshine-scaled) and G4 (neighbour blend) pass 100%. Runs of 3 to 10 files were not measured.
- **So the option was removed from the screen.** The script below applies the same rule to the strict
  screen's results. Issuance never used it: the pipeline calls the screen without options, and minting
  needs a signed independent record.

```sh
node scripts/fabricated_site_lone_screen.mjs --source <ausgrid dir> --context <context dir>/CONTEXT.json   # about 3 minutes
```

## A correlation copy check (4 December 2026, exploratory)

The copy check needs near-exact agreement, so ±3% noise defeats it. A review asked whether holding a
site that follows any **one** neighbour too closely would do better. The limit (correlation 0.998) is
the 99.5th percentile of real homes in 2010-11, and the hold rule is the protocol's. It holds 0.4
points more real homes (96.6% pass falls to 96.2% in the cells with fakes). Results are in
`CORRELATION_CHECK_RESULTS.json`.

| Fabricated sites passing | Without | Copied file also claiming | Copied file from outside |
| --- | ---: | ---: | ---: |
| G3 one neighbour, noise ±3% | 97.5% | **4.6%** | 97.5% |
| G3, noise ±10% | 98.1% | 97.9% | 98.1% |
| G3, noise ±20% | 97.8% | 97.8% | 97.8% |
| G2-G5 pooled (benchmark forgers) | 99.0% | 75.2% | 99.0% |

- **It stops lazy copies of files that are in the scheme,** and nothing else: G1, G2, G5 are unchanged
  and G4 blends pass 98%.
- **It is easy to get around:** more noise, or a file from outside the scheme.
- **It is not part of the product screen.** It would be a cheap addition against careless copying.

```sh
node scripts/fabricated_site_correlation.mjs --source <ausgrid dir> --context <context dir>/CONTEXT.json   # a few minutes
```

## Files

- **`CORRELATION_CHECK_RESULTS.json`:** the correlation check, its limit sweep and the noisier forger.
- **`FROZEN_PROTOCOL.json`:** the protocol as frozen.
- **`RESULTS.json`:** every rate, with:
  - Wilson and month-clustered bootstrap intervals;
  - per-check flag rates;
  - per cell-month spread;
  - the honest reference;
  - the appendix.
- **`LONE_SITE_FALLBACK_RESULTS.json`:** the weather-fallback screen of every fake and real home.
- **`FAKE_HASHES.csv`:** the SHA-256 of every generated series. The series themselves and the raw
  Ausgrid rows are not committed.
- **`LEARNED_DETECTOR_RESULTS.json`:** unsupervised, supervised (`HGB`, `RF`, `MLP`), and
  leave-one-generator-out results across single-site and peer-context feature sets.

## Reproduce

```sh
python3 -I scripts/claim_readiness_benchmark_v2_context.py <ausgrid dir> <context dir>
node scripts/fabricated_site_benchmark.mjs --source <ausgrid dir> --context <context dir>/CONTEXT.json --publish   # about 5 minutes
node scripts/fabricated_site_features.mjs --source <ausgrid dir> --context <context dir>/CONTEXT.json --out <ausgrid dir>/fabricated_site_features.csv
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 python3 scripts/fabricated_site_learned_detector.py --features <ausgrid dir>/fabricated_site_features.csv --out docs/research/fabricated_site_benchmark_v1/LEARNED_DETECTOR_RESULTS.json
```

The runner refuses source files or a context whose SHA-256 does not match the pins. If NASA POWER
changes again, the context hash will change, and a rerun becomes a new version of this benchmark.
