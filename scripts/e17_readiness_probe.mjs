#!/usr/bin/env node
/** E17: read-only commercial-delivery gap probe. Only invented PV readings.
 * This is a diagnostic: a passing probe does not approve a sale.
 */
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {assessLocalCsv} from '../frontend/src/lib/e7ExternalAssessment.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const seed=path.join(ROOT,'docs/product/e8_reviewer_packet/sample-unsigned.csv');
const CAPACITY_KW=5;
async function browserAccepts(text,filename){
 try {
  const report=await assessLocalCsv({text,capacityKw:CAPACITY_KW,filename,
    evaluatedAt:'2026-10-20T00:00:00.000Z'});
  return {accepted:true,policy_results:report.policies.map(x=>x.result),assurance:report.provenance_level};
 } catch(e){
  return {accepted:false,reason:String(e?.message||e).slice(0,350)};
 }
}
async function cliAccepts(text,folder,name){
 const input=path.join(folder,name);
 const dest=path.join(folder,name+'.assessment');
 await writeFile(input,text);
 const p=spawnSync(process.execPath,['scripts/policy_lab_assess.mjs','--csv',input,
  '--capacity-kw',String(CAPACITY_KW),'--policy','LAB-CASE-OPEN-004','--out',dest],
  {cwd:ROOT,encoding:'utf8',maxBuffer:2e6});
 if(p.status!==0)return {accepted:false,reason:p.stderr.slice(0,350)};
 const result=JSON.parse(await readFile(path.join(dest,'assessment.json')));
 return {accepted:true,policy_result:result.decision.result,
  admissible_research_units:result.decision.admitted_maximum,
  declared_assurance:result.assurance.actual_level,
  declared_eligible_surplus_kwh:result.evidence.eligible_surplus_kwh};
}
export async function probe(){
 const original=await readFile(seed,'utf8');
 const marker='2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5,FICTIONAL-E8,0.9';
 if(!original.includes(marker))throw Error('E17 synthetic input fixture changed');
 const impossible=original.replace(marker,
  '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,300,1.5,FICTIONAL-E8,0.9');
 const temp=await mkdtemp(path.join(os.tmpdir(),'e17-integrity-probe-'));
 let ordinary,adversarial;
 try{
  ordinary={browser:await browserAccepts(original,'fictional-control.csv'),
   cli:await cliAccepts(original,temp,'fictional-control.csv')};
  adversarial={browser:await browserAccepts(impossible,'fictional-impossible.csv'),
   cli:await cliAccepts(impossible,temp,'fictional-impossible.csv')};
 }finally{await rm(temp,{recursive:true,force:true})}
 const mismatch=adversarial.browser.accepted!==adversarial.cli.accepted;
 const blockers=[
  {id:'C01',severity:'CRITICAL',title:'Browser and professional CLI input-integrity parity',
   status:mismatch?'FAILED':'NOT_EXHAUSTIVELY_VERIFIED',observed_mismatch:mismatch},
  {id:'C02',severity:'CRITICAL',title:'Generic customer dossier builder with authorized source/units',
   status:'NOT_IMPLEMENTED',detail:'E16 builder accepts a single fixed fictional 3-hour fixture'},
  {id:'C03',severity:'CRITICAL',title:'Operator data permission, privacy/access/retention/deletion controls',
   status:'NOT_VERIFIED_FOR_COMMERCIAL_DELIVERY'},
  {id:'C04',severity:'CRITICAL',title:'Custodian authentication or explicitly limited signed-independent assertions',
   status:'NO_SOURCE_AUTHENTICATION'},
  {id:'C05',severity:'COMMERCIAL',title:'Documented buyer use, comparative value, willingness to pay',
   status:'NO_EXTERNAL_EVIDENCE_YET'},
  {id:'C06',severity:'OPERATIONAL',title:'Defined scope, exceptions, review owner, escalation, support and refund terms',
   status:'NOT_STANDARDIZED'}
 ];
 return {schema:'policylab.e17_conversion_readiness_probe.v1',
  classification:'FICTIONAL_LOCAL_DETERMINISTIC_DIAGNOSTIC',
  capacity_kw:CAPACITY_KW,unrealistic_generation_kwh_in_one_hour:300,
  physically_possible_upper_bound_kwh_at_5kw_for_one_hour:5,
  blocking_controls:blockers,
  ordinary,adversarial,
  browser_cli_semantics_diverge_on_impossible_input:mismatch,
  commercial_paid_provenance_service_ready:false,
  commercial_readiness:'BLOCKED',
  release_position:'RESEARCH_ONLY',
  boundaries:[
   'A pass on one diagnostic case cannot validate arbitrary CSV/physical integrity.',
   'CLI OPEN acceptance is a hypothetical research rule, not actual energy issuance.',
   'This probe cannot establish human labor, source truth, legal assurance or customer demand.'
  ]};
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==2||args[0]!=='--out')throw Error('Usage: node scripts/e17_readiness_probe.mjs --out OUTPUT.json');
 const record=await probe();
 await import('node:fs/promises').then(m=>m.mkdir(path.dirname(path.resolve(args[1])),{recursive:true}));
 await writeFile(path.resolve(args[1]),JSON.stringify(record,null,2)+'\n');
 process.stdout.write(JSON.stringify({
  status:record.commercial_readiness,
  ordinary:record.ordinary,
  contradictory_five_kw_case:record.adversarial,
  input_parity_mismatch:record.browser_cli_semantics_diverge_on_impossible_input
 },null,2)+'\n');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 main().catch(e=>{process.stderr.write(e.stack||String(e));process.exitCode=1});
}
