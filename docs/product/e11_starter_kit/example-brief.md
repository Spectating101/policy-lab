# Policy Lab | Evidence Readiness decision brief

**RESEARCH SIMULATION ONLY — not independently verified**

> Research preview only. Not a signed meter audit, renewable-energy certificate,
> confirmed export, commercial entitlement, legal opinion, or permission to issue or sell energy.

## 1. Decision at a glance

- **Claim examined:** Which energy quantities can the declared research policies support, given only unsigned user-provided intervals?
- **Assessment:** 2 of 3 research policies BLOCK; 1 allow a hypothetical research simulation.
- **Original-source assurance:** L0; NOT independently authenticated.
- **Key distinction:** Recorded quantities are not independently authenticated proof of the instrument, ownership, grid rights, or issuance.

## 2. What the evidence actually shows

- **Declared source type:** BROWSER_LOCAL_UNSIGNED_CSV
- **Source description:** Browser-local interval CSV
- **Derived potential energy surplus from the uploaded rows**: 4.5 kWh. data derived not meter attested
- **Physical plausibility screen:** 3 intervals against 5 kW **user-declared**, not inspected nameplate.


## 3. What is NOT established

- Source truth, device signatures and operator control are not established.
- A lab demonstration admission does not grant legal claim rights, financial revenue or issuance authority.

## 4. Exact research policy decisions

| Research policy | Result | Hypothetical maximum | Blocking rules |
|---|---|---:|---|
| LAB-CASE-OPEN-004 | ADMIT_WITH_LIMIT | 4.5 claim units (simulation) | none under this rule |
| ENERGY-CASE-PILOT-005 | BLOCKED | not admitted | SIGNED_EVIDENCE, MIN_PROVENANCE |
| ENERGY-CASE-STRICT-006 | BLOCKED | not admitted | SIGNED_EVIDENCE, MIN_PROVENANCE, EXTERNAL_CORROBORATION |

A permissive OPEN policy is not proof that the underlying measured quantity is real, exported, eligible or payable.

## 5. Missing evidence / next action

- Operator-origin signed meter/inverter export
- Independently verified installation and instrument identifiers
- Corroborated export or settlement record and verifiable chain of custody

## 6. Provenance, reproducibility and handoff

- **Source SHA-256 (when available):** `f87991c765c81be07da7e65a41704a98db8863266e3320f02e66b3a7f1ab6c5b`
- **Evidence object hash:** `b555aedef9587c2b258d22c99c8869843134187abc4dc2cf5b5485373120c9cb`
- **Case ID:** `LOCAL-E7-b555aedef9587c2b`
- **LAB-CASE-OPEN-004 decision ID:** `c08c8c449ca1fcc86602c21f23a5d9bf19ba98f8c6d17f5d2dc773de1aba8f39`
- **ENERGY-CASE-PILOT-005 decision ID:** `8ab8738070cd0a7a254e6a5328e4717e52c6732ed672975d5f8dda859f5f2c76`
- **ENERGY-CASE-STRICT-006 decision ID:** `a902450f01ddd69eaea31ccf02a1224af48a06fc28768c8ec435825dbe6547b9`
- **Model/context boundary:** NO_PHYSICAL_MODEL_IN_THIS_CSV_RUN
- **Research boundary:** Browser-local unsigned file. A lab policy may admit in simulation but no energy issuance, redemption, legal entitlement or real project income is established.

The hashes document file/decision identity and allow calculation comparisons.
**Hashes and unsigned receipts do not authenticate the source custodian.**
This Markdown has NO original interval rows. It is NOT independently replayable alone;
retain the original authorized private file and technical assessment JSON for traceability.
