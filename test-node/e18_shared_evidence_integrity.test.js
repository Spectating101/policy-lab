import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {e10Cases} from '../scripts/e10_adversarial_cases.mjs';
import {assessLocalCsv} from '../frontend/src/lib/e7ExternalAssessment.js';
import {validateE10CsvInput} from '../packages/constraint-core/src/evidence-integrity.js';
import {E10_PHYSICAL_MARGIN} from '../frontend/src/lib/e10CsvIntegrity.js';
import {autoMapColumns,parseCsv} from '../packages/constraint-core/src/csv.js';

const root=process.cwd();
const cli=(args)=>spawnSync(process.execPath,['scripts/policy_lab_assess.mjs',...args],
  {cwd:root,encoding:'utf8',maxBuffer:2e6});
const sample=await readFile('docs/product/e8_reviewer_packet/sample-unsigned.csv','utf8');
const makeDir=()=>mkdtemp(join(tmpdir(),'pl-e18-parity-'));

test('single policy-neutral screen is the same function via browser and core, no duplicate implementation',()=>{
 assert.equal(E10_PHYSICAL_MARGIN,1.10);
 const {headers,rows}=parseCsv(sample);
 assert.equal(validateE10CsvInput({headers,rows,mapping:autoMapColumns(headers),capacityKw:5}).rows_checked,3);
});

