import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PUBLIC_EVIDENCE_CHECKPOINT } from '../frontend/src/data/publicEvidenceCheckpoint.js';
import {
  AUDIT_SCHEMA, REPORT_STATE, readInputs, assessAusgridCheckpoint, hsEvidenceRequest,
  performAudit, probeOperatorContractAttestationAttack, renderGapRegister,
  renderOperatorRequest, main,
} from '../scripts/provenance/ausgrid_gap_audit.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const copy=value=>JSON.parse(JSON.stringify(value));
const sha=buf=>createHash('sha256').update(buf).digest('hex');
const assess=(s,cp=PUBLIC_EVIDENCE_CHECKPOINT)=>assessAusgridCheckpoint({
  checkpoint:cp,surface:s.surface,caseSource:s.case_source,pilot:s.pilot_policy,
  strict:s.strict_policy,schema:s.existing_contract,guide:s.operator_guide,
  fileHashes:s.hashes,
});

test('real pinned case retains exact published facts and policy outcomes',async()=>{
  const {audit}=await performAudit();
  assert.equal(audit.schema,AUDIT_SCHEMA);
  assert.equal(audit.state,REPORT_STATE);
  assert.equal(audit.case_id,'PUB-AUSGRID-001P');
  assert.equal(audit.actual_case.assurance,'L0');
  assert.equal(audit.actual_case.interval_count,336);
  assert.equal(audit.actual_case.derived_surplus_kwh,33.066);
  assert.equal(audit.actual_case.directly_metered_grid_export_verified,false);
  assert.equal(audit.actual_case.open_policy.result,'ADMIT_WITH_LIMIT');
  assert.equal(audit.actual_case.pilot_policy.result,'BLOCKED');
  assert.deepEqual(audit.actual_case.pilot_policy.blocked_rules,['SIGNED_EVIDENCE','MIN_PROVENANCE']);
  assert.equal(audit.actual_case.strict_policy.minimum_assurance,'L4');
  assert.equal(audit.actual_case.strict_policy.actual_evaluation_here,'NOT_EVALUATED');
  assert.equal(audit.actual_case.R4,'UNTESTED');
  assert.equal(audit.source_binding.original_15mb_archive_recomputed_in_this_audit,false);
  assert.equal(audit.source_binding.original_publisher_archive_equivalence_verified,false);
  assert.equal(audit.assurance_promoted,false);
  assert.equal(audit.research_claim_issuance_authorized,false);
});

test('gap register separates historical evidence work from future HS hardware',async()=>{
  const {audit}=await performAudit();
  assert.equal(audit.gap_register.length,10);
  assert.equal(new Set(audit.gap_register.map(x=>x.id)).size,10);
  assert.ok(audit.gap_register.every(x=>x.status==='NOT_ESTABLISHED_BY_PUBLISHED_CASE'));
  const historic=audit.gap_register.find(x=>x.id==='HISTORICAL-10');
  assert.equal(historic.hardware_splicer_role,'DO_NOT_BUILD_RETROSPECTIVE_SENSOR');
  const exportGap=audit.gap_register.find(x=>x.id==='BOUNDARY-04');
  assert.match(exportGap.finding,/not directly metered grid export/i);
  assert.equal(audit.hardware_splicer_recommendation.for_this_historical_case,'DO_NOT_BUILD');
  assert.equal(audit.hardware_splicer_recommendation.electrical_operation_authorized,false);
  assert.equal(audit.existing_operator_contract.new_source_contract_needed,false);
  const request = hsEvidenceRequest(audit);
  assert.equal(request.disposition,'NO_HARDWARE_FOR_HISTORICAL_RECORD');
  assert.equal(request.material_purchase_authorized,false);
  assert.equal(request.electrical_operation_authorized,false);
  assert.equal(request.current_operator_source_known,false);
});

test('source and rules are bound to exact auditable source semantics',async()=>{
  const x=await readInputs();
  assert.equal(assess(x).source_binding.input_files_sha256['CURRENT_SURFACE.json'],
    sha(await readFile(path.join(ROOT,'CURRENT_SURFACE.json'))));
  assert.equal(assess(x).source_binding.input_files_sha256['scripts/external_case_001p_ausgrid.mjs'],
    sha(await readFile(path.join(ROOT,'scripts/external_case_001p_ausgrid.mjs'))));
  const sourceTamper={...x,case_source:x.case_source.replace('source_holder_confirmed: false','source_holder_confirmed: true')};
  assert.throws(()=>assess(sourceTamper),/source semantic marker changed/);
  const formulaTamper={...x,case_source:x.case_source.replace(
    'derivedExport = Math.max(generation - siteLoad, 0)',
    'derivedExport = generation')};
  assert.throws(()=>assess(formulaTamper),/source semantic marker changed/);
  const pilotTamper={...x,pilot_policy:copy(x.pilot_policy)};
  pilotTamper.pilot_policy.admission_rules.find(y=>y.calculator_id==='MIN_PROVENANCE').parameters.minimum='L1';
  assert.throws(()=>assess(pilotTamper),/policy/);
});

