import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {
 crossCaseEvidence,verifyJuneWithinYear,verifyReplay,STAGES
} from '../scripts/lib/renewables_release_integrity.mjs';

const root=process.cwd();
const readJson=async(path)=>JSON.parse(await readFile(path,'utf8'));
test('all eight E1–E5c case stage definitions use disjoint frozen outputs',()=>{
 assert.equal(STAGES.length,8);
 assert.deepEqual(STAGES.map(s=>s.id),['E1','E2','E3','E4a','E4b','E5a','E5b','E5c']);
 assert.equal(new Set(STAGES.map(s=>s.frozen)).size,8);
 assert.equal(new Set(STAGES.map(s=>s.code)).size,8);
});
test('cross-case internal consistency verifies source coverage, shared baselines, and funding denominators',async()=>{
 const cross=await crossCaseEvidence(root);
 assert.equal(cross.passed,12);
 assert.equal(cross.source_snapshots.annual.rows,8760);
 assert.equal(cross.source_snapshots.opsd.rows,8730);
 assert.equal(cross.source_snapshots.june.rows,720);
 assert.equal(cross.source_snapshots.spain.rows,720);
 assert.equal(cross.artifacts.e5a.hourly_ledger_rows,43800);
});
test('E1 June German published snapshot is exactly a subset of E3 annual source',async()=>{
 const r=await verifyJuneWithinYear(root);
 assert.equal(r.hours,720);
 assert.equal(r.result,'IDENTICAL_EXACT_HOURLY_VALUES');
});
test('fingerprint and source tampering fails fast; does not mutate actual original Git files',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'policy-release-june-integrity-'));
 const data=join(temp,'docs','research','data');
 await mkdir(data,{recursive:true});
 const paths=['smard_de_2025_06_hourly.csv','smard_de_2025_hourly.csv'];
 for(const p of paths)await writeFile(join(data,p),await readFile(join(root,'docs','research','data',p)));
 const original=await readFile(join(data,paths[0]),'utf8');
 const modified=original.replace(/([0-9]+\.[0-9]+)/,(x)=>x==='0'?'1':String(Number(x)+1));
 assert.notEqual(modified,original);
 await writeFile(join(data,paths[0]),modified);
 await assert.rejects(verifyJuneWithinYear(temp),/June E1 and E3 annual freeze differ/);
});
test('all eight stage scripts can recreate the frozen machine and human reports byte-for-byte',async()=>{
 const replay=await verifyReplay(root);
 assert.equal(replay.stages,8);
 assert.equal(replay.files,17);
 assert.ok(replay.matched.every(x=>/^[a-f0-9]{64}$/.test(x.sha256)));
 assert.ok(replay.matched.find(x=>x.file.includes('incidence_hourly_ledger.csv')));
});
test('CLI audit report explicitly blocks investment and policy social welfare claims',async()=>{
 const out=await mkdtemp(join(tmpdir(),'policy-release-report-'));
 const p=spawnSync(process.execPath,['scripts/renewables_release_audit.mjs','--out='+out,'--replay=false'],{cwd:root,encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
 const j=await readJson(join(out,'integrity_results.json'));
 const report=await readFile(join(out,'integrity_report.md'),'utf8');
 assert.equal(j.cross_case_checks.passed,12);
 assert.equal(j.replay.performed,false);
 assert.equal(j.policy_causal_claim_authorized,false);
 assert.equal(j.merge_main_authorized,false);
 assert.equal(j.investment_recommendation_authorized,false);
 assert.equal(j.gates.filter(g=>g.status==='BLOCKED').length,3);
 assert.match(report,/manual.*transcrib/i);
 assert.match(report,/retail/i);
 assert.match(report,/welfare/i);
});
test('committed audit output preserves exact output file counts, gate statuses and scope',async()=>{
 const folder='docs/research/data/europe_e1_e5c_release_gate_outputs';
 const x=await readJson(join(root,folder,'integrity_results.json'));
 assert.equal(x.cross_case_checks.passed,12);
 assert.equal(x.visual_primary_source_review.reviewed_months,10);
 assert.match(x.visual_primary_source_review.outcome,/VISUAL_SOURCE_TABLE_MATCHES/);
 assert.match(x.visual_primary_source_review.authority,/NOT_EXTERNAL_INDEPENDENT/);
 assert.equal(x.replay.stages,8);
 assert.equal(x.replay.files,17);
 assert.equal(x.release_decision,'INTERNAL_RESEARCH_REPLAY_PASS_WITH_SEMANTIC_AND_SOURCE_REVIEW_BLOCKERS');
 assert.equal(x.gates.find(g=>g.gate.startsWith('G7')).status,'BLOCKED');
});
