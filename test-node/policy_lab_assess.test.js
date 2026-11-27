import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/policy_lab_assess.mjs');
const QUALITY_POLICY = path.join(ROOT, 'examples/policies/EXAMPLE-QUALITY-FILTER-001.json');

// Six hours of half-hour data: surplus 2 kWh per interval, the last 4 intervals scored as estimates.
function sampleCsv({ zone = '+10:00', quality = true, windowEnd = false } = {}) {
  const header = ['timestamp', 'generation_kwh', 'site_load_kwh'];
  if (windowEnd) header.push('window_end');
  if (quality) header.push('quality_score');
  const rows = [];
  for (let i = 0; i < 12; i += 1) {
    const minutes = 6 * 60 + i * 30;
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(minutes % 60).padStart(2, '0');
    const endMinutes = minutes + 30;
    const eh = String(Math.floor(endMinutes / 60)).padStart(2, '0');
    const em = String(endMinutes % 60).padStart(2, '0');
    // 2.5 kWh in 0.5 h is physically plausible at 5 kW; still 2 kWh surplus.
    const cells = [`2026-03-01T${hh}:${mm}:00${zone}`, 2.5, 0.5];
    if (windowEnd) cells.push(`2026-03-01T${eh}:${em}:00${zone}`);
    if (quality) cells.push(i >= 8 ? 0.2 : 1);
    rows.push(cells.join(','));
  }
  return `${header.join(',')}\n${rows.join('\n')}\n`;
}

async function setup(csv) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pl-assess-'));
  const file = path.join(dir, 'data.csv');
  await writeFile(file, csv);
  return { dir, file, out: path.join(dir, 'out') };
}

const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('assess writes a decision, receipt and report and reproduces the decision', async () => {
  const { file, out } = await setup(sampleCsv());
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /admit up to 24 ENERGY_CLAIM_UNIT/);
  assert.match(result.stdout, /determinism check: second evaluation gave the identical decision id/);

  const assessment = JSON.parse(await readFile(path.join(out, 'assessment.json'), 'utf8'));
  assert.equal(assessment.decision.result, 'ADMIT_WITH_LIMIT');
  assert.equal(assessment.decision.admitted_maximum, 24);
  assert.equal(assessment.assurance.actual_level, 'L0');
  assert.equal(assessment.decision.reproduced, true);
  assert.equal(assessment.ladder.length, 3);

  const receipt = JSON.parse(await readFile(path.join(out, 'receipt.json'), 'utf8'));
  assert.equal(receipt.result, 'ADMIT_WITH_LIMIT');
  assert.equal(receipt.evidence[0].raw_included, false);

  const report = await readFile(path.join(out, 'report.md'), 'utf8');
  assert.match(report, /## Result/);
  assert.match(report, /## What would change the result/);
  assert.match(report, /does not accept a self-declared level/);
  assert.match(report, /contains your interval data/);
});

test('the same input gives the same decision id on a separate run', async () => {
  const { file, out } = await setup(sampleCsv());
  const second = path.join(path.dirname(out), 'out2');
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  assert.equal(run('--csv', file, '--out', second, '--capacity-kw', '5').status, 0);
  const a = JSON.parse(await readFile(path.join(out, 'decision.json'), 'utf8'));
  const b = JSON.parse(await readFile(path.join(second, 'decision.json'), 'utf8'));
  assert.equal(a.decision_id, b.decision_id);
});

test('the report warns when quality scores exist but the policy ignores them', async () => {
  const { file, out } = await setup(sampleCsv());
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  const report = await readFile(path.join(out, 'report.md'), 'utf8');
  assert.match(report, /4 interval\(s\) carry a quality score below 0\.5, worth 8 kWh/);
});

test('the quality-filter policy excludes the estimated intervals', async () => {
  const { file, out } = await setup(sampleCsv());
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--policy-file', QUALITY_POLICY);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /admit up to 16 ENERGY_CLAIM_UNIT/);
});

test('data without a quality column says no policy can tell estimates apart', async () => {
  const { file, out } = await setup(sampleCsv({ quality: false }));
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  assert.match(await readFile(path.join(out, 'report.md'), 'utf8'), /no row carries a quality score/);
});

test('timestamps without a zone are refused unless an offset is declared', async () => {
  const { file, out } = await setup(sampleCsv({ zone: '' }));
  const refused = run('--csv', file, '--out', out, '--capacity-kw', '5');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /no time zone/);
  assert.match(refused.stderr, /--assume-utc-offset/);

  const accepted = run('--csv', file, '--out', out, '--capacity-kw', '5', '--assume-utc-offset', '+10:00');
  assert.equal(accepted.status, 0, accepted.stderr);
  const report = await readFile(path.join(out, 'report.md'), 'utf8');
  assert.match(report, /treated as UTC\+10:00 as instructed/);
});

