/** Local research-only Policy Lab → SPK bridge.
 * Critical: this only gates callers that voluntarily use it. The existing SPK
 * contract does NOT verify decision_id/policy/source custody on chain, and still
 * exposes privileged unsigned mintFromSurplus. No deployment is authorized.
 */
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
 casePolicyById,classifyProvenance,evaluateCaseDecision,
 createDecisionClaimManifest,hashDecisionResultBody,verifyEvidenceEnvelopeHash,
 hashContextManifest,stableStringify,
} from '../../packages/constraint-core/src/workbench.js';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const fail=(v,m)=>{if(!v)throw Error('SPK local reference bridge: '+m)};
const j=async (...a)=>JSON.parse(await readFile(path.join(ROOT,...a),'utf8'));
export const REFERENCE_POLICY_ID='ENERGY-CASE-PILOT-005';
export const REFERENCE_CASE_ID='TYN-001';
export const RESEARCH_UNIT='ENERGY_CLAIM_UNIT';
export async function evaluateReferenceFixture(level){
 fail(['L0','L2'].includes(level),'known frozen simulation level required');
 const dir=['protocol','cases','energy-v1'];
 const [caseManifest,evidence,context,scenario]=await Promise.all([
  j(...dir,'cases','TYN-001.json'),
  j(...dir,'evidence','tyn-sample-evidence.json'),
  j(...dir,'contexts','tyn-resource-context.json'),
  j(...dir,'scenarios','provenance-'+level+'.json')
 ]);
 fail(caseManifest.case_id===REFERENCE_CASE_ID,'unexpected frozen fixture case');
 fail(evidence.source.sample_fixture===true,'only explicitly synthetic fixture permitted');
 fail(await verifyEvidenceEnvelopeHash(evidence),'fixture evidence hash changed');
 fail(context.context_hash===await hashContextManifest(context),'reference context hash changed');
 fail(caseManifest.evidence_refs.length===1&&caseManifest.evidence_refs[0]===evidence.evidence_hash,
  'fixture/source identity mismatch');
 fail(caseManifest.context_refs.includes(context.context_id),'context reference mismatch');
 fail((level==='L0'&&scenario.kind==='BASE_ASSURANCE_CONTEXT')||
  (level==='L2'&&scenario.kind==='ASSURANCE_COUNTERFACTUAL'),
  'not a frozen laboratory assurance scenario');
 const provenance=classifyProvenance(evidence,scenario.provenance_context);
 fail(provenance.level===level,'scenario level does not match intended confidence');
 const policy=casePolicyById(REFERENCE_POLICY_ID);
 const decision=await evaluateCaseDecision({
  caseManifest,evidenceByHash:{[evidence.evidence_hash]:evidence},
  contextsById:{[context.context_id]:context},provenance,policy
 });
 fail(decision.decision_id===await hashDecisionResultBody(decision),'policy decision identity mismatch');
 return {decision,evidence,context,caseManifest,provenance,scenario};
}
export async function prepareReferenceMint({reference,requestedIntegerKwh,strictlyFixtureOnly=true}){
 fail(strictlyFixtureOnly===true,'fixture-only bridge cannot be repurposed for commercial issuance');
 fail(reference?.scenario?.kind==='ASSURANCE_COUNTERFACTUAL','no live source or external data allowed');
 fail(reference?.evidence?.source?.sample_fixture===true,'not an explicitly controlled fixture');
 fail(reference.provenance?.level==='L2','research pilot requires simulated L2');
 fail(reference.decision?.policy_id===REFERENCE_POLICY_ID,'not the controlled pilot policy');
 fail(reference.decision.decision==='ADMIT_WITH_LIMIT','research policy did not admit');
 fail(reference.decision.capacity?.unit===RESEARCH_UNIT,'policy unit is not mapped');
 fail(reference.decision.capacity.quantity_decimals===6,'unexpected policy fixed-point units');
 fail(reference.decision.decision_id===await hashDecisionResultBody(reference.decision),
  'recomputed decision ID mismatch');
 fail(reference.decision.evidence_hashes.length===1&&
  reference.decision.evidence_hashes[0]===reference.evidence.evidence_hash,
  'bound evidence identity changed');
 fail(await verifyEvidenceEnvelopeHash(reference.evidence),'original evidence hash mismatch');
 const claim=await createDecisionClaimManifest({decision:reference.decision,subject:
  'SIMULATION_ONLY_SP_KWH_CONVERSION_TYN001'});
 fail(Number.isSafeInteger(requestedIntegerKwh)&&requestedIntegerKwh>0,
  'SPK mint ABI takes integer kWh; require conservative whole units');
 fail(requestedIntegerKwh<=reference.decision.capacity.admitted_maximum,
  'requested SPK simulation amount exceeds policy decision ceiling');
 // Conservative conversion is an explicitly declared test convention.
 // Energy claim units are NOT legally convertible to kWh or SPK.
 const payload={
  schema:'policylab.spk_reference_source_commitment.v1',
  execution:'LOCAL_HARDHAT_SIMULATION_ONLY',
  no_real_energy_entitlement:true,
  policy_id:reference.decision.policy_id,
  policy_manifest_hash:reference.decision.policy_manifest_hash,
  decision_id:reference.decision.decision_id,
  evidence_hashes:reference.decision.evidence_hashes,
  research_unit:RESEARCH_UNIT,
  policy_claim_quantity_base_units:claim.quantity_base_units,
  assumed_one_claim_unit_equals_one_simulated_kwh_only:true,
  minted_whole_kwh:requestedIntegerKwh,
 };
 return {payload,payloadJson:stableStringify(payload),claim,
  maxResearchQuantity:reference.decision.capacity.admitted_maximum};
}
export async function realV3MustNotMint(){
 const r=await j('docs','product','value_benchmark_v3','RESULTS.json');
 fail(r.schema==='policylab.source_reported_directional_export_benchmark.v3',
  'unexpected historical input');
 fail(r.original_register_reconciliation.field_discrepancies===0,'real source not reconciled');
 fail(r.policy_lab.observable_export_measurement.kwh>0,'not the frozen positive directional example');
 fail(r.policy_lab.observable_export_measurement.source_assurance==='L0',
  'source somehow upgraded to authorized meter custody');
 fail(r.policy_lab.policy_outcomes.length===3&&
  r.policy_lab.policy_outcomes.every(x=>x.result==='BLOCKED'),
  'one of the frozen real source research policies no longer blocks');
 return {exportKwh:r.policy_lab.observable_export_measurement.kwh,canMint:false,
  reason:'Actual L0 source-reported export is not independently authorized for issuance.'};
}
