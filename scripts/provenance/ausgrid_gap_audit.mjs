#!/usr/bin/env node
/** Public-source gap audit. Reuses current operator-intake; never promotes evidence. */
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PUBLIC_EVIDENCE_CHECKPOINT } from '../../frontend/src/data/publicEvidenceCheckpoint.js';
import { buildOperatorSourceReceipt, verifyOperatorSourceReceipt } from '../../packages/constraint-core/src/workbench.js';

export const AUDIT_SCHEMA = 'policylab.ausgrid_source_gap_audit.v1';
export const REPORT_STATE = 'HISTORICAL_PUBLIC_DATA_L0_NO_OPERATOR_OR_METER_TRUTH';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FILES = Object.freeze({
  surface: 'CURRENT_SURFACE.json',
  checkpoint: 'frontend/src/data/publicEvidenceCheckpoint.js',
  case_source: 'scripts/external_case_001p_ausgrid.mjs',
  pilot_policy: 'protocol/policies-v2/ENERGY-CASE-PILOT-005.json',
  strict_policy: 'protocol/policies-v2/ENERGY-CASE-STRICT-006.json',
  existing_contract: 'protocol/schema/operator-source-manifest.v1.schema.json',
  existing_intake: 'packages/constraint-core/src/operatorIntake.js',
  operator_guide: 'docs/external-cases/EXTERNAL_CASE_001_INTAKE.md',
});
const sha = data => createHash('sha256').update(data).digest('hex');
const requireIt = (ok, why) => { if(!ok) throw Error('AUSGRID_GAP_REJECTED: ' + why); };
const rule = (policy, name) => policy.admission_rules?.find(r => r.calculator_id === name);

function checkAnchors(cp, surface, src, pilot, strict, schema, guide) {
  requireIt(surface.identity?.primary_name === 'Policy Lab' &&
    surface.executable_truth?.public_case_script === FILES.case_source &&
    surface.outside_data_checkpoint?.case_id === cp.case_id,
  'canonical Policy Lab case or source location changed');
  requireIt(cp.schema === 'solarpunk.policy_lab.public_evidence_checkpoint.v1' &&
    cp.case_id === 'PUB-AUSGRID-001P' &&
    cp.evidence?.assurance === 'L0' && cp.source?.interval_count === 336 &&
    cp.evidence.total_eligible_surplus_kwh === 33.066,
  'not the published L0/336-interval/33.066kWh checkpoint');
  requireIt(cp.source?.archive_sha256?.match(/^[0-9a-f]{64}$/) &&
    cp.source?.archive_bytes > 1000000 &&
    cp.source?.mirror_commit?.match(/^[0-9a-f]{40}$/),
  'frozen public archive identification missing');
  requireIt(cp.source.selected_window?.[0] === '2012-07-01' &&
    cp.source.selected_window?.[1] === '2012-07-07',
  'case window changed: historical scope needs new review');
  requireIt(cp.decisions?.open?.result === 'ADMIT_WITH_LIMIT' &&
    cp.decisions.open.admitted_maximum === cp.evidence.total_eligible_surplus_kwh &&
    cp.decisions.pilot?.result === 'BLOCKED' &&
    ['SIGNED_EVIDENCE','MIN_PROVENANCE'].every(x => cp.decisions.pilot.blocking_rules.includes(x)) &&
    cp.verification?.decision_reproduction === 'PASS' &&
    cp.boundaries?.R4 === 'UNTESTED' &&
    cp.settlement?.result === 'PARTIAL',
  'published decision, settlement or R4 boundaries drifted');
  const requiredSourceStatements=[
    "const CASE_ID = 'PUB-AUSGRID-001P'",
    "EXPECTED_ARCHIVE_SHA256 = '" + cp.source.archive_sha256 + "'",
    'EXPECTED_ARCHIVE_BYTES = ' + cp.source.archive_bytes,
    'source_holder_confirmed: false',
    'source_owner_confirmed: false',
    'derived_surplus_not_metered_export',
    'derivedExport = Math.max(generation - siteLoad, 0)',
    'cryptographically_verified: false',
    'external_corroboration: false',
  ];
  for (const statement of requiredSourceStatements)
    requireIt(src.includes(statement), 'source semantic marker changed: '+statement);
  requireIt(pilot.id === cp.decisions.pilot.policy_id &&
    rule(pilot,'SIGNED_EVIDENCE') &&
    rule(pilot,'MIN_PROVENANCE')?.parameters?.minimum === 'L2' &&
    strict.id === 'ENERGY-CASE-STRICT-006' &&
    rule(strict,'SIGNED_EVIDENCE') &&
    rule(strict,'MIN_PROVENANCE')?.parameters?.minimum === 'L4' &&
    rule(strict,'EXTERNAL_CORROBORATION'),
  'pilot/strict rule threshold or policy identity changed');
  requireIt(schema.properties?.custodian && schema.properties?.measurement &&
    schema.properties?.device && schema.properties?.assertions && schema.properties?.artifacts &&
    guide.includes('PROVENANCE-L0-BASE') &&
    guide.includes('source holder'),
  'existing custody-first intake contract unavailable');
}