test('interval length is inferred from spacing, or taken from window_end when present', async () => {
  const inferred = await setup(sampleCsv());
  assert.equal(run('--csv', inferred.file, '--out', inferred.out, '--capacity-kw', '5').status, 0);
  assert.match(await readFile(path.join(inferred.out, 'report.md'), 'utf8'), /inferred as 30 minutes/);

  const explicit = await setup(sampleCsv({ windowEnd: true }));
  assert.equal(run('--csv', explicit.file, '--out', explicit.out, '--capacity-kw', '5').status, 0);
  assert.doesNotMatch(await readFile(path.join(explicit.out, 'report.md'), 'utf8'), /inferred as/);
});

test('built-in policies need a nameplate capacity and say why', async () => {
  const { file, out } = await setup(sampleCsv());
  const result = run('--csv', file, '--out', out);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /needs --capacity-kw/);
});

test('missing columns are reported with the columns that were found', async () => {
  const { file, out } = await setup('when,kwh\n2026-03-01T06:00:00Z,1\n2026-03-01T06:30:00Z,1\n');
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no timestamp column found/);
  assert.match(result.stderr, /when, kwh/);
});

test('an unknown policy lists the built-in ids', async () => {
  const { file, out } = await setup(sampleCsv());
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--policy', 'NOPE');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown policy NOPE/);
  assert.match(result.stderr, /LAB-CASE-OPEN-004/);
});

test('settlement stress is reported when a fraction is given', async () => {
  const { file, out } = await setup(sampleCsv());
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--settlement-fraction', '0.5');
  assert.equal(result.status, 0, result.stderr);
  const settlement = JSON.parse(await readFile(path.join(out, 'settlement.json'), 'utf8'));
  assert.equal(settlement.result, 'PARTIAL');
  assert.equal(settlement.covered_quantity, 12);
  assert.equal(settlement.shortfall_quantity, 12);
});

test('the ladder shows higher levels for the pilot policy without upgrading the actual level', async () => {
  const { file, out } = await setup(sampleCsv());
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  const assessment = JSON.parse(await readFile(path.join(out, 'assessment.json'), 'utf8'));
  const pilot = assessment.ladder.find((row) => row.policy_id === 'ENERGY-CASE-PILOT-005');
  assert.equal(pilot.levels.L0.decision, 'BLOCKED');
  assert.equal(pilot.levels.L1.decision, 'BLOCKED');
  assert.equal(pilot.levels.L2.admitted_maximum, 16.8);
  assert.equal(pilot.levels.L4.admitted_maximum, 22.8);
  assert.equal(assessment.assurance.actual_level, 'L0');
});

