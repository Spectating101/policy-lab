import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSESS = path.join(ROOT, 'scripts/policy_lab_assess.mjs');
const VERIFY = path.join(ROOT, 'scripts/policy_lab_verify_assessment.mjs');

function sampleCsv() {
  const rows = ['timestamp,generation_kwh,site_load_kwh'];
  for (let i = 0; i < 12; i += 1) {
    const minutes = 6 * 60 + i * 30;
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(minutes % 60).padStart(2, '0');
    rows.push(`2026-03-01T${hh}:${mm}:00+10:00,2.5,0.5`);
  }
  return `${rows.join('\n')}\n`;
}

async function produce() {
  const dir = await mkdtemp(path.join(tmpdir(), 'pl-verify-'));
  const file = path.join(dir, 'data.csv');
  await writeFile(file, sampleCsv());
  const out = path.join(dir, 'out');
  const made = spawnSync(process.execPath, [ASSESS, '--csv', file, '--out', out, '--capacity-kw', '5', '--interval-minutes', '30'], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  return out;
}

const verify = (dir, ...extra) => spawnSync(process.execPath, [VERIFY, '--dir', dir, ...extra], { encoding: 'utf8' });

async function edit(dir, file, fn) {
  const target = path.join(dir, file);
  const value = JSON.parse(await readFile(target, 'utf8'));
  fn(value);
  await writeFile(target, JSON.stringify(value, null, 2));
}

test('an untouched assessment folder passes every check', async () => {
  const out = await produce();
  const result = verify(out);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout, /FAIL/);
  assert.match(result.stdout, /All checks passed/);
  assert.match(result.stdout, /does not show the data is true/);
});

test('changing an interval value is caught', async () => {
  const out = await produce();
  await edit(out, 'evidence-envelope.json', (envelope) => { envelope.intervals[0].generation_kwh += 1; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}evidence envelope hash matches its contents/);
});

test('raising the admitted quantity in the decision is caught', async () => {
  const out = await produce();
  await edit(out, 'decision.json', (decision) => { decision.capacity.admitted_maximum = 9999; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL/);
});

test('editing the summary to claim a higher result is caught', async () => {
  const out = await produce();
  await edit(out, 'assessment.json', (assessment) => { assessment.decision.admitted_maximum = 1000; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}assessment summary agrees with the re-derived decision/);
});

test('swapping in a different policy is caught', async () => {
  const out = await produce();
  await edit(out, 'policy.json', (policy) => {
    const rule = policy.quantity_rules.find((r) => r.calculator_id === 'ABSOLUTE_POLICY_CAP');
    rule.parameters.maximum = 1;
  });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}policy hash matches the assessment/);
});

test('a self-declared higher assurance level is rejected', async () => {
  const out = await produce();
  await edit(out, 'provenance.json', (provenance) => { provenance.level = 'L4'; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}assurance is L0/);
});

test('altering the attestation digest is caught', async () => {
  const out = await produce();
  await edit(out, 'attestation.intoto.json', (statement) => { statement.subject[0].digest.sha256 = 'a'.repeat(64); });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}attestation equals the statement rebuilt/);
});

test('a missing file is reported by name', async () => {
  const out = await produce();
  await rm(path.join(out, 'receipt.json'));
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}read receipt\.json: file is missing/);
});

test('--json output is machine readable and usage errors exit 2', async () => {
  const out = await produce();
  const parsed = JSON.parse(verify(out, '--json').stdout);
  assert.equal(parsed.pass, true);
  assert.ok(parsed.checks.length >= 10);
  assert.equal(spawnSync(process.execPath, [VERIFY], { encoding: 'utf8' }).status, 2);
});

test('an attestation whose assurance level was edited is caught', async () => {
  const out = await produce();
  await edit(out, 'attestation.intoto.json', (statement) => { statement.predicate.assurance.level = 'L4'; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}attestation equals the statement rebuilt/);
});

test('an attestation with any added or altered predicate field is caught', async () => {
  for (const mutate of [
    (s) => { s.predicate.policy.id = 'ENERGY-CASE-STRICT-006'; },
    (s) => { s.predicate.decision.binding_constraints = ['NOPE']; },
    (s) => { s.predicate.rows = [{ export_kwh: 3, meter_id: 'M1' }]; },
    (s) => { s.predicate.not_claimed = []; },
    (s) => { s.predicateType = 'https://example.invalid/other'; },
  ]) {
    const out = await produce();
    await edit(out, 'attestation.intoto.json', mutate);
    const result = verify(out);
    assert.equal(result.status, 1, 'a mutation went undetected');
  }
});

test('an edited report.md is caught', async () => {
  const out = await produce();
  const file = path.join(out, 'report.md');
  const text = await readFile(file, 'utf8');
  await writeFile(file, text.replace(/\*\*Admitted, up to [0-9.]+/, '**Admitted, up to 10000'));
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}report headline and identifiers match the decision/);
});

test('an evidence file rewritten with the same content hash but different bytes is caught', async () => {
  const out = await produce();
  const file = path.join(out, 'evidence-envelope.json');
  await writeFile(file, JSON.stringify(JSON.parse(await readFile(file, 'utf8'))));
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}evidence file bytes match the attestation subject/);
});

test('a built-in policy id carrying other contents is caught', async () => {
  const out = await produce();
  await edit(out, 'policy.json', (policy) => { policy.id = 'ENERGY-CASE-STRICT-006'; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}a built-in policy id carries the built-in contents/);
});

test('a case whose window was widened to raise the resource ceiling is caught', async () => {
  const out = await produce();
  await edit(out, 'case.json', (c) => { c.measurement_window.end = '2027-01-01T00:00:00.000Z'; });
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}case measurement window equals the evidence window/);
});

test('pinning the evidence or policy hash fails on a mismatch and passes on a match', async () => {
  const out = await produce();
  const assessment = JSON.parse(await readFile(path.join(out, 'assessment.json'), 'utf8'));
  const good = verify(out, '--expect-evidence-hash', assessment.evidence.evidence_hash, '--expect-policy-hash', assessment.policy.manifest_hash);
  assert.equal(good.status, 0, good.stdout);
  assert.match(good.stdout, /PASS {2}evidence hash equals the pinned value/);
  const bad = verify(out, '--expect-evidence-hash', 'b'.repeat(64));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /FAIL {2}evidence hash equals the pinned value/);
});

test('a leftover settlement file the assessment does not record is caught', async () => {
  const out = await produce();
  await writeFile(path.join(out, 'settlement.json'), JSON.stringify({ claim_id: 'x', result: 'SETTLED' }));
  const result = verify(out);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL {2}settlement file matches the decision/);
});

test('structurally wrong files fail cleanly instead of crashing', async () => {
  const out = await produce();
  await writeFile(path.join(out, 'contexts.json'), '{}');
  const result = verify(out, '--json');
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.pass, false);
  assert.ok(parsed.checks.some((c) => !c.pass && /contexts/.test(c.name)));
});

test('attestation subject[1] is the real file digest', async () => {
  const out = await produce();
  const statement = JSON.parse(await readFile(path.join(out, 'attestation.intoto.json'), 'utf8'));
  const bytes = await readFile(path.join(out, 'evidence-envelope.json'));
  assert.equal(statement.subject[1].digest.sha256, createHash('sha256').update(bytes).digest('hex'));
});