const row=(id,priority,why,needed,next,hs)=>({
  id, priority, status:'NOT_ESTABLISHED_BY_PUBLISHED_CASE',
  finding:why, missing_evidence:needed, first_action:next,
  hardware_splicer_role:hs,
});

export function assessAusgridCheckpoint({ checkpoint:cp,surface,caseSource,pilot,strict,schema,guide,fileHashes }) {
  checkAnchors(cp,surface,caseSource,pilot,strict,schema,guide);
  const gaps=[
    row('ARCHIVE-01',1,
      'Exact third-party mirror bytes are pinned, but equivalence to the original Ausgrid-hosted archive is not independently established.',
      'Publisher-origin archive identity or documented custody chain to the published mirror.',
      'Seek authorized original-archive identity; preserve the mirror SHA separately.',
      'NONE_DOCUMENT_FIRST'),
    row('CUSTODY-02',1,
      'No source-holder correspondence, permissioned operator custody or named source-owner confirmation was obtained for the historical de-identified customer.',
      'Permission scope, operator/source-holder confirmation, direct source transfer and documented custody.',
      'Use the existing operator manifest and receipt for a NEW consenting operator, not a fabricated historic customer.',
      'NONE_OPERATOR_EVIDENCE_FIRST'),
    row('METER-03',2,
      'De-identified customer data does not establish physical meter serial, installation, meter accuracy or historical calibration.',
      'Authorized original meter/installation identification, relevant accuracy and calibration basis for the source window.',
      'Request original operator/device records through permitted channels.',
      'ADAPTER_ONLY_IF_A_CURRENT_PARTNER_PROVIDES_A_METER'),
    row('BOUNDARY-04',1,
      'GG is gross generation; GC/CL are consumption. Export is derived as max(GG-(GC+CL),0) each half hour, not directly metered grid export.',
      'Direct export-register data at the same physical boundary/window or an explicit restriction to a derived-surplus research quantity.',
      'Keep gross generation, demand, derived surplus and directly metered export distinct.',
      'READ_ONLY_EXPORT_REGISTER_ADAPTER_IF_FUTURE_PARTNER_HAS_ONE'),
    row('TIME-05',2,
      'Half-hour interval labels were converted using a fixed Sydney winter offset, without external meter timebase validation.',
      'Original timestamp conventions, time synchronization or known offset, and coverage of missing/reset intervals.',
      'Check existing source/utility time records before adding a witness clock.',
      'POSSIBLE_CLOCK_WITNESS_FOR_NEW_SITE_ONLY'),
    row('SIGNATURE-06',1,
      'Source is operator-unsigned and cryptographically unverified. Pilot blocks SIGNED_EVIDENCE and requires at least L2.',
      'Signed original or trusted gateway record; independent verification of signer/key authority, source identity and time/window.',
      'Obtain verifiable signed source. Boolean claims, receipt hashes and filenames cannot authenticate it.',
      'READ_ONLY_SIGNED_EXPORT_ADAPTER_IF_AVAILABLE'),
    row('CORROB-07',2,
      'No independently verified utility/export or second acquisition chain for the same installed source and time window.',
      'Independent utility/operator observation, matching physical quantity, clock/boundary and uncertainty.',
      'Find the actual metering boundary and independent source before requesting a new device.',
      'INDEPENDENT_WITNESS_ONLY_FOR_NEW_MEASUREMENT_PERIOD'),
    row('RIGHTS-08',1,
      'Publication of readings does not show energy attribute ownership, transfer rights or absence of duplicate claims.',
      'Applicable contracts, entitlement allocation, existing certificate/registry claims and retirement evidence.',
      'Keep research admission separate from rights, token issuance and double-counting checks.',
      'NONE_LEGAL_REGISTRY_EVIDENCE_FIRST'),
    row('SETTLEMENT-09',2,
      'Forty-percent settlement capacity is an authored stress scenario, not observed cash, reserves, delivery or redemption.',
      'Independent obligations and realized financial settlement evidence if monetary performance is claimed.',
      'Retain R4 UNTESTED; do not infer financial instruments from the software stress.',
      'NONE_FINANCIAL_EVIDENCE_FIRST'),
    row('HISTORICAL-10',1,
      'These records describe July 2012. A sensor installed now cannot measure those historic periods.',
      'Contemporaneous 2012 operator/utility records, or retain this case as an L0 benchmark.',
      'Use a different consenting CURRENT site for new physical instrumentation.',
      'DO_NOT_BUILD_RETROSPECTIVE_SENSOR'),
  ];
  return {
    schema:AUDIT_SCHEMA, case_id:cp.case_id,
    state:REPORT_STATE,
    assessment_kind:'PUBLIC_CHECKPOINT_AND_SOURCE_CODE_INSPECTION_NOT_FULL_ARCHIVE_REPLAY',
    source_binding:{
      input_files_sha256:fileHashes,
      frozen_mirror_archive_sha256:cp.source.archive_sha256,
      frozen_mirror_archive_bytes:cp.source.archive_bytes,
      frozen_mirror_revision:cp.source.mirror_commit,
      original_publisher_archive_equivalence_verified:false,
      original_15mb_archive_recomputed_in_this_audit:false,
    },
    actual_case:{
      assurance:cp.evidence.assurance,
      window:cp.source.selected_window,
      interval_count:cp.source.interval_count,
      derived_surplus_kwh:cp.evidence.total_eligible_surplus_kwh,
      measured_channels:['GG gross generation','GC general consumption','CL controlled load, if present'],
      derived_export_formula:'sum(max(GG - (GC + CL), 0)) by half-hour',
      directly_metered_grid_export_verified:false,
      open_policy:{id:cp.decisions.open.policy_id,result:cp.decisions.open.result,
        conditional_research_ceiling:cp.decisions.open.admitted_maximum},
      pilot_policy:{id:cp.decisions.pilot.policy_id,result:cp.decisions.pilot.result,
        blocked_rules:cp.decisions.pilot.blocking_rules,
        requires_signed_evidence:true,minimum_assurance:rule(pilot,'MIN_PROVENANCE').parameters.minimum},
      strict_policy:{id:strict.id,actual_evaluation_here:'NOT_EVALUATED',
        requires_signed_evidence:true,minimum_assurance:rule(strict,'MIN_PROVENANCE').parameters.minimum,
        requires_external_corroboration:true},
      settlement:{classification:'HYPOTHETICAL_STRESS_ONLY',fraction:cp.settlement.declared_capacity_fraction,
        result:cp.settlement.result,covered:cp.settlement.covered_quantity,
        shortfall:cp.settlement.shortfall_quantity},
      R4:cp.boundaries.R4,checkpoint_decision_reproduction:cp.verification.decision_reproduction,
    },
    existing_operator_contract:{
      manifest_schema:FILES.existing_contract,
      receipt_implementation:FILES.existing_intake,
      private_scaffold:'scripts/scaffold_external_case_001.mjs',
      private_intake:'scripts/prepare_operator_source_intake.mjs',
      new_source_contract_needed:false,
      permissioned_operator_package_already_in_public_case:false,
      automatic_assurance_promotion_allowed:false,
    },
    gap_register:gaps,
    hardware_splicer_recommendation:{
      for_this_historical_case:'DO_NOT_BUILD',
      first_for_next_case:'OBTAIN_PERMISSIONED_CURRENT_SITE_AND_EXISTING_METER_EXPORT',
      contingent_deliverable:'READ_ONLY_SOURCE_SPECIFIC_EXPORT_ADAPTER_ONLY_IF_NEEDED',
      independent_witness:'ONLY_IF_EXISTING_METER_AND_CORROBORATION_INADEQUATE',
      quantities_that_must_not_be_conflated:[
        'DC_BENCH_LOAD_ENERGY','PV_GROSS_GENERATION',
        'DERIVED_SITE_SURPLUS','UTILITY_METERED_GRID_EXPORT'],
      electrical_operation_authorized:false,fabrication_authorized:false,
    },
    research_claim_issuance_authorized:false,
    assurance_promoted:false,
    legal_monetary_performance_established:false,
    limitations:[
      'This inspects the pinned public CI checkpoint and source code, not the complete historical archive or an original utility record.',
      'NOT_ESTABLISHED_BY_PUBLISHED_CASE means absent from published evidence, not proven nonexistent in the source-holder world.',
      'Source-file hashes prove these bytes were read; they do not prove meter authenticity or publisher equivalence.',
      '33.066 kWh is a conditional research quantity derived from generation and demand channels, not direct export or legal entitlement.',
      'A new physical sensor cannot retrospectively validate a 2012 meter interval.',
      'No energy certificate, financial issuance, rights, redemption, physical operation or independent assurance upgrade is authorized.',
    ],
  };
}


