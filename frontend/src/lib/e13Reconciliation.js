/** E13: deterministic time-window reconciliation for two separately L0 sources.
 * Never promotes provenance, fabricates utility custody or authorizes issuance.
 */
import {sha256Hex} from '../../../packages/constraint-core/src/workbench.js';
import {assessInverterHourlyCsv} from './e12InverterAssessment.js';
import {assessUtilityDirectionalCsv} from './e12UtilityFlowAssessment.js';

export const E13_SCHEMA='policylab.e13_cross_source_reconciliation.v1';
const PRECISION=6;
const round=v=>Number(v.toFixed(PRECISION));
// E12 inverter windows may serialize as .000Z while constraint-core normalizes to Z.
// Compare the actual UTC instants rather than string spellings.
const canonicalUtc=x=>new Date(Date.parse(x)).toISOString().replace('.000Z','Z');
const keyOf=x=>JSON.stringify([canonicalUtc(x.window_start),canonicalUtc(x.window_end)]);
const sum=(array,field)=>round(array.reduce((n,x)=>n+(x[field]||0),0));
const ensure=(value,msg)=>{if(!value)throw new Error('E13 reconciliation: '+msg);};

export async function reconcileInverterAndUtility({
 inverterText,utilityText,capacityKw,utcOffset,
 assumedSameInstallation=false,
 inverterFilename='inverter_hourly.csv',utilityFilename='utility_directions.csv',
 evaluatedAt='2026-10-20T00:00:00Z'
}={}){
 ensure(assumedSameInstallation===true,
  'explicitly declare both files refer to the same installation before comparison (the declaration is unverified)');
 ensure(typeof inverterText==='string'&&inverterText.trim()&&typeof utilityText==='string'&&utilityText.trim(),
  'both source files are required; never invent the missing meter dataset');
 const [inverter,utility]=await Promise.all([
  assessInverterHourlyCsv({text:inverterText,capacityKw,utcOffset,filename:inverterFilename,evaluatedAt}),
  assessUtilityDirectionalCsv({text:utilityText,capacityKw,filename:utilityFilename,evaluatedAt})
 ]);
 ensure(inverter.provenance_level==='L0'&&utility.provenance_level==='L0','unexpected elevated provenance');
 ensure(inverter.policies.every(x=>x.result==='BLOCKED'&&x.admitted_maximum_kwh===0),
  'gross inverter generation must never become an issuance eligible surplus');
 ensure(utility.policies.every(x=>x.policy!=='ENERGY-CASE-PILOT-005'&&x.policy!=='ENERGY-CASE-STRICT-006'||x.result==='BLOCKED'),
  'unsigned utility reading was unexpectedly admitted by PILOT/STRICT');
 const iv=inverter.original_objects.evidence.intervals;
 const uv=utility.original_objects.evidence.intervals;
 const inverterMap=new Map(iv.map(x=>[keyOf(x),x]));
 const utilityMap=new Map(uv.map(x=>[keyOf(x),x]));
 ensure(inverterMap.size===iv.length&&utilityMap.size===uv.length,'duplicate normalized windows');
 const windows=[...new Set([...inverterMap.keys(),...utilityMap.keys()])].sort();
 const rows=[];
 for(const key of windows){
  const a=inverterMap.get(key),b=utilityMap.get(key);
  const [start,end]=JSON.parse(key);
  const generated=a?.generation_kwh??null;
  const exported=b?.export_kwh??null;
  const tol=generated!==null?round(Math.max(0.05,generated*0.05)):null;
  let classification;
  if(!a)classification='UNMATCHED_UTILITY_WINDOW';
  else if(!b)classification='MISSING_UTILITY_WINDOW';
  else if(exported>generated+tol+1e-9)classification='EXPORT_OVER_GENERATION_UNDER_PV_ONLY_ASSUMPTION';
  else classification='WITHIN_DECLARED_SCREEN';
  rows.push({
   window_start:start,window_end:end,
   inverter_generation_kwh:generated,
   utility_export_kwh:exported,
   difference_export_minus_generation_kwh:generated===null||exported===null?null:round(exported-generated),
   screened_excess_tolerance_kwh:tol,
   classification
  });
 }
 const comparable=rows.filter(x=>x.inverter_generation_kwh!==null&&x.utility_export_kwh!==null);
 const contradictory=comparable.filter(x=>x.classification==='EXPORT_OVER_GENERATION_UNDER_PV_ONLY_ASSUMPTION');
 const noUtility=rows.filter(x=>x.classification==='MISSING_UTILITY_WINDOW');
 const noInverter=rows.filter(x=>x.classification==='UNMATCHED_UTILITY_WINDOW');
 const comparedMwh=sum(comparable,'inverter_generation_kwh')/1000;
 const matchedGeneration=sum(comparable,'inverter_generation_kwh');
 const matchedExport=sum(comparable,'utility_export_kwh');
 // No rating or causal fit is reported when timing or identity is missing.
 const status=noUtility.length||noInverter.length?'INCOMPLETE_TIME_ALIGNMENT'
  :contradictory.length?'PV_ONLY_BALANCE_CONFLICT':'CONSISTENT_WITH_SCREEN_ONLY';
 const diagnostics=[
  ...(noUtility.length?[{code:'MISSING_UTILITY_WINDOWS',severity:'BLOCK',count:noUtility.length}]:[]),
  ...(noInverter.length?[{code:'UNMATCHED_UTILITY_WINDOWS',severity:'BLOCK',count:noInverter.length}]:[]),
  ...(contradictory.length?[{code:'EXCESS_EXPORT_UNDER_PV_ONLY_ASSUMPTION',severity:'BLOCK',count:contradictory.length}]:[]),
  {code:'UNAUTHENTICATED_SAME_SITE_DECLARATION',severity:'LIMIT',count:1},
  {code:'UNKNOWN_STORAGE_IMPORT_AND_GRID_TOPOLOGY',severity:'LIMIT',count:1}
 ];
 const summary={
  status,inverter_intervals:iv.length,utility_intervals:uv.length,
  compared_intervals:comparable.length,
  complete_overlap:comparable.length===iv.length&&comparable.length===uv.length,
  unmatched_utility_windows:noInverter.length,
  missing_utility_windows:noUtility.length,screen_conflict_windows:contradictory.length,
  compared_inverter_generation_kwh:matchedGeneration,
  compared_utility_export_kwh:matchedExport,
  matched_export_as_fraction_of_generation:matchedGeneration>0?round(matchedExport/matchedGeneration):null,
  matched_generation_mwh:round(comparedMwh),
  approximate_total_inverter_generation_kwh:sum(iv,'generation_kwh'),
  observed_utility_export_kwh_as_declared:sum(uv,'export_kwh')
 };
 const replayInputs={
  schema:E13_SCHEMA,inverter_original_sha256:inverter.source_record.original_file_sha256,
  inverter_envelope_hash:inverter.source_record.evidence_hash,
  utility_original_sha256:utility.source_record.raw_native_file_sha256,
  utility_normalized_sha256:utility.source_record.normalized_file_sha256,
  utility_envelope_hash:utility.source_record.evidence_hash,
  declared_capacity_kw:Number(capacityKw),utc_offset:utcOffset,
  user_declared_same_installation:true,
  alignment_rule:'exact_canonical_utc_start_and_end',
  tolerance_rule:'max_0.05_kwh_or_5_percent_of_generated',
  source_relationship_cryptographically_proven:false,
  evaluation:summary,diagnostics,window_checks:rows
 };
 const reconciliation_sha256=await sha256Hex(replayInputs);
 return {
  schema:E13_SCHEMA,assessment_id:'E13-'+reconciliation_sha256.slice(0,20),
  reconciliation_sha256,
  label:'Research-only two-source comparison',
  summary,
  source_fingerprints:{
   inverter_native_sha256:inverter.source_record.original_file_sha256,
   utility_native_sha256:utility.source_record.raw_native_file_sha256,
   utility_canonical_sha256:utility.source_record.normalized_file_sha256,
   inverter_evidence_hash:inverter.source_record.evidence_hash,
   utility_evidence_hash:utility.source_record.evidence_hash
  },
  single_source_policy_decisions:{
   inverter:inverter.policies.map(p=>({policy:p.policy,result:p.result,decision_id:p.decision_id})),
   utility:utility.policies.map(p=>({policy:p.policy,result:p.result,decision_id:p.decision_id}))
  },
  provenance_level:'L0',assurance_increase:false,
  joint_issuance_authority:false,
  actual_joint_policy_execution_performed:false,
  claimed_same_site_independently_verified:false,
  real_utility_operator_authenticated:false,
  samples_external_independence_established:false,
  diagnostics,
  window_checks:rows,
  boundary:'Unverified source pairing + user-entered PV-only topology. Time alignment and non-excess export are screening consistency, NOT authenticated site connection, proof of PV-origin grid export, signed measurement, issuance or revenue.',
  next_evidence:['Authenticate both custodian identities and their common installation/site/channel relation.',
   'Reconcile storage, imports, onsite load and DC/AC losses with a signed single-line energy balance.',
   'Confirm interval boundaries and original inverter logger average-power semantics against independent meter intervals.',
   'Obtain a genuine independently published utility statement or signed settlement data rather than a modeled export companion.']
 };
}

