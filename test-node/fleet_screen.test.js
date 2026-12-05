import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseOpenMeteoTiltedHourly } from '../scripts/policy_lab_fleet_screen.mjs';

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
    const html = await readFile(path.join(out, 'SCREEN_REPORT.html'), 'utf8');
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /SITE-13/);
    assert.match(html, /Strict zero-gap completeness/);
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

test('parseOpenMeteoTiltedHourly sums hourly W/m2 to daily kWh/m2 and skips incomplete days', () => {
  const times = [];
  const gti = [];
  for (let h = 0; h < 24; h += 1) {
    times.push(`2024-04-01T${String(h).padStart(2, '0')}:00`);
    gti.push(h >= 6 && h < 18 ? 500 : 0); // 12 * 500 = 6000 Wh/m2 = 6.0 kWh/m2
  }
  for (let h = 0; h < 10; h += 1) {
    times.push(`2024-04-02T${String(h).padStart(2, '0')}:00`);
    gti.push(400); // only 10 hours -> skipped
  }
  assert.deepEqual(parseOpenMeteoTiltedHourly({ hourly: { time: times, global_tilted_irradiance: gti } }), {
    '20240401': 6,
  });
});

test('fleet screen supports vendor CSV aliases, per-site tilted POA irradiance, and opt-in --bounded-gap', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'fleet-optin-cli-'));
  try {
    const start = Date.UTC(2024, 3, 1);
    const step = 1_800_000;
    const drops = new Set([15, 19, 25, 111, 115, 121]);
    const rowsA = ['Statistical Period,PV Yield (kWh)'];
    const rowsB = ['Date Time,Active Energy (kWh)'];
    for (let d = 0; d < 10; d += 1) {
      for (let s = 0; s < 48; s += 1) {
        const idx = d * 48 + s;
        const ts = new Date(start + idx * step).toISOString();
        const localHour = (s / 2 + 10) % 24;
        const base = localHour >= 7 && localHour <= 17
          ? Math.sin(((localHour - 7) / 10) * Math.PI) * 35 * (0.82 + d * 0.023 + Math.sin(d * 2.1 + s * 0.4) * 0.05)
          : 0;
        if (!drops.has(idx)) rowsA.push(`${ts},${base.toFixed(4)}`);
        rowsB.push(`${ts},${(base * 0.91 * (0.95 + (idx % 7) * 0.013)).toFixed(4)}`);
      }
    }
    await writeFile(path.join(tmp, 'site_a.csv'), `${rowsA.join('\n')}\n`, 'utf8');
    await writeFile(path.join(tmp, 'site_b.csv'), `${rowsB.join('\n')}\n`, 'utf8');
    await writeFile(path.join(tmp, 'sites.csv'), [
      'site_id,lat,lon,capacity_kw,file,utc_offset_hours,tilt,azimuth',
      'LONE-A,-33.87,151.21,100,site_a.csv,10,25,0',
      'LONE-B,-33.87,151.21,100,site_b.csv,10,25,0',
    ].join('\n') + '\n', 'utf8');

    const daily = {};
    for (let d = -1; d <= 12; d += 1) {
      const key = new Date(start + d * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
      daily[key] = 5.0;
    }
    await writeFile(path.join(tmp, 'irr.json'), JSON.stringify({ 'LONE-A': daily, 'LONE-B': daily }), 'utf8');
    await writeFile(path.join(tmp, 'thr.json'), JSON.stringify({
      source: 'test calibrated',
      night_kwh_per_kw_per_day: 0.2 / 30.4,
      peer_ratio: 1.397,
      weather_ratio: 1.2,
    }), 'utf8');

    const outStrict = path.join(tmp, 'out-strict');
    const strictRun = spawnSync(process.execPath, [
      'scripts/policy_lab_fleet_screen.mjs',
      '--sites', path.join(tmp, 'sites.csv'),
      '--weather', path.join(tmp, 'irr.json'),
      '--thresholds', path.join(tmp, 'thr.json'),
      '--out', outStrict,
    ], { cwd: root, encoding: 'utf8' });
    assert.equal(strictRun.status, 2, strictRun.stderr);

    const cli = (out, ...extra) => spawnSync(process.execPath, [
      'scripts/policy_lab_fleet_screen.mjs',
      '--sites', path.join(tmp, 'sites.csv'),
      '--weather', path.join(tmp, 'irr.json'),
      '--thresholds', path.join(tmp, 'thr.json'),
      ...extra,
      '--out', out,
    ], { cwd: root, encoding: 'utf8' });
    const outOptIn = path.join(tmp, 'out-optin');
    const optInRun = cli(outOptIn, '--bounded-gap', '0.95');
    // Still held: two files are far fewer neighbours than the peer check needs.
    assert.equal(optInRun.status, 2, optInRun.stderr);
    const payload = JSON.parse(await readFile(path.join(outOptIn, 'screen.json'), 'utf8'));
    assert.deepEqual(payload.policy_options, { boundedGapMinShare: 0.95 });
    for (const r of payload.results) assert.equal(r.checks.find((c) => c.id === 'DATA_COMPLETENESS').status, 'PASS');
    const html = await readFile(path.join(outOptIn, 'SCREEN_REPORT.html'), 'utf8');
    assert.match(html, /Opt-in bounded gap &gt;= 95\.0%/);
    // Wherever the option is used, the run says what it gives up.
    assert.match(optInRun.stderr, /including the readings that would have held it/);
    assert.match(html, /including the readings that would have held it/);
    assert.match(await readFile(path.join(outOptIn, 'SCREEN_REPORT.md'), 'utf8'), /\*\*Caution:\*\*.*would have held it/);
    assert.doesNotMatch(strictRun.stderr, /would have held it/);
    const removed = cli(path.join(tmp, 'out-removed'), '--weather-fallback');
    assert.equal(removed.status, 1);
    assert.match(removed.stderr, /unknown option --weather-fallback/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
