# E6b — External energy models in Policy Lab's real evidence-to-decision workflow

**20 October 2026 · Isolated research prototype · Not merged or deployed**

## Purpose

The E6a German wholesale-market analysis and the external PySAM/PyPSA prototype produce reproducible *calculations*. Those calculations do **not** establish real PV metering, customer electricity-bill savings, contractual receipts or project investment returns. E6b connects the model outputs to the existing Policy Lab evidence/provenance/case/policy/decision/receipt components without treating simulation as physical measurement.

## Verified end-to-end evidence path

External engine report and immutable German SMARD data → SHA-256-locked source and model-code validation → two separately hashed model context manifests → **non-metered EvidenceEnvelope with zero eligible kWh and a BLOCK diagnostic** → existing provenance classifier (**L0**) → three genuine constraint-core policy decisions → three reproducible decision receipts → read-only frontend research example.

The adapter invokes **existing** buildEvidenceEnvelope, verifyEvidenceEnvelopeHash, buildContextManifest, classifyProvenance, evaluateCaseDecision and buildDecisionReceipt. No substitute toy policy evaluator or claim-issuance mechanism was introduced.

| Engine result | Evidence status | Reproduced value | What it cannot prove |
|---|---|---:|---|
| PySAM PVWatts, 1 MW hypothetical solar and synthetic irradiance | Modeled physical output | 1,248,300.72 kWh/year | Actual annual power generation |
| PySAM Lcoefcr, 8% fixed charge rate, €1.2m illustrative CAPEX and €15k annual O&M | Modeled simple cost | €88.920881/MWh | Real contract finance, NPV/IRR, actual plant sales |
| PyPSA/HiGHS, 48 actual June 2025 day-ahead price hours, modeled 1 MW load, 0.75MW/1.5MWh battery | Modeled feasible perfect-foresight dispatch | €521.068419 lower wholesale purchase cost across 48h | Actual customer savings, profitable batteries, market equilibrium |
| Model-evidence envelope | Non-metered research input, no operator signature | **0 kWh eligible**, L0 | Meter-backed quantity or authorized issuance |

### Actual Policy Lab decisions

| Existing policy | Decision | Reasons | Eligible physical quantity |
|---|---|---|---:|
| LAB-CASE-OPEN-004 | BLOCKED | POSITIVE_SURPLUS, ZERO_BLOCKERS | 0 kWh |
| ENERGY-CASE-PILOT-005 | BLOCKED | POSITIVE_SURPLUS, ZERO_BLOCKERS, SIGNED_EVIDENCE, MIN_PROVENANCE | 0 kWh |
| ENERGY-CASE-STRICT-006 | BLOCKED | All pilot blockers plus EXTERNAL_CORROBORATION | 0 kWh |

The model arithmetic is internally consistent, but no independent trusted operator source, signed meter record or third-party settlement validation exists. A true verified financial investment decision is still unavailable.

The fixed receipt time 2026-10-20T00:00:00Z supports deterministic replay only; it does not imply any settlement event or actual measurement occurred at that exact time. The Node evidence evaluator rechecks source hashes and model arithmetic but **does not run the Python solvers itself**. Independent engine reproduction requires separate Python execution.

## Reproduce on the Linux development system

Already source-pinned, with original input publisher records separately attributed:

- Germany SMARD 2025 CSV, SHA-256 0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6
- Executed PySAM/PyPSA model runner, SHA-256 dca73890afd2b5f752c729903411e1007299b5fa071023e3f150d2c00603272f
- Independently generated model-result JSON, SHA-256 06f80e25f02966e771137527df13c8a2ac5f5cda1a6b22570f8b53f39c021499

From the repository root with Node 22:

    npm run research:external-engines:evidence
    npm run research:external-engines:evidence-test

Output: docs/research/data/external_engines/evidence_assessment.json.

To independently re-execute the original model (optional Python 3.13):

    python3 -m venv /tmp/policylab-models
    /tmp/policylab-models/bin/python -m pip install -r experiments/external_engines/requirements.txt
    /tmp/policylab-models/bin/python experiments/external_engines/engine_probe.py --out /tmp/engine-replay.json
    cmp docs/research/data/external_engines/probe_results.json /tmp/engine-replay.json
    /tmp/policylab-models/bin/python -m unittest discover -s experiments/external_engines -p '*_test.py' -v

Frontend verification:

    npm --prefix frontend ci
    npm --prefix frontend run build
    npm --prefix frontend run test:run

Open **Verification Hub → Model evidence** in the branch preview. This is a frozen example showing observed/modeled limitations, the three blocked results and associated provenance/receipt identities. It is not a general live model upload, service or project-finance calculator. The visualization loads lazily.

## Test protections

- Alter original source/model-runner/model-JSON values or their observed-versus-model flags → pinned-source SHA error.
- Alter a modeled context after hashing → original case evaluator detects context hash mismatch.
- Change the evidence envelope's eligible quantity after hashing → actual evidence hash validation fails.
- Attempt energy-claim issuance from any blocked decision → existing claim creation throws.
- Rerun adapter → deterministic identity and JSON output.
- Switch modeled-case policy in the frontend → status remains BLOCKED and 0 kWh.
- Full frontend and original constraint-core tests and consolidated research replay checked on the isolated development branch.

## Readiness assessment

**Research proof works:** source/model lineage, modeled context, L0 provenance, genuine constraint evaluation, reproducible receipts and a readable UI. This converts three standalone external library tests into one inspectable Policy Lab workflow.

**Commercial production remains blocked:** the prototype lacks validated site weather and live metering, contractual finance, a secured model-execution service, compute/memory bounds, licensing review for third-party data, operator pilots, and independent user evaluations. It cannot infer regulatory compliance, actual customer savings, or bankable investment economics.

No email was sent, no main merge, no live deployment, and the separate E5 EEG €723.70m financial-account difference remains unallocated.
