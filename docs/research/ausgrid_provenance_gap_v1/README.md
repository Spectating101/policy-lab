# Ausgrid evidence gap audit and existing operator-source contract reuse

**As of 20 November 2026:** executable read-only investigation of the **existing public checkpoint**, not a new data collection, hardware instrument, real operator study, or certification. The canonical Policy Lab release path and frozen policy rules are unchanged.

## Decision supported by the pilot

The published `PUB-AUSGRID-001P` reports **336 half-hour intervals in July 2012**, actual assurance **L0**, and **33.066 kWh** of *derived* positive surplus. The open research policy conditionally admits up to 33.066 research units; the pilot blocks `SIGNED_EVIDENCE` and `MIN_PROVENANCE` (requires L2); R4 remains `UNTESTED`.

The source code reconstructs half-hourly export as `max(GG - (GC + CL), 0)`, using recorded gross generation and consumption channels. This is **not directly metered export**, does not demonstrate attribute ownership, and does not support issuance. Its historical third-party mirror is hash-frozen but not independently demonstrated identical to the original publisher-hosted archive.

**Result: NO NEW HARDWARE FOR THE HISTORICAL CASE.** Installing a 2026 energy witness would not reproduce the 2012 interval measurements. Source-holder records, original exporter data, a verified meter identity, and permission are documentary needs first. Use Ausgrid as a benchmark for the provenance gap, not a physical hardware pilot.

## Executable artifacts

- [GAP_REGISTER.md](report/GAP_REGISTER.md) — ten source/evidence gaps: observed limits, required records and which (if any) HS capability might help
- [audit.json](report/audit.json) — source-file SHA-256s, pinned mirror identity, exact policy requirements, public checkpoint, missingness classifications and full limitations
- [OPERATOR_REQUEST.md](report/OPERATOR_REQUEST.md) — permissioned current-site evidence request, with explicit first-stage documentation, privacy and measurement boundaries
- [hs-evidence-request.json](report/hs-evidence-request.json) — machine-readable HS decision: no retrospective hardware, no fabrication/purchase/energization authority; read-only device adapter only for a future accessible site
- [contract-spoofing-test.json](report/contract-spoofing-test.json) — actual operator-intake verifier exercised with an entirely **synthetic adversarial** manifest claiming every possible assurance attribute. It remains `PROVENANCE-L0-BASE`.

These are case-specific artifacts; the checkpoint itself is not recomputed from the full 15 MB archive in this run. No raw customer rows, real operator name, or private energy datasets are included.

## Reproduce the audit

From the Policy Lab repository root (Node 22+):

```bash
node scripts/provenance/ausgrid_gap_audit.mjs --out /absolute/NEW_OUTPUT_DIRECTORY
node --test test-node/ausgrid_provenance_gap.test.mjs
node --test packages/constraint-core/test/operator-source-intake.test.mjs packages/constraint-core/test/operator-source-schema.test.mjs
npm run policy-lab:surface
npm run policy-lab:preflight
```

The audit binds and checks the actual `CURRENT_SURFACE.json`, compiled public-checkpoint module, external Ausgrid case source, pilot/strict policy JSON, existing operator-source manifest schema and operator intake code. It refuses to run if key published facts or source semantics drift. The source snapshots are hashed and rechecked on fresh runs. It does **not** fetch or authenticate external records.

## Existing source contract — no duplication

The codebase already implements:

- `protocol/schema/operator-source-manifest.v1.schema.json` — custodian, permission, acquisition, measurement, device claims and referenced artifacts
- `packages/constraint-core/src/operatorIntake.js` — canonical custody receipt and source/manifest integrity verification
- `scripts/scaffold_external_case_001.mjs` — **private**, permissioned source workspace
- `scripts/prepare_operator_source_intake.mjs` — raw-file-bound L0 receipt, not physical authentication
- `docs/external-cases/EXTERNAL_CASE_001_INTAKE.md` — workflow, semantic mapping and assurance limits

The adversarial test uses that *real code*. Its fake device, data, signatures and utility corroboration exist only as explicitly synthetic declarations. A passed hash check does not authenticate those alleged items. We **did not** implement another competing provenance schema or upgrade Policy Lab's public case.

## Actionable next experimental steps

1. **Source holder first:** identify an interested current-site PV operator or research lab with an existing meter/inverter export and permission to process it. No partner or access is assumed here.
2. **Use existing private intake:** on the authorized operator's machine, run `node scripts/scaffold_external_case_001.mjs --out=/PRIVATE/CASE`. Populate source manifest, column mapping, factual confirmation and original raw source. Run the existing `prepare_operator_source_intake.mjs` and keep initial assurance L0.
3. **Check measurement semantics:** decide whether each quantity is gross generation, consumption, directly measured utility export or derived surplus. Check times, meter identity, original artifact retention, actual windows and external calibration/utility evidence. Do not use an unknown or fake meter ID to force the answer.
4. **Only then give HS a defined physical request:** if existing meter export is inadequate, specify its make, protocol, source identity, safety/ground isolation, timebase and required corroboration. Prefer a **read-only data adapter**, and treat witness hardware as a separate supervised study on new intervals.
5. **Evaluate Policy Lab again:** compare open/pilot/strict conditions for the permitted source; log whether assurance actually changed for verifiable reasons. No source receipt alone grants L2/L4, certificates, settlement authority or token issuance.

## Separation of responsibilities

| Responsibility | Owner within project architecture | Current status |
|---|---|---|
| Source semantics, provenance, assurance, policy, claim amount | Policy Lab | Existing machinery plus this gap register |
| SolarPunk energy-linked economic hypothesis and legal/financial rights questions | Research domain; no automatic production issuance | Historical research / explicit R4 limitation |
| Hardware/instrument interfaces, source-specific acquisition and validation fixtures | Hardware Splicer | Conditional design request, no physical action in this audit |
| Meter access, consent, operator record and original export | External consenting source-holder | **Not yet secured** |

**Go/no-go:** If a current operator can supply sufficiently reliable native data and records, HS may not need to build hardware at all. If the operator cannot share source records or provide informed access, no new PCB will make its data independently valid. A physically demonstrated HS adapter is a **separate milestone**, never inferred from a source gap report.
