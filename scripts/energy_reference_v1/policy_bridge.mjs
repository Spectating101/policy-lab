/** Bridge synthetic off-grid energy conservation into Policy Lab's REAL
 * decision engine, without converting watts to export or energy rights.
 * This is a research fixture. No live meter identity or operator authorization.
 */
import {assessDcBusCsv,checksum} from './validate.mjs';
import {buildEvidenceEnvelope,verifyEvidenceEnvelopeHash,classifyProvenance,
 buildContextManifest,evaluateCaseDecision,casePolicyById,
 buildDecisionReceipt} from '../../packages/constraint-core/src/workbench.js';
import {E7_POLICIES} from '../../frontend/src/lib/e7ExternalAssessment.js';

export async function assessOffGridReferenceForPolicy({csv,protocol}){
 const physics=assessDcBusCsv(csv,protocol);
 if(physics.eligible_grid_export_wh!==0 || physics.can_support_spk_issuance)
  throw Error('reference must not infer grid export or SPK rights');
 const entries=csv.trim().split(/\r?\n/).slice(1).map(l=>l.split(','));
 const mins=protocol.cadence_minutes,dtHours=mins/60;
 const intervals=entries.map(([start,pv,load,charge,discharge,spill,grid])=>{
  const end=new Date(Date.parse(start)+mins*60*1000).toISOString();
  return {
   meter_id:null,site_id:null,
   window_start:new Date(start).toISOString(),window_end:end,
   generation_kwh:Number(pv)*dtHours/1000,
   site_load_kwh:Number(load)*dtHours/1000,
   export_kwh:0,curtailed_kwh:Number(spill)*dtHours/1000,
   eligible_surplus_kwh:0,
   surplus_basis:'isolated_offgrid_dc_test_has_no_utility_export_meter',
   surplus_basis_ok:false,quality_score:null,
   source:'entirely_synthetic_offgrid_dc_profile_not_live_meter'
  };
 });
 const envelope=await buildEvidenceEnvelope({
  schema:'solarpunk.constraint.normalized_evidence.v1',
  adapter:{id:'plrs4-synthetic-offgrid-energy-reference',version:'1.0.0'},
  source:{kind:'synthetic_isolated_offgrid_dc_test',source_file_sha256:checksum(csv),
   source_authenticated:false,physical_meter:false,grid_connection:false,
   secondary_instruments_physical:false,source_label:'offline deterministic fixture',
   real_energy_entitlement:false},
  intervals,summary:{interval_count:intervals.length,total_eligible_surplus_kwh:0,
   blocker_count:1,warning_count:1},
  capabilities:{browser_local:false,signed:false,operator_signed:false,
   external_corroboration:false,identity:false,complete_energy_balance:true},
  diagnostics:[{status:'BLOCKER',code:'NO_GRID_EXPORT_METER',
   detail:'Test bench isolated from utility grid. PV generation and battery discharge are not grid export.'}]
 },{source_label:'Synthetic isolated DC bench (not physical meter)',public_source:false});
 await verifyEvidenceEnvelopeHash(envelope);
 const provenance=classifyProvenance(envelope,{});
 if(provenance.level!=='L0')throw Error('synthetic evidence unexpectedly promoted');
 const caseId='PLRS4-OFFGRID-'+envelope.evidence_hash.slice(0,16);
 const context=await buildContextManifest({
  context_id:'resource:'+caseId+':zero_verifiable_export_capacity',
  context_type:'resource_model',label:'No grid-connected, independently verified eligible export',
  source:{provider:'synthetic fixture ONLY',source_kind:'no_utility_export_measurement',
   formula:'grid export not instrumented => 0 eligible kWh'},
  spatial_identity:null,
  temporal_semantics:{kind:'ISOLATED_OFFGRID_DECLARATION',
   observed_case_window:false,expected_generation_model:false},
  values:{annual_ac_kwh:0,system_capacity_kw:0},
  boundary:'Zero describes VERIFIED eligible grid export, NOT local physical PV array nameplate.'
 });
 const manifest={schema:'solarpunk.constraint.case_manifest.v1',case_id:caseId,
  subject:'Synthetic DC energy balance without any grid export meter',
  case_type:'energy_site',spatial_identity:null,
  measurement_window:{start:intervals[0].window_start,end:intervals.at(-1).window_end},
  evidence_refs:[envelope.evidence_hash],context_refs:[context.context_id],
  default_policy_ref:{id:E7_POLICIES[1],version:'1.0.0'},
  boundaries:['Off-grid test has no utility directional export.',
   'No independent physical instrument, custody, or real energy entitlement.',
   'Artificial reference scenarios cannot authorize actual SPK issuance.']
 };
 const decisions=[];
 for(const policy of E7_POLICIES){
  const decision=await evaluateCaseDecision({caseManifest:manifest,
   evidenceByHash:{[envelope.evidence_hash]:envelope},
   contextsById:{[context.context_id]:context},
   provenance,policy:casePolicyById(policy)});
  if(decision.decision!=='BLOCKED'||decision.capacity.admitted_maximum!==0)
   throw Error('off-grid simulated PV cannot authorize SPK issuance in '+policy);
  const receipt=buildDecisionReceipt({decision,evaluated_at:'2026-10-21T00:00:00.000Z',
   runtime:{package:'@solarpunk/constraint-core',package_version:'0.1.0-alpha.1',
    source_revision:'plrs4-synthetic-dc-reference-v1'},
   data_boundary:'Synthetic offgrid conservation only, not signed grid export or commercial rights.',
   raw_evidence_included:false});
  decisions.push({policy,decision:decision.decision,
   decision_id:decision.decision_id,eligible_quantity:0,
   receipt_decision_id:receipt.decision_id,receipt_rule_count:receipt.evaluated_rules.length});
 }
 return {schema:'policylab.plrs4_policy_bridge.v1',
  source:'SYNTHETIC_DC_OFFGRID',provenance:'L0',case_id:caseId,
  input_sha256:checksum(csv),physics,
  policy_decisions:decisions,admitted_units:0,
  eligible_grid_export_wh:0,spk_mint_allowed:false,
  physical_custody_verified:false,private_custodian_signatures:0};
}
