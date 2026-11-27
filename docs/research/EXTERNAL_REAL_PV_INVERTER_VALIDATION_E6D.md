# E6d — External 2025 PV inverter-output validation: the generic model fails

**20 October 2026 · Independent out-of-project research proof, not merged or deployed.**

## Source and scope

The preceding E6c experiment compared ERA5-reanalysis modeled generation with German historical wholesale prices but had no actual plant measurements. This test uses published inverter data from **two independent, anonymized ~50 kWp Romanian PV systems**, not Germany.

- Authors: N.-R. Linca, T.-E. Rebedea, S. Ruseti and M. Dascalu (2026), Two-Site Solar PV Inverter & Weather Dataset (Romania).
- Original repository: https://github.com/upb-nlp/PV-Generation-Dataset
- Exact upstream revision: **a26efb4cb001618037602e1df571b5df0cf264e6**.
- Maintainer-claimed license: **CC BY 4.0**. Attribution is required. Weather columns derive from Open-Meteo historical reanalysis; separate upstream weather/API terms, including free-API noncommercial restrictions, remain relevant.
- Source consists of author-published original 5-minute Huawei FusionSolar exports (not mirrored here) and hourly derived 2025 inverter AC power plus weather. Site owners and exact coordinates are anonymized.
- Copied source Site A hourly CSV SHA-256: **4999bf6c38c679528eaf014c6ba8c8dba76e375d6313f255e8fc49d34f31a749**.
- Site B hourly CSV SHA-256: **65e760e8496d650be9e98b157b39ca4cc33fecdf085c2e6c13e7e16e31c27d4d**.

**Assurance limit:** The authors describe authentic inverter records, but Policy Lab does NOT have independent owner verification, utility revenue-grade meter attestation, instrument calibration certificates, or genuine project cash data. Do not call them certified operator measurements.

## Unfitted, two-site/two-month physical model benchmark

We ran independently installed **PySAM PVWatts8 7.1.1.post1** against the source CSV weather and inverter power. Both source locations are only approximate, **45°N, 23.3°E**; the actual array DC size, tilt, azimuth, orientation and equipment losses are unknown.

Scenarios are **generic 50 kWp DC**, fixed south-facing 20° or 30° tilt, 14.0757% generic loss, inverter efficiency 96%, DC/AC ratio 1.15. **No parameter fit**, no training on the evaluation data.

The released datasets contain missing portions of the year. Only **June and September 2025**, which have all 720 original observed hours for BOTH systems/months, are scored. The PVWatts 8760-hour model data scaffold substitutes zeros for unobserved weather outside the comparison months; **annual modeled production from that scaffold must never be reported**.

Original hourly inverter AC kW averages are integrated to approximate monthly kWh. Daylight hourly MAE is computed only for weather hours with GHI at least 25 W/m².

### Generic south-facing 20° model

| Site/month | Source inverter AC kWh | PySAM modeled kWh | Aggregate generation bias | Daylight hourly MAE |
|---|---:|---:|---:|---:|
| A / June 2025 | 10,405.43 | 7,287.66 | **−29.96%** | 7.28 kW |
| B / June 2025 | 10,450.32 | 7,286.83 | **−30.27%** | 7.52 kW |
| A / September 2025 | 7,524.88 | 4,983.70 | **−33.77%** | 7.82 kW |
| B / September 2025 | 7,108.21 | 4,983.16 | **−29.90%** | 6.80 kW |

### Generic south-facing 30° model

| Site/month | Generation bias | Daylight hourly MAE |
|---|---:|---:|
| A / June | −31.91% | 7.63 kW |
| B / June | −32.21% | 7.78 kW |
| A / September | −30.90% | 7.35 kW |
| B / September | −26.86% | 6.33 kW |

**All eight** comparisons underpredict measured hourly power by roughly **27–34%**, depending on site, month and generic tilt.