export function portableE13Report(report,{includeWindows=false}={}){
 ensure(report?.schema===E13_SCHEMA,'invalid reconciliation report');
 const {window_checks,...other}=report;
 return {...other,window_checks:includeWindows?window_checks:[],
  window_checks_withheld_for_privacy:!includeWindows,
  raw_source_files_included:false};
}

export function makeE13Brief(report){
 ensure(report?.schema===E13_SCHEMA,'invalid reconciliation report');
 const s=report.summary;
 return [
  '# Policy Lab — E13 cross-source reconciliation',
  '',
  '**L0 research check, not a signed utility/inverter meter certificate.**',
  '',
  'Status: **'+s.status+'**',
  '',
  '| Source pairing check | Result |','|---|---:|',
  '| Inverter intervals | '+s.inverter_intervals+' |',
  '| Utility export intervals | '+s.utility_intervals+' |',
  '| Exact UTC windows compared | '+s.compared_intervals+' |',
  '| Utility windows without inverter | '+s.unmatched_utility_windows+' |',
  '| Inverter windows without utility | '+s.missing_utility_windows+' |',
  '| Export above generation under PV-only assumption | '+s.screen_conflict_windows+' |',
  '| Approx inverter generation in matched windows (kWh) | '+s.compared_inverter_generation_kwh+' |',
  '| Declared utility export in matched windows (kWh) | '+s.compared_utility_export_kwh+' |',
  '',
  'Inverter raw SHA-256: `'+report.source_fingerprints.inverter_native_sha256+'`',
  'Utility raw SHA-256: `'+report.source_fingerprints.utility_native_sha256+'`',
  'Reconciliation SHA-256: `'+report.reconciliation_sha256+'`',
  '',
  '## Why this does not establish source truth',
  '',
  report.boundary,
  '',
  'Even a perfect overlap does not prove that files came from independent operators or the same installation. A mismatch may instead indicate storage/imports, timing conventions, auxiliary generation, or mislabeled data. The original Policy Lab decisions are source-specific; **no combined energy issuance decision is generated**.',
  '',
  '## What to verify next',
  '',
  ...report.next_evidence.map(x=>'- '+x),
  ''
 ].join('\n');
}
