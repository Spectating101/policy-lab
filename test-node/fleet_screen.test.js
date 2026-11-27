import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(new URL('..', import.meta.url).pathname);

test('fleet screen holds exactly the planted problems in the synthetic example fleet', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'fleet-screen-'));
  try {
    const run = spawnSync(process.execPath, ['scripts/policy_lab_fleet_screen.mjs', '--sites', 'docs/examples/fleet_screen/sites.csv', '--out', out], { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 2, run.stderr); // exit 2: sites are held
    const { results } = JSON.parse(await readFile(path.join(out, 'screen.json'), 'utf8'));
    const held = Object.fromEntries(results.filter((r) => r.status === 'HOLD').map((r) => [r.site_id, r.checks.filter((c) => c.status === 'HOLD').map((c) => c.id)]));
    assert.deepEqual(Object.keys(held).sort(), ['SITE-02', 'SITE-04', 'SITE-07', 'SITE-10', 'SITE-13']);
    assert.deepEqual(held['SITE-04'], ['REPEATED_DAYS']);
    assert.ok(held['SITE-07'].includes('NIGHT_OUTPUT'));
    assert.deepEqual(held['SITE-10'], ['COPIED_SERIES']);
    assert.deepEqual(held['SITE-13'], ['CAPACITY_BOUND', 'PEER_YIELD']);
    const report = await readFile(path.join(out, 'SCREEN_REPORT.md'), 'utf8');
    assert.match(report, /5 held for review/);
    assert.match(report, /not proof of fraud|not a finding of fraud/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test('fleet screen calibrates on a trusted period and falls back to benchmark floors for a small fleet', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'fleet-cal-'));
  try {
    const run = spawnSync(process.execPath, ['scripts/policy_lab_fleet_screen.mjs', '--sites', 'docs/examples/fleet_screen/sites.csv', '--out', out, '--calibrate'], { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const thresholds = JSON.parse(await readFile(path.join(out, 'thresholds.json'), 'utf8'));
    assert.match(thresholds.source, /floors/);
    assert.ok(thresholds.peer_ratio >= 1.397);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
