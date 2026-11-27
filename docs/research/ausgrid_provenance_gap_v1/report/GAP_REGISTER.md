# Ausgrid source-provenance gap audit

**Scope:** read-only reinspection of the current published Policy Lab checkpoint, policy files and existing operator intake. **Not** a fresh replay of the historical archive.

- Case: PUB-AUSGRID-001P (July 1–7, 2012; 336 half-hour intervals).
- Actual assurance: **L0**. Research quantity: **33.066 kWh derived positive surplus**, NOT directly metered grid export.
- Open research policy: **ADMIT_WITH_LIMIT** with a conditional ceiling of 33.066 research units. Not an issued financial instrument.
- Pilot: **BLOCKED** due to SIGNED_EVIDENCE, MIN_PROVENANCE; minimum provenance L2.
- Strict policy: minimum L4 and corroboration; not separately evaluated in this checkpoint.
- Settlement stress: PARTIAL under a hypothetical 40% capacity; R4 UNTESTED.

## Gap register

| ID | Priority | Finding | Required next evidence | HS role |
|---|---:|---|---|---|
| ARCHIVE-01 | 1 | Exact third-party mirror bytes are pinned, but equivalence to the original Ausgrid-hosted archive is not independently established. | Publisher-origin archive identity or documented custody chain to the published mirror. | NONE_DOCUMENT_FIRST |
| CUSTODY-02 | 1 | No source-holder correspondence, permissioned operator custody or named source-owner confirmation was obtained for the historical de-identified customer. | Permission scope, operator/source-holder confirmation, direct source transfer and documented custody. | NONE_OPERATOR_EVIDENCE_FIRST |
| METER-03 | 2 | De-identified customer data does not establish physical meter serial, installation, meter accuracy or historical calibration. | Authorized original meter/installation identification, relevant accuracy and calibration basis for the source window. | ADAPTER_ONLY_IF_A_CURRENT_PARTNER_PROVIDES_A_METER |
| BOUNDARY-04 | 1 | GG is gross generation; GC/CL are consumption. Export is derived as max(GG-(GC+CL),0) each half hour, not directly metered grid export. | Direct export-register data at the same physical boundary/window or an explicit restriction to a derived-surplus research quantity. | READ_ONLY_EXPORT_REGISTER_ADAPTER_IF_FUTURE_PARTNER_HAS_ONE |
| TIME-05 | 2 | Half-hour interval labels were converted using a fixed Sydney winter offset, without external meter timebase validation. | Original timestamp conventions, time synchronization or known offset, and coverage of missing/reset intervals. | POSSIBLE_CLOCK_WITNESS_FOR_NEW_SITE_ONLY |
| SIGNATURE-06 | 1 | Source is operator-unsigned and cryptographically unverified. Pilot blocks SIGNED_EVIDENCE and requires at least L2. | Signed original or trusted gateway record; independent verification of signer/key authority, source identity and time/window. | READ_ONLY_SIGNED_EXPORT_ADAPTER_IF_AVAILABLE |
| CORROB-07 | 2 | No independently verified utility/export or second acquisition chain for the same installed source and time window. | Independent utility/operator observation, matching physical quantity, clock/boundary and uncertainty. | INDEPENDENT_WITNESS_ONLY_FOR_NEW_MEASUREMENT_PERIOD |
| RIGHTS-08 | 1 | Publication of readings does not show energy attribute ownership, transfer rights or absence of duplicate claims. | Applicable contracts, entitlement allocation, existing certificate/registry claims and retirement evidence. | NONE_LEGAL_REGISTRY_EVIDENCE_FIRST |
| SETTLEMENT-09 | 2 | Forty-percent settlement capacity is an authored stress scenario, not observed cash, reserves, delivery or redemption. | Independent obligations and realized financial settlement evidence if monetary performance is claimed. | NONE_FINANCIAL_EVIDENCE_FIRST |
| HISTORICAL-10 | 1 | These records describe July 2012. A sensor installed now cannot measure those historic periods. | Contemporaneous 2012 operator/utility records, or retain this case as an L0 benchmark. | DO_NOT_BUILD_RETROSPECTIVE_SENSOR |

## Decision

**Do not install a new sensor to prove 2012 data.** That would measure a different period and would not authenticate the de-identified Ausgrid source. Obtain original contemporaneous records if possible; keep this case as an L0 benchmark until its specific evidence limitations change.

For a FIRST PHYSICAL PILOT, start with a consenting CURRENT site and existing meter/utility exports. HS should design a read-only adapter only after the real meter model and measured channels are known. Independent witness hardware should be considered after reviewing the original data and corroboration.

## Existing Policy Lab machinery to reuse

- Private source workspace: scripts/scaffold_external_case_001.mjs.
- Source manifest: protocol/schema/operator-source-manifest.v1.schema.json.
- Custody-first receipt: scripts/prepare_operator_source_intake.mjs.
- Assurance at intake: PROVENANCE-L0-BASE; no automatic promotion through manifest declarations.

## Evidence limitations

- This inspects the pinned public CI checkpoint and source code, not the complete historical archive or an original utility record.
- NOT_ESTABLISHED_BY_PUBLISHED_CASE means absent from published evidence, not proven nonexistent in the source-holder world.
- Source-file hashes prove these bytes were read; they do not prove meter authenticity or publisher equivalence.
- 33.066 kWh is a conditional research quantity derived from generation and demand channels, not direct export or legal entitlement.
- A new physical sensor cannot retrospectively validate a 2012 meter interval.
- No energy certificate, financial issuance, rights, redemption, physical operation or independent assurance upgrade is authorized.

File-level SHA-256 bindings and frozen mirror identity are retained in audit.json. Raw household intervals are never included here.
