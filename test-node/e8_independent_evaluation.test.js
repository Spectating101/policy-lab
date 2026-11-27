import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {assessLocalCsv,inspectArchivedExternalCase} from '../frontend/src/lib/e7ExternalAssessment.js';
import {scoreSubmission,aggregateScores} from '../scripts/e8_independent_evaluation.mjs';

const ROOT=process.cwd();
const command=(args)=>spawnSync(process.execPath,['scripts/e8_independent_evaluation.mjs',...args],
 {cwd:ROOT,encoding:'utf8'});
const load=async p=>JSON.parse(await readFile(p,'utf8'));
const fixture=join(ROOT,'docs/research/data/external_engines/e6f_pvdaq_weather_policy_assessment.json');
async function correctSubmission(dir){
 const template=await load(join(dir,'submission-template.json'));
 const csv=await readFile(join(dir,'sample-unsigned.csv'),'utf8');
 const e6f=await inspectArchivedExternalCase(await load(fixture),'e6f');
 const local=await assessLocalCsv({text:csv,capacityKw:5,filename:'sample-unsigned.csv'});
 template.session_id='tester-001';
 template.session_kind='external_candidate';
 template.answers={T1:'B',T2:'C',T3:'A',T4:'B',T5:'A',T6:'C',T7:'B',T8:'A'};
 template.artifact_refs.e6f_strict_decision_id=
  e6f.policies.find(x=>x.policy==='ENERGY-CASE-STRICT-006').decision_id;
 template.artifact_refs.csv_open_decision_id=
  local.policies.find(x=>x.policy==='LAB-CASE-OPEN-004').decision_id;
 template.self_report={
  used_browser_interface:true,completed_without_author_guidance:true,
  elapsed_minutes:24,real_decision_improved:'yes',would_reuse:'partly',
  willing_to_consider_paid_use:'unknown',decision_context:'Different model validity from custody.',
  obstacles:'Wanted clearer cited context.'
 };
 return template;
}
test('E8 packet generation is reproducible and has no prefilled correct answers or real source CSV',async()=>{
 const a=await mkdtemp(join(tmpdir(),'policy-e8-'));
 const result=command(['prepare','--out',a]);
 assert.equal(result.status,0,result.stderr);
 const manifest=await load(join(a,'manifest.json'));
 assert.equal(manifest.independent_outcomes_observed,0);
 assert.equal(manifest.independent_reviewers_recruited,0);
 assert.equal(manifest.files.length,4);
 const tasks=await load(join(a,'tasks.json'));
 assert.equal(tasks.tasks.length,8);
 const template=await load(join(a,'submission-template.json'));
 assert.equal(Object.values(template.answers).every(x=>x===null),true);
 assert.ok(Object.values(template.artifact_refs).every(x=>x===null));
 assert.match(await readFile(join(a,'sample-unsigned.csv'),'utf8'),/FICTIONAL-E8/);
 const before=await readFile(join(a,'manifest.json'),'utf8');
 assert.equal(command(['prepare','--out',a]).status,0);
 assert.equal(await readFile(join(a,'manifest.json'),'utf8'),before);
});
test('E8 scores eight objective judgments and two real recorded policy IDs, without inventing independent validation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'policy-e8-score-'));
 assert.equal(command(['prepare','--out',dir]).status,0);
 const completed=await correctSubmission(dir);
 const score=await scoreSubmission(completed);
 assert.equal(score.judgment.correct,8);
 assert.equal(score.judgment.answered,8);
 assert.equal(score.judgment.accuracy,1);
 assert.equal(score.artifact_replay.matched,2);
 assert.equal(score.task_completion,true);
 assert.equal(score.boundaries.externally_authenticated_reviewer,false);
 assert.equal(score.boundaries.external_value_or_willingness_to_pay_established,false);
 const submissionPath=join(dir,'submission.json');
 const output=join(dir,'tester-001-score.json');
 await writeFile(submissionPath,JSON.stringify(completed));
 const result=command(['score','--submission',submissionPath,'--out',output]);
 assert.equal(result.status,0,result.stderr);
 const disk=await load(output);
 assert.deepEqual(disk,score);
});
test('E8 missing artifacts, false classifications and no browser do not count as a completed usable pilot',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'policy-e8-neg-'));
 assert.equal(command(['prepare','--out',dir]).status,0);
 const completed=await correctSubmission(dir);
 completed.answers.T4='A';
 completed.answers.T7=null;
 completed.artifact_refs.e6f_strict_decision_id='0'.repeat(64);
 completed.self_report.used_browser_interface=false;
 completed.self_report.completed_without_author_guidance=false;
 const score=await scoreSubmission(completed);
 assert.equal(score.judgment.correct,6);
 assert.equal(score.judgment.answered,7);
 assert.equal(score.artifact_replay.matched,1);
 assert.equal(score.task_completion,false);
 const aggregate=aggregateScores([score]);
 assert.equal(aggregate.declared_unaided_browser_external_sessions,0);
 assert.equal(aggregate.independent_outside_identity_verified,false);
 assert.equal(aggregate.go_no_go,'MANUAL_EXTERNAL_REVIEW_REQUIRED');
});
test('E8 rejects forged protocol, duplicate identity, bad artifact and unknown response fields',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'policy-e8-attack-'));
 assert.equal(command(['prepare','--out',dir]).status,0);
 const base=await correctSubmission(dir);
 await assert.rejects(()=>scoreSubmission({...base,protocol_sha256:'0'.repeat(64)}),/protocol/);
 await assert.rejects(()=>scoreSubmission({...base,email:'sensitive@example.com'}),/keys mismatch/);
 await assert.rejects(()=>scoreSubmission({...base,session_id:'a'}),/session_id/);
 await assert.rejects(()=>scoreSubmission({...base,answers:{...base.answers,T1:'D'}}),/answer/);
 await assert.rejects(()=>scoreSubmission({...base,artifact_refs:{...base.artifact_refs,csv_open_decision_id:'wrong'}}),/artifact/);
 const valid=await scoreSubmission(base);
 assert.throws(()=>aggregateScores([valid,valid]),/duplicate session_id/);
});
test('E8 local aggregate collects only scores and never marks claimed external use as verified',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'policy-e8-aggregate-'));
 assert.equal(command(['prepare','--out',dir]).status,0);
 const session=await correctSubmission(dir);
 const scored=await scoreSubmission(session);
 const aggregateDir=join(dir,'scores');
 await mkdir(aggregateDir);
 await writeFile(join(aggregateDir,'tester-001-score.json'),JSON.stringify(scored));
 const output=join(dir,'aggregate.json');
 const cli=command(['aggregate','--scores',aggregateDir,'--out',output]);
 assert.equal(cli.status,0,cli.stderr);
 const a=await load(output);
 assert.equal(a.declared_external_candidate_sessions,1);
 assert.equal(a.declared_unaided_browser_external_sessions,1);
 assert.equal(a.objective_answers.accuracy,1);
 assert.equal(a.commercial_value_verified,false);
 assert.equal(a.go_no_go,'MANUAL_EXTERNAL_REVIEW_REQUIRED');
});

test('committed reviewer packet matches the exact regeneratable pilot release',async()=>{
 const temporary=await mkdtemp(join(tmpdir(),'policy-e8-release-'));
 assert.equal(command(['prepare','--out',temporary]).status,0);
 for(const filename of ['tasks.json','submission-template.json','sample-unsigned.csv','instructions.md','manifest.json']){
  const generated=await readFile(join(temporary,filename));
  const committed=await readFile(join(ROOT,'docs/product/e8_reviewer_packet',filename));
  assert.deepEqual(committed,generated,filename+' has drifted from the executable evaluator protocol');
 }
});

test('public browser CSV exactly matches the pre-registered fictitious reviewer source',async()=>{
 const source=await readFile(join(ROOT,'docs/product/e8_reviewer_packet/sample-unsigned.csv'));
 const served=await readFile(join(ROOT,'frontend/public/e8/sample-unsigned.csv'));
 assert.deepEqual(source,served,'browser reviewer sample must match CLI scoring fixture');
});
