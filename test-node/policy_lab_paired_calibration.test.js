import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/policy_lab_paired_calibration.mjs');

// Deterministic generator. SYNTHETIC: these numbers exercise the harness and say nothing about any real source.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function csvFor(spec) {
  const rand = rng(7);
  const lines = ['site_id,window,tier,primary_kwh,reference_kwh'];
  for (const { tier, sites, windows, meanRatio, spread } of spec) {
    for (let s = 0; s < sites; s += 1) {
      const siteBias = (rand() - 0.5) * 0.04;
      for (let w = 0; w < windows; w += 1) {
        const primary = 50 + rand() * 50;
        const ratio = meanRatio + siteBias + (rand() - 0.5) * 2 * spread;
        lines.push(`${tier}-${s},W${w},${tier},${primary.toFixed(3)},${(primary * ratio).toFixed(3)}`);
      }
    }
  }
  return `${lines.join('\n')}\n`;
}

async function run(csv, extra = []) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pl-paired-'));
  const file = path.join(dir, 'paired.csv');
  await writeFile(file, csv);
  const out = path.join(dir, 'out');
  const result = spawnSync(process.execPath, [CLI, '--csv', file, '--out', out, '--bootstrap', '300', ...extra], { encoding: 'utf8' });
  return { result, out };
}

test('verdicts follow the data: supported, not supported, insufficient', async () => {
  const { result, out } = await run(csvFor([
    { tier: 'L1', sites: 80, windows: 6, meanRatio: 0.95, spread: 0.04 },   // declared 0.4 -> far below
    { tier: 'L2', sites: 80, windows: 6, meanRatio: 0.97, spread: 0.04 },   // declared 0.7 -> backed
    { tier: 'L3', sites: 80, windows: 6, meanRatio: 0.7, spread: 0.05 },    // declared 0.88 -> not backed
    { tier: 'L4', sites: 8, windows: 12, meanRatio: 0.95, spread: 0.02 },   // too few sites
  ]));
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(await readFile(path.join(out, 'calibration-summary.json'), 'utf8'));
  const verdict = Object.fromEntries(summary.tiers.map((t) => [t.tier, t.verdict]));
  assert.deepEqual(verdict, { L1: 'SUPPORTED', L2: 'SUPPORTED', L3: 'NOT_SUPPORTED', L4: 'INSUFFICIENT_DATA' });

  const l3 = summary.tiers.find((t) => t.tier === 'L3');
  assert.ok(l3.aggregate_reference_over_primary < 0.75 && l3.aggregate_reference_over_primary > 0.65);
  assert.ok(l3.required_multiplier.covers_95pct.value < 0.8, 'multiplier backed 95% of the time should sit below the declared 0.88');
  assert.equal(l3.required_multiplier_at_target.target, 0.95);
  assert.equal(l3.declared_multiplier, 0.88);
  assert.match(l3.declared_multiplier_empirical_coverage.value.toString(), /^0(\.\d+)?$/);
});

test('the report states its own assumptions', async () => {
  const { out } = await run(csvFor([{ tier: 'L2', sites: 35, windows: 6, meanRatio: 0.98, spread: 0.03 }]));
  const report = await readFile(path.join(out, 'calibration-report.md'), 'utf8');
  assert.match(report, /only if the reference chain is accurate, independent/);
  assert.match(report, /additionality, baselines, double counting or fraud/);
  assert.match(report, /site-block bootstrap/);
});

test('the same input and seed give identical output', async () => {
  const csv = csvFor([{ tier: 'L2', sites: 35, windows: 6, meanRatio: 0.98, spread: 0.03 }]);
  const a = await run(csv);
  const b = await run(csv);
  assert.equal(
    await readFile(path.join(a.out, 'calibration-summary.json'), 'utf8'),
    await readFile(path.join(b.out, 'calibration-summary.json'), 'utf8'),
  );
});

test('missing columns and bad rows are reported', async () => {
  const missing = await run('site_id,window,tier,primary_kwh\nA,W1,L2,10\n');
  assert.equal(missing.result.status, 1);
  assert.match(missing.result.stderr, /missing column\(s\): reference_kwh/);

  const mixed = await run(`site_id,window,tier,primary_kwh,reference_kwh
A,W1,L2,10,9
A,W2,L9,10,9
B,W1,L2,abc,9
`);
  assert.equal(mixed.result.status, 0, mixed.result.stderr);
  const summary = JSON.parse(await readFile(path.join(mixed.out, 'calibration-summary.json'), 'utf8'));
  assert.equal(summary.source.rows_used, 1);
  assert.equal(summary.source.rows_rejected, 2);
  assert.equal(summary.tiers[0].verdict, 'INSUFFICIENT_DATA');
});

