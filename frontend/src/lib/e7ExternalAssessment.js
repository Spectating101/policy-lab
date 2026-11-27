/** E7 — common, browser-and-Node evaluator of external case specimens and
 * user-supplied interval CSV. Uses the EXISTING Policy Lab constraint core.
 * The archived path re-evaluates source-pinned decisions but does not execute
 * Python engines or authenticate external-source ownership in-browser.
 */
import {
  buildContextManifest,buildDecisionReceipt,buildEvidenceEnvelope,canonicalTimestamp,casePolicyById,
  classifyProvenance,evaluateCaseDecision,hashCaseManifest,hashContextManifest,
  hashDecisionResultBody,normalizeGenericCsv,sha256Hex,verifyEvidenceEnvelopeHash
} from '../../../packages/constraint-core/src/workbench.js';
import {autoMapColumns,parseCsv} from '../../../packages/constraint-core/src/csv.js';
import {validateE10CsvInput} from './e10CsvIntegrity.js';
import {makeClaimReadinessMatrix} from './claimReadinessMatrix.js';

export const E7_SCHEMA='policylab.external_evidence_review.v1';
export const E7_POLICIES=Object.freeze([
 'LAB-CASE-OPEN-004','ENERGY-CASE-PILOT-005','ENERGY-CASE-STRICT-006'
]);
export const CASE_DESCRIPTORS=Object.freeze({
 e6c:{title:'2025 German solar economics',
  classification:'MODELED_HISTORICAL_REANALYSIS',
  practical_question:'Can historical weather and national spot prices establish an actual solar project return?',
  observation:'2025 German hourly spot prices and reconstructed ERA5 grid weather (not observed site production).',
  failure:'No named plant, signed energy measurement, project tariffs, actual operating expenses or contract receipts.',
  next:['Site-identifiable plant output and equipment inventory','Actual PPA/EEG statements, financing and invoices','Independent weather calibration on withheld operating periods'],
  source_access:'Original ERA5, SMARD and model-code byte-level verification requires the standalone E6c source CLI.',
  technical_claims:d=>[
   {label:'Weather-driven modeled annual PV energy',value:d.inspection.solar.pv_energy_kwh,unit:'kWh',kind:'MODELED_ONLY'},
   {label:'2025 PV-model weighted wholesale price',value:d.inspection.solar.pv_price_weighted_eur_mwh,unit:'EUR/MWh',kind:'MODELED_SPOT_EXPOSURE'},
   {label:'Simple fixed-charge PV cost estimate',value:d.inspection.finance.simple_fcr_cost_eur_mwh,unit:'EUR/MWh',kind:'ILLUSTRATIVE_COST'},
  ]},
 e6d:{title:'Two Romanian inverter installations',
  classification:'UNVERIFIED_SOURCE_WITH_FAILED_UNCALIBRATED_MODEL_FIT',
  practical_question:'Does generic PVWatts agree with independently published 2025 inverter outputs?',
  observation:'Published hourly inverter AC data and same-source daily energy counters at two anonymized sites.',
  failure:'Generic PVWatts underpredicts; exact installed DC size, orientation, logger timing and independent instrument signature are unavailable.',
  next:['Original array design, panel count and tilt/azimuth','Instrument custody and verified inverter timestamp convention','Repeat an independently specified physical model on new unexamined months'],
  source_access:'Original outside Git original files and frozen comparison are independently verifiable via E6d Python/Node scripts.',
  technical_claims:d=>[
   {label:'Site A June source inverter energy',value:d.comparison_metrics.find(x=>x.site==='a'&&x.month==='2025-06'&&x.scenario==='generic_fixed_20deg_south').measured_kwh,unit:'kWh',kind:'PUBLISHED_INVERTER_OUTPUT_UNATTESTED'},
   {label:'Same case generic model energy bias',value:d.comparison_metrics.find(x=>x.site==='a'&&x.month==='2025-06'&&x.scenario==='generic_fixed_20deg_south').energy_bias_pct,unit:'%',kind:'MODEL_FIT_FAILED'},
  ]},
 e6e:{title:'PVDAQ 2020 sensor-conditioned conversion',
  classification:'CONDITIONAL_SENSOR_ASSISTED_MODEL_FIT',
  practical_question:'Can a fixed electrical converter reproduce site power with observed POA irradiance and cell temperature?',
  observation:'Original DOE/OEDI research-site POA irradiance, module temperature and AC power at matched minutes.',
  failure:'A narrow measured-sensor-conditioned one-week pass is not independent weather forecasting, signed energy export or cashflow.',
  next:['External non-site weather with precommitted season holdout','Other documented installation and measured output','Authenticated metering rights before issuance'],
  source_access:'PVDAQ original partition hashes and source sensor row extracts are verified by the E6e CLI; in-browser review checks object and decision identities.',
  technical_claims:d=>[
   {label:'2020 fixed-loss sensor-assisted energy bias',value:d.quality.holdout_2020.fixed_models.pvwatts_reference_14pct_losses.signed_energy_bias_pct,unit:'%',kind:'CONDITIONAL_RESEARCH_PASS'},
   {label:'2020 sensor-assisted daylight MAE',value:d.quality.holdout_2020.fixed_models.pvwatts_reference_14pct_losses.daylight_mae_w,unit:'W',kind:'CONDITIONAL_RESEARCH_PASS'},
  ]},
 e6f:{title:'PVDAQ 2020 weather-only season holdout',
  classification:'FAILED_EXTERNAL_WEATHER_SEASON_HOLDOUT',
  practical_question:'Does an external reconstructed-weather model generalize to an untouched seasonal test?',
  observation:'September 2020 original DOE PVDAQ AC target records; independent ERA5 historical reanalysis is the model input.',
  failure:'Primary frozen September energy bias exceeds the precommitted 15% screening threshold.',
  next:['Different untouched season or second physical site','Independently justified irradiance transposition/temperature inputs','Prospective weather forecast evaluation (ERA5 is retrospective)'],
  source_access:'Original weather, AC-minute extracts, daily Parquet SHA and frozen protocol are checked via the E6f CLI.',
  technical_claims:d=>[
   {label:'Previously seen June weather-only energy bias',value:d.comparison.june_seen_2020.fixed_loss_reference.signed_energy_bias_pct,unit:'%',kind:'SEEN_COMPARATOR'},
   {label:'September untouched season energy bias',value:d.comparison.september_unseen_2020.fixed_loss_reference.signed_energy_bias_pct,unit:'%',kind:'HELDOUT_FAILED'},
   {label:'September source AC minute coverage',value:d.comparison.september_unseen_2020.fixed_loss_reference.observed_fraction*100,unit:'%',kind:'SOURCE_COVERAGE'},
  ]}
});

