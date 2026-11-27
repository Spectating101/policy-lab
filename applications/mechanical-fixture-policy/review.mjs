/** Mechanical fixture evidence receiver; all decisions are digital-only. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createApplicationRegistry, evaluateApplication } from '../../packages/policy-foundation/src/index.js';
import { parseJsonBytes } from '../hardware-policy/review.mjs';

export const EVIDENCE='hardware_splicer.mechanical_fixture_evidence.v1';
export const POLICY='policylab.mechanical_fixture_policy.v1';
export const REVIEW='policylab.mechanical_fixture_review.v1';
const APP='mechanical-fixture-review';
const VERSION='0.1.0';
const SHA=/^[a-f0-9]{64}$/;
const BOUNDARY='Nominal digital mechanical comparison only. No approval for fabrication, use, ESD safety, connector fit or physical operation.';
const UNITS=Object.freeze({
  'metric.nominal_board_collision_mm3':'mm^3',
  'metric.usb_corridor_collision_mm3':'mm^3',
  'metric.nominal_edge_gap_mm':'mm',
  'metric.base_width_mm':'mm',
  'metric.base_depth_mm':'mm'
});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const insist=(test,msg)=>{if(!test)throw new Error(msg);};
const only=(data,fields,label)=>{
  insist(plain(data),label+' must be an object');
  insist(Object.keys(data).every(k=>fields.includes(k)),label+' contains unexpected fields');
};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const implementation=()=>Object.fromEntries([
  './review.mjs','../hardware-policy/review.mjs','../../packages/policy-foundation/src/index.js',
  '../../packages/constraint-core/src/constraints.js','../../packages/constraint-core/src/decision.js',
  '../../packages/constraint-core/src/receipt.js','../../packages/constraint-core/src/stable.js'
].map(path=>[path,sha(readFileSync(new URL(path,import.meta.url)))]));
export const parseBytes=parseJsonBytes;

function validateEvidence(e){
  only(e,['schema','implementation_sha256','project_id','revision','source','strategy','verification','facts','evidence_kind','physical_authority_granted','artifacts'],'HS mechanical evidence');
  insist(e.schema===EVIDENCE,'Unsupported HS mechanical evidence schema');
  insist(SHA.test(e.implementation_sha256),'Missing source implementation identity');
  insist(typeof e.project_id==='string'&&e.project_id.length>0&&e.project_id.length<=100,'Invalid HS project');
  insist(Number.isSafeInteger(e.revision)&&e.revision>0,'Invalid HS revision');
  insist(e.evidence_kind==='digital_nominal_geometry'&&e.physical_authority_granted===false,'Cannot promote digital mechanical evidence');
  only(e.source,['filename','url','sha256','observed_sha256','geometry_basis','reproduction_rights','byte_count'],'original source');
  insist(SHA.test(e.source.sha256)&&e.source.sha256===e.source.observed_sha256,'Original source digest mismatch');
  insist(Number.isSafeInteger(e.source.byte_count)&&e.source.byte_count>0,'Invalid source bytes');
  insist(plain(e.strategy)&&['holeless_gravity_support','source_hole_standoffs'].includes(e.strategy.selected),'Invalid fixture strategy');
  insist(e.verification?.physical_status==='UNVERIFIED','Actual physical status must remain unverified');
  insist(e.verification?.schema==='hardware_splicer.mechanical_fixture_verification.v1','Invalid verification schema');
  insist(e.verification?.source_sha256===e.source.sha256,'Verification references another source');
  insist(e.verification?.selected_strategy===e.strategy.selected,'Strategy mismatch');
  insist(typeof e.verification.digital_checks_passed==='boolean','Missing digital checks');
  insist(Array.isArray(e.verification.checks)&&e.verification.checks.length>=5,'Missing CAD checks');
  const ids=new Set();
  e.verification.checks.forEach(c=>{
    only(c,['id','passed'],'digital check');
    insist(typeof c.id==='string'&&!ids.has(c.id)&&typeof c.passed==='boolean','Malformed digital check');
    ids.add(c.id);
  });
  insist(e.verification.digital_checks_passed===e.verification.checks.every(c=>c.passed),'Digital checks contradict summary');
  insist(Array.isArray(e.verification.physical_blockers)&&e.verification.physical_blockers.length>0,'Physical blockers required');
  insist(Array.isArray(e.facts)&&e.facts.length===Object.keys(UNITS).length,'Expected complete typed mechanical projection');
  const facts=new Map();
  for(const f of e.facts){
    only(f,['id','unit','basis','value'],'mechanical fact');
    insist(UNITS[f.id]===f.unit&&!facts.has(f.id),'Missing/duplicate or wrong-unit mechanical fact');
    insist(finite(f.value)&&f.value>=0,'Invalid mechanical fact value');
    insist(typeof f.basis==='string'&&f.basis.length>3,'Missing fact basis');
    facts.set(f.id,f.value);
  }
  for(const id of Object.keys(UNITS))insist(facts.has(id),'Missing mechanical projection '+id);
  const g=e.verification.geometry;
  insist(plain(g),'Missing CAD geometry');
  for(const [id,field] of Object.entries({
    'metric.nominal_board_collision_mm3':'nominal_board_collision_mm3',
    'metric.usb_corridor_collision_mm3':'usb_corridor_collision_mm3',
    'metric.nominal_edge_gap_mm':'nominal_edge_gap_mm',
    'metric.base_width_mm':'base_width_mm',
    'metric.base_depth_mm':'base_depth_mm'})){
    insist(facts.get(id)===g[field],'Fact does not match CAD verification: '+id);
  }
  only(e.artifacts,['fixture.step','fixture.stl','verification.json','request.json','strategies.json'],'artifact manifest');
  for(const file of ['fixture.step','fixture.stl','verification.json','request.json','strategies.json']){
    insist(SHA.test(e.artifacts[file]?.sha256)&&Number.isSafeInteger(e.artifacts[file]?.bytes)&&e.artifacts[file].bytes>0,'Bad artifact receipt');
  }
  return facts;
}
function validatePolicy(p){
  only(p,['schema','id','version','scope','enabled','constraints','revision_requirements'],'mechanical policy');
  insist(p.schema===POLICY,'Unsupported mechanical policy');
  insist(typeof p.id==='string'&&p.id.length>0&&typeof p.version==='string'&&p.version.length>0,'Policy identity required');
  insist(['digital_design','physical_operation'].includes(p.scope),'Invalid policy scope');
  insist(typeof p.enabled==='boolean','Policy enabled must be boolean');
  insist(Array.isArray(p.constraints)&&p.constraints.length>0&&p.constraints.length<=15,'1-15 policy constraints required');
  const ids=new Set();
  for(const c of p.constraints){
    only(c,['id','fact','operator','value','unit'],'target');
    insist(typeof c.id==='string'&&c.id.length>0&&!ids.has(c.id),'Duplicate/invalid target');
    ids.add(c.id);
    insist(UNITS[c.fact]===c.unit,'Target fact/unit is unsupported');
    insist(['<=','>=','=='].includes(c.operator)&&finite(c.value)&&c.value>=0,'Target operator/value is invalid');
  }
  only(p.revision_requirements,['min_nominal_edge_gap_mm'],'proposed revision requirements');
  if(p.revision_requirements.min_nominal_edge_gap_mm!==undefined)
    insist(finite(p.revision_requirements.min_nominal_edge_gap_mm)&&
      p.revision_requirements.min_nominal_edge_gap_mm>=0.2&&
      p.revision_requirements.min_nominal_edge_gap_mm<=2,'Proposed gap outside HS range');
}
function targetChecks(p,facts){
  return p.constraints.map(c=>{
    const actual=facts.get(c.fact);
    const passed=c.operator==='>='?actual>=c.value:c.operator==='<='?actual<=c.value:actual===c.value;
    return {...c,actual,passed,reason:passed?'PASS':'TARGET_NOT_MET'};
  });
}
export async function evaluateMechanical({evidenceBytes,policy,expectedSha256,evaluatedAt,runtime}){
  insist(Buffer.isBuffer(evidenceBytes)||evidenceBytes instanceof Uint8Array,'Original evidence bytes required');
  insist(SHA.test(expectedSha256)&&sha(evidenceBytes)===expectedSha256,'HS source export byte SHA mismatch');
  const e=parseJsonBytes(evidenceBytes);
  const facts=validateEvidence(e);
  validatePolicy(policy);
  const targets=targetChecks(policy,facts);
  const checks=[
    {id:'policy-enabled',pass:policy.enabled,explanation:'Declared target policy enabled'},
    {id:'digital-design-only',pass:policy.scope==='digital_design',explanation:'Physical operation requires separate evidence'},
    {id:'complete-digital-checks',pass:e.verification.digital_checks_passed,explanation:'Individual digital checks passed'},
    ...targets.map(t=>({id:'target-'+t.id,pass:t.passed,
      explanation:t.fact+' '+t.operator+' '+t.value+' '+t.unit+'; actual '+t.actual+' '+t.unit+' ('+t.reason+').'}))
  ];
  const module={id:APP,version:VERSION,assess:async()=>({entitlement:checks.every(x=>x.pass)?1:0,checks})};
  const implementationSha256=implementation();
  const runtimeState=runtime??{package:'@policylab/mechanical-fixture-policy',package_version:VERSION,
    source_revision:'isolated-portfolio-mechanical-trial',implementation_sha256:implementationSha256};
  const assessment=await evaluateApplication({
    registry:createApplicationRegistry([module]),
    policy:{schema:'policylab.application_policy.v1',id:policy.id,version:policy.version,
      application_id:APP,adapter_version:VERSION,enabled:policy.enabled,max_per_action:1,
      output_unit:'DIGITAL_REVIEW',parameters:{source_project:e.project_id,revision:e.revision}},
    evidence:{schema:'policylab.application_evidence.v1',application_id:APP,
      event_id:sha(Buffer.from(JSON.stringify([e.project_id,e.revision,e.source.sha256,expectedSha256]))),
      subject:e.project_id,facts:{source_hash:expectedSha256,project_id:e.project_id,
        revision:e.revision,source_revision:e.source.sha256}},
    request:{subject:e.project_id,quantity:1},
    evaluated_at:evaluatedAt??new Date().toISOString(),runtime:runtimeState
  });
  return {schema:REVIEW,source_binding:{project_id:e.project_id,revision:e.revision,
    evidence_sha256:expectedSha256,original_source_sha256:e.source.sha256},
    implementation_sha256:implementationSha256,policy,decision:assessment.decision.decision,
    assessment,target_results:targets,unmet_constraints:checks.filter(c=>!c.pass).map(c=>({id:c.id,explanation:c.explanation})),
    revision_requirements:policy.revision_requirements,physical_authority_granted:false,boundary:BOUNDARY,
    evidence_scope:'Original export byte identity, typed CAD facts and declared verification; no independent STEP reload or physical measurement.'};
}
export async function verifyMechanical(review,evidenceBytes){
  insist(review?.schema===REVIEW,'Wrong review schema');
  const reproduced=await evaluateMechanical({evidenceBytes,policy:review.policy,
    expectedSha256:review.source_binding?.evidence_sha256,
    evaluatedAt:review.assessment?.receipt?.evaluated_at,
    runtime:review.assessment?.receipt?.runtime});
  insist(isDeepStrictEqual(review,reproduced),'Mechanical review did not reproduce from original bytes/implementation');
  return {verified:true,decision:reproduced.decision,source_binding:reproduced.source_binding};
}
