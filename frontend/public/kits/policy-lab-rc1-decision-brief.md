> **REAL PUBLISHED-SOURCE EXEMPLAR — NON-CERTIFYING RESEARCH ONLY.**
> Source: Linca et al., PV-Generation-Dataset,
> https://github.com/upb-nlp/PV-Generation-Dataset
> Publisher declares CC BY 4.0; original revision a26efb4cb001618037602e1df571b5df0cf264e6.
> Assessment uses source-pinned 2025-08-18/19 hourly inverter records.
> Nameplate 50 kW and fixed UTC +03:00 are declared assumptions.
> This is not a signed revenue-grade grid meter or custody record.

# Policy Lab | Evidence Readiness decision brief

**NOT READY — all research policies block this claim**

> Research preview only. Not a signed meter audit, renewable-energy certificate,
> confirmed export, commercial entitlement, legal opinion, or permission to issue or sell energy.

## 1. Decision at a glance

- **Claim examined:** Can hourly inverter production support a grid-export or surplus claim without utility export/load evidence?
- **Assessment:** 3 of 3 research policies BLOCK; 0 allow a hypothetical research simulation.
- **Original-source assurance:** L0; NOT independently authenticated.
- **Key distinction:** Measured inverter AC production is NOT independently metered grid export, site net surplus, or registered certificates.

## 2. What the evidence actually shows

- **Declared source type:** BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT
- **Source description:** Hourly AC inverter power and same-source energy counters; no separately observed site load or grid-export meter.
- **Approximate gross inverter AC production from hourly average kW**: 366.2526 kWh. inverter generation estimate not grid export
- **Mean absolute hourly power versus lifetime-counter delta disagreement**: 0.71065 kWh. same source crosscheck not independent
- **Physical plausibility screen:** 48 intervals against 50 kW **user-declared**, not inspected nameplate.

### Claim-by-claim: observable quantities versus unproven rights

| Claim | Classification | Quantity |
|---|---|---:|
| Approximate gross inverter AC production | Source-labeled observation / estimate; **not authenticated** | 366.2526 kWh |
| Independently metered grid export | **NOT ESTABLISHED** | unknown |
| Independently measured site load | **NOT ESTABLISHED** | unknown |
| Certificate issuance, payment or legal entitlement | **BLOCKED** by three research policies | not admitted |

**Reviewer instruction:** a positive source-reported quantity does not lift
the L0 source boundary or establish rights. A plausible swapped channel or unit
can remain undetected without a trusted custodian binding.
**Handoff status:** summary only; complete authorized source and calculation inputs
are necessary for independent replay.


## 3. What is NOT established

- Net surplus and utility grid export are UNKNOWN; generation must not be reinterpreted as exports.
- Inverter source identity, owner, signatures, time zone during DST changes and physical metering remain unverified.

## 4. Exact research policy decisions

| Research policy | Result | Hypothetical maximum | Blocking rules |
|---|---|---:|---|
| LAB-CASE-OPEN-004 | BLOCKED | not admitted | POSITIVE_SURPLUS |
| ENERGY-CASE-PILOT-005 | BLOCKED | not admitted | POSITIVE_SURPLUS, SIGNED_EVIDENCE, MIN_PROVENANCE |
| ENERGY-CASE-STRICT-006 | BLOCKED | not admitted | POSITIVE_SURPLUS, SIGNED_EVIDENCE, MIN_PROVENANCE, EXTERNAL_CORROBORATION |

A permissive OPEN policy is not proof that the underlying measured quantity is real, exported, eligible or payable.

## 5. Missing evidence / next action

- Utility grid-export meter with explicit direction and time intervals
- Measured/attested site consumption or powerflow balance
- Independent identity, plant nameplate, and meter/inverter custody validation

## 6. Provenance, reproducibility and handoff

- **Source SHA-256 (when available):** `c75822f7a7aa40bc690eeb7a75ecceeb5a1a2cafcb0257e3555067d768e8a319`
- **Evidence object hash:** `bbc63bd5661734e28ad0d90fa07325fdf564a9a639d0d130202d22e0d201c1bb`
- **Case ID:** `INVERTER-E12-bbc63bd5661734e2`
- **LAB-CASE-OPEN-004 decision ID:** `d8327a55a295b08e62292aa5c0adf3be218aa20206a4ae9553724f06178b1873`
- **ENERGY-CASE-PILOT-005 decision ID:** `a69f15c1a59d7396139ba0a8b8f17104539fe5c2f246da28d1940690751f59a0`
- **ENERGY-CASE-STRICT-006 decision ID:** `887cab82328a47e6fb859a4f5e7c7131febe872c49762cee5bce9b549597acf6`
- **Model/context boundary:** PRODUCTION_ONLY_NO_SURPLUS_BASIS
- **Research boundary:** Unsigned generation-only inverter readings. No actual export, customer loads, legal rights, energy issuance, revenue or settlement proved.

The hashes document file/decision identity and allow calculation comparisons.
**Hashes and unsigned receipts do not authenticate the source custodian.**
This Markdown has NO original interval rows. It is NOT independently replayable alone;
retain the original authorized private file and technical assessment JSON for traceability.

**Source-format limit:** the E19 full local dossier supports generic interval-kWh input,
not native inverter-power-only CSV. Do not fabricate load/export records to force compatibility.
**Arithmetic baseline:** summing hourly inverter average power × one hour yields the
same gross production estimate; this result does not claim superior generation arithmetic.