const ensure=(x,m)=>{if(!x)throw new Error('E7 evidence review: '+m)};
const sha64=/^[0-9a-f]{64}$/;
export function canonicalExternalCase(snapshot,id){
 ensure(CASE_DESCRIPTORS[id],'unknown frozen research case '+id);
 ensure(snapshot&&typeof snapshot==='object','missing archived research case');
 const evidence=snapshot.research_evidence||snapshot.source_evidence||snapshot.evidence;
 const rows=snapshot.policy_decisions||snapshot.evaluated_policies;
 ensure(evidence?.evidence_hash&&Array.isArray(snapshot.contexts)&&Array.isArray(rows),
  'missing required actual EvidenceEnvelope / contexts / policy decisions');
 ensure(rows.length===E7_POLICIES.length&&rows.every(x=>E7_POLICIES.includes(x.policy)),
  'incomplete canonical policy population');
 ensure(snapshot.case_manifest?.evidence_refs?.includes(evidence.evidence_hash),
  'case does not reference its evidence');
 ensure(snapshot.contexts.length>=1&&snapshot.contexts.every(x=>snapshot.case_manifest.context_refs.includes(x.context_id)),
  'case context references incomplete');
 return {evidence,contexts:snapshot.contexts,provenance:snapshot.provenance,
  caseManifest:snapshot.case_manifest,policyRows:rows};
}
export async function inspectArchivedExternalCase(snapshot,id){
 const {evidence,contexts,provenance,caseManifest,policyRows}=canonicalExternalCase(snapshot,id);
 ensure(sha64.test(evidence.evidence_hash),'invalid source evidence hash syntax');
 await verifyEvidenceEnvelopeHash(evidence);
 await hashCaseManifest(caseManifest);
 for(const context of contexts)ensure(context.context_hash===await hashContextManifest(context),
  'modeled context hash mismatch '+context.context_id);
 const contextMap=Object.fromEntries(contexts.map(c=>[c.context_id,c]));
 const sourceLevel=classifyProvenance(evidence,{}).level;
 ensure(sourceLevel==='L0'&&provenance.level==='L0',
  'archived modeled/unverified source unexpectedly promoted above research provenance');
 const decisions=[];
 for(const idOfPolicy of E7_POLICIES){
  const row=policyRows.find(r=>r.policy===idOfPolicy);
  ensure(row,'policy missing '+idOfPolicy);
  ensure(row.decision.decision_id===await hashDecisionResultBody(row.decision),
   'stored decision hash changed for '+idOfPolicy);
  const policy=casePolicyById(idOfPolicy);
  const independentlyReevaluated=await evaluateCaseDecision({
    caseManifest,evidenceByHash:{[evidence.evidence_hash]:evidence},contextsById:contextMap,
    provenance,policy
  });
  ensure(independentlyReevaluated.decision_id===row.decision.decision_id,
   'stored decision differs from independent core replay '+idOfPolicy);
  ensure(row.receipt.decision_id===row.decision.decision_id &&
   row.receipt.result===row.decision.decision,'stored receipt/result does not match decision');
  ensure(row.decision.decision==='BLOCKED'&&row.decision.capacity.admitted_maximum===0,
   'research evidence unexpectedly admitted physical energy claim');
  decisions.push({
   policy:idOfPolicy,result:row.decision.decision,
   admitted_maximum_kwh:0,
   blocking_rules:row.decision.admission.blocking_rules,
   decision_id:row.decision.decision_id,
   receipt:row.receipt
  });
 }
 const d=CASE_DESCRIPTORS[id];
 return {
  schema:E7_SCHEMA,source_type:'FROZEN_EXTERNAL_RESEARCH_SPECIMEN',case_id:id,
  title:d.title,question:d.practical_question,
  source_record:{evidence_hash:evidence.evidence_hash,
    identity_verified:true,source_bytes_independently_refetched_in_browser:false,
    external_owner_or_instrument_certified:false,
    evidence_intervals:evidence.summary.interval_count,
    source_type:d.classification,observation:d.observation},
  support:d.technical_claims(snapshot),
  not_established:[d.failure,
   'Independent signed physical-energy issuance authority, actual project cash receipts and financial returns are not established.'],
  next_evidence:d.next,
  model_validation:d.classification,
  provenance_level:sourceLevel,
  policies:decisions,
  decision_summary:'All three original policies BLOCKED at zero eligible physical kWh.',
  reproduction:{policy_core_replay_passed:true,
    envelope_and_model_context_hashes_verified:true,
    original_source_and_python_reexecution_required:true,
    detailed_method:d.source_access},
  original_objects:{evidence,contexts,case_manifest:caseManifest,provenance,policy_decisions:policyRows},
  boundary:'Reproduction of archived decision hashes is NOT independent attestation of external source truth, site ownership or realized financial claims.'
 };
}
export async function assessLocalCsv({
 text,capacityKw,filename='local-intervals.csv',
 evaluatedAt='2026-10-20T00:00:00Z'
}={}){
 ensure(typeof text==='string'&&text.length>0,'supply interval CSV text');
 const bytes=new TextEncoder().encode(text);
 ensure(bytes.length<=2_000_000,'CSV exceeds browser-local 2 MB limit');
 const {headers,rows}=parseCsv(text);
 ensure(rows.length>=2&&rows.length<=10000,'provide between 2 and 10000 interval rows');
 const mapping=autoMapColumns(headers);
 ensure(mapping.timestamp&&mapping.window_end,'CSV needs timestamp/window_start AND window_end');
 ensure(mapping.export_kwh||(mapping.generation_kwh&&mapping.site_load_kwh),
  'CSV requires export_kwh OR generation_kwh plus site_load_kwh');
 for(const [i,row] of rows.entries()){
  const start=canonicalTimestamp(row[mapping.timestamp],'row '+(i+2)+' window_start');
  const end=canonicalTimestamp(row[mapping.window_end],'row '+(i+2)+' window_end');
  ensure(Date.parse(end)>Date.parse(start),'row '+(i+2)+' interval end must be later than start');
  for(const key of ['generation_kwh','site_load_kwh','export_kwh','curtailed_kwh','quality_score']){
   const column=mapping[key];
   if(!column)continue;
   const value=String(row[column]??'').trim();
   ensure(value===''||Number.isFinite(Number(value)),
    'row '+(i+2)+' '+column+' contains an invalid number');
  }
 }
 const capacity=Number(capacityKw);
 ensure(Number.isFinite(capacity)&&capacity>0&&capacity<=1_000_000,
  'declare a positive nameplate capacity in kW (at most 1000000)');
 ensure(typeof filename==='string'&&filename.length<=200,'invalid filename');
 // Adversarial intake screen: never silently treat contradictory unsigned readings
 // as plausible simulated evidence under the permissive OPEN research policy.
 const integrity=validateE10CsvInput({headers,rows,mapping,capacityKw:capacity});
 const normalized=normalizeGenericCsv(text,mapping);
 ensure(normalized.intervals.length===rows.length,
  'invalid rows were dropped; correct CSV before assessment');
 ensure(!normalized.diagnostics.some(x=>x.status==='BLOCK'||x.status==='ERROR'),
  'CSV has blocking diagnostics: '+normalized.diagnostics.map(x=>x.code).join(','));
 const fileSha=await sha256Hex(text);
 normalized.source={kind:'user_supplied_interval_csv',local_only:true,
  source_file_sha256:fileSha,source_file_bytes:bytes.length,
  no_operator_attestation:true};
 normalized.capabilities={...normalized.capabilities,
  signed:false,operator_signed:false,cryptographically_verified:false,external_corroboration:false};
 const evidence=await buildEvidenceEnvelope(normalized,{
  source_label:'Browser-local unsigned interval CSV',public_source:false});
 await verifyEvidenceEnvelopeHash(evidence);
 const provenance=classifyProvenance(evidence,{});
 ensure(provenance.level==='L0','self-supplied CSV incorrectly promoted to trusted source');
 const caseId='LOCAL-E7-'+evidence.evidence_hash.slice(0,16);
 const context=await buildContextManifest({
  context_id:'resource:'+caseId+':nameplate',
  context_type:'resource_model',
  label:'User-declared non-predictive nameplate upper bound',
  source:{provider:'user declaration',source_kind:'nameplate_physical_upper_bound',
   formula:'capacity_kw * 24 * 365'},
  spatial_identity:null,
  temporal_semantics:{kind:'PHYSICAL_UPPER_BOUND',observed_case_window:false,expected_generation_model:false},
  values:{annual_ac_kwh:capacity*24*365,system_capacity_kw:capacity},
  boundary:'User-entered upper bound only, not observed or predicted generation.'});
 const start=Math.min(...evidence.intervals.map(x=>Date.parse(x.window_start)));
 const end=Math.max(...evidence.intervals.map(x=>Date.parse(x.window_end)));
 ensure(Number.isFinite(start)&&Number.isFinite(end)&&end>start,'invalid source timestamp range');
 const caseManifest={
  schema:'solarpunk.constraint.case_manifest.v1',
  case_id:caseId,subject:'User-provided local interval data',case_type:'energy_site',
  spatial_identity:null,
  measurement_window:{start:new Date(start).toISOString(),end:new Date(end).toISOString()},
  evidence_refs:[evidence.evidence_hash],context_refs:[context.context_id],
  default_policy_ref:{id:E7_POLICIES[1],version:'1.0.0'},
  boundaries:['CSV was uploaded locally without an independently authenticated operator or meter signature.',
   'A lab research-policy admission is not legal authorization to issue electricity or financial instruments.',
   'Nameplate capacity is declared, not independently measured.']};
 const comparisons=[];
 const originalDecisions=[];
 for(const policyId of E7_POLICIES){
  const policy=casePolicyById(policyId);
  const decision=await evaluateCaseDecision({
   caseManifest,evidenceByHash:{[evidence.evidence_hash]:evidence},
   contextsById:{[context.context_id]:context},provenance,policy});
  const replay=await evaluateCaseDecision({
   caseManifest,evidenceByHash:{[evidence.evidence_hash]:evidence},
   contextsById:{[context.context_id]:context},provenance,policy});
  ensure(replay.decision_id===decision.decision_id,'local CSV decision nondeterministic');
  const receipt=buildDecisionReceipt({
   decision,evaluated_at:evaluatedAt,
   runtime:{package:'@solarpunk/constraint-core',package_version:'0.1.0-alpha.1',
    source_revision:'e7.browser-local-review.v1'},
   data_boundary:'Unsigned locally supplied CSV, not audited source/operator custody. Browser-local research-only policy decision.',
   raw_evidence_included:false});
  originalDecisions.push({policy:policyId,decision,receipt});
  comparisons.push({policy:policyId,result:decision.decision,
   admitted_maximum_kwh:decision.decision==='ADMIT_WITH_LIMIT'?decision.capacity.admitted_maximum:0,
   blocking_rules:decision.admission.blocking_rules,
   decision_id:decision.decision_id,receipt});
 }
 return {
  schema:E7_SCHEMA,source_type:'BROWSER_LOCAL_UNSIGNED_CSV',
  case_id:caseId,title:'Browser-local interval CSV',
  question:'Which energy quantities can the declared research policies support, given only unsigned user-provided intervals?',
  source_record:{filename:filename.split(/[/\\]/).pop(),original_file_sha256:fileSha,
   evidence_hash:evidence.evidence_hash,evidence_intervals:evidence.summary.interval_count,
   original_eligible_surplus_kwh:evidence.summary.total_eligible_surplus_kwh,
   source_bytes_independently_authenticated:false,
   signed_operator_proven:false,source_type:'UNAUTHENTICATED_SELF_SUPPLIED'},
  support:[{label:'Derived potential energy surplus from the uploaded rows',
   value:evidence.summary.total_eligible_surplus_kwh,unit:'kWh',kind:'DATA_DERIVED_NOT_METER_ATTESTED'}],
  not_established:['Source truth, device signatures and operator control are not established.',
   'A lab demonstration admission does not grant legal claim rights, financial revenue or issuance authority.'],
  next_evidence:['Operator-origin signed meter/inverter export','Independently verified installation and instrument identifiers',
   'Corroborated export or settlement record and verifiable chain of custody'],
  model_validation:'NO_PHYSICAL_MODEL_IN_THIS_CSV_RUN',
  input_integrity_screen:integrity,
  provenance_level:'L0',policies:comparisons,
  decision_summary:'Policy Lab compares declared research rules only; L0 self-supplied source is not an actual trusted meter.',
  reproduction:{policy_core_replay_passed:true,envelope_and_model_context_hashes_verified:true,
   original_csv_sha256:fileSha},
  original_objects:{evidence,contexts:[context],case_manifest:caseManifest,provenance,policy_decisions:originalDecisions},
  boundary:'Browser-local unsigned file. A lab policy may admit in simulation but no energy issuance, redemption, legal entitlement or real project income is established.'
 };
}
export function portableE7Report(review,{includeEvidence=false}={}){
 const {original_objects,...plain}=review;
 const readiness=makeClaimReadinessMatrix(review);
 return {
  ...plain,
  exported_research_only:true,
  ...(readiness?{claim_readiness:readiness}:{}),
  ...(original_objects?{
   original_objects:includeEvidence?original_objects:{
    case_manifest:original_objects.case_manifest,
    provenance:original_objects.provenance,
    contexts:original_objects.contexts,
    evidence_hash:original_objects.evidence.evidence_hash,
    raw_intervals_withheld_for_privacy:true
   }
  }:{}),
 };
}
