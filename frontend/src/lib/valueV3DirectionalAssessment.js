/** Independent directional meter source in a normalized 15-minute evidence window.
 * Source *reports* a grid export register. Physical custody and certificate
 * ownership remain L0; measured export is NOT the same as issuance eligibility.
 */
import {parseCsv,normalizeHeader} from '../../../packages/constraint-core/src/csv.js';
import {sha256Hex,canonicalTimestamp,buildEvidenceEnvelope,verifyEvidenceEnvelopeHash,
 classifyProvenance,buildContextManifest,evaluateCaseDecision,casePolicyById,
 buildDecisionReceipt} from '../../../packages/constraint-core/src/workbench.js';
import {E7_POLICIES,E7_SCHEMA} from './e7ExternalAssessment.js';
import {verifyKnownResearchExtract} from '../../../packages/constraint-core/src/known-source-pins.js';
const FIELDS=['window_start','window_end','grid_import_kwh','grid_export_kwh','solar_generation_kwh'];
const check=(x,m)=>{if(!x)throw Error('V3 directional meter: '+m)};
const num=(x,m)=>{check(x!==undefined&&x!==null&&String(x).trim()!=='',m+' missing');
 const n=Number(x);check(Number.isFinite(n)&&n>=0,m+' invalid');return n};