export function hsEvidenceRequest(audit) {
  requireIt(audit?.state === REPORT_STATE, 'HS request needs the unpromoted public checkpoint audit');
  return {
    schema:'policylab.hs_energy_evidence_request.v1',
    source_case_id:audit.case_id,
    evidence_scope:'HISTORICAL_2012_PUBLIC_AUSGRID',
    disposition:'NO_HARDWARE_FOR_HISTORICAL_RECORD',
    requested_but_not_authorized:'READ_ONLY_SOURCE_ADAPTER_FOR_FUTURE_CONSENTING_SITE',
    current_operator_source_known:false,
    original_equipment_model_known:false,
    physical_meter_access_granted:false,
    first_external_inputs_required:[
      'Identified source holder and consented data-acquisition scope',
      'Raw original current-site meter/inverter/utility export and acquisition history',
      'Meter make/model, native interface and export channel/register semantics',
      'Whether direct grid export is separately metered at an identified boundary',
      'Any existing utility corroboration, meter accuracy and timebase records',
    ],
    allowed_next_engineering_actions:[
      'Document existing hardware and read-only interface capabilities after access',
      'Assess whether a source adapter can preserve native bytes and source metadata',
      'Propose a guarded independent observation only for a new future measurement window',
    ],
    prohibited_conclusions:[
      'A new sensor cannot retrospectively validate July 2012 half-hour readings',
      'DC load energy cannot be relabeled as gross PV production or directly metered export',
      'An unverified device/signature/owner field does not raise Policy Lab assurance',
    ],
    fabrication_authorized:false,
    electrical_operation_authorized:false,
    material_purchase_authorized:false,
  };
}

