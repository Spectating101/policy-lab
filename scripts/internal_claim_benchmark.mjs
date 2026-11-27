#!/usr/bin/env node
/**
 * Internal, protocol-frozen, synthetic data claim-readiness evaluation.
 * Compares three Policy Lab workflows against a competent independent
 * spreadsheet-like column-sum baseline; checks identical output semantics
 * in UI/brief/portable JSON and preserves two known semantic blind spots.
 * Neither observer benefit nor source-custody authenticity is tested.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessInverterHourlyCsv} from '../frontend/src/lib/e12InverterAssessment.js';
import {assessAusgridGrossMeterCsv} from '../frontend/src/lib/valueV2AusgridAssessment.js';
import {assessDirectionalGridRegisterCsv} from '../frontend/src/lib/valueV3DirectionalAssessment.js';
import {makeClaimReadinessMatrix} from '../frontend/src/lib/claimReadinessMatrix.js';
import {makeEvidenceCheckBrief} from '../frontend/src/lib/e11ProductBrief.js';
import {portableE7Report} from '../frontend/src/lib/e7ExternalAssessment.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PROTOCOL_PATH=path.join(ROOT,'docs/product/internal_claim_benchmark_v1/FROZEN_PROTOCOL.json');
const FROZEN_SHA='bbaa8012d45adb49f24a1da9c9abee6242fe71ddbc2a02e907b9b81d7de7f6dc';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const r6=x=>Math.round(x*1e6)/1e6;
const fail=(condition,message)=>assert.ok(condition,'Internal precommitted benchmark: '+message);
const claimColumns=Object.freeze({
 INVERTER_AC:{
  GROSS_PV_SOURCE_ESTIMATE:'active_power_kw'
 },
 AUSGRID_GROSS:{
  GROSS_PV_SOURCE_READING:'gross_generation_kwh',
  GENERAL_CONSUMPTION_SOURCE_READING:'general_consumption_kwh',
  CONTROLLED_LOAD_SOURCE_READING:'controlled_load_kwh'
 },
 DIRECTIONAL_REGISTERS:{
  DIRECTIONAL_GRID_EXPORT_SOURCE_READING:'grid_export_kwh',
  DIRECTIONAL_GRID_IMPORT_SOURCE_READING:'grid_import_kwh',
  GROSS_PV_SOURCE_READING:'solar_generation_kwh'
 }
});
function csvText(source){
 fail(source.headers.every(h=>typeof h==='string'&& !h.includes(',')),source.id+' header comma');
 fail(source.rows.every(r=>r.length===source.headers.length&&r.every(v=>typeof v==='string'&&!v.includes(','))),
  source.id+' invalid fixture');
 return [source.headers.join(','),...source.rows.map(r=>r.join(','))].join('\n')+'\n';
}
/* Standalone arithmetic: no import from any Policy Lab adapter or receipt. */
export function spreadsheetBaseline(source){
 const fields=claimColumns[source.kind];
 fail(fields,'unknown source kind');
 const values={};
 for(const [claim,column] of Object.entries(fields)){
  const index=source.headers.indexOf(column);
  fail(index>=0,'baseline missing declared column '+column);
  let total=0;
  for(const row of source.rows){
   const val=Number(row[index]);
   fail(Number.isFinite(val)&&val>=0,'nonfinite spreadsheet input');
   total+=val;
  }
  values[claim]=r6(total);
 }
 return {quantities_kwh:values,
  source_semantics:'COLUMN_HEADINGS_ARE_DECLARATIONS_NOT_AUTHENTICATED_PHYSICAL_METER_EVIDENCE',
  independent_custody_verified:false,
  energy_entitlement_established:false
 };
}
async function assess(source,text){
 switch(source.kind){
  case 'INVERTER_AC':return assessInverterHourlyCsv({
   text,capacityKw:source.capacity_kw,utcOffset:source.utc_offset,
   filename:source.filename,evaluatedAt:'2026-10-21T00:00:00.000Z'});
  case 'AUSGRID_GROSS':return assessAusgridGrossMeterCsv({
   text,capacityKw:source.capacity_kw,
   filename:source.filename,evaluatedAt:'2026-10-21T00:00:00.000Z'});
  case 'DIRECTIONAL_REGISTERS':return assessDirectionalGridRegisterCsv({
   text,filename:source.filename,evaluatedAt:'2026-10-21T00:00:00.000Z'});
  default:throw Error('unknown source kind '+source.kind);
 }
}
function change(source,column,row,fn){
 const index=source.headers.indexOf(column);
 fail(index>=0,'mutation missing '+column);
 const next={...source,headers:[...source.headers],rows:source.rows.map(r=>[...r])};
 if(row===null)next.headers[index]=fn(next.headers[index]);
 else next.rows[row][index]=fn(next.rows[row][index]);
 return next;
}
function applyMutation(source,m){
 return change(source,m.column,
  m.row_index===undefined?null:m.row_index,()=>m.replacement);
}
function applySemanticSwap(source,mutation){
 const left=source.headers.indexOf(mutation.left_column);
 const right=source.headers.indexOf(mutation.right_column);
 fail(left>=0&&right>=0&&left!==right,'invalid declared swap');
 const next={...source,headers:[...source.headers],rows:source.rows.map(row=>{
  const r=[...row];[r[left],r[right]]=[r[right],r[left]];return r;
 })};
 return next;
}
function applyScale(source,mutation){
 const index=source.headers.indexOf(mutation.column);
 fail(index>=0,'invalid declared scale');
 const next={...source,headers:[...source.headers],rows:source.rows.map(row=>{
  const r=[...row];r[index]=String(Number(r[index])*mutation.multiplier);return r;
 })};
 return next;
}
export function judgeHandoff({report,originalText,expected,source,baseline}){
 const actualSha=sha(Buffer.from(originalText,'utf8'));
 fail(report.source_record?.original_file_sha256===actualSha,
  source.id+' report source fingerprint not equal supplied CSV');
 fail(report.provenance_level==='L0',source.id+' source assurance illegally upgraded');
 fail(report.policies.length===3&&report.policies.every(p=>p.result==='BLOCKED'&&
  Number(p.admitted_maximum_kwh)===0),source.id+' unsupported policy admission');
 const matrix=makeClaimReadinessMatrix(report);
 fail(matrix!==null,source.id+' missing claim matrix');
 const byClaim=Object.fromEntries(matrix.observation_claims.map(c=>[c.claim,c.value_kwh]));
 fail(JSON.stringify(Object.keys(byClaim).sort())===
  JSON.stringify(Object.keys(expected).sort()),source.id+' wrong positive claim set');
 for(const [claim,value] of Object.entries(expected)){
  fail(r6(byClaim[claim])===value,source.id+' incorrect supported quantity: '+claim);
  fail(r6(baseline.quantities_kwh[claim])===value,source.id+' independent baseline differs: '+claim);
 }
 const expectedUnknown=source.expected_unknown.slice().sort();
 fail(JSON.stringify(matrix.unestablished_claims.map(c=>c.claim).sort())===
  JSON.stringify(expectedUnknown),source.id+' missing source uncertainty');
 fail(matrix.unestablished_claims.every(c=>c.value_kwh===null),
  source.id+' invented unmeasured numerical quantity');
 fail(matrix.energy_rights.classification==='BLOCKED_BY_ALL_THREE_RESEARCH_POLICIES',
  source.id+' energy rights classification');
 fail(matrix.energy_rights.value_kwh===null && matrix.summary_only===true &&
  matrix.independent_replay_possible_from_this_object===false,
  source.id+' improperly claims saleable/replayable evidence');
 const brief=makeEvidenceCheckBrief(report);
 const portable=portableE7Report(report,{includeEvidence:false});
 fail(JSON.stringify(portable.claim_readiness)===JSON.stringify(matrix),
  source.id+' exported JSON claim matrix differs');
 fail(portable.original_objects?.raw_intervals_withheld_for_privacy===true,
  source.id+' default JSON appears to disclose original source intervals');
 fail(!('intervals' in (portable.original_objects?.evidence||{})),
  source.id+' default portable report includes raw intervals');
 fail(brief.includes(report.case_id)&&brief.includes(actualSha)&&
  brief.includes(report.source_record.evidence_hash),
  source.id+' brief fails case/source/evidence linkage');
 for(const claim of matrix.observation_claims){
  fail(brief.includes(claim.label)&&brief.includes(String(claim.value_kwh)+' kWh'),
   source.id+' brief omits positive claim '+claim.claim);
 }
 for(const claim of matrix.unestablished_claims){
  fail(brief.includes(claim.label),source.id+' brief omits uncertainty '+claim.claim);
 }
 for(const policy of report.policies){
  fail(brief.includes(policy.decision_id),source.id+' brief/receipt identity drift');
 }
 fail(brief.includes('NOT independently authenticated.') &&
  brief.includes('summary only; complete authorized source'),
  source.id+' report incorrectly promises attestation or full replay');
 return {
  report_case_id:report.case_id,
  raw_source_sha256:actualSha,
  evidence_hash:report.source_record.evidence_hash,
  positive_claim_count:matrix.observation_claims.length,
  correct_supported_quantities:matrix.observation_claims.length,
  correctly_unestablished_count:matrix.unestablished_claims.length,
  all_research_policies_blocked:true,
  baseline_arithmetic_equal:true,
  claim_matrix_consistent_between_technical_json_and_brief:true,
  privacy_default_redacted:true,
  full_independent_replay_from_summary:false,
  external_operator_custody_authenticated:false
 };
}
export async function runProtocol(root=ROOT){
 const bytes=await readFile(path.join(root,'docs/product/internal_claim_benchmark_v1/FROZEN_PROTOCOL.json'));
 fail(sha(bytes)===FROZEN_SHA,'frozen pre-scored protocol digest changed');
 const p=JSON.parse(bytes);
 fail(p.schema==='policylab.internal_claim_decision_protocol.v1'&&
  p.sources.length===3,'protocol schema and three source families required');
 const cases=[];
 for(const source of p.sources){
  const sourceCsv=csvText(source);
  const baseline=spreadsheetBaseline(source);
  const report=await assess(source,sourceCsv);
  const supported=judgeHandoff({report,originalText:sourceCsv,
   expected:source.expected_quantities_kwh,source,baseline});
  const outcomes=[];
  for(const mutation of [source.mutation].filter(Boolean)){
   let rejected=false,reason=null;
   try{await assess(source,csvText(applyMutation(source,mutation)));}
   catch(e){rejected=true;reason=String(e.message).slice(0,190);}
   fail(rejected===true,'precommitted invalid mutation was accepted: '+source.id+'/'+mutation.id);
   outcomes.push({id:mutation.id,injected_error:true,expected:'REJECT',
    observed:'REJECT',reason});
  }
  if(source.semantic_substitution){
   const swap=source.semantic_substitution;
   const modified=applySemanticSwap(source,swap);
   const modifiedBaseline=spreadsheetBaseline(modified);
   const modifiedReport=await assess(source,csvText(modified));
   const modifiedMatrix=makeClaimReadinessMatrix(modifiedReport);
   fail(modifiedReport.provenance_level==='L0'&&
    modifiedReport.policies.every(x=>x.result==='BLOCKED'),
    source.id+' semantic swap incorrectly raises authority');
   const changed=Object.entries(modifiedBaseline.quantities_kwh)
    .some(([k,v])=>v!==baseline.quantities_kwh[k]);
   fail(changed,'substituted numeric values did not change');
   fail(modifiedMatrix.observation_claims.some(x=>
    x.value_kwh!==baseline.quantities_kwh[x.claim]),'known semantic blind spot disappeared or failed to test');
   outcomes.push({id:swap.id,injected_error:true,expected:swap.expected,
    observed:'L0_ACCEPTS_UNVERIFIED_SOURCE_LABELS',
    remains_unresolved_source_semantic_risk:true,
    reported_quantity_changes_without_source_authentication:true});
  }
  if(source.semantic_rescaling){
   const m=source.semantic_rescaling;
   const modified=applyScale(source,m);
   const modifiedReport=await assess(source,csvText(modified));
   const modifiedMatrix=makeClaimReadinessMatrix(modifiedReport);
   fail(modifiedReport.provenance_level==='L0'&&
    modifiedReport.policies.every(x=>x.result==='BLOCKED'),
    source.id+' numerical scale change incorrectly raises authority');
   const changed=modifiedMatrix.observation_claims.find(x=>x.claim==='GROSS_PV_SOURCE_READING');
   fail(changed?.value_kwh===source.expected_quantities_kwh.GROSS_PV_SOURCE_READING*m.multiplier,
    'PV rescale outcome no longer as expected');
   outcomes.push({id:m.id,injected_error:true,expected:m.expected,
    observed:'L0_ACCEPTS_UNVERIFIED_SOURCE_LABELS',
    remains_unresolved_source_semantic_risk:true,
    reported_quantity_changes_without_source_authentication:true});
  }
  cases.push({case_id:source.id,source_kind:source.kind,
   expected_and_observed_quantity_kwh:baseline.quantities_kwh,
   ...supported,
   synthetic_adversarial_cases:outcomes,
   human_decision_time_measured:false,
   buyer_willingness_to_pay_measured:false});
 }
 return {
  schema:'policylab.internal_claim_benchmark_result.v1',
  frozen_protocol_sha256:FROZEN_SHA,
  frozen_protocol_commit:'54f13f6cd3159345190eaa0d21948f7631150376',
  evidence_grade:'INTERNAL_FICTIONAL_PRECOMMITTED_UNIT_AND_HANDOFF_BENCHMARK',
  external_source_or_human_evidence:false,
  source_families:cases.length,
  cases,
  interpretation:{
   passes_pretend_certification:false,
   competent_spreadsheet_same_arithmetic:true,
   general_detection_of_plausible_mislabeling:false,
   real_source_accuracy_validated:false,
   independent_review_minutes_saved:null,
   realized_economic_value_ntd:null,
   certified_issuance_supported:false,
   improvement_proven:'INTERNAL_CONSISTENCY_AND_BOUNDARY_CONFORMANCE_ONLY'
  }
 };
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==2||args[0]!=='--out')throw Error('Usage: node scripts/internal_claim_benchmark.mjs --out dist/research/internal_claim/RESULTS.json');
 const out=path.resolve(args[1]);
 const allowed=path.resolve(ROOT,'dist/research/internal_claim');
 fail(out.startsWith(allowed+path.sep),'results must remain in ignored dist/research/internal_claim');
 const result=await runProtocol();
 await mkdir(path.dirname(out),{recursive:true});
 await writeFile(out,JSON.stringify(result,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({schema:result.schema,source_families:result.source_families,
  cases:result.cases.map(c=>({id:c.case_id,correct_supported_quantities:c.correct_supported_quantities,
   benchmark_outcomes:c.synthetic_adversarial_cases.map(m=>({id:m.id,observed:m.observed}))})),
  independent_human_value:false},null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
}
