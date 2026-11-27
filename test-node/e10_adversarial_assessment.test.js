import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {e10Cases} from '../scripts/e10_adversarial_cases.mjs';
import {runAdversarialAssessment} from '../scripts/e10_adversarial_assessment.mjs';
import {assessLocalCsv,portableE7Report} from '../frontend/src/lib/e7ExternalAssessment.js';
import {E10_PHYSICAL_MARGIN} from '../frontend/src/lib/e10CsvIntegrity.js';

const fixture=JSON.parse(await readFile('docs/product/e8_reviewer_packet/manifest.json','utf8'));
const e8sample=await readFile('docs/product/e8_reviewer_packet/sample-unsigned.csv','utf8');
const sha64=/^[0-9a-f]{64}$/;
test('E10 34-case adversarial corpus has explicit oracles and no unexpected simulated OPEN admissions',async()=>{
 const expectedIds=new Set(e10Cases.map(x=>x.id));
 assert.equal(expectedIds.size,e10Cases.length,'corpus IDs must be distinct');
 assert.equal(e10Cases.length,34);
 const result=await runAdversarialAssessment();
 assert.equal(result.cases,34);
 assert.equal(result.passed,34,JSON.stringify(result.findings.filter(x=>!x.pass)));
 assert.equal(result.failed,0);
 assert.equal(result.unsafe_acceptances,0);
 assert.equal(result.actual_rejections,24);
 assert.equal(result.original_source_authentication_performed,false);
 assert.equal(result.physical_model_validation_performed,false);
 for(const f of result.findings){
  assert.match(f.csv_sha256,sha64);
  assert.equal(f.pass,true,f.case+' regression');
  if(f.accepted)assert.equal(f.source_assurance,'L0');
 }
});
test('E10 leaves official E8 fictional sample hashes and decision identities intact',async()=>{
 const r=await assessLocalCsv({text:e8sample,capacityKw:5,filename:'sample-unsigned.csv'});
 assert.equal(r.source_record.original_eligible_surplus_kwh,4.5);
 assert.equal(r.input_integrity_screen.rows_checked,3);
 assert.equal(r.input_integrity_screen.nominal_capacity_kw,5);
 assert.equal(r.input_integrity_screen.physical_upper_bound_margin,E10_PHYSICAL_MARGIN);
 assert.equal(r.provenance_level,'L0');
 assert.equal(r.policies[0].result,'ADMIT_WITH_LIMIT');
 assert.equal(r.policies[1].result,'BLOCKED');
 assert.equal(r.policies[2].result,'BLOCKED');
 assert.match(r.policies[0].decision_id,sha64);
 assert.equal(r.input_integrity_screen.source_assurance,'L0_NOT_AUTHENTICATED');
 const p=portableE7Report(r);
 assert.equal(p.input_integrity_screen.rows_checked,3);
 assert.equal(p.original_objects.raw_intervals_withheld_for_privacy,true);
 assert.equal(fixture.source_research_only,true);
});
test('E10 accepts nominal no-solar interval without manufacturing positive surplus',async()=>{
 const x=e10Cases.find(x=>x.id==='06_valid_generation_zero');
 const r=await assessLocalCsv({text:x.csv,capacityKw:5});
 assert.equal(r.source_record.original_eligible_surplus_kwh,0);
 assert.equal(r.policies[0].result,'BLOCKED');
 assert.equal(r.provenance_level,'L0');
});
test('E10 finite seeded variation rejects implausible energy at many time resolutions',async()=>{
 let state=91027;
 const rand=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/2**32;};
 const minutes=[5,10,15,30,60,90,120,180];
 for(let n=0;n<48;n++){
  const m=minutes[Math.floor(rand()*minutes.length)];
  const capacity=Number((1+rand()*50).toFixed(3));
  const max=capacity*m/60*E10_PHYSICAL_MARGIN;
  const anomaly=max+0.1+rand()*100;
  const end=new Date(Date.parse('2025-06-01T00:00:00Z')+m*60000).toISOString();
  const nextEnd=new Date(Date.parse(end)+m*60000).toISOString();
  const make=(g0)=>[
   'window_start,window_end,generation_kwh,site_load_kwh,meter_id',
   '2025-06-01T00:00:00Z,'+end+','+g0+',0,M-1',
   end+','+nextEnd+',0,0,M-1',
   ''
  ].join('\n');
  await assert.rejects(()=>assessLocalCsv({text:make(anomaly),capacityKw:capacity}),/exceeds declared/,'seeded scenario '+n);
  const accepted=await assessLocalCsv({text:make(Math.max(0,max*0.7)),capacityKw:capacity});
  assert.equal(accepted.provenance_level,'L0','seeded acceptance remains unsigned L0');
 }
});
test('E10 CLI report is byte-reproducible and never claims external data validation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'policy-e10-'));
 const run=()=>spawnSync(process.execPath,['scripts/e10_adversarial_assessment.mjs','--out',dir],{
  cwd:process.cwd(),encoding:'utf8'
 });
 const a=run();assert.equal(a.status,0,a.stderr);
 const bytes=await readFile(join(dir,'assessment.json'),'utf8');
 assert.match(bytes,/"physical_model_validation_performed": false/);
 assert.match(bytes,/"external_reviewer_validation_performed": false/);
 const b=run();assert.equal(b.status,0,b.stderr);
 assert.equal(await readFile(join(dir,'assessment.json'),'utf8'),bytes);
 const report=await readFile(join(dir,'report.md'),'utf8');
 assert.match(report,/Deterministic synthetic tests only/);
});