export function renderGapRegister(audit) {
  const c=audit.actual_case;
  return [
    '# Ausgrid source-provenance gap audit',
    '',
    '**Scope:** read-only reinspection of the current published Policy Lab checkpoint, policy files and existing operator intake. **Not** a fresh replay of the historical archive.',
    '',
    '- Case: '+audit.case_id+' (July 1–7, 2012; '+c.interval_count+' half-hour intervals).',
    '- Actual assurance: **'+c.assurance+'**. Research quantity: **'+c.derived_surplus_kwh+' kWh derived positive surplus**, NOT directly metered grid export.',
    '- Open research policy: **'+c.open_policy.result+'** with a conditional ceiling of '+c.open_policy.conditional_research_ceiling+' research units. Not an issued financial instrument.',
    '- Pilot: **'+c.pilot_policy.result+'** due to '+c.pilot_policy.blocked_rules.join(', ')+'; minimum provenance '+c.pilot_policy.minimum_assurance+'.',
    '- Strict policy: minimum '+c.strict_policy.minimum_assurance+' and corroboration; not separately evaluated in this checkpoint.',
    '- Settlement stress: '+c.settlement.result+' under a hypothetical '+(c.settlement.fraction*100)+'% capacity; R4 '+c.R4+'.',
    '',
    '## Gap register',
    '',
    '| ID | Priority | Finding | Required next evidence | HS role |',
    '|---|---:|---|---|---|',
    ...audit.gap_register.map(x =>
      '| '+x.id+' | '+x.priority+' | '+x.finding+' | '+x.missing_evidence+' | '+x.hardware_splicer_role+' |'),
    '',
    '## Decision',
    '',
    '**Do not install a new sensor to prove 2012 data.** That would measure a different period and would not authenticate the de-identified Ausgrid source. Obtain original contemporaneous records if possible; keep this case as an L0 benchmark until its specific evidence limitations change.',
    '',
    'For a FIRST PHYSICAL PILOT, start with a consenting CURRENT site and existing meter/utility exports. HS should design a read-only adapter only after the real meter model and measured channels are known. Independent witness hardware should be considered after reviewing the original data and corroboration.',
    '',
    '## Existing Policy Lab machinery to reuse',
    '',
    '- Private source workspace: scripts/scaffold_external_case_001.mjs.',
    '- Source manifest: protocol/schema/operator-source-manifest.v1.schema.json.',
    '- Custody-first receipt: scripts/prepare_operator_source_intake.mjs.',
    '- Assurance at intake: PROVENANCE-L0-BASE; no automatic promotion through manifest declarations.',
    '',
    '## Evidence limitations',
    '',
    ...audit.limitations.map(x=>'- '+x),
    '',
    'File-level SHA-256 bindings and frozen mirror identity are retained in audit.json. Raw household intervals are never included here.',
    '',
  ].join('\n');
}