test('comment lines are ignored and a missing flag exits 2', async () => {
  const { result } = await run('# SYNTHETIC EXAMPLE\nsite_id,window,tier,primary_kwh,reference_kwh\nA,W1,L2,10,9\n');
  assert.equal(result.status, 0, result.stderr);
  const missing = spawnSync(process.execPath, [CLI, '--csv', 'x.csv'], { encoding: 'utf8' });
  assert.equal(missing.status, 2);
});

test('a short run of clean windows is inconclusive, not supported', async () => {
  const lines = ['site_id,window,tier,primary_kwh,reference_kwh'];
  for (let i = 0; i < 30; i += 1) lines.push(`S${i},W1,L2,100,100`);
  const { result, out } = await run(`${lines.join('\n')}\n`);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(await readFile(path.join(out, 'calibration-summary.json'), 'utf8'));
  const l2 = summary.tiers[0];
  assert.equal(l2.declared_multiplier_empirical_coverage.value, 1);
  assert.ok(l2.declared_multiplier_empirical_coverage.wilson_bound_at_site_level.lo < 0.95);
  assert.equal(l2.verdict, 'INCONCLUSIVE');
});

test('about 73 clean sites are enough for SUPPORTED at a 0.95 target', async () => {
  const lines = ['site_id,window,tier,primary_kwh,reference_kwh'];
  for (let i = 0; i < 80; i += 1) lines.push(`S${i},W1,L2,100,100`);
  const { out } = await run(`${lines.join('\n')}\n`);
  const summary = JSON.parse(await readFile(path.join(out, 'calibration-summary.json'), 'utf8'));
  assert.equal(summary.tiers[0].verdict, 'SUPPORTED');
});

test('empty cells and L0 rows are rejected, not read as zero', async () => {
  const { result, out } = await run(`site_id,window,tier,primary_kwh,reference_kwh
A,W1,L2,100,
A,W2,L2,,90
B,W1,L0,100,90
C,W1,L2,100,90
`);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(await readFile(path.join(out, 'calibration-summary.json'), 'utf8'));
  assert.equal(summary.source.rows_used, 1);
  assert.equal(summary.source.rows_rejected, 3);
  assert.match(summary.rejected_rows[0].problems.join(' '), /empty cells are not accepted/);
  assert.match(summary.rejected_rows[2].problems.join(' '), /tier must be L1, L2, L3 or L4/);
});

test('a tier whose every primary quantity is zero reports NO_DATA, not a verdict', async () => {
  const lines = ['site_id,window,tier,primary_kwh,reference_kwh'];
  for (let i = 0; i < 40; i += 1) lines.push(`S${i},W1,L2,0,5`);
  const { result, out } = await run(`${lines.join('\n')}\n`);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(await readFile(path.join(out, 'calibration-summary.json'), 'utf8'));
  assert.equal(summary.tiers[0].verdict, 'NO_DATA');
  const report = await readFile(path.join(out, 'calibration-report.md'), 'utf8');
  assert.doesNotMatch(report, /null/);
});

test('sites with only zero primary do not count toward the site threshold', async () => {
  const lines = ['site_id,window,tier,primary_kwh,reference_kwh'];
  for (let i = 0; i < 29; i += 1) lines.push(`Z${i},W1,L2,0,5`);
  for (let w = 0; w < 100; w += 1) lines.push(`Real,W${w},L2,100,100`);
  const { out } = await run(`${lines.join('\n')}\n`);
  const summary = JSON.parse(await readFile(path.join(out, 'calibration-summary.json'), 'utf8'));
  assert.equal(summary.tiers[0].sites, 1);
  assert.equal(summary.tiers[0].sites_with_only_zero_primary, 29);
  assert.equal(summary.tiers[0].verdict, 'INSUFFICIENT_DATA');
});

test('the report column follows --target-coverage and a bad seed is refused', async () => {
  const csv = csvFor([{ tier: 'L2', sites: 35, windows: 6, meanRatio: 0.98, spread: 0.03 }]);
  const { out } = await run(csv, ['--target-coverage', '0.9']);
  const report = await readFile(path.join(out, 'calibration-report.md'), 'utf8');
  assert.match(report, /Multiplier backed 90%/);
  const bad = await run(csv, ['--seed', 'abc']);
  assert.equal(bad.result.status, 1);
  assert.match(bad.result.stderr, /--seed must be an integer/);
});