test('all 34 frozen E10 adversarial cases have the same accept/reject outcome in browser and CLI',async()=>{
 const dir=await makeDir();
 try{
  assert.equal(e10Cases.length,34);
  let accepts=0,rejects=0;
  for(const c of e10Cases){
   const capacity=c.capacityKw??5;
   let browserAccepted=false;
   try{
    await assessLocalCsv({text:c.csv,capacityKw:capacity,filename:'synthetic-'+c.id+'.csv'});
    browserAccepted=true;
   }catch{}
   const input=join(dir,c.id+'.csv'),out=join(dir,'assessment-'+c.id);
   await writeFile(input,c.csv);
   const p=cli(['--csv',input,'--capacity-kw',String(capacity),'--out',out]);
   const cliAccepted=p.status===0;
   assert.equal(browserAccepted,c.expected==='accept_l0','browser oracle '+c.id);
   assert.equal(cliAccepted,browserAccepted,'CLI/browser disagreed on '+c.id+': '+p.stderr.slice(0,260));
   if(cliAccepted){
    accepts++;
    const assessment=JSON.parse(await readFile(join(out,'assessment.json'),'utf8'));
    assert.equal(assessment.assurance.actual_level,'L0');
    assert.equal(assessment.decision.result,assessment.decision.admitted_maximum>0?'ADMIT_WITH_LIMIT':'BLOCKED');
   }else{
    rejects++;
    assert.equal(p.status,1,'expect exit 1 on invalid data '+c.id);
    await assert.rejects(readFile(join(out,'assessment.json')), /ENOENT/,
      'rejected source may not create a decision '+c.id);
   }
  }
  assert.equal(accepts,10);assert.equal(rejects,24);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('concrete E17 300 kWh generation in one hour under a 5 kW declaration is rejected on both entry points',async()=>{
 const dir=await makeDir();
 try{
  const csv=sample.replace('2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5',
                           '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,300,1.5');
  await assert.rejects(assessLocalCsv({text:csv,capacityKw:5}),/exceeds declared 5 kW/);
  const input=join(dir,'impossible.csv');await writeFile(input,csv);
  const out=join(dir,'rejected');
  const p=cli(['--csv',input,'--capacity-kw','5','--out',out]);
  assert.equal(p.status,1,p.stdout);
  assert.match(p.stderr,/E10 CSV integrity: row 2 generation_kwh exceeds declared 5 kW/);
  await assert.rejects(readFile(join(out,'decision.json')),/ENOENT/);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('CLI time-zone and interval-duration preparation uses the same physical screen',async()=>{
 const dir=await makeDir();
 try{
  const good=['startTime,pvWh,loadWh','2025-06-01T00:00:00,2,0.5','2025-06-01T00:30:00,2,0.5'].join('\n')+'\n';
  const bad=good.replace('00:00:00,2,0.5','00:00:00,20,0.5');
  const args=['--capacity-kw','5','--assume-utc-offset','+00:00',
   '--map','timestamp=startTime,generation_kwh=pvWh,site_load_kwh=loadWh',
   '--interval-minutes','30'];
  for(const [csv,valid,label] of [[good,true,'valid'],[bad,false,'invalid']]){
   const input=join(dir,label+'.csv'),out=join(dir,label+'-assessment');
   await writeFile(input,csv);
   const p=cli(['--csv',input,'--out',out,...args]);
   assert.equal(p.status,valid?0:1,p.stderr);
   if(valid) {
    const assessment=JSON.parse(await readFile(join(out,'assessment.json'),'utf8'));
    assert.equal(assessment.window.intervals,2);
    assert.equal(assessment.assurance.actual_level,'L0');
   }else{
    assert.match(p.stderr,/exceeds declared/);
    await assert.rejects(readFile(join(out,'receipt.json')),/ENOENT/);
   }
  }
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('strict screen is never skipped for custom policies, and positive capacity is mandatory',async()=>{
 const dir=await makeDir();
 try{
  const file=join(dir,'source.csv');
  await writeFile(file,sample);
  const p=cli(['--csv',file,'--out',join(dir,'missing'), '--policy-file',
   'examples/policies/EXAMPLE-QUALITY-FILTER-001.json']);
  assert.equal(p.status,1);
  assert.match(p.stderr,/capacity/i);
  const impossible=sample.replace('2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5',
    '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,300,1.5');
  await writeFile(file,impossible);
  const q=cli(['--csv',file,'--out',join(dir,'custom-rejected'),'--capacity-kw','5',
    '--policy-file','examples/policies/EXAMPLE-QUALITY-FILTER-001.json']);
  assert.equal(q.status,1);
  assert.match(q.stderr,/E10 CSV integrity/);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('independent verifier re-screens stored evidence, including legacy bundles without E18 metadata',async()=>{
 const dir=await makeDir();
 try{
  const source=join(dir,'fictional.csv'),out=join(dir,'assessment');
  await writeFile(source,sample);
  const made=cli(['--csv',source,'--out',out,'--capacity-kw','5']);
  assert.equal(made.status,0,made.stderr);
  const base=spawnSync(process.execPath,['scripts/policy_lab_verify_assessment.mjs','--dir',out,'--json'],
    {cwd:root,encoding:'utf8'});
  assert.equal(base.status,0,base.stderr);
  const valid=JSON.parse(base.stdout);
  assert(valid.checks.some(x=>x.name.includes('shared E10 physical integrity')&&x.pass));
  const summaryPath=join(out,'assessment.json'),summary=JSON.parse(await readFile(summaryPath,'utf8'));
  assert.equal(summary.input_integrity_screen.rows_checked,3);
  // Simulate an older assessment lacking an explicit E18 field; it must still be
  // screened against its stored intervals and declared nameplate context.
  delete summary.input_integrity_screen;
  await writeFile(summaryPath,JSON.stringify(summary,null,2)+'\n');
  const legacy=spawnSync(process.execPath,['scripts/policy_lab_verify_assessment.mjs','--dir',out,'--json'],
    {cwd:root,encoding:'utf8'});
  const legacyScreen=JSON.parse(legacy.stdout).checks.find(x=>x.name.includes('shared E10 physical integrity'));
  assert(legacyScreen?.pass===true);
  const envelopePath=join(out,'evidence-envelope.json');
  const envelope=JSON.parse(await readFile(envelopePath,'utf8'));
  envelope.intervals[0].generation_kwh=300;
  await writeFile(envelopePath,JSON.stringify(envelope,null,2)+'\n');
  const tampered=spawnSync(process.execPath,['scripts/policy_lab_verify_assessment.mjs','--dir',out,'--json'],
    {cwd:root,encoding:'utf8'});
  assert.equal(tampered.status,1);
  const screened=JSON.parse(tampered.stdout).checks.find(x=>x.name.includes('shared E10 physical integrity'));
  assert.equal(screened.pass,false);
  assert.match(screened.detail,/exceeds declared 5 kW/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
