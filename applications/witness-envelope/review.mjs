/** Read-only Policy Lab decision on HS DC witness operating-envelope alternatives.
 * The full policy uses the ORIGINAL source specification, not just an HS
 * "all checks pass" flag. All geometry/electronics remain digital-only.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createApplicationRegistry, evaluateApplication } from '../../packages/policy-foundation/src/index.js';
import { parseJsonBytes } from '../hardware-policy/review.mjs';

const SCHEMA = 'hardware_splicer.witness_envelope_design_experiment.v1';
export const REVIEW_SCHEMA = 'policylab.witness_envelope_decision.v1';
const sha = b => createHash('sha256').update(b).digest('hex');
const close=(a,b,tol=1e-6)=> typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b));
const insist=(v,message)=>{if(!v)throw new Error(message)};
const implementation=()=>sha(readFileSync(new URL('./review.mjs',import.meta.url)));
const finite=x=>typeof x==='number'&&Number.isFinite(x);

function parse(raw){
  // Reuse Policy Lab's duplicate-key/size/depth rejecting byte decoder.
  return parseJsonBytes(raw);
}

function nativeCheck(native){
  insist(native.schema==='hardware_splicer.5v_witness_design_replay.v1','Wrong HS native verification schema');
  insist(native.status==='SOFTWARE_DESIGN_VALIDATED_ONLY','HS baseline must be software only');
  insist(native.native_erc==='ZERO_VIOLATIONS' && native.native_drc==='ZERO_VIOLATIONS_ZERO_UNCONNECTED_ZERO_PARITY_ERRORS','Original KiCad checks not clean');
  insist(native.pl_intake_decision==='TEST_FIXTURE_STRUCTURALLY_INGESTED_NO_PHYSICAL_CLAIMS','Original PL fixture replay absent');
  insist(native.fabrication_released===false && native.hardware_powered===false && native.calibration_verified===false && native.physical_equipment_built===false,'Physical state falsely promoted');
  insist(close(native.spice_load_power_w,2.462918,3e-5),'Nominal original SPICE result unexpectedly changed');
}
const sourceModel=(plan,station)=>{
  insist(plan.schema==='hardware_splicer.witness_load_envelope_experiment.v1','Wrong HS experiment schema');
  insist(close(station.nominal_voltage_v,5)&&close(station.maximum_bus_voltage_v,5.25),'Unknown source voltage envelope');
  insist(close(station.maximum_power_w,2.5),'Unknown maximum power');
  insist(close(station.maximum_power_w,plan.maximum_declared_load_power_w)&&close(station.maximum_bus_voltage_v,plan.maximum_bus_voltage_v),'Frozen policy not on original hardware spec');
  insist(plan.candidate_load_resistances_ohm.length>=4 && plan.candidate_load_resistances_ohm.includes(10) && plan.candidate_load_resistances_ohm.includes(13),'Insufficient alternative candidates');
  insist(close(plan.load_resistance_tolerance_pct,5) && close(plan.required_power_headroom_fraction,.1),'Unreviewed tolerance/headroom');
  insist(close(plan.minimum_corner_current_a,.34) && close(plan.assumed_low_bus_voltage_v,4.75),'Unreviewed current floor/bus');
  insist(plan.series_resistance_scenarios_ohm.length===3 && plan.series_resistance_scenarios_ohm.includes(0) && plan.series_resistance_scenarios_ohm.includes(.075) && plan.series_resistance_scenarios_ohm.includes(.15),'Unreviewed series resistance sensitivity');
  return plan;
}
function checkVariant(row,plan){
  const R=row.load_nominal_ohm;
  insist(plan.candidate_load_resistances_ohm.includes(R),'Unregistered load candidate');
  const high_v=plan.maximum_bus_voltage_v;
  const low_v=plan.assumed_low_bus_voltage_v;
  const tol=plan.load_resistance_tolerance_pct/100;
  const low_r=R*(1-tol);
  const high_r=R*(1+tol);
  const nominalI=5/(R+.075);
  const worstI=high_v/low_r;
  const lowI=low_v/(high_r+.15);
  const highP=worstI*worstI*low_r;
  const nominalP=nominalI*nominalI*R;
  const values=[
    [row.nominal.current_a,nominalI],
    [row.nominal.load_power_w,nominalP],
    [row.worst_power.load_power_w,highP],
    [row.worst_power.current_a,worstI],
    [row.minimum_current.current_a,lowI],
    [row.nominal_reference_shunt_mV,nominalI*10],
    [row.worst_reference_shunt_mV,lowI*10],
  ];
  insist(values.every(([a,b])=>close(a,b,2e-7)),'HS alternative numbers do not match independent power/current oracle');
  insist(close(row.worst_power.source_v,high_v)&&close(row.worst_power.series_ohm,0)&&close(row.worst_power.load_actual_ohm,low_r) &&
    close(row.minimum_current.source_v,low_v)&&close(row.minimum_current.series_ohm,.15),'Worst-case source assumptions were substituted');
  const checks={
    load_power_below_declared_ceiling: highP<=plan.maximum_declared_load_power_w+1e-12,
    at_least_declared_headroom: highP<=plan.maximum_declared_load_power_w*(1-plan.required_power_headroom_fraction)+1e-12,
    minimum_current_for_reference_signal: lowI>=plan.minimum_corner_current_a-1e-12,
    source_current_limit_not_needed_at_high_corner: worstI<plan.source_current_limit_a
  };
  insist(Object.keys(checks).every(k=>row.controls?.[k]===checks[k]),'HS alternative acceptance flags contradict independent computation');
  insist(row.eligible===Object.values(checks).every(Boolean),'HS eligibility does not match control flags');
  return {load_nominal_ohm:R, nominal_power_w:nominalP,worst_power_w:highP,minimum_current_a:lowI,
    nominal_current_a:nominalI,checks};
}

export async function evaluate({feasibilityBytes,experimentBytes,stationBytes,nativeBytes,expectedSha256,
  selectedLoadOhm,evaluatedAt,runtime}){
  insist(sha(feasibilityBytes)===expectedSha256,'External pin does not match original HS feasibility bytes');
  const raw=parse(feasibilityBytes),plan=parse(experimentBytes),station=parse(stationBytes),native=parse(nativeBytes);
  insist(raw.schema===SCHEMA,'Wrong HS feasibility schema');
  insist(raw.evidence_kind==='digital_spice_sensitivity_study' && raw.physical_authority_granted===false,'HS evidence must remain digital only');
  insist(raw.spec_sha256===sha(stationBytes) && raw.spec_sha256===plan.design_identity.source_station_spec_sha256,'Station source differs from frozen experiment');
  insist(raw.experiment_sha256===sha(experimentBytes) && raw.native_verification_sha256===sha(nativeBytes),'Frozen HS experiment or native replay changed');
  nativeCheck(native);sourceModel(plan,station);
  insist(raw.original_spice_sha256===plan.design_identity.source_spice_sha256 &&
    native.source_sha256?.['spice_low_voltage_witness.cir']===raw.original_spice_sha256,
    'Original SPICE source identity differs between native and optimization records');
  insist(raw.number_of_independent_spice_corners===plan.candidate_load_resistances_ohm.length*27 &&
    raw.all_corners_spice_verified===true,'Insufficient source-run SPICE corner evidence');
  insist(Array.isArray(raw.candidates)&&raw.candidates.length===plan.candidate_load_resistances_ohm.length,'Missing candidate');
  const validated=raw.candidates.map(x=>checkVariant(x,plan));
  insist(new Set(validated.map(x=>x.load_nominal_ohm)).size===validated.length && plan.candidate_load_resistances_ohm.every(r=>validated.some(x=>x.load_nominal_ohm===r)), 'Missing/duplicate candidates');
  const eligible=validated.filter((x,i)=>raw.candidates[i].eligible);
  const best=eligible.reduce((a,b)=>!a||b.minimum_current_a>a.minimum_current_a?b:a,null);
  insist((best?.load_nominal_ohm??null)===(raw.selected?.load_nominal_ohm??null),'HS chosen alternative is not best feasible candidate');
  insist(raw.baseline.load_nominal_ohm===plan.original_ohm && raw.baseline.eligible===false,'Original baseline is wrongly labeled feasible');
  const row=validated.find(x=>x.load_nominal_ohm===selectedLoadOhm);
  insist(row!==undefined,'Requested alternative not in experimental candidate set');
  const checks=[
    {id:'native-replayed',pass:true,explanation:'Native KiCad checks and original PL synthetic intake retained'},
    {id:'source-bound',pass:true,explanation:'Original station spec, frozen experiment and HS replay exact hashes agree'},
    {id:'power-envelope',pass:row.checks.load_power_below_declared_ceiling,explanation:'Worst modeled power '+row.worst_power_w+' W <= '+station.maximum_power_w+' W'},
    {id:'headroom',pass:row.checks.at_least_declared_headroom,explanation:'Worst modeled power stays within 90% of declared 2.5 W'},
    {id:'reference-current',pass:row.checks.minimum_current_for_reference_signal,explanation:'Worst modeled current >= 0.34 A'},
    {id:'current-limit',pass:row.checks.source_current_limit_not_needed_at_high_corner,explanation:'No modeled corner exceeds assumed 0.65 A source limit'}
  ];
  const module={id:'witness-load-envelope',version:'0.1.0',assess:async()=>({entitlement:checks.every(x=>x.pass)?1:0,checks})};
  const implementing={app:'applications/witness-envelope/review.mjs',sha256:implementation()};
  const runtimeState=runtime??{package:'@policylab/witness-envelope',package_version:'0.1.0',source_revision:'isolated-trial-20261120',implementation:implementing};
  insist(runtimeState.implementation?.sha256===implementing.sha256,'Policy Lab review implementation changed since replay');
  const assessment=await evaluateApplication({
    registry:createApplicationRegistry([module]),
    policy:{schema:'policylab.application_policy.v1',id:'witness-envelope-digital-v1',version:'0.1.0',
      application_id:module.id,adapter_version:module.version,enabled:true,max_per_action:1,
      output_unit:'DIGITAL_DECISION',parameters:{requirements_digest:sha(experimentBytes),selected_load_ohm:selectedLoadOhm}},
    evidence:{schema:'policylab.application_evidence.v1',application_id:module.id,
      event_id:sha(Buffer.from(JSON.stringify([sha(stationBytes),sha(feasibilityBytes),selectedLoadOhm]))),
      subject:'HS-5V-DC-witness-operating-envelope',
      facts:{source_original_sha256:sha(stationBytes),HS_native_sha256:sha(nativeBytes),HS_feasibility_sha256:expectedSha256,
        feasible_selected_candidate_ohm:raw.selected?.load_nominal_ohm,operator_trial_only:true}},
    request:{subject:'HS-5V-DC-witness-operating-envelope',quantity:1},
    evaluated_at:evaluatedAt??new Date().toISOString(),runtime:runtimeState
  });
  return {schema:REVIEW_SCHEMA,source_binding:{station_spec_sha256:sha(stationBytes),native_replay_sha256:sha(nativeBytes),
       feasibility_sha256:expectedSha256,frozen_experiment_sha256:sha(experimentBytes)},
    selected_load_ohm:selectedLoadOhm,comparison:row,assessment,decision:assessment.decision.decision,
    limitations:['Digital design scope only, no selected physical load or authentic measurement','Operational range and tolerance are experimental declared assumptions, not measured source', 'Original KiCad board was unchanged; this is an external load specification', 'No manufacturer-linked load BOM, fuse selection, physical metrology or independent second operator'],
    physical_authority_granted:false,implementation:implementing};
}

export async function verify({review,feasibilityBytes,experimentBytes,stationBytes,nativeBytes}){
  insist(review?.schema===REVIEW_SCHEMA,'Unknown Policy Lab witness review schema');
  const again=await evaluate({feasibilityBytes,experimentBytes,stationBytes,nativeBytes,
    expectedSha256:review.source_binding?.feasibility_sha256,
    selectedLoadOhm:review.selected_load_ohm,
    evaluatedAt:review.assessment?.receipt?.evaluated_at,
    runtime:{...review.assessment?.receipt?.runtime, implementation:review.implementation}});
  insist(isDeepStrictEqual(again,review),'Replayed operating-envelope policy differs from original');
  return {verified:true,decision:review.decision,physical_authority_granted:false,source_binding:review.source_binding};
}
