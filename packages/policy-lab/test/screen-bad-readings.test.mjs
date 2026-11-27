import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { demoBundle, syntheticExample } from '../scripts/build-demo.mjs';

test('CLI and browser finish a sentinel-bearing fleet and preserve the other sites decisions', async () => {
  const rows = syntheticExample().trimEnd().split('\n');
  const row = rows.findIndex(line => line.includes(',SYNTH-03,'));
  const cells = rows[row].split(','); cells[2] = '-1000000'; rows[row] = cells.join(',');
  const dirty = rows.join('\n');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'screen-bad-readings-'));
  try {
    await writeFile(path.join(dir, 'fleet.csv'), dirty);
    const cli = new URL('../bin/screen.mjs', import.meta.url);
    const run = spawnSync(process.execPath, [cli.pathname, 'fleet.csv', '--out', 'review.json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stdout, /1 readings were not usable:.*rows/);
    const report = JSON.parse(await readFile(path.join(dir, 'review.json'), 'utf8'));
    assert.equal(report.results.length, 12);
    assert.equal(report.results.filter(r => r.status === 'PASS').length, 9);
    assert.equal(report.results.find(r => r.site_id === 'SYNTH-03').status, 'HOLD');
    assert(report.results.every(r => r.checks.length === 7)); // includes the added capacity bound
    const context = vm.createContext({}); vm.runInContext(await demoBundle(), context);
    assert.deepEqual(JSON.parse(JSON.stringify(context.PolicyLab.screenCsv(dirty))), report);
    const clean = context.PolicyLab.screenCsv(syntheticExample());
    for (const result of report.results.filter(r => r.site_id !== 'SYNTH-03')) {
      assert.equal(result.status, clean.results.find(r => r.site_id === result.site_id).status);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
