import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {evaluateMechanical,verifyMechanical,parseBytes} from '../review.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const HASH='a'.repeat(64);
const make=()=>({
 schema:'hardware_splicer.mechanical_fixture_evidence.v1',implementation_sha256:HASH,project_id:'xiao',revision:1,
 source:{filename:'source.zip',url:'https://example.org/xiao',sha256:HASH,observed_sha256:HASH,
  geometry_basis:'manufacturer_nominal_dimensions',reproduction_rights:'external_reference_not_redistributed',byte_count:123},
 strategy:{selected:'holeless_gravity_support'},
 verification:{schema:'hardware_splicer.mechanical_fixture_verification.v1',source_sha256:HASH,
  selected_strategy:'holeless_gravity_support',
  checks:[{id:'nominal',passed:true},{id:'usb',passed:true},{id:'source',passed:true},{id:'negative',passed:true},{id:'mesh',passed:true}],
  digital_checks_passed:true,physical_status:'UNVERIFIED',physical_blockers:['Actual untested'],
  geometry:{nominal_board_collision_mm3:0,usb_corridor_collision_mm3:0,nominal_edge_gap_mm:0.4,base_width_mm:41,base_depth_mm:33.8}},
 facts:[['nominal_board_collision_mm3','mm^3',0],['usb_corridor_collision_mm3','mm^3',0],
 ['nominal_edge_gap_mm','mm',0.4],['base_width_mm','mm',41],['base_depth_mm','mm',33.8]]
 .map(([id,unit,value])=>({id:'metric.'+id,unit,value,basis:'modeled_nominal_geometry'})),
 evidence_kind:'digital_nominal_geometry',physical_authority_granted:false,
 artifacts:Object.fromEntries(['fixture.step','fixture.stl','verification.json','request.json','strategies.json']
 .map(name=>[name,{sha256:HASH,bytes:20}]))
});
const policy=(gap=0.35,scope='digital_design')=>({schema:'policylab.mechanical_fixture_policy.v1',
 id:'xiao-tray',version:'1.0.0',scope,enabled:true,
 constraints:[{id:'gap',fact:'metric.nominal_edge_gap_mm',operator:'>=',value:gap,unit:'mm'}],
 revision_requirements:{min_nominal_edge_gap_mm:gap}});
async function run(e,p=policy()){
 const bytes=Buffer.from(JSON.stringify(e));
 return evaluateMechanical({evidenceBytes:bytes,policy:p,expectedSha256:digest(bytes)});
}
test('valid digital review admitted with limits, replay verifies',async()=>{
 const e=make();const bytes=Buffer.from(JSON.stringify(e));
 const r=await run(e);
 assert.equal(r.decision,'ADMIT_WITH_LIMIT');
 assert.equal((await verifyMechanical(r,bytes)).verified,true);
 assert.equal(r.physical_authority_granted,false);
});
test('tightened gap and physical scope both block',async()=>{
 assert.equal((await run(make(),policy(.9))).decision,'BLOCKED');
 assert.equal((await run(make(),policy(.35,'physical_operation'))).decision,'BLOCKED');
});
test('reject wrong unit, forged physical status and mismatched fact',async()=>{
 const a=make();a.facts[0].unit='W';await assert.rejects(run(a),/unit/);
 const b=make();b.physical_authority_granted=true;await assert.rejects(run(b),/promote/);
 const c=make();c.facts[0].value=2;await assert.rejects(run(c),/match/);
});
test('original source bytes and consumer implementation both required',async()=>{
 const e=make();const raw=Buffer.from(JSON.stringify(e));
 await assert.rejects(evaluateMechanical({evidenceBytes:raw,policy:policy(),expectedSha256:HASH}),/byte SHA/);
 const r=await run(e);r.decision='ADMIT_WITH_LIMIT_FALSE';
 await assert.rejects(verifyMechanical(r,raw),/reproduce/);
});
test('duplicate JSON keys refused',()=>assert.throws(()=>parseBytes(Buffer.from('{"a":1,"a":2}')),/Duplicate/));