export function renderOperatorRequest(audit) {
  return [
    '# Operator-source evidence request for one current energy site',
    '',
    '**Research scope:** test whether documented electricity measurements justify a bounded claim under a stated Policy Lab policy. This is not a request to issue or redeem tokens or energy certificates.',
    '',
    'Please provide only sources you are entitled to disclose. Default mode is private_validation; a public raw dataset is not required.',
    '',
    '## Requested evidence',
    '',
    '1. Confirm who owns/operates or is authorized to export the source, their role, how their identity can be independently reviewed, and the publication permission scope.',
    '2. Preserve one original, unmodified meter/inverter/utility/gateway export and note who produced it, when and how it was transferred.',
    '3. Explain which channels are **gross generation**, **site load**, **directly metered grid export**, or a **derived calculation**. Give exact units and sign conventions.',
    '4. Identify the actual physical measuring point, meter model, installation scope, measurement window, time zone, clock alignment and known interval gaps.',
    '5. Provide any device registry, accuracy/calibration, gateway signatures, original API receipts or utility corroboration. A missing artifact is acceptable but must remain an explicit limitation.',
    '6. For energy-attribute or financial claims only, disclose relevant ownership, contractual allocations and any certificate issuance/retirement or competing claims. These are separate from meter data.',
    '7. Permit an independent factual and technical review of a privacy-safe result, if possible.',
    '',
    '## What the research team will do first',
    '',
    '- Use Policy Lab existing custody manifest and private receipt (initially L0).',
    '- Recompute quantities from original documented fields, preserving raw-file and policy identities.',
    '- Compare the open, pilot and strict conditions with reasons for blocked outcomes; do not manufacture a passing assurance classification.',
    '- Identify whether a **read-only** HS adapter, an independent reference, or no new device is necessary.',
    '',
    '## Scope and non-claims',
    '',
    'The historic Ausgrid case has '+audit.gap_register.length+' evidence restrictions identified from its published checkpoint. A 2026 sensor cannot recreate the July 2012 measurements. No external source holder, meter, legal rights or current customer is claimed to be available.',
    '',
  ].join('\n');
}

