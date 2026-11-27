#!/usr/bin/env node
/**
 * Recompute a limited, source-aware research assessment from the ORIGINAL,
 * locally authorized CSV and compare the complete default portable JSON
 * report. No server upload, independent meter verification, or certificate.
 * Same Policy Lab core on both sides: algorithmic replay, NOT an independent
 * implementation of the policy/physical model.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessInverterHourlyCsv} from '../frontend/src/lib/e12InverterAssessment.js';
import {assessAusgridGrossMeterCsv} from '../frontend/src/lib/valueV2AusgridAssessment.js';
import {assessDirectionalGridRegisterCsv} from '../frontend/src/lib/valueV3DirectionalAssessment.js';
import {portableE7Report} from '../frontend/src/lib/e7ExternalAssessment.js';

const sha=x=>createHash('sha256').update(x).digest('hex');
const MAX_JSON=5_000_000,MAX_CSV=2_000_000;
const families=Object.freeze({
 inverter:{adapter:assessInverterHourlyCsv,
  report_type:'BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT'},
 gross:{adapter:assessAusgridGrossMeterCsv,
  report_type:'AUSGRID_STYLE_GROSS_METER_CHANNELS_L0_UNVERIFIED'},
 directional:{adapter:assessDirectionalGridRegisterCsv,
  report_type:'FLUVIUS_STYLE_DIRECTIONAL_GRID_SOURCE_REPORTED_L0'}
});
const ensure=(condition,reason)=>assert.ok(condition,'Claim handoff recomputation: '+reason);
function sizeOf(s){return Buffer.byteLength(s,'utf8');}
export async function verifyClaimHandoff({sourceKind,originalCsv,portableReport,
 capacityKw,utcOffset}={}){
 const family=families[sourceKind];
 ensure(family,'source family not supported');
 ensure(typeof originalCsv==='string'&&sizeOf(originalCsv)>0&&
  sizeOf(originalCsv)<=MAX_CSV,'original CSV must be supplied locally, max 2 MB');
 ensure(portableReport&&typeof portableReport==='object'&&!Array.isArray(portableReport),
  'portable report JSON required');
 ensure(portableReport.source_type===family.report_type,'report source kind mismatch');
 ensure(portableReport.exported_research_only===true,'not a portable research report');
 ensure(portableReport.original_objects?.raw_intervals_withheld_for_privacy===true,
  'accept only summary export without original sensitive interval rows');
 ensure(typeof portableReport.source_record?.original_file_sha256==='string'&&
  portableReport.source_record.original_file_sha256===sha(originalCsv),
  'original source bytes differ from report hash');
 const receipts=portableReport.policies?.map(x=>x.receipt?.evaluated_at);
 ensure(receipts?.length===3&&receipts.every(x=>typeof x==='string'&&
  x===receipts[0]),'receipt times missing/inconsistent');
 const evaluatedAt=receipts[0];
 // Exact source labels do not authenticate semantic correctness or ownership.
 const kwargs={text:originalCsv,evaluatedAt,
  filename:portableReport.source_record?.filename};
 if(sourceKind!=='directional'){
  ensure(Number.isFinite(capacityKw)&&capacityKw>0,'declared generator capacity missing');
  kwargs.capacityKw=capacityKw;
 }
 if(sourceKind==='inverter'){
  ensure(typeof utcOffset==='string','original explicit inverter UTC offset required');
  kwargs.utcOffset=utcOffset;
 }
 const localAssessment=await family.adapter(kwargs);
 const expected=portableE7Report(localAssessment,{includeEvidence:false});
 try{assert.deepStrictEqual(portableReport,expected);}
 catch(error){
  throw new Error('Claim handoff recomputation: JSON, source, policy, or reviewer claims differ from fresh local assessment: '+error.message.slice(0,450));
 }
 ensure(localAssessment.provenance_level==='L0'&&
  localAssessment.policies.every(p=>p.result==='BLOCKED'&&p.admitted_maximum_kwh===0),
  'research rights not safely blocked');
 return {
  schema:'policylab.authorized_local_claim_handoff_recheck.v1',
  status:'MATCHED_SAME_POLICY_LAB_IMPLEMENTATION',
  case_id:localAssessment.case_id,source_type:localAssessment.source_type,
  original_source_sha256:sha(originalCsv),
  evidence_hash:localAssessment.source_record.evidence_hash,
  claim_readiness_verified_against_original_local_csv:true,
  raw_intervals_retained_in_output:false,
  independent_physical_source_custody_verified:false,
  independent_algorithmic_implementation:false,
  financial_or_certificate_entitlement_established:false,
  external_human_value_measured:false,
  limitation:'This checks a portable Policy Lab summary against an authorized original file using the SAME assessment engine. It cannot authenticate who owns the meter, whether labels are true, whether the operator signed it, or legal certificate/revenue rights.'
 };
}
async function main(){
 const args=process.argv.slice(2);
 const opts={};
 for(let i=0;i<args.length;i+=2){
  const [key,value]=args.slice(i,i+2);
  ensure(['--kind','--csv','--report','--capacity-kw','--utc-offset'].includes(key)&&
   value!==undefined&&!value.startsWith('--')&&!Object.hasOwn(opts,key),
   'invalid or duplicate CLI option '+key);
  opts[key]=value;
 }
 ensure(opts['--csv']&&opts['--report']&&opts['--kind'],
  'usage: --kind inverter|gross|directional --csv ORIGINAL.csv --report SUMMARY.json [--capacity-kw N] [--utc-offset +08:00]');
 const [csvBuffer,jsonBuffer]=await Promise.all([
  readFile(opts['--csv']),readFile(opts['--report'])
 ]);
 ensure(csvBuffer.length<=MAX_CSV &&jsonBuffer.length<=MAX_JSON,'input is too large');
 const rawJson=JSON.parse(jsonBuffer.toString('utf8'));
 const result=await verifyClaimHandoff({
  originalCsv:csvBuffer.toString('utf8'),portableReport:rawJson,
  sourceKind:opts['--kind'],
  capacityKw:opts['--capacity-kw']?Number(opts['--capacity-kw']):undefined,
  utcOffset:opts['--utc-offset']
 });
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
 main().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