test('--help prints usage and exits 0; a missing required flag exits 2', () => {
  const help = run('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  const missing = run('--csv', 'x.csv');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--csv and --out are required/);
});

test('an unsigned in-toto statement is written with the evidence digest and no raw data', async () => {
  const { file, out } = await setup(sampleCsv());
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  const statement = JSON.parse(await readFile(path.join(out, 'attestation.intoto.json'), 'utf8'));
  const assessment = JSON.parse(await readFile(path.join(out, 'assessment.json'), 'utf8'));
  assert.equal(statement._type, 'https://in-toto.io/Statement/v1');
  assert.equal(statement.subject.length, 2);
  assert.equal(statement.subject[0].digest.sha256, assessment.evidence.evidence_hash);
  const fileBytes = await readFile(path.join(out, 'evidence-envelope.json'));
  assert.equal(statement.subject[1].digest.sha256, createHash('sha256').update(fileBytes).digest('hex'));
  assert.match(statement.subject[0].digest.sha256, /^[a-f0-9]{64}$/);
  assert.equal(statement.predicate.decision.result, 'ADMIT_WITH_LIMIT');
  assert.equal(statement.predicate.decision.admitted_maximum, 24);
  assert.equal(statement.predicate.assurance.declared_by_user, false);
  assert.ok(Array.isArray(statement.predicate.evaluated_rules) && statement.predicate.evaluated_rules.length >= 3);
  assert.equal(statement.signatures, undefined);
  assert.doesNotMatch(JSON.stringify(statement), /"generation_kwh"|"site_load_kwh"|"window_start"/);
});

test('a policy file that reuses a built-in id with different contents is refused', async () => {
  const { dir, file, out } = await setup(sampleCsv());
  const weak = JSON.parse(await readFile(path.join(ROOT, 'protocol/policies-v2/ENERGY-CASE-STRICT-006.json'), 'utf8'));
  weak.admission_rules = weak.admission_rules.filter((rule) => !['MIN_PROVENANCE', 'SIGNED_EVIDENCE', 'EXTERNAL_CORROBORATION'].includes(rule.calculator_id));
  const policyFile = path.join(dir, 'weak.json');
  await writeFile(policyFile, JSON.stringify(weak));
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--policy-file', policyFile);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /uses the id of built-in ENERGY-CASE-STRICT-006 but its contents differ/);
});

test('an unmodified built-in policy file is accepted', async () => {
  const { file, out } = await setup(sampleCsv());
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--policy-file', path.join(ROOT, 'protocol/policies-v2/LAB-CASE-OPEN-004.json'));
  assert.equal(result.status, 0, result.stderr);
});

test('a file with well over 100,000 intervals does not crash the window calculation', async () => {
  const rows = ['timestamp,generation_kwh,site_load_kwh'];
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  for (let i = 0; i < 130000; i += 1) rows.push(`${new Date(t0 + i * 60000).toISOString()},0.02,0.01`);
  const { file, out } = await setup(`${rows.join('\n')}\n`);
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5');
  assert.equal(result.status, 0, result.stderr);
  const assessment = JSON.parse(await readFile(path.join(out, 'assessment.json'), 'utf8'));
  assert.equal(assessment.window.intervals, 130000);
});

test('re-running into the same folder removes a stale settlement file', async () => {
  const { file, out } = await setup(sampleCsv());
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5', '--settlement-fraction', '0.4').status, 0);
  await readFile(path.join(out, 'settlement.json'));
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  await assert.rejects(() => readFile(path.join(out, 'settlement.json')), /ENOENT/);
});

test('a value that is not a number is refused rather than treated as missing', async () => {
  const csv = 'timestamp,generation_kwh,site_load_kwh,quality_score\n'
    + '2026-03-01T06:00:00Z,3,1,0.9\n2026-03-01T06:30:00Z,3,1,E\n2026-03-01T07:00:00Z,3,1,85%\n';
  const { file, out } = await setup(csv);
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--interval-minutes', '30');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /2 value\(s\) are not numbers/);
  assert.match(result.stderr, /row 3, column "quality_score": "E"/);
});

test('an unzoned window_end is handled with the declared offset instead of failing obscurely', async () => {
  const csv = 'timestamp,window_end,generation_kwh,site_load_kwh\n'
    + '2026-03-01 06:00:00,2026-03-01 06:30:00,2.5,0.5\n2026-03-01 06:30:00,2026-03-01 07:00:00,2.5,0.5\n';
  const { file, out } = await setup(csv);
  const refused = run('--csv', file, '--out', out, '--capacity-kw', '5');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /4 timestamp\(s\) have no time zone/);
  const accepted = run('--csv', file, '--out', out, '--capacity-kw', '5', '--assume-utc-offset', '+10:00');
  assert.equal(accepted.status, 0, accepted.stderr);
});

test('the quality warning uses the threshold the policy declares', async () => {
  const { dir, file, out } = await setup(sampleCsv());
  const policy = JSON.parse(await readFile(QUALITY_POLICY, 'utf8'));
  policy.id = 'EXAMPLE-QUALITY-LOW-THRESHOLD';
  policy.quantity_rules.find((r) => r.calculator_id === 'QUALITY_FILTERED_CAPACITY').parameters.min_quality = 0.1;
  const policyFile = path.join(dir, 'p.json');
  await writeFile(policyFile, JSON.stringify(policy));
  const result = run('--csv', file, '--out', out, '--capacity-kw', '5', '--policy-file', policyFile);
  assert.equal(result.status, 0, result.stderr);
  // scores of 0.2 are above 0.1, so nothing is excluded: 12 intervals x 2 kWh
  assert.match(result.stdout, /admit up to 24 ENERGY_CLAIM_UNIT/);
});

test('a policy with no assurance haircut says so instead of quoting the pilot multipliers', async () => {
  const { file, out } = await setup(sampleCsv());
  assert.equal(run('--csv', file, '--out', out, '--capacity-kw', '5').status, 0);
  const report = await readFile(path.join(out, 'report.md'), 'utf8');
  assert.match(report, /applies no assurance haircut/);
  assert.doesNotMatch(report, /L1 0\.4, L2 0\.7/);

  const pilot = await setup(sampleCsv());
  assert.equal(run('--csv', pilot.file, '--out', pilot.out, '--capacity-kw', '5', '--policy', 'ENERGY-CASE-PILOT-005').status, 0);
  assert.match(await readFile(path.join(pilot.out, 'report.md'), 'utf8'), /L1 0\.4, L2 0\.7, L3 0\.88, L4 0\.95/);
});