const r6=x=>Math.round(x*1e6)/1e6;
export async function assessDirectionalGridRegisterCsv({
 text,sourceReferenceId,filename='reconciled_directional_15m.csv',evaluatedAt='2026-10-21T00:00:00.000Z'
}={}){
 check(typeof text==='string'&&text.length>0,'CSV required');
 check(new TextEncoder().encode(text).length<=2_000_000,'source size > 2 MB');
 const {headers,rows}=parseCsv(text);
 const keys=headers.map(normalizeHeader);
 check(rows.length>=2&&rows.length<=10000,'2..10000 readings required');
 check(keys.length===FIELDS.length&&new Set(keys).size===FIELDS.length&&
   FIELDS.every(k=>keys.includes(k)),'exact five directional channel fields required');
 const h=Object.fromEntries(FIELDS.map(k=>[k,headers[keys.indexOf(k)]]));
 const records=[],totals={import:0,export:0,pv:0};
 let prior=null;
 for(const [i,row] of rows.entries()){
  const label='row '+(i+2),st=String(row[h.window_start]??''),
   en=String(row[h.window_end]??'');
  check(/(?:Z|[+]00:00)$/.test(st)&&/(?:Z|[+]00:00)$/.test(en),'explicit UTC required '+label);
  const start=canonicalTimestamp(st,label+' start'),end=canonicalTimestamp(en,label+' end');
  const begin=Date.parse(start),stop=Date.parse(end);
  check(Number.isFinite(begin)&&Number.isFinite(stop)&&stop-begin===900000,
   '15-minute interval required '+label);
  if(prior!==null)check(begin===prior,'non-contiguous or duplicate timestamp '+label);
  prior=stop;
  const imp=num(row[h.grid_import_kwh],label+' grid import'),
   exp=num(row[h.grid_export_kwh],label+' grid export'),
   pv=num(row[h.solar_generation_kwh],label+' PV production');
  totals.import+=imp;totals.export+=exp;totals.pv+=pv;
  records.push({
   meter_id:null,site_id:null,window_start:start,window_end:end,
   generation_kwh:r6(pv),site_load_kwh:null,export_kwh:r6(exp),
   curtailed_kwh:0,eligible_surplus_kwh:0,
   surplus_basis:'source_reported_directional_export_but_unsigned_custody_and_no_certificate_basis',
   surplus_basis_ok:false,quality_score:null,
   source:'unverified_fluvius_directional_register_plus_separate_pv_inverter'
  });
 }
 Object.keys(totals).forEach(k=>totals[k]=r6(totals[k]));
 const hash=await sha256Hex(text);
 const pin=sourceReferenceId===undefined?null:verifyKnownResearchExtract({
   referenceId:sourceReferenceId,family:'DIRECTIONAL_REGISTERS',actualSha256:hash});
 const envelope={
  schema:'solarpunk.constraint.normalized_evidence.v1',
  adapter:{id:'v3-fluvius-source-reported-directional-meter',version:'1.0.0'},
  source:{kind:'unverified_fluvius_style_directional_registers',source_file_sha256:hash,
   source_file_bytes:new TextEncoder().encode(text).length,local_only:true,
   source_authenticated:false,source_reported_grid_import:true,
   source_reported_grid_export:true,source_reported_pv_generation:true,
   site_rights_verified:false,no_verified_settlement:true,
   ...(pin?{frozen_extract_reference:pin}: {})},
  intervals:records,summary:{interval_count:rows.length,total_eligible_surplus_kwh:0,
   blocker_count:0,warning_count:2},
  capabilities:{browser_local:true,signed:false,operator_signed:false,external_corroboration:false,
   identity:false,complete_energy_balance:false},
  diagnostics:[{code:'directional_export_observed_not_certified',status:'WARNING',
    detail:'Grid export is source-reported from a directional register; no operator-signed original or certificate entitlement.'},
    {code:'derived_site_consumption_not_independent_meter',status:'WARNING',
    detail:'PV-export self-consumption and site demand are derived quantities, not independently attested source registers.'}]
 };
 const evidence=await buildEvidenceEnvelope(envelope,{source_label:'Source-reported Fluvius-style grid export, L0 only',public_source:false});
 await verifyEvidenceEnvelopeHash(evidence);
 const provenance=classifyProvenance(evidence,{});
 check(provenance.level==='L0','no authority elevation');
 const caseId='DIRECTIONAL-V3-'+evidence.evidence_hash.slice(0,16);
 const context=await buildContextManifest({
  context_id:'resource:'+caseId+':verified_eligibility_capacity',
  context_type:'resource_model',label:'No independently verified eligible resource capacity; not physical nameplate',
  source:{provider:'unauthenticated source: no verified eligible resource certificate or nameplate',
    source_kind:'verified_energy_eligibility_capacity_zero_without_attestation',
    formula:'0 certified eligible capacity until independent evidence is supplied'},
  spatial_identity:null,temporal_semantics:{kind:'ZERO_VERIFIED_ELIGIBILITY_CONTEXT',
   observed_case_window:false,expected_generation_model:false},
  values:{annual_ac_kwh:0,system_capacity_kw:0},
  boundary:'Zero describes VERIFIED claim eligibility under L0, not physical generation or actual solar nameplate capacity; no attestation or legal rights.'
 });
 const manifest={schema:'solarpunk.constraint.case_manifest.v1',case_id:caseId,
  subject:'Recorded grid import and export registers; provenance L0, no certificate rights',
  case_type:'energy_site',spatial_identity:null,
  measurement_window:{start:records[0].window_start,end:records.at(-1).window_end},
  evidence_refs:[evidence.evidence_hash],context_refs:[context.context_id],
  default_policy_ref:{id:E7_POLICIES[1],version:'1.0.0'},
  boundaries:['Source-reported measured directional export is not certified source custody.',
   'Grid import is NOT site consumption and PV production is not equal to export.',
   'No verified ownership, audited meter configuration or REC issuance.']
 };
 const policies=[],decisions=[];
 for(const policy of E7_POLICIES){
  const d=await evaluateCaseDecision({caseManifest:manifest,
   evidenceByHash:{[evidence.evidence_hash]:evidence},contextsById:{[context.context_id]:context},
   provenance,policy:casePolicyById(policy)});
  check(d.decision==='BLOCKED'&&d.capacity.admitted_maximum===0,
    'no unsigned source may promote to eligible surplus');
  const receipt=buildDecisionReceipt({decision:d,evaluated_at:evaluatedAt,
    runtime:{package:'@solarpunk/constraint-core',package_version:'0.1.0-alpha.1',
      source_revision:'v3_directional_meter_l0.v1'},
    data_boundary:'Source-reported directional grid export, not certified meter custody, issuance or revenue.',
    raw_evidence_included:false});
  policies.push({policy,result:d.decision,admitted_maximum_kwh:0,
   blocking_rules:d.admission.blocking_rules,decision_id:d.decision_id,receipt});
  decisions.push({policy,decision:d,receipt});
 }
 return {schema:E7_SCHEMA,source_type:'FLUVIUS_STYLE_DIRECTIONAL_GRID_SOURCE_REPORTED_L0',
  case_id:caseId,title:'Grid import/export meter registers observed; source custody not verified',
  question:'Does source-reported directional grid export establish a measurement, and does that justify energy certification?',
  source_record:{filename:filename.split(/[/\\]/).pop(),
   original_file_sha256:hash,evidence_hash:evidence.evidence_hash,
   evidence_intervals:rows.length,source_type:'UNVERIFIED_UTILITY_STYLE_GRID_DIRECTIONAL_REGISTERS',
   observation:pin ? 'Exact frozen research extract with prior publisher-register reconciliation recorded; no original utility meter custody or rights authenticated.' : 'Caller-supplied 15-minute source-labeled import/export and separate PV readings. This input has NOT been independently reconciled to an original custodian register.',
   source_bytes_independently_authenticated:false,signed_operator_proven:false,
   original_eligible_surplus_kwh:0,
   ...(pin?{frozen_extract_reference:pin}: {})},
  support:[
   {label:'Source-reported grid export (injection register)',value:totals.export,unit:'kWh',
     kind:'MEASURED_REGISTER_DIRECTION_SOURCE_REPORTED_NOT_SIGNED'},
   {label:'Source-reported grid import (withdrawal register)',value:totals.import,unit:'kWh',
     kind:'METER_IMPORT_NOT_SITE_CONSUMPTION'},
   {label:'Separate PV inverter production',value:totals.pv,unit:'kWh',
     kind:'PV_GENERATION_NOT_GRID_EXPORT'}
  ],
  not_established:['Meter account holder authorization, original signed register custody, calibration and metering configuration.',
   'Legal certificate/REC eligibility, ownership, registry standing and settlement proceeds.',
   'Total site demand is a derived model quantity, not independently metered by import/export registers.'],
  next_evidence:['Authorized utility register statement signed or verified directly by the meter custodian.',
   'Meter/account identity and metering topology including storage, household consumption and generator connection.',
   'Applicable scheme/registry approval and legal rights before certificate or payment claims.'],
  model_validation:'SOURCE_REPORTED_DIRECTIONAL_EXPORT_OBSERVED_NOT_CERTIFIED',
  input_integrity_screen:{schema:'policylab.v3_directional_reconciliation.v1',
   rows_checked:rows.length,interval_minutes:15,
   source_assurance:'L0_NOT_AUTHENTICATED',not_independent_source_signature:true,
   ...(pin?{frozen_extract_reference:pin}: {})},
  provenance_level:'L0',policies,
  decision_summary:'Directional grid export is source-recorded, but all three certification/surplus research policies block at L0.',
  reproduction:{policy_core_replay_passed:true,original_csv_sha256:hash,
   envelope_and_model_context_hashes_verified:true},
  original_objects:{evidence,contexts:[context],case_manifest:manifest,provenance,policy_decisions:decisions},
  boundary:'15-minute source-reported directional export does not prove independently authenticated meter custody, financial rights, certificate issuance or actual settlement.'};
}
