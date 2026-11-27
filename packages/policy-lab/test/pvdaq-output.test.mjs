import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCopiedSeries } from '../../constraint-core/src/contextChecks.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, screenFleet } from '../../constraint-core/src/fleetScreen.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));

test('both CLIs and JSON/Markdown reports separate unavailable evidence from a real gap', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pvdaq-output-'));
  try {
    const header = 'timestamp,site,kwh,lat,lon,capacity_kw,utc_offset_hours';
    const rows = [], manifest = ['site_id,lat,lon,capacity_kw,file,utc_offset_hours'];
    for (const [id, offset, days] of [['10083', -10, [1, 2, 3, 4, 5]], ['10081', -5, [1, 2, 4, 5]]]) {
      const readings = days.map(d => [`2025-01-0${d}T00:00:00-${String(-offset).padStart(2, '0')}:00`, d === 1 || d === 4 ? 17.199 : d + 10.123]);
      rows.push(...readings.map(([time, kwh]) => `${time},${id},${kwh},21.284,-157.79925,4.59,${offset}`));
      await writeFile(path.join(dir, `${id}.csv`), ['timestamp,generation_kwh', ...readings.map(r => r.join(','))].join('\n'));
      manifest.push(`${id},21.284,-157.79925,4.59,${id}.csv,${offset}`);
    }
    await writeFile(path.join(dir, 'long.csv'), [header, ...rows].join('\n'));
    await writeFile(path.join(dir, 'sites.csv'), manifest.join('\n'));
    function run(script, args) {
      const result = spawnSync(process.execPath, [path.join(root, script), ...args], { encoding: 'utf8', cwd: dir });
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stdout, /Data problem found:/);
      assert.match(result.stdout, /Evidence unavailable:/);
      assert.doesNotMatch(result.stdout, /not what it claims|Real days are never identical/);
      return result;
    }
    run('packages/policy-lab/bin/screen.mjs', ['long.csv', '--out', 'review.json']);
    run('scripts/policy_lab_fleet_screen.mjs', ['--sites', 'sites.csv', '--out', 'fleet']);
    for (const file of ['review.json', 'fleet/screen.json']) {
      const report = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
      const clean = report.results.find(r => r.site_id === '10083');
      const gap = report.results.find(r => r.site_id === '10081');
      assert.deepEqual(clean.findings, []);
      assert.match(clean.not_checked.join(' '), /REPEATED_DAYS:.*one interval per day/i);
      assert.equal(gap.findings.length, 1);
      assert.match(gap.findings[0], /DATA_COMPLETENESS:.*1 internal interval/);
      for (const result of report.results) {
        for (const id of ['REPEATED_DAYS', 'NIGHT_OUTPUT', 'PEER_YIELD', 'COPIED_SERIES']) {
          assert.equal(result.checks.find(c => c.id === id).could_not_check, true);
        }
      }
    }
    const markdown = await readFile(path.join(dir, 'fleet/SCREEN_REPORT.md'), 'utf8');
    assert.match(markdown, /\*\*Data problem found\*\*/);
    assert.match(markdown, /\*\*Evidence unavailable\*\*/);
    assert.match(markdown, /unavailable evidence holds a site without diagnosing a data fault/i);
    assert.match(await readFile(path.join(dir, 'fleet/screen.csv'), 'utf8'), /checks_not_run,data_problems_found/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('copy matches request installation identity review in both check entrypoints', () => {
  const generation = Array.from({ length: 96 }, (_, i) => 1 + i / 1000);
  const direct = checkCopiedSeries(generation, [{ id: 'alias', generation }]);
  assert.equal(direct.status, 'HOLD');
  assert.match(direct.explanation, /Identical series: check whether these are the same installation/);
  const intervals = generation.map((generation_kwh, i) => ({
    window_start: Date.parse('2025-01-01T00:00:00Z') + i * 1_800_000,
    window_end: Date.parse('2025-01-01T00:00:00Z') + (i + 1) * 1_800_000,
    generation_kwh,
  }));
  const sites = ['original', 'alias'].map(id => ({ id, lat: 21.284, lon: -157.79925, capacity_kw: 4.59, utc_offset_hours: -10, intervals }));
  for (const result of screenFleet({ sites, thresholds: BENCHMARK_DEFAULT_THRESHOLDS })) {
    assert.match(result.findings.join(' '), /COPIED_SERIES: Identical series: check whether these are the same installation/);
    assert.doesNotMatch(result.reasons.join(' '), /not what it claims|cannot come from two sites/);
  }
});
