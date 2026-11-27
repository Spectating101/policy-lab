/** Independent Ausgrid source-family typed channels research assessment.
 * GG, GC, CL are separate GROSS meter categories, not net grid export.
 * No conversion of (GG-GC) to an export meter or REC entitlement.
 */
import {parseCsv,normalizeHeader} from '../../../packages/constraint-core/src/csv.js';
import {buildEvidenceEnvelope,verifyEvidenceEnvelopeHash,sha256Hex,canonicalTimestamp,
  buildContextManifest,casePolicyById,evaluateCaseDecision,buildDecisionReceipt,
  classifyProvenance} from '../../../packages/constraint-core/src/workbench.js';
import {E7_POLICIES,E7_SCHEMA} from './e7ExternalAssessment.js';
import {verifyKnownResearchExtract} from '../../../packages/constraint-core/src/known-source-pins.js';
const FIELDS=['customer_id','window_start','window_end','gross_generation_kwh',
  'general_consumption_kwh','controlled_load_kwh'];
const require=(v,m)=>{if(!v)throw Error('Ausgrid gross-meter adapter: '+m)};
const numeric=(v,name)=>{
 require(v!==null&&v!==undefined&&String(v).trim()!=='',name+' must not be blank');
 const n=Number(v);require(Number.isFinite(n)&&n>=0,name+' must be nonnegative finite');
 return n;
};
const round=x=>Math.round(x*1e6)/1e6;
export async function assessAusgridGrossMeterCsv({
 text,capacityKw,sourceReferenceId,filename='ausgrid_gross_channel_extract.csv',
 evaluatedAt='2026-10-21T00:00:00.000Z'}={}){
 require(typeof text==='string'&&text.length>0,'CSV required');
 require(new TextEncoder().encode(text).length<=2e6,'2 MB max');
 const {headers,rows}=parseCsv(text);
 require(rows.length>=2&&rows.length<=10000,'2–10000 rows required');
 const mapped=headers.map(normalizeHeader);
 require(mapped.length===FIELDS.length&&new Set(mapped).size===FIELDS.length &&
   FIELDS.every(x=>mapped.includes(x)),'only 6 exact gross-meter channel fields permitted');
 const field=Object.fromEntries(FIELDS.map(f=>[f,headers[mapped.indexOf(f)]]));
 const capacity=numeric(capacityKw,'declared generator capacity kW');
 require(capacity>0&&capacity<1_000_000,'positive capacity required');
 require(typeof filename==='string'&&filename.length<201,'filename too long');
 const rawSha=await sha256Hex(text);
 const pin=sourceReferenceId===undefined?null:verifyKnownResearchExtract({
   referenceId:sourceReferenceId,family:'AUSGRID_GROSS',actualSha256:rawSha});
 const normalizedIntervals=[],totals={GG:0,GC:0,CL:0};
 let id=null,prior=null;
 for(const [i,row] of rows.entries()){
  const line='row '+(i+2);
  const cid=String(row[field.customer_id]??'').trim();
  require(/^[a-zA-Z0-9_-]{1,48}$/.test(cid),'unsafe customer identifier '+line);
  if(id===null)id=cid;else require(id===cid,'mixed customer IDs '+line);
  const start=String(row[field.window_start]??'');
  const end=String(row[field.window_end]??'');
  require(/T\d\d:\d\d:\d\d[+]10:00$/.test(start)&&
    /T\d\d:\d\d:\d\d[+]10:00$/.test(end),
    'expected explicit AEST +10:00 July source interval '+line);
  const from=canonicalTimestamp(start,line+' start');
  const to=canonicalTimestamp(end,line+' end');
  const x=Date.parse(from),y=Date.parse(to);
  require(Number.isFinite(x)&&Number.isFinite(y)&&y-x===30*60*1000,
    'each interval must be exactly 30 minutes '+line);
  if(prior!==null)require(x===prior,'unique contiguous 30-minute timestamps required '+line);
  prior=y;
  const gg=numeric(row[field.gross_generation_kwh],line+' GG');
  const gc=numeric(row[field.general_consumption_kwh],line+' GC');
  const cl=numeric(row[field.controlled_load_kwh],line+' CL');
  require(gg<=capacity*0.5*1.1+1e-9,line+' gross generation exceeds declared 30-minute nameplate');
  totals.GG+=gg;totals.GC+=gc;totals.CL+=cl;
  normalizedIntervals.push({
   meter_id:null,site_id:null,window_start:from,window_end:to,
   generation_kwh:round(gg),site_load_kwh:null,export_kwh:null,curtailed_kwh:0,
   eligible_surplus_kwh:0,surplus_basis:'gross_generation_not_net_export',
   surplus_basis_ok:false,quality_score:null,source:'ausgrid_separate_gg_gc_cl_gross_meter'
  });
 }
 for(const k of Object.keys(totals))totals[k]=round(totals[k]);
 const data={schema:'solarpunk.constraint.normalized_evidence.v1',
   adapter:{id:'value-v2-ausgrid-gross-meter-no-export',version:'1.0.0'},
   source:{kind:'self_declared_ausgrid_format_gross_meter_channels',source_file_sha256:rawSha,
     source_file_bytes:new TextEncoder().encode(text).length,local_only:true,
     source_authenticated:false,source_channels:['GG','GC','CL'],
     no_independent_net_export_channel:true,customer_id_not_mapped_to_owner:true,
     ...(pin?{frozen_extract_reference:pin}: {})},
   intervals:normalizedIntervals,
   diagnostics:[{code:'separate_gross_meter_channels_not_net_export',status:'WARNING',
     detail:'GG gross PV production, GC general and CL controlled consumption are not an independent net export reading.'}],
   capabilities:{browser_local:true,signed:false,operator_signed:false,
     external_corroboration:false,identity:false,complete_energy_balance:false},
   summary:{interval_count:rows.length,total_eligible_surplus_kwh:0,blocker_count:0,warning_count:1}
 };
 const evidence=await buildEvidenceEnvelope(data,{source_label:'Unverified Ausgrid-style GG GC CL separate gross-meter channels',public_source:false});
 await verifyEvidenceEnvelopeHash(evidence);
 const provenance=classifyProvenance(evidence,{});
 require(provenance.level==='L0','source should remain L0');
 const caseId='AUSGRID-V2-'+evidence.evidence_hash.slice(0,16);
 const context=await buildContextManifest({
  context_id:'resource:'+caseId+':generator_nameplate',
  context_type:'resource_model',label:'Source-declared generator capacity screening only',
  source:{provider:'User/source declared capacity column (unauthenticated by Policy Lab)',
   source_kind:'gross_meter_generator_capacity_upper_bound',
   formula:'capacity_kw * 24 * 365'},
  spatial_identity:null,
  temporal_semantics:{kind:'PHYSICAL_UPPER_BOUND',observed_case_window:false,expected_generation_model:false},
  values:{annual_ac_kwh:capacity*24*365,system_capacity_kw:capacity},
  boundary:'Capacity is source-declared and unverified; no independently observed net export, surplus or rights.'
 });
 const caseManifest={schema:'solarpunk.constraint.case_manifest.v1',case_id:caseId,
   subject:'Separate gross PV generation, general and controlled consumption channels; no export meter',
   case_type:'energy_site',spatial_identity:null,
   measurement_window:{start:normalizedIntervals[0].window_start,
    end:normalizedIntervals.at(-1).window_end},
   evidence_refs:[evidence.evidence_hash],context_refs:[context.context_id],
   default_policy_ref:{id:E7_POLICIES[1],version:'1.0.0'},
   boundaries:['GG generation and GC/CL consumption are separate gross-metered channels.',
    'No independently measured net export, physical self-consumption or certificate rights.',
    'Customer IDs are deidentified; no independently verified identity or meter custody.']
 };
 const policies=[],decisions=[];
 for(const policy of E7_POLICIES){
  const decision=await evaluateCaseDecision({caseManifest,
   evidenceByHash:{[evidence.evidence_hash]:evidence},
   contextsById:{[context.context_id]:context},provenance,policy:casePolicyById(policy)});
  require(decision.decision==='BLOCKED'&&decision.capacity.admitted_maximum===0,
    'gross-meter separate channels must not admit net surplus');
  const receipt=buildDecisionReceipt({decision,evaluated_at:evaluatedAt,
   runtime:{package:'@solarpunk/constraint-core',package_version:'0.1.0-alpha.1',source_revision:'value_v2_ausgrid_gross_channels.v1'},
   data_boundary:'Published GG/GC/CL gross meter channels. Neither independently measured export nor eligible surplus.',
   raw_evidence_included:false});
  policies.push({policy,result:decision.decision,admitted_maximum_kwh:0,
   blocking_rules:decision.admission.blocking_rules,decision_id:decision.decision_id,receipt});
  decisions.push({policy,decision,receipt});
 }
 return {schema:E7_SCHEMA,source_type:'AUSGRID_STYLE_GROSS_METER_CHANNELS_L0_UNVERIFIED',
   case_id:caseId,title:'Gross generation and general/controlled consumption — no net export meter',
   question:'Do Ausgrid GG, GC and CL channels prove grid-export or surplus eligibility?',
   source_record:{filename:filename.split(/[/\\]/).pop(),original_file_sha256:rawSha,
    evidence_hash:evidence.evidence_hash,evidence_intervals:rows.length,
    source_type:'UNVERIFIED_GROSS_METER_CHANNELS_NOT_EXPORT',
    observation:'Separate 30-minute GG PV gross generation, GC general consumption, CL controlled consumption; no independently recorded export channel.',
    original_customer_id_pseudonymous:id,source_bytes_independently_authenticated:false,
    signed_operator_proven:false,original_eligible_surplus_kwh:0,
    ...(pin?{frozen_extract_reference:pin}: {})},
   support:[
    {label:'Observed gross PV generation (GG)',value:totals.GG,unit:'kWh',kind:'GROSS_PV_GENERATION_NOT_NET_EXPORT'},
    {label:'Observed general consumption (GC)',value:totals.GC,unit:'kWh',kind:'GENERAL_CONSUMPTION_NOT_NET_GRID_IMPORT'},
    {label:'Observed controlled-load consumption (CL)',value:totals.CL,unit:'kWh',kind:'CONTROLLED_CONSUMPTION_SEPARATE_CHANNEL'}
   ],
   not_established:[
    'There is NO independently reported net grid-export channel: GG minus GC, with or without CL, does not prove exports.',
    'Actual self-consumption and certificate/financial rights are not established by these gross-meter channels.',
    'The customer site, instrument calibration, installation ownership and custodian signatures are not independently authenticated.'
   ],
   next_evidence:[
    'Separate directional grid-export meter with comparable half-hour intervals and meter identity.',
    'Verified metering configuration and operator authority for interpreting gross vs net registers.',
    'Authenticated site and meter custody, applicable eligibility rules and certificate registry evidence.'
   ],
   model_validation:'SEPARATE_GROSS_METER_CHANNELS_ONLY_NOT_EXPORT',
   input_integrity_screen:{schema:'policylab.ausgrid_gross_channel_check.v1',
    rows_checked:rows.length,interval_minutes:30,
    nominal_capacity_kw:capacity,capacity_provided_by_publisher_unverified:true,
    consumed_channels:['GG','GC','CL'],source_assurance:'L0_NOT_AUTHENTICATED',
    ...(pin?{frozen_extract_reference:pin}: {})},
   provenance_level:'L0',policies,decision_summary:'3/3 BLOCK: no separately measured export or surplus.',
   reproduction:{policy_core_replay_passed:true,
    envelope_and_model_context_hashes_verified:true,original_csv_sha256:rawSha},
   original_objects:{evidence,contexts:[context],case_manifest:caseManifest,provenance,
    policy_decisions:decisions},
   boundary:'Ausgrid-style separate gross-meter channels, L0 regardless of declared publisher. Actual origin/custody, net export, legal issuance and settlement unverified.'
 };
}
