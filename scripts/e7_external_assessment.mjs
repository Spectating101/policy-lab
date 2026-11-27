#!/usr/bin/env node
/** E7 independently reproducible external evidence-review report.
 * Source bytes and actual constraint-core decisions verified by E6c-E6f
 * adapters. Python physics must be replayed separately.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessLocalCsv,inspectArchivedExternalCase,portableE7Report}
 from '../frontend/src/lib/e7ExternalAssessment.js';
import {assessWeatherFromRoot} from '../experiments/external_engines/weather_contract_e6c_adapter.mjs';
import {assessE6dFromRoot} from '../experiments/external_engines/real_pv_validation_e6d_adapter.mjs';
import {evaluatePVDAQSystem4AtRoot} from '../experiments/external_engines/pvdaq_system4_e6e_adapter.mjs';
import {evaluateWeatherHoldoutAtRoot} from '../experiments/external_engines/pvdaq_e6f_weather_only_adapter.mjs';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hash=b=>createHash('sha256').update(b).digest('hex');
const pmap={
 e6c:['e6c_weather_policy_decisions.json',assessWeatherFromRoot],
 e6d:['e6d_policy_validation.json',assessE6dFromRoot],
 e6e:['e6e_pvdaq_system4_policy_assessment.json',evaluatePVDAQSystem4AtRoot],
 e6f:['e6f_pvdaq_weather_policy_assessment.json',evaluateWeatherHoldoutAtRoot]
};
const json=v=>JSON.stringify(v,null,2)+'\n';
const md=s=>String(s).replaceAll('|','/').replaceAll('\n',' ');
function parseArgs(argv){
 const p={};
 for(let i=0;i<argv.length;i++){
  if(argv[i]==='--help')return {help:true};
  if(!['--case','--out','--csv','--capacity-kw'].includes(argv[i]))throw Error('Unsupported argument '+argv[i]);
  if(!argv[i+1]||argv[i+1].startsWith('--'))throw Error(argv[i]+' needs a value');
  p[argv[i].slice(2)]=argv[++i];
 }
 return p;
}
function reportMarkdown(result){
 const out=['# Policy Lab E7: independent evidence assessment','',
  'Research-only decisions; no actual source ownership, authenticated energy claim or project finance established.',
  '','| Research case | What it supports | Actual policies | Original source verification |',
  '|---|---|---|---|'];
 for(const item of result){
  const a=item.assessment;
  out.push('| '+md(a.title)+' | '+md(a.support.map(x=>x.label+': '+x.value+' '+x.unit).join('; '))+
   ' | '+md(a.policies.map(x=>x.policy+': '+x.result).join('; '))+
   ' | '+(item.original_source_pin_replay_verified?'Source SHA + original decision replay':'Policy core replay only')+' |');
 }
 out.push('','## Required evidence before any live operator/financial claim','');
 for(const item of result){
  out.push('### '+item.assessment.title,'','Not established: '+md(item.assessment.not_established.join(' ')),'',
    'New evidence needed:',...item.assessment.next_evidence.map(x=>'- '+md(x)),'');
 }
 out.push('## Reproduction boundary','',
 'Rebuild these assessments by running: node scripts/e7_external_assessment.mjs --case all --out dist/research/e7',
 'The E6c-E6f original source hashes and Policy Lab decisions are checked by their original adapters. Re-run the historical Python physical models separately from their research scripts.','',
 'Model reproducibility does not establish actual source truth, meter signatures, economic profitability or legal issuance rights.','');
 return out.join('\n');
}
async function main(){
 const p=parseArgs(process.argv.slice(2));
 if(p.help){console.log('E7: --case all|e6c|e6d|e6e|e6f --out dir, OR --csv file --capacity-kw positive --out dir');return;}
 if(Boolean(p.csv)===Boolean(p.case))throw Error('Specify exactly one of --case or --csv');
 const cases=p.csv?[]:(p.case==='all'?Object.keys(pmap):[p.case]);
 if(cases.some(k=>!pmap[k]))throw Error('Unknown archived case');
 const result=[];
 if(p.csv){
  if(!p['capacity-kw'])throw Error('--csv requires --capacity-kw');
  const bytes=await readFile(resolve(p.csv));
  const assessment=await assessLocalCsv({text:bytes.toString('utf8'),
   capacityKw:p['capacity-kw'],filename:p.csv.split(/[/\\]/).pop(),evaluatedAt:new Date().toISOString()});
  result.push({id:'local',assessment:portableE7Report(assessment),
   source_sha256:hash(bytes),original_source_pin_replay_verified:false,
   source_note:'Unsigned original must be retained for independent replay.'});
 }else for(const id of cases){
  const [sourceFile,checkSource]=pmap[id];
  const bytes=await readFile(join(ROOT,'docs/research/data/external_engines',sourceFile));
  const source=JSON.parse(bytes.toString('utf8'));
  assert.deepStrictEqual(await checkSource(ROOT),source,'Pinned original model/source mismatch: '+id);
  const assessed=await inspectArchivedExternalCase(source,id);
  result.push({id,assessment:portableE7Report(assessed),
   source_sha256:hash(bytes),source_file:sourceFile,
   original_source_pin_replay_verified:true,
   python_engine_reexecuted_in_this_run:false});
 }
 const dest=resolve(p.out||'dist/research/e7');
 await mkdir(dest,{recursive:true});
 for(const row of result)await writeFile(join(dest,row.id+'-assessment.json'),json(row));
 await writeFile(join(dest,'report.md'),reportMarkdown(result));
 const files=result.map(row=>({case:row.id,file:row.id+'-assessment.json',
  sha256:hash(Buffer.from(json(row))),source_sha256:row.source_sha256,
  original_source_pin_replay_verified:row.original_source_pin_replay_verified}));
 const manifest={schema:'policylab.e7_evaluator_release.v1',
  research_only:true,no_live_claim_issuance_or_project_cash_verified:true,
  python_models_executed_in_this_node_run:false,files};
 await writeFile(join(dest,'manifest.json'),json(manifest));
 console.log(json({destination:dest,files,report:'report.md',research_only:true}));
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
