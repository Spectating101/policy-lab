/** E12: source-aware hourly inverter AC production, NOT grid-export evidence.
 * No fabricated site load, export, meter signing or claimable surplus.
 */
import {parseCsv,normalizeHeader} from '../../../packages/constraint-core/src/csv.js';
import {buildEvidenceEnvelope,verifyEvidenceEnvelopeHash,sha256Hex,canonicalTimestamp,buildContextManifest,casePolicyById,evaluateCaseDecision,buildDecisionReceipt,classifyProvenance} from '../../../packages/constraint-core/src/workbench.js';
import {E7_POLICIES,E7_SCHEMA} from './e7ExternalAssessment.js';
const FIELDS=['datetime_local','active_power_kw','daily_energy_kwh','cumulative_energy_kwh'];
const assert=(ok,msg)=>{if(!ok)throw new Error('E12 inverter adapter: '+msg);};
const finite=(text,label)=>{assert(text!==''&&text!==null&&text!==undefined,label+' must not be blank');const v=Number(text);assert(Number.isFinite(v)&&v>=0,label+' must be non-negative finite');return v;};
const round=v=>Math.round(v*1e6)/1e6;
const dtRegex=/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const offsetRegex=/^([+-])(\d{2}):(\d{2})$/;
function isoWithOffset(local,offset){
 const m=dtRegex.exec(local),o=offsetRegex.exec(offset);
 assert(m&&o,'local timestamp must be YYYY-MM-DD HH:mm:ss with explicit user-selected UTC offset');
 const offsetMinutes=Number(o[2])*60+Number(o[3]);
 assert(offsetMinutes<=14*60&&Number(o[3])<60,'invalid UTC offset');
 const v=`${m[1]}T${m[2]}:${m[3]}:${m[4]}${offset}`;
 const timestamp=canonicalTimestamp(v,'inverter_local_time');
 assert(!Number.isNaN(Date.parse(timestamp)),'invalid calendar date');
 // Fixed offset across input. DST-crossing archives require splitting first.
 return timestamp;
}
function validateFormat(headers){
 const normalized=headers.map(normalizeHeader);
 assert(new Set(normalized).size===normalized.length,'duplicate headers');
 for(const f of FIELDS)assert(normalized.includes(f),'required source field missing: '+f);
 // Prevent ambiguous alternate fields that could be mistaken for site export/load.
 const disallowed=['export_kwh','grid_export_kwh','site_load_kwh','consumption_kwh','production_kwh'];
 for(const f of disallowed)assert(!normalized.includes(f),'mixed site/load/export schemas must use an independently specified adapter: '+f);
 return Object.fromEntries(FIELDS.map(f=>[f,headers[normalized.indexOf(f)]]));
}
export async function assessInverterHourlyCsv({
 text,capacityKw,utcOffset,filename='inverter_hourly.csv',
 evaluatedAt='2026-10-20T00:00:00Z'
}={}){
 assert(typeof text==='string'&&text.length>0,'source CSV required');
 const size=new TextEncoder().encode(text).length;
 assert(size<=2_000_000,'browser file limit 2 MB');
 const {headers,rows}=parseCsv(text);
 assert(rows.length>=2&&rows.length<=10000,'must contain 2–10000 hourly rows');
 const field=validateFormat(headers);
 const capacity=finite(String(capacityKw),'declared inverter AC nameplate capacity (kW)');
 assert(capacity>0&&capacity<=1000000,'capacity must be positive and <=1 million kW');
 assert(typeof utcOffset==='string'&&offsetRegex.test(utcOffset),'select an explicit fixed UTC offset (e.g. +03:00); do not infer local DST');
 assert(typeof filename==='string'&&filename.length<=200,'invalid filename');
 const intervals=[],counterPairs=[];let previous=null,missingCounters=0;
 for(const [i,row] of rows.entries()){
  const label='row '+(i+2);
  const start=isoWithOffset(row[field.datetime_local],utcOffset);
  const startMs=Date.parse(start);
  assert(new Date(startMs).getTime()===startMs,label+' invalid timestamp');
  if(previous)assert(startMs-previous.ms===3600000,label+' must be consecutive unique hourly inverter measurements (split DST/gaps)');
  const power=finite(String(row[field.active_power_kw]),label+' active_power_kw');
  assert(power<=capacity*1.1+1e-9,label+' AC inverter power exceeds declared nameplate with 10% tolerance');
  const daily=String(row[field.daily_energy_kwh]??'').trim();
  const lifetime=String(row[field.cumulative_energy_kwh]??'').trim();
  const d=daily?finite(daily,label+' daily_energy_kwh'):null;
  const life=lifetime?finite(lifetime,label+' cumulative_energy_kwh'):null;
  if(d===null||life===null)missingCounters++;
  const day=String(row[field.datetime_local]).slice(0,10);
  if(previous){
   if(d!==null&&previous.daily!==null&&previous.day===day)assert(d+0.001>=previous.daily,label+' daily energy counter moved backwards');
   if(life!==null&&previous.life!==null)assert(life+0.001>=previous.life,label+' lifetime energy counter moved backwards');
   if(life!==null&&previous.life!==null)counterPairs.push({
    period_end:start,power_based_kwh:round(power),
    lifetime_counter_delta_kwh:round(life-previous.life)
   });
  }
  const end=new Date(startMs+3600000).toISOString();
  intervals.push({
   meter_id:null,site_id:null,window_start:start,window_end:end,
   generation_kwh:round(power),site_load_kwh:null,export_kwh:null,curtailed_kwh:0,
   eligible_surplus_kwh:0,surplus_basis:'insufficient_surplus_basis',
   surplus_basis_ok:false,quality_score:null,source:'unverified_published_inverter_hourly_ac'
  });
  previous={ms:startMs,day,daily:d,life};
 }
 const fileSha=await sha256Hex(text);
 const production=round(intervals.reduce((n,r)=>n+r.generation_kwh,0));
 const deltas=counterPairs.filter(p=>p.power_based_kwh>0);
 const meanDifference=deltas.length?round(deltas.reduce((n,p)=>n+Math.abs(p.power_based_kwh-p.lifetime_counter_delta_kwh),0)/deltas.length):null;
 const normalized={
  schema:'solarpunk.constraint.normalized_evidence.v1',
  adapter:{id:'e12-huawei-hourly-generation-context',version:'1.0.0'},
  source:{kind:'user_supplied_inverter_production_only',source_file_sha256:fileSha,source_file_bytes:size,
   local_only:true,source_authenticated:false,no_site_meter_or_grid_export:true},
  intervals,
  diagnostics:[{code:'no_independent_export_or_site_load',status:'WARNING',detail:'Inverter production alone does not establish surplus or metered grid export.'},
   {code:'resampled_inverter_power',status:'WARNING',detail:'Hourly averaged AC power multiplied by one hour is only an approximate generation quantity; grid exports cannot be inferred.'}],
  capabilities:{browser_local:true,signed:false,operator_signed:false,external_corroboration:false,
   identity:false,complete_energy_balance:false},
  summary:{interval_count:intervals.length,total_eligible_surplus_kwh:0,blocker_count:0,warning_count:2}
 };
 const evidence=await buildEvidenceEnvelope(normalized,{source_label:'Unsigned inverter AC production (not grid export)',public_source:false});
 await verifyEvidenceEnvelopeHash(evidence);
 const provenance=classifyProvenance(evidence,{});
 assert(provenance.level==='L0','source must stay L0');
 const caseId='INVERTER-E12-'+evidence.evidence_hash.slice(0,16);
 const context=await buildContextManifest({
  context_id:'resource:'+caseId+':inverter_nameplate',
  context_type:'resource_model',label:'Unverified declared inverter AC nameplate screening bound',
  source:{provider:'user declaration',source_kind:'inverter_ac_nameplate_upper_bound',
   formula:'capacity_kw * 24 * 365'},
  spatial_identity:null,temporal_semantics:{kind:'PHYSICAL_UPPER_BOUND',observed_case_window:false,expected_generation_model:false},
  values:{annual_ac_kwh:capacity*24*365,system_capacity_kw:capacity},
  boundary:'Inverter nameplate unverified; no production forecast, metered export or site load model.'
 });
 const caseManifest={
  schema:'solarpunk.constraint.case_manifest.v1',case_id:caseId,
  subject:'Unsigned inverter AC production only, no grid export or site load',
  case_type:'energy_site',spatial_identity:null,
  measurement_window:{start:intervals[0].window_start,end:intervals.at(-1).window_end},
  evidence_refs:[evidence.evidence_hash],context_refs:[context.context_id],
  default_policy_ref:{id:E7_POLICIES[1],version:'1.0.0'},
  boundaries:['Inverter generation is not metered grid export or known net surplus.',
    'Published/source local timestamps need explicit offset; source custody is not authenticated.',
    'No legal physical-energy issuance or actual project cashflow is established.']
 };
 const policies=[],decisions=[];
 for(const id of E7_POLICIES){
  const decision=await evaluateCaseDecision({caseManifest,evidenceByHash:{[evidence.evidence_hash]:evidence},
   contextsById:{[context.context_id]:context},provenance,policy:casePolicyById(id)});
  assert(decision.decision==='BLOCKED'&&decision.capacity.admitted_maximum===0,
   'generation-only source must not admit claimable surplus under any research policy');
  const receipt=buildDecisionReceipt({decision,evaluated_at:evaluatedAt,
   runtime:{package:'@solarpunk/constraint-core',package_version:'0.1.0-alpha.1',source_revision:'e12.inverter-generation-only.v1'},
   data_boundary:'Unverified generation-only inverter source, absent grid-export meter and site load.',
   raw_evidence_included:false});
  policies.push({policy:id,result:decision.decision,admitted_maximum_kwh:0,
   blocking_rules:decision.admission.blocking_rules,decision_id:decision.decision_id,receipt});
  decisions.push({policy:id,decision,receipt});
 }
 return {
  schema:E7_SCHEMA,source_type:'BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT',case_id:caseId,
  title:'Inverter AC generation — export and load not available',
  question:'Can hourly inverter production support a grid-export or surplus claim without utility export/load evidence?',
  source_record:{filename:filename.split(/[/\\]/).pop(),original_file_sha256:fileSha,
   evidence_hash:evidence.evidence_hash,evidence_intervals:rows.length,
   source_type:'UNAUTHENTICATED_INVERTER_POWER_RESAMPLED',
   observation:'Hourly AC inverter power and same-source energy counters; no separately observed site load or grid-export meter.',
   source_bytes_independently_authenticated:false,signed_operator_proven:false,
   original_eligible_surplus_kwh:0},
  support:[
   {label:'Approximate gross inverter AC production from hourly average kW',value:production,unit:'kWh',kind:'INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT'},
   {label:'Mean absolute hourly power versus lifetime-counter delta disagreement',value:meanDifference,unit:'kWh',kind:'SAME_SOURCE_CROSSCHECK_NOT_INDEPENDENT'}
  ],
  not_established:['Net surplus and utility grid export are UNKNOWN; generation must not be reinterpreted as exports.',
   'Inverter source identity, owner, signatures, time zone during DST changes and physical metering remain unverified.'],
  next_evidence:['Utility grid-export meter with explicit direction and time intervals','Measured/attested site consumption or powerflow balance',
   'Independent identity, plant nameplate, and meter/inverter custody validation'],
  model_validation:'PRODUCTION_ONLY_NO_SURPLUS_BASIS',
  input_integrity_screen:{schema:'policylab.e12_generation_context.v1',rows_checked:rows.length,
   nominal_capacity_kw:capacity,original_offset:utcOffset,
   mean_counter_discrepancy_kwh:meanDifference,same_source_counter_pair_count:counterPairs.length,
   rows_missing_hourly_counters:missingCounters,source_assurance:'L0_NOT_AUTHENTICATED',
   note:'Fixed user-selected UTC offset; split source around any DST transition; no grid-export inference.'},
  provenance_level:'L0',policies,decision_summary:'All 3 policies block because production alone has zero eligible surplus basis.',
  reproduction:{policy_core_replay_passed:true,envelope_and_model_context_hashes_verified:true,
   original_csv_sha256:fileSha},
  original_objects:{evidence,contexts:[context],case_manifest:caseManifest,provenance,policy_decisions:decisions},
  boundary:'Unsigned generation-only inverter readings. No actual export, customer loads, legal rights, energy issuance, revenue or settlement proved.'
 };
}
