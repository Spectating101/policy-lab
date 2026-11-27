import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, rm, readdir, symlink, link, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scoreReviews } from '../scripts/pilot_kit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function run(command, args, cwd, expected = 0) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 120000 });
  assert.equal(result.status, expected, result.stderr + result.stdout);
  return result;
}
const response = {
  schema: 'policylab.reviewer_response.v1', participant_code: 'unit-test-only',
  participant_class: 'internal', role: 'test role', case_question: 'test question',
  completed: true, baseline_seconds: 60, tool_seconds: 90,
  production_proves_export: 'no', pass_authorizes_certificate: 'no',
  decision_effect: 'No claimed commercial result. Test fixture only.', second_case_requested: true,
};

test('review scoring keeps internal rehearsals and incomplete templates out of external evidence', () => {
  assert.equal(scoreReviews([]).status, 'EXTERNAL_REVIEW_PENDING');
  const internal = scoreReviews([response]);
  assert.equal(internal.status, 'INTERNAL_REHEARSAL_ONLY');
  assert.equal(internal.external_responses, 0);
  for (const partial of [null, {...response, completed:false}, {...response, role:' '}, {...response, baseline_seconds:0}, {...response, pass_authorizes_certificate:null}]) {
    assert.throws(() => scoreReviews([partial]));
  }
  assert.throws(() => scoreReviews([response, {...response, participant_code:' unit-test-only '}]));
  const exploratory = scoreReviews([{...response, participant_class:'external_professional', production_proves_export:'yes'}]);
  assert.equal(exploratory.external_comprehension_errors, 1);
  assert.equal(exploratory.comparisons[0].elapsed_difference_seconds, -30);
  assert.equal(exploratory.independent_identity_verification, 'NOT_PERFORMED');
  assert.equal(exploratory.revenue, 'NOT_MEASURED');
});

test('a fresh kit installs with an empty offline cache and reproduces both decisions independently', async () => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'policy-lab-kit-test-'));
  try {
    const kit = path.join(scratch, 'kit');
    run(process.execPath, ['scripts/pilot_kit.mjs','build','--out',kit], root);
    const manifest = JSON.parse(await readFile(path.join(kit,'manifest.json'),'utf8'));
    for (const entry of manifest.files) {
      const bytes = await readFile(path.join(kit,entry.path));
      assert.equal(bytes.length, entry.bytes, entry.path);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, entry.path);
    }
    const [tarball] = (await readdir(kit)).filter(name=>name.endsWith('.tgz'));
    run('npm', ['install','--offline','--ignore-scripts','--cache',path.join(scratch,'empty-cache'),'./'+tarball], kit);
    run(process.execPath, ['RUN_EXAMPLES.mjs'], kit);
    run(process.execPath, ['RUN_EXAMPLES.mjs'], kit, 1); // preserve the first replay
    const pending = JSON.parse(await readFile(path.join(kit,'evaluation-status.json'),'utf8'));
    assert.equal(pending.external_responses, 0);
    assert.throws(() => scoreReviews([JSON.parse('{}')]));
    const refusal = run(process.execPath, ['scripts/pilot_kit.mjs','build','--out',kit], root, 1);
    assert.match(refusal.stderr, /never overwritten/);
    const rows = JSON.parse(await readFile(path.join(kit,'cases.json'),'utf8'));
    assert.deepEqual(rows.map(row=>row.status), ['PASS','BLOCK','EXPORT_NOT_ESTABLISHED']);
    assert.equal(rows[2].gross_production_kwh_approximate, 366.2526);
  } finally { await rm(scratch, {recursive:true, force:true}); }
});

test('scoring preserves response evidence and refuses existing output aliases', async () => {
  const scratch=await mkdtemp(path.join(tmpdir(),'policy-lab-review-score-'));
  try {
    const input=path.join(scratch,'responses.json'), output=path.join(scratch,'summary.json');
    const original=JSON.stringify([response]);await writeFile(input,original);
    const command=out=>run(process.execPath,['scripts/pilot_kit.mjs','score','--responses',input,'--out',out],root,1);
    command(input);
    for(const [name,make] of [['symbolic',symlink],['hard',link]]) {
      const alias=path.join(scratch,name+'.json');await make(input,alias);command(alias);
    }
    assert.equal(await readFile(input,'utf8'),original);
    run(process.execPath,['scripts/pilot_kit.mjs','score','--responses',input,'--out',output],root);
    const summary=JSON.parse(await readFile(output,'utf8'));
    assert.equal(summary.status,'INTERNAL_REHEARSAL_ONLY');
    assert.equal(summary.response_file_sha256,createHash('sha256').update(original).digest('hex'));
    assert.equal((await stat(output)).mode & 0o777,0o600);
    const prior=await readFile(output,'utf8');command(output);assert.equal(await readFile(output,'utf8'),prior);
  } finally {await rm(scratch,{recursive:true,force:true});}
});
