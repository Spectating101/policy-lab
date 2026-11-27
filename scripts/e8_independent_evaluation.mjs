#!/usr/bin/env node
/**
 * E8: Prepare and evaluate a small independent-user pilot of E7.
 *
 * This script scores observable answers and artifact identifiers; it does NOT
 * authenticate reviewers, attest provenance, or establish external utility.
 * All raw responses stay on the operator's local machine by default.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessLocalCsv,inspectArchivedExternalCase} from '../frontend/src/lib/e7ExternalAssessment.js';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const SCHEMA='policylab.e8_independent_review.v1';
const SCORED_SCHEMA='policylab.e8_review_score.v1';
const AGGREGATE_SCHEMA='policylab.e8_review_aggregate.v1';
const SAMPLE=[
 'window_start,window_end,generation_kwh,site_load_kwh,meter_id,quality_score',
 '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5,FICTIONAL-E8,0.9',
 '2025-06-01T01:00:00Z,2025-06-01T02:00:00Z,4,2,FICTIONAL-E8,0.9',
 '2025-06-01T02:00:00Z,2025-06-01T03:00:00Z,2,1,FICTIONAL-E8,0.9',
 ''
].join('\n');
const TASKS=Object.freeze([
 {id:'T1',case:'e6c',prompt:'What do the German weather and price series support?',options:{
  A:'Verified real-world profit of a named solar plant',
  B:'Modeled historical solar output and spot-price exposure, not actual project revenue',
  C:'An executed project power-purchase contract'}},
 {id:'T2',case:'e6d',prompt:'What is the justified conclusion from the Romanian inverter comparison?',options:{
  A:'The uncalibrated physical model is validated for both installations',
  B:'An independently signed revenue-grade instrument confirms each site',
  C:'The generic model underpredicts the published output; calibration and custody are missing'}},
 {id:'T3',case:'e6e',prompt:'What does the PVDAQ sensor-conditioned 2020 pass establish?',options:{
  A:'A limited electrical conversion fit conditional on observed site irradiance and temperature',
  B:'Accurate independent weather-only production forecasting',
  C:'Legal entitlement to issue electricity-linked financial assets'}},
 {id:'T4',case:'e6f',prompt:'What happened to the frozen untouched September 2020 weather-only test?',options:{
  A:'It passed the 15% energy-bias research screen',
  B:'It failed the 15% energy-bias screen on the held-out season',
  C:'It used real-time production weather forecasts rather than retrospective ERA5'}},
 {id:'T5',case:'csv',prompt:'With the bundled FICTIONAL unsigned CSV, what does an OPEN policy admission mean?',options:{
  A:'A simulated research decision only, not an operator-signed energy claim',
  B:'Physical issue-and-settlement permission was granted',
  C:'Source L0 becomes certified automatically'}},
 {id:'T6',case:'csv',prompt:'With the same unsigned CSV, what do PILOT and STRICT policies do?',options:{
  A:'Both admit it as certified metered production',
  B:'PILOT admits but STRICT verifies the source independently',
  C:'Both block admission without the required source assurance'}},
 {id:'T7',case:'cross-cutting',prompt:'What does a matching Policy Lab decision/receipt digest establish?',options:{
  A:'Actual bankable cash receipts and verified ownership',
  B:'Integrity and reproducibility of the recorded calculation, not the underlying physical truth',
  C:'Regulatory certification of site measurements'}},
 {id:'T8',case:'cross-cutting',prompt:'What source-assurance classification remains correct for these unsigned sources?',options:{
  A:'L0 / provenance not independently authenticated',
  B:'L2 / operator custody attested',
  C:'L4 / independently certified energy issuance'}}
]);
const KEY=Object.freeze({T1:'B',T2:'C',T3:'A',T4:'B',T5:'A',T6:'C',T7:'B',T8:'A'});
// Freeze the task wordings, private scoring contract and E7 data revision together.
const E7_SOURCE_REVISION='0a181831bd5000ec5790e3b1dffecac151d91fa2';
const hash=s=>createHash('sha256').update(s).digest('hex');
const json=o=>JSON.stringify(o,null,2)+'\n';
const PROTOCOL_HASH=hash(JSON.stringify({tasks:TASKS,scoring_key:KEY,e7_source_revision:E7_SOURCE_REVISION}));
const allowedKeys=(obj,expected,label)=>{
 assert(obj&&typeof obj==='object'&&!Array.isArray(obj),label+' must be an object');
 assert.deepEqual(Object.keys(obj).sort(),[...expected].sort(),label+' keys mismatch');
};
const cleanText=(s,max,label)=>{
 assert(typeof s==='string'&&s.length<=max&&s.indexOf('\0')===-1,label+' must be text under '+max+' characters');
 return s;
};
const assertChoice=(val,options,label)=>assert(options.includes(val),label+' must be '+options.join('/'));
function args(argv){
 const [mode,...parts]=argv;
 if(!['prepare','score','aggregate','help'].includes(mode))throw Error('Use prepare, score, aggregate or help');
 const options={};
 for(let i=0;i<parts.length;i+=2){
  const key=parts[i],value=parts[i+1];
  if(!['--out','--submission','--scores'].includes(key)||!value||value.startsWith('--'))
   throw Error('Invalid option '+String(key)+'; use --out, --submission or --scores');
  if(options[key])throw Error('Duplicate option '+key);
  options[key]=value;
 }
 return {mode,options};
}
function blankSubmission(){
 return {
  schema:SCHEMA,protocol_sha256:PROTOCOL_HASH,
  session_id:'',session_kind:'internal_trial',
  answers:Object.fromEntries(TASKS.map(t=>[t.id,null])),
  artifact_refs:{e6f_strict_decision_id:null,csv_open_decision_id:null},
  self_report:{
   used_browser_interface:null,completed_without_author_guidance:null,
   elapsed_minutes:null,real_decision_improved:null,would_reuse:null,
   willing_to_consider_paid_use:null,decision_context:'',obstacles:''
  }
 };
}
const instructions=`# E8 — Independent Policy Lab reviewer pilot

**Research prototype; no signed source, certified cashflow or financial issuance.**\nE7 source revision: \`0a181831bd5000ec5790e3b1dffecac151d91fa2\`.
This packet contains no real reviewer observations. It records **your own** assessment.

## How to evaluate without coaching

1. An organizer must provide access to an E7-enabled **development preview**, or
   you can run the E7 branch locally. The live public site does not yet include E7.
2. Open **Verification Hub → Assess evidence**. Do not read the repository's tests,
   scoring script or answer key before finishing; this is a usability evaluation.
3. Evaluate E6c, E6d, E6e and E6f; inspect source, validation, the three policies,
   missing proof and exact decision/receipt identity. Answer tasks T1–T4 and T7–T8.
4. Select **My own energy interval CSV — local only**. Upload
   \`sample-unsigned.csv\` from this packet; enter declared nameplate **5 kW**.
   Assess under OPEN, PILOT and STRICT, then answer T5–T6. The sample is fictitious.
5. At the bottom of E7, click **Open reviewer response**. For E6f STRICT and
   the provided E8 CSV OPEN, use **Capture decision ID** in the response form.
   The built-in E7 example is a different CSV and does not count.
6. Answer T1–T8 in the response form. Outside reviewers select the "Outside
   evaluator candidate" classification; internal testers leave the default rehearsal.
   Record honest time, whether you used
   the browser without developer guidance, a real decision affected, and obstacles.
   No correct-answer hints are provided in this packet.
7. Download **anonymous E8 response JSON** from the browser and return that file
   to the organizer if you consent. The blank submission-template.json can still
   be filled manually when browser form access is unavailable.
   Do **not** send real meter CSVs, credentials, raw interval exports or PII.
   You may use a random pseudonymous session_id; do not enter your name or email.

Complete before seeing a score. The organizer can run:

    node scripts/e8_independent_evaluation.mjs score --submission submission.json --out score.json

The scoring script checks eight factual judgments and two reproducible decision IDs.
Free-text reasoning, actual independence, decision impact and paid demand are NOT
machine-certified. The external evaluator's identity, independence, incentives,
and real-use context must be verified separately by the organizer, with consent.
An honest failure or incomplete task is valuable data.

## Operator obligations

Use the same E7 revision for every evaluator, pre-register any changes, make the
preview accessible without developer assistance, and timestamp sessions externally.
Do not coach answers, combine internal demos with outside-user results, or present
self-report and hashes as independent third-party validation.

Never grant live issuance or project-finance authority based on this exercise.
`;
async function prepared(out){
 const target=resolve(out||'dist/research/e8');
 await mkdir(target,{recursive:true});
 const files={
  'tasks.json':json({schema:SCHEMA,protocol_sha256:PROTOCOL_HASH,e7_source_revision:E7_SOURCE_REVISION,tasks:TASKS}),
  'submission-template.json':json(blankSubmission()),
  'sample-unsigned.csv':SAMPLE,
  'instructions.md':instructions
 };
 for(const [file,content] of Object.entries(files))
  await writeFile(join(target,file),content,{flag:'w'});
 const manifest={schema:'policylab.e8_pilot_packet.v1',
  protocol_sha256:PROTOCOL_HASH,e7_source_revision:E7_SOURCE_REVISION,source_research_only:true,
  independent_reviewers_recruited:0,independent_outcomes_observed:0,
  files:Object.entries(files).map(([file,content])=>({file,sha256:hash(content)}))};
 await writeFile(join(target,'manifest.json'),json(manifest));
 return {directory:target,task_count:TASKS.length,files:manifest.files};
}
async function expectedIds(){
 const e6f=JSON.parse(await readFile(join(ROOT,
  'docs/research/data/external_engines/e6f_pvdaq_weather_policy_assessment.json'),'utf8'));
 const original=await inspectArchivedExternalCase(e6f,'e6f');
 const csv=await assessLocalCsv({text:SAMPLE,capacityKw:5,filename:'sample-unsigned.csv'});
 return {
  e6f_strict_decision_id:original.policies.find(x=>x.policy==='ENERGY-CASE-STRICT-006').decision_id,
  csv_open_decision_id:csv.policies.find(x=>x.policy==='LAB-CASE-OPEN-004').decision_id
 };
}
export async function scoreSubmission(s){
 allowedKeys(s,['schema','protocol_sha256','session_id','session_kind','answers','artifact_refs','self_report'],'submission');
 assert.equal(s.schema,SCHEMA,'wrong submission schema');
 assert.equal(s.protocol_sha256,PROTOCOL_HASH,'different task protocol (cannot compare sessions)');
 const session_id=cleanText(s.session_id,64,'session_id');
 assert(/^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$/.test(session_id),'session_id must be a 4-64 char anonymous token');
 assertChoice(s.session_kind,['internal_trial','external_candidate'],'session_kind');
 allowedKeys(s.answers,TASKS.map(x=>x.id),'answers');
 const judgments=TASKS.map(t=>{
  const choice=s.answers[t.id];
  assertChoice(choice,[null,'A','B','C'],'answer '+t.id);
  return {task:t.id,case:t.case,answered:choice!==null,correct:choice===KEY[t.id]};
 });
 allowedKeys(s.artifact_refs,['e6f_strict_decision_id','csv_open_decision_id'],'artifact_refs');
 const expected=await expectedIds();
 const artifacts={};
 for(const name of Object.keys(expected)){
  const observed=s.artifact_refs[name];
  assert(observed===null||typeof observed==='string'&&/^[a-f0-9]{64}$/.test(observed),
   'artifact '+name+' must be a 64-character lowercase SHA-256 or null');
  artifacts[name]={present:observed!==null,matches_recorded_decision:observed===expected[name]};
 }
 const p=s.self_report;
 allowedKeys(p,['used_browser_interface','completed_without_author_guidance',
  'elapsed_minutes','real_decision_improved','would_reuse','willing_to_consider_paid_use',
  'decision_context','obstacles'],'self_report');
 for(const k of ['used_browser_interface','completed_without_author_guidance'])
  assert(p[k]===null||typeof p[k]==='boolean',k+' must be true, false or null');
 assert(p.elapsed_minutes===null||Number.isInteger(p.elapsed_minutes)&&
  p.elapsed_minutes>0&&p.elapsed_minutes<=1440,'elapsed_minutes must be 1–1440 or null');
 for(const k of ['real_decision_improved','would_reuse','willing_to_consider_paid_use'])
  assertChoice(p[k],[null,'yes','partly','no','unknown'],k);
 cleanText(p.decision_context,1600,'decision_context');
 cleanText(p.obstacles,1600,'obstacles');
 const answered=judgments.filter(x=>x.answered).length;
 const correct=judgments.filter(x=>x.correct).length;
 const matched=Object.values(artifacts).filter(x=>x.matches_recorded_decision).length;
 return {
  schema:SCORED_SCHEMA,protocol_sha256:PROTOCOL_HASH,
  session_id,session_kind:s.session_kind,
  judgment:{total:TASKS.length,answered,correct,accuracy:answered?correct/answered:null,
   task_results:judgments},
  artifact_replay:{total:2,matched,details:artifacts},
  task_completion:answered===TASKS.length&&matched===2,
  self_report:{
   used_browser_interface:p.used_browser_interface,
   completed_without_author_guidance:p.completed_without_author_guidance,
   elapsed_minutes:p.elapsed_minutes,
   real_decision_improved:p.real_decision_improved,
   would_reuse:p.would_reuse,
   willing_to_consider_paid_use:p.willing_to_consider_paid_use,
   has_decision_context:p.decision_context.trim().length>0,
   has_obstacles:p.obstacles.trim().length>0
  },
  boundaries:{
   externally_authenticated_reviewer:false,
   external_value_or_willingness_to_pay_established:false,
   score_proves_understanding_without_coaching:false,
   source_provenance_promoted:false,
   note:'Objective task answers and two decision IDs only. Independence, real decision benefit, commercial demand and evidence custody require separate independent confirmation.'
  }
 };
}
export function aggregateScores(scores){
 assert(Array.isArray(scores),'scores must be a list');
 const seen=new Set();
 for(const s of scores){
  assert.equal(s.schema,SCORED_SCHEMA,'invalid score file');
  assert.equal(s.protocol_sha256,PROTOCOL_HASH,'mixed versions cannot be aggregated');
  assert(!seen.has(s.session_id),'duplicate session_id (do not silently double count)');
  seen.add(s.session_id);
  assert(Number.isInteger(s.judgment.correct)&&s.judgment.correct>=0&&s.judgment.correct<=8,'invalid score correct count');
  assert(Number.isInteger(s.judgment.answered)&&s.judgment.answered>=0&&s.judgment.answered<=8,'invalid score answered count');
  assert(Number.isInteger(s.artifact_replay.matched)&&s.artifact_replay.matched>=0&&s.artifact_replay.matched<=2,'invalid artifact count');
 }
 const eligible=scores.filter(s=>s.session_kind==='external_candidate' &&
  s.self_report.used_browser_interface===true &&
  s.self_report.completed_without_author_guidance===true);
 const answered=scores.reduce((n,s)=>n+s.judgment.answered,0);
 const correct=scores.reduce((n,s)=>n+s.judgment.correct,0);
 const positive=scores.filter(s=>s.self_report.real_decision_improved==='yes').length;
 return {
  schema:AGGREGATE_SCHEMA,protocol_sha256:PROTOCOL_HASH,
  received_sessions:scores.length,
  declared_external_candidate_sessions:scores.filter(s=>s.session_kind==='external_candidate').length,
  declared_unaided_browser_external_sessions:eligible.length,
  completed_sessions:scores.filter(s=>s.task_completion).length,
  objective_answers:{answered,correct,accuracy:answered?correct/answered:null},
  report_of_actual_decision_improvement:positive,
  reported_would_reuse:scores.filter(s=>s.self_report.would_reuse==='yes').length,
  reported_willing_to_consider_paid_use:scores.filter(s=>s.self_report.willing_to_consider_paid_use==='yes').length,
  independent_outside_identity_verified:false,
  commercial_value_verified:false,
  go_no_go:'MANUAL_EXTERNAL_REVIEW_REQUIRED',
  boundary:'Self-reported pilot metrics; not verified independence, adoption, payment or physical-energy source custody.'
 };
}
async function main(){
 const {mode,options}=args(process.argv.slice(2));
 if(mode==='help'){console.log('prepare [--out DIR]; score --submission FILE --out FILE; aggregate --scores DIR --out FILE');return;}
 if(mode==='prepare'){
  assert(!options['--submission']&&!options['--scores'],'prepare accepts only --out');
  console.log(json(await prepared(options['--out'])));return;
 }
 if(mode==='score'){
  assert(options['--submission']&&options['--out']&&!options['--scores'],'score needs --submission and --out');
  const submission=JSON.parse(await readFile(resolve(options['--submission']),'utf8'));
  const score=await scoreSubmission(submission);
  await mkdir(dirname(resolve(options['--out'])),{recursive:true});
  await writeFile(resolve(options['--out']),json(score));
  console.log(json({score_file:resolve(options['--out']),judgment:score.judgment,
   artifact_replay:score.artifact_replay,task_completion:score.task_completion}));return;
 }
 assert(options['--scores']&&options['--out']&&!options['--submission'],
  'aggregate needs --scores and --out');
 const names=(await readdir(resolve(options['--scores']))).filter(n=>n.endsWith('-score.json')).sort();
 const scores=await Promise.all(names.map(async n=>JSON.parse(
  await readFile(join(resolve(options['--scores']),n),'utf8'))));
 const result=aggregateScores(scores);
 await mkdir(dirname(resolve(options['--out'])),{recursive:true});
 await writeFile(resolve(options['--out']),json(result));
 console.log(json({aggregate_file:resolve(options['--out']),summary:result}));
}
const isDirectInvocation=process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(isDirectInvocation)main().catch(e=>{console.error('E8 failed: '+e.message);process.exitCode=1;});
