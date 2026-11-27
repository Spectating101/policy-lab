# External Engines Proof of Concept — PySAM, PyPSA, React Flow

**Isolated prototype, 20 October 2026. Not merged or deployed.**

## Objective

Benchmark external, actively maintained energy and UI software against the existing Policy Lab workflow without replacing its deterministic claim-assessment kernel.

### Verified tools

- NREL-PySAM 7.1.1.post1, Python 3.13, BSD-3-Clause
- PyPSA 1.4.0 and Linopy/HiGHS 1.15.1, Python 3.13, MIT
- React Flow (@xyflow/react) 12.9.3, React 18, MIT, Node.js 22
- Third-party dependency source software licenses are separate from any upstream weather/SMARD data rights.

## Repeatable outcomes

| External capability | Measured prototype | Interpretation |
|---|---|---|
| PySAM PVWatts8 | **1,248,300.72 kWh** modeled annual PV from a synthetic-weather 1 MW site | Synthetic annual irradiance at assumed 50°N 10°E, not observed meteorology |
| PySAM Lcoefcr | **€88.92/MWh** simple fixed-charge-rate LCOE | EUR 1.2m hypothetical CAPEX, 8% FCR, EUR 15k fixed annual O&M; not project NPV, loan amortization or actual receipts |
| PyPSA baseline | **€2,803.78** procurement cost across 48 historical June 2025 hours | 1 MW load, normalized illustrative PV, no battery, spot price procurement |
| PyPSA with battery | **€2,282.71** under a 0.75 MW / 1.5 MWh battery | Fixed actual hourly prices, 95% charge/discharge efficiency, cyclic state of charge |
| PyPSA cost difference | **€521.07** lower modeled cost over 48 hours | Perfect foresight, no network charges, CAPEX/degradation or price feedback; NOT actual earned savings or investable IRR |
| React Flow graph | Frontend production build and targeted/UI tests on isolated branch | Read-only evidence/context/policy/decision/receipt projection; no claim identity changes |

**Source provenance:** The PyPSA price and PV profile use the already-frozen 8,760-hour 2025 German SMARD source at docs/research/data/smard_de_2025_hourly.csv, SHA-256 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6. Only the first 48 hours of 1–2 June 2025 are optimized. The PyPSA 1 MW solar generation is an illustrative plant shape derived from national output divided by the year's maximum observed hourly national output, NOT measured 1 MW site generation.

The PySAM annual weather is explicitly synthetic and deliberately not tuned to match Germany. The FCR model is a *simple LCOE*, not PySAM full financial cash-loan/SingleOwner model. Its model costs cannot be compared to Germany spot prices as a realized project loss because the weather, contract, geography, discounting and revenue bases differ.

## Reproduction

Linux Python 3.13, Node.js 22. No external data fetching is required for execution once the listed packages are installed:

    python3 -m venv /tmp/policylab-external-models
    /tmp/policylab-external-models/bin/python -m pip install -r experiments/external_engines/requirements.txt
    /tmp/policylab-external-models/bin/python experiments/external_engines/engine_probe.py --out docs/research/data/external_engines/probe_results.json
    /tmp/policylab-external-models/bin/python -m unittest discover -s experiments/external_engines -p '*_test.py' -v

Frontend integration is limited to the existing Verification Hub, with an additional deterministic graph projection and accessibility labels:

    npm --prefix frontend ci
    npm --prefix frontend run test:run
    npm --prefix frontend run build

## Main findings

**PySAM improves engineering-cost benchmarks** over locally constructed financial equations, but physical/site weather calibration and advanced after-tax financial modeling are still missing.

**PyPSA improves technical feasibility of flexibility experiments** by enforcing nodal balance, battery energy, charging/discharging and efficiency in a real optimization solver, replacing idealized shift assumptions with feasible trajectories. This still does not establish investment profitability or system equilibrium effects.

**React Flow improves the workbench's legibility** by making evidence and model assumptions explicit nodes, while reusing the existing immutable result. It is a UI projection rather than a new truth or trust source.

These should remain OPTIONAL model adapters. Their outputs must be associated with model version, input source hash, assumptions and limitations before the constraint engine assesses them. Never let the external solver issue claims or silently increase evidence assurance.

## Current scope and outstanding work

- Prototype only. No new server-side worker, queue or persistent storage integration.
- The source date and original 2025 SMARD snapshot are verified, but no independent observed customer/project economics.
- React Flow built, and unit tests exercise dependency graph and regression, but production browser accessibility and UX still require external review.
- The installed Python environment is outside Git; only the pinned dependency manifest and the Python model source/tests are committed.
- Licensing of original EEG and other energy-publisher datasets requires separate assessment for redistribution.
- No external emails, source requests, wallet actions, production deployment or repo main merge.
- E5 German cross-report €723.70 million residual remains unallocated and unrelated to these hypothetical scenarios.

### Implementation difficulty

A demonstrator is **moderately complex** and already works. Making these production-grade is **substantially more difficult**: observational weather and site data, input validation, time-series storage, unit and scenario semantics, solver isolation, cost and pricing contracts, model uncertainty, provenance, licensing, accessibility and independent user testing are all necessary.

The highest-value next step would be a **model-evidence adapter** that promotes the resulting PySAM/PyPSA JSON to an explicitly modeled source type with SHA identity, while the existing Policy Lab constraint engine retains sole authority to admit or block any claim.
