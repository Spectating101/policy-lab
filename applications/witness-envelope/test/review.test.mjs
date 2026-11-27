import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { evaluate, verify } from '../review.mjs';

const hash = b => createHash('sha256').update(b).digest('hex');
const file = name => readFileSync(new URL('./fixtures/'+name+'.json',import.meta.url));
const originals = () => ({
  feasibilityBytes:file('feasibility'),
  experimentBytes:file('experiment'),
  stationBytes:file('station'),
  nativeBytes:file('native'),
  expectedSha256:hash(file('feasibility'))
});
const alter=(bytes,fn)=>{const obj=JSON.parse(bytes);fn(obj);return Buffer.from(JSON.stringify(obj));};
test('original load blocked, revised 13 ohm admitted, 15 ohm minimum current blocked',async()=>{
  const base=originals();
  assert.equal((await evaluate({...base,selectedLoadOhm:10})).decision,'BLOCKED');
  assert.equal((await evaluate({...base,selectedLoadOhm:15})).decision,'BLOCKED');
  const good=await evaluate({...base,selectedLoadOhm:13});
  assert.equal(good.decision,'ADMIT_WITH_LIMIT');
  assert.equal(good.physical_authority_granted,false);
  assert.equal((await verify({review:good,...base})).verified,true);
});
test('changed HS feasibility bytes are rejected even if embedded summary is plausible',async()=>{
  const base=originals();
  const changed=alter(base.feasibilityBytes,j=>{j.candidates[3].worst_power.load_power_w+=0.2});
  await assert.rejects(evaluate({...base,feasibilityBytes:changed,selectedLoadOhm:13}),/External pin/);
  await assert.rejects(evaluate({...base,feasibilityBytes:changed,expectedSha256:hash(changed),selectedLoadOhm:13}),/independent power/);
});
test('source spec, frozen trial and native check cannot be changed unnoticed',async()=>{
  const base=originals();
  const station=alter(base.stationBytes,j=>{j.maximum_bus_voltage_v=5.5});
  await assert.rejects(evaluate({...base,stationBytes:station,selectedLoadOhm:13}),/Station source differs/);
  const plan=alter(base.experimentBytes,j=>{j.required_power_headroom_fraction=0});
  await assert.rejects(evaluate({...base,experimentBytes:plan,selectedLoadOhm:13}),/Frozen HS experiment/);
  const native=alter(base.nativeBytes,j=>{j.hardware_powered=true});
  await assert.rejects(evaluate({...base,nativeBytes:native,selectedLoadOhm:13}),/frozen HS experiment or native replay changed|Frozen HS experiment or native replay changed/);
});
test('weaker requirements cannot justify physical authorization',async()=>{
  const base=originals();
  const review=await evaluate({...base,selectedLoadOhm:13});
  review.physical_authority_granted=true;
  await assert.rejects(verify({review,...base}),/differs/);
  const other=await evaluate({...base,selectedLoadOhm:13});
  other.decision='ADMIT_NO_LIMIT';
  await assert.rejects(verify({review:other,...base}),/differs/);
});
test('duplicate JSON keys fail at the source boundary',async()=>{
  const base=originals();
  const malformed=Buffer.from('{"schema":"hardware_splicer.witness_envelope_design_experiment.v1","schema":"forged"}');
  await assert.rejects(evaluate({...base,feasibilityBytes:malformed,expectedSha256:hash(malformed),selectedLoadOhm:10}),/Duplicate/);
});