test('tampered checkpoint cannot upgrade L0 or claim metered export',async()=>{
  const x=await readInputs();
  const promoted=copy(PUBLIC_EVIDENCE_CHECKPOINT);
  promoted.evidence.assurance='L2';
  assert.throws(()=>assess(x,promoted),/not the published/);
  const changed=copy(PUBLIC_EVIDENCE_CHECKPOINT);
  changed.evidence.total_eligible_surplus_kwh=33.067;
  assert.throws(()=>assess(x,changed),/not the published/);
  const newer=copy(PUBLIC_EVIDENCE_CHECKPOINT);
  newer.source.selected_window[0]='2026-07-01';
  assert.throws(()=>assess(x,newer),/historical scope/);
});

test('real existing operator intake rejects a fake high-assurance shortcut',async()=>{
  const probe=await probeOperatorContractAttestationAttack();
  assert.equal(probe.source_kind,'CONTROLLED_SOFTWARE_FIXTURE');
  assert.equal(probe.all_assertion_flags_declared_true,true);
  assert.equal(probe.file_and_manifest_integrity_verified,true);
  assert.equal(probe.resulting_assurance,'PROVENANCE-L0-BASE');
  assert.equal(probe.automatic_promotion_allowed,false);
  assert.equal(probe.real_source_truth_verified,false);
  assert.equal(probe.real_meter_verified,false);
  assert.equal(probe.original_rows_in_receipt,false);
});

test('reports explain conditional quantity and request operator records before instruments',async()=>{
  const {audit}=await performAudit();
  const r=renderGapRegister(audit);
  const q=renderOperatorRequest(audit);
  assert.match(r,/33.066 kWh derived positive surplus/);
  assert.match(r,/Do not install a new sensor to prove 2012 data/);
  assert.match(r,/not directly metered/i);
  assert.match(q,/private_validation/);
  assert.match(q,/read-only/i);
  assert.doesNotMatch(r,/2012-07-01T00:00:00Z,.*generation_kwh/);
  assert.doesNotMatch(q,/FAKE-FIXTURE-CUSTODIAN/);
});

test('CLI produces byte-identical source-bound reports, refuses overwrite',async()=>{
  const work=await mkdtemp(path.join(tmpdir(),'pl-ausgrid-gap-test-'));
  try{
    const a=path.join(work,'a'),b=path.join(work,'b');
    await main(['--out',a]);
    await main(['--out',b]);
    for(const file of ['audit.json','GAP_REGISTER.md','OPERATOR_REQUEST.md',
      'contract-spoofing-test.json','hs-evidence-request.json']){
      assert.deepEqual(await readFile(path.join(a,file)),await readFile(path.join(b,file)),file);
    }
    const audit=JSON.parse(await readFile(path.join(a,'audit.json')));
    assert.equal(audit.state,REPORT_STATE);
    await assert.rejects(()=>main(['--out',a]),/EEXIST/);
  }finally{await rm(work,{recursive:true,force:true});}
});


test('committed evidence-gap outputs match the executing audit and existing contract',async()=>{
  const directory=path.join(ROOT,'docs/research/ausgrid_provenance_gap_v1/report');
  const {audit,probe}=await performAudit();
  const expected={
    'audit.json':JSON.stringify(audit,null,2)+'\n',
    'GAP_REGISTER.md':renderGapRegister(audit),
    'OPERATOR_REQUEST.md':renderOperatorRequest(audit),
    'contract-spoofing-test.json':JSON.stringify(probe,null,2)+'\n',
    'hs-evidence-request.json':JSON.stringify(hsEvidenceRequest(audit),null,2)+'\n',
  };
  for(const [name,value] of Object.entries(expected))
    assert.equal((await readFile(path.join(directory,name))).toString('utf8'),value,
      'stored source-bound artifact stale: '+name);
});