export async function probeOperatorContractAttestationAttack() {
  // Synthetic controlled fixture intentionally asserts all favorable fields.
  // The EXISTING Policy Lab receipt must refuse to promote its provenance.
  const raw = 'window_start,window_end,generation_kwh,site_load_kwh,export_kwh\n' +
    '2026-01-01T00:00:00Z,2026-01-01T01:00:00Z,2,1,1\n';
  const manifest = {
    schema:'solarpunk.operator_source_manifest.v1',
    source_id:'SYNTHETIC-SPOOFED-OPERATOR', source_kind:'meter_export',
    synthetic_fixture:true,
    custodian:{relationship:'owner',identifier:'FAKE-FIXTURE-CUSTODIAN',contact_disclosure:'private'},
    acquisition:{method:'owner_export',acquired_at:'2026-01-02T00:00:00Z',
      custody_statement:'This is a fabricated software fixture with no real source-holder transfer.',
      permission_scope:'private_validation'},
    measurement:{window_start:'2026-01-01T00:00:00Z',
      window_end:'2026-01-01T01:00:00Z',timezone:'UTC',
      sign_convention:{generation:'positive kWh',site_load:'positive kWh',
        export:'positive kWh',curtailed:null}},
    device:{manufacturer:'FICTIONAL',model:'SYNTHETIC',
      serial_hash:'sha256:fake',capacity_kw:5,accuracy_basis:'NOT CALIBRATED'},
    assertions:{source_owner_confirmed:true,live_api:true,revenue_grade:true,
      utility_corroborated:true,device_signature_present:true},
    artifacts:{source_signature_file:'fake-signature.json',device_registry_file:'fake-registry.json',
      utility_corroboration_file:'fake-utility.pdf',api_snapshot_receipt_file:'fake-api.json'},
    boundaries:['Software attack fixture: names and instruments are fictional; physical truth is not established.'],
  };
  const receipt=await buildOperatorSourceReceipt({sourceText:raw,
    filename:'fake-operator-meter.csv',manifest,generatedAt:'2026-01-02T01:00:00Z'});
  const verified=await verifyOperatorSourceReceipt({receipt,sourceText:raw,manifest});
  requireIt(verified.ok &&
    receipt.v2_admission.default_assurance_scenario==='PROVENANCE-L0-BASE' &&
    receipt.v2_admission.automatic_promotion_allowed===false &&
    receipt.verification.source_truth_certification==='NOT_CLAIMED' &&
    receipt.verification.source_signature_verified===false &&
    receipt.verification.device_registry_verified===false &&
    receipt.verification.utility_corroboration_verified===false &&
    receipt.source_file.raw_included===false &&
    receipt.publication.public_raw_allowed===false,
  'existing operator intake improperly trusted invented attestation claims');
  return {
    schema:'policylab.operator_source_attestation_attack_probe.v1',
    source_kind:'CONTROLLED_SOFTWARE_FIXTURE',
    all_assertion_flags_declared_true:true,
    referenced_artifact_filenames_fabricated:true,
    receipt_id:receipt.receipt_id,fixture_source_sha256:receipt.source_file.sha256,
    file_and_manifest_integrity_verified:true,
    real_source_truth_verified:false,real_meter_verified:false,
    resulting_assurance:'PROVENANCE-L0-BASE',
    automatic_promotion_allowed:false,
    original_rows_in_receipt:false,
    interpretation:'The existing custody intake correctly protects L0 even if a self-authored manifest claims every high-assurance feature.',
  };
}

export async function readInputs(root=ROOT) {
  const files={}, hashes={};
  for(const [key,relative] of Object.entries(FILES)){
    const buf=await readFile(path.join(root,relative));
    hashes[relative]=sha(buf);
    files[key]=['surface','pilot_policy','strict_policy','existing_contract'].includes(key)
      ? JSON.parse(buf) : buf.toString('utf8');
  }
  hashes["scripts/provenance/ausgrid_gap_audit.mjs"] = sha(await readFile(fileURLToPath(import.meta.url)));
  return {...files,hashes};
}

export async function performAudit(root=ROOT) {
  const input=await readInputs(root);
  const audit=assessAusgridCheckpoint({
    checkpoint:PUBLIC_EVIDENCE_CHECKPOINT,
    surface:input.surface,caseSource:input.case_source,
    pilot:input.pilot_policy,strict:input.strict_policy,
    schema:input.existing_contract,guide:input.operator_guide,
    fileHashes:input.hashes,
  });
  const probe=await probeOperatorContractAttestationAttack();
  return {audit,probe};
}

export async function main(argv=process.argv.slice(2)) {
  const {values}=parseArgs({args:argv,options:{out:{type:'string'},help:{type:'boolean'}}});
  if(values.help){
    console.log('node scripts/provenance/ausgrid_gap_audit.mjs --out NEW_DIRECTORY');
    return;
  }
  requireIt(typeof values.out==='string' && values.out.length>0,'--out NEW_DIRECTORY is required');
  const {audit,probe}=await performAudit();
  const dest=path.resolve(values.out);
  await mkdir(path.dirname(dest),{recursive:true});
  await mkdir(dest,{mode:0o700});
  for(const [name,contents] of [
    ['audit.json',JSON.stringify(audit,null,2)+'\n'],
    ['GAP_REGISTER.md',renderGapRegister(audit)],
    ['OPERATOR_REQUEST.md',renderOperatorRequest(audit)],
    ['contract-spoofing-test.json',JSON.stringify(probe,null,2)+'\n'],
    ['hs-evidence-request.json',JSON.stringify(hsEvidenceRequest(audit),null,2)+'\n'],
  ])await writeFile(path.join(dest,name),contents,{flag:'wx',mode:0o600});
  console.log(JSON.stringify({
    case_id:audit.case_id, actual_assurance:audit.actual_case.assurance,
    historical_derived_surplus_kwh:audit.actual_case.derived_surplus_kwh,
    gap_count:audit.gap_register.length,
    immediate_HS_build:audit.hardware_splicer_recommendation.for_this_historical_case,
    spoof_test_promoted:false,
    output:dest,
  },null,2));
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