We show explicit **post-hoc research diagnostics** of 15% maximum absolute month energy bias and 10% nameplate daylight MAE. All eight fail them. **The thresholds were selected after the initial result was inspected**: they are not preregistered, an industry performance standard, an operator certification or a basis for economic claims.

### Source energy and time-semantics quality checks

The CSV contains both mean hourly active power and original inverter daily energy registers. For each scored site/month 30 daily comparisons can be made. The median absolute percentage differences between 24 summed hourly mean powers and daily energy counters are:
- A June **0.423%**; A September **0.210%**.
- B June **0.353%**; B September **0.343%**.

These are **same-source checks**, not independent metering assurance.

The source time labels are local DST-naive Europe/Bucharest. The model maps them to UTC and tests an additional ±1-hour weather offset. On Site A 20° generic array, a weather shift of -1 hour reduces June daylight MAE from **7.28 kW to 6.29 kW**, September from **7.82 kW to 6.74 kW**. This highlights sensitivity to source time conventions; we did **not** secretly pick the shift yielding the best fit.

### What the failure does and does not prove

Potential explanations include **unknown true DC installed panel power** behind nominal 50 kW-class inverters, unknown array geometry, reanalysis/clock mismatch, inverter averaging, cloud mismatch, generic PVWatts losses, curtailment and unverified model input semantics.

The source does NOT distinguish these causes. Do not infer that all PVWatts models underpredict by 30%, that the published inverter measurements are fraudulent, or that the original German energy/economic case has been invalidated. The correct next model improvement is independently verified plant design and timestamp semantics followed by a **new blind period/site** to assess fit; not post-hoc tuning to these eight tests.

## Policy Lab real evaluator and evidence

- The exact source CSVs, modeling Python source and frozen model-output JSON have SHA-256 fingerprints.
- Original Policy Lab EvidenceEnvelope contains **0 physically eligible kWh** and **two BLOCK diagnostics**: unverified anonymized source identity and material model-calibration failure.
- The original provenance classifier returns **L0**. Two separately hash-bound contexts preserve both sites' measurements, physical-model assumptions, validation errors and author-data limitations.
- Actual constraint-core policies **LAB-CASE-OPEN-004, ENERGY-CASE-PILOT-005, ENERGY-CASE-STRICT-006** all return **BLOCKED** with zero admissible physical kWh.
- Subsequent genuine claim-creation attempts are rejected. Altering source CSVs, model script, result file or post-hash contexts/envelopes is detected.
- Branch-only **Verification Hub → Real PV validation** lets readers inspect both sites, both months, both physical assumptions, original errors and actual decision/receipt objects.

## Offline reproduction

Node 22 and Python 3.13 in an isolated virtual environment; install the already-pinned external model requirements from experiments/external_engines/requirements.txt.

Run Python model and byte-check:

    /tmp/policylab-extengines-py313/bin/python experiments/external_engines/real_pv_validation_e6d.py --out /tmp/e6d-independent-replay.json
    cmp /tmp/e6d-independent-replay.json docs/research/data/external_engines/e6d_plant_validation.json

Run actual Policy Lab policy gates:

    npm run research:external-engines:real-pv
    npm run research:external-engines:real-pv-test

Run research model and frontend test suites:

    /tmp/policylab-extengines-py313/bin/python -m unittest discover -s experiments/external_engines -p '*_test.py'
    npm --prefix frontend run build
    cd frontend && npx vitest run --maxWorkers=1 --testTimeout=20000

The Node policy gate replays source hashes/arithmetic and real deterministic decisions; it does not itself execute the Python physical model. Re-run Python separately to verify physical calculations.

**Commercial and technical stop:** no independently calibrated solar plant, authenticated utility meter, actual power-purchase contract, site-owner claim rights, generator receipt, investment NPV or investor-grade economic evidence. No external email, production change, contract issuance, main merge or release launch. The German E5 EUR 723.70m cash/entitlement scope gap remains unallocated.
