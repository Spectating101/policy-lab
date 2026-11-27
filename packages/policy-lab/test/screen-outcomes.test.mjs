import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { importScreenCsv, screenCsv } from '../../constraint-core/src/screenCsv.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, screenFleet } from '../../constraint-core/src/fleetScreen.js';
import { syntheticExample } from '../scripts/build-demo.mjs';

const example = syntheticExample();
const single = [example.split('\n')[0], ...example.split('\n').filter(line => line.includes(',SYNTH-03,'))].join('\n');

test('JSON separates clean data, unavailable comparisons and overall HOLD for an isolated site', () => {
  const [site] = screenCsv(single).results;
  assert.equal(site.status, 'HOLD');
  assert.deepEqual(site.findings, []);
  assert.deepEqual(site.data_checks, { status: 'incomplete', passed: 5, run: 5, total: 6, finding_count: 0, unavailable_checks: ['COPIED_SERIES'] });
  assert.deepEqual(site.peer_comparison, { status: 'not_possible', neighbours: 0, required: 10 });
  assert.equal(site.evidence.status, 'insufficient');
  assert.deepEqual(site.evidence.unavailable_checks, ['PEER_YIELD', 'COPIED_SERIES']);
});

test('JSON distinguishes a full data-check pass, actual findings and peer comparison in a fleet', () => {
  const report = screenCsv(example);
  const clean = report.results.find(r => r.site_id === 'SYNTH-03');
  assert.deepEqual(clean.data_checks, { status: 'passed', passed: 6, run: 6, total: 6, finding_count: 0, unavailable_checks: [] });
  assert.deepEqual(clean.peer_comparison, { status: 'passed', neighbours: 11, required: 10 });
  assert.equal(clean.evidence.status, 'sufficient');
  const copied = report.results.find(r => r.site_id === 'COPY-DAY');
  assert.equal(copied.data_checks.status, 'findings');
  assert.equal(copied.data_checks.finding_count, 1);
  assert.equal(copied.data_checks.passed, 5);
  // Scattered sites still get all file checks, but none has eligible local peers.
  const scattered = example.split('\n').map(line => {
    const cells = line.split(',');
    if (cells[1] === 'SYNTH-03') cells[3] = '0';
    return cells.join(',');
  }).join('\n');
  const held = screenCsv(scattered).results.find(r => r.site_id === 'SYNTH-03');
  assert.equal(held.status, 'HOLD');
  assert.equal(held.data_checks.status, 'passed');
  assert.deepEqual(held.peer_comparison, { status: 'not_possible', neighbours: 0, required: 10 });
});

test('missing context, unusable readings and unavailable night evidence cannot claim all data checks passed', () => {
  const noContext = screenCsv('timestamp,site,kwh\n2026-06-01T00:00:00Z,A,1\n2026-06-01T00:30:00Z,A,2').results[0];
  assert.equal(noContext.data_checks.status, 'not_run');
  assert.equal(noContext.data_checks.run, 0);
  assert.deepEqual(noContext.peer_comparison, { status: 'not_run', neighbours: null, required: 10 });
  const dirty = single.split('\n').map((line, i) => {
    const cells = line.split(','); if (i === 20) cells[2] = '-1'; return cells.join(',');
  }).join('\n');
  const unusable = screenCsv(dirty).results[0];
  assert.equal(unusable.data_checks.status, 'findings');
  assert.equal(unusable.data_checks.finding_count, 2); // intake + completeness
  const sparse = screenCsv(single.split('\n').map((line, i) => {
    const cells = line.split(','); if (i > 1) cells[2] = ''; return cells.join(',');
  }).join('\n')).results[0];
  assert.equal(sparse.data_checks.status, 'findings');
  assert.equal(sparse.data_checks.run, 2); // completeness and capacity bound
  assert.equal(sparse.peer_comparison.status, 'not_run');
  const daily = screenCsv('timestamp,site,kwh,lat,lon,capacity_kw,utc_offset_hours\n2026-06-01T00:00:00Z,A,1,0,0,5,0\n2026-06-02T00:00:00Z,A,2,0,0,5,0').results[0];
  assert.equal(daily.data_checks.status, 'incomplete');
  assert(daily.data_checks.unavailable_checks.includes('NIGHT_OUTPUT'));
});

test('peer findings remain distinct from data findings, and configured weather checks are counted', () => {
  const inflated = example.split('\n').map(line => {
    const c = line.split(','); if (c[1] === 'SYNTH-03') c[2] = String(Number(c[2]) * 1.8); return c.join(',');
  }).join('\n');
  const peerHeld = screenCsv(inflated).results.find(r => r.site_id === 'SYNTH-03');
  assert.equal(peerHeld.status, 'HOLD');
  assert.equal(peerHeld.data_checks.status, 'passed');
  assert.equal(peerHeld.data_checks.finding_count, 0);
  assert.equal(peerHeld.peer_comparison.status, 'findings');
  assert.equal(peerHeld.evidence.status, 'sufficient');
  const weather = screenFleet({ sites: importScreenCsv(example),
    thresholds: { ...BENCHMARK_DEFAULT_THRESHOLDS, weather_ratio: 2 },
    irradiance: { '-33.5,151.5': { '20260601': 5, '20260602': 5, '20260603': 5, '20260604': 5 } },
  }).find(r => r.site_id === 'SYNTH-03');
  assert.equal(weather.data_checks.total, 7);
  assert.equal(weather.data_checks.run, 7);
  assert.equal(weather.data_checks.passed, 7);
  assert.equal(weather.data_checks.status, 'passed');
});

test('CLI and written JSON show per-site outcomes and the actual completeness contract', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'screen-outcomes-'));
  try {
    await writeFile(path.join(dir, 'site.csv'), single);
    const cli = new URL('../bin/screen.mjs', import.meta.url);
    const run = spawnSync(process.execPath, [cli.pathname, 'site.csv', '--out', 'report.json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stdout, /Data checks: no problems found \(5 of 6 run; 1 unavailable\)/);
    assert.match(run.stdout, /Peer comparison: not possible \(0 of 10 neighbours\)/);
    assert.match(run.stdout, /any missing interval inside the screening period holds the site/i);
    const report = JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8'));
    assert.equal(report.results[0].data_checks.status, 'incomplete');
    assert.equal(report.results[0].peer_comparison.neighbours, 0);
    const check = report.results[0].checks.find(c => c.id === 'DATA_COMPLETENESS');
    assert.equal(check.threshold, 0.95);
    assert.match(check.requirement, /any missing interval/i);
    await writeFile(path.join(dir, 'fleet.csv'), example);
    const fleet = spawnSync(process.execPath, [cli.pathname, 'fleet.csv'], { cwd: dir, encoding: 'utf8' });
    assert.equal(fleet.status, 2, fleet.stderr);
    assert.match(fleet.stdout, /SYNTH-03\s+PASS[^\n]*Data checks: passed \(6 of 6 run\)[^\n]*Peer comparison: passed \(11 of 10 neighbours\)/);
    assert.match(fleet.stdout, /COPY-DAY\s+HOLD[^\n]*Data checks: findings need review/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('offline report page renders each site outcome, with incomplete evidence and findings kept visible', async () => {
  // Execute the shipped page's handlers and classic bundle against a small DOM stand-in.
  const nodes = new Map();
  const node = () => ({ value: '', textContent: '', children: [], listeners: {}, classList: { toggle() {} },
    append(child) { this.children.push(child); }, replaceChildren() { this.children = []; },
    addEventListener(name, fn) { this.listeners[name] = fn; } });
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); }, createElement: node };
  const context = vm.createContext({ document });
  vm.runInContext(await readFile(new URL('../demo/engine.js', import.meta.url), 'utf8'), context);
  const page = await readFile(new URL('../demo/index.html', import.meta.url), 'utf8');
  vm.runInContext([...page.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1], context);
  let rows = nodes.get('results').children.map(row => row.children.map(cell => cell.textContent).join(' '));
  assert.match(rows.find(row => row.startsWith('SYNTH-03 ')), /Data checks: passed \(6 of 6 run\).*Peer comparison: passed \(11 of 10 neighbours\)/);
  assert.match(rows.find(row => row.startsWith('COPY-DAY ')), /Data checks: findings need review/);
  await nodes.get('file').listeners.change({ target: { files: [{ name: 'single.csv', text: async () => single }] } });
  rows = nodes.get('results').children.map(row => row.children.map(cell => cell.textContent).join(' '));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /SYNTH-03 HOLD.*Data checks: no problems found \(5 of 6 run; 1 unavailable\).*Peer comparison: not possible \(0 of 10 neighbours\)/);
  assert.match(rows[0], /COPIED_SERIES/);
  assert.match(page, /any missing interval inside the screening period holds the site/i);
});

test('maintainer fleet CLI and Markdown/CSV reports include every site, including PASS sites', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'fleet-outcomes-'));
  try {
    const lines = single.trim().split('\n').slice(1).map(line => { const c = line.split(','); return `${c[0]},${c[2]}`; });
    await writeFile(path.join(dir, 'data.csv'), ['timestamp,generation_kwh', ...lines].join('\n'));
    await writeFile(path.join(dir, 'sites.csv'), 'site_id,lat,lon,capacity_kw,file,utc_offset_hours\nA,-33.86,151.2,5,data.csv,10');
    const script = new URL('../../../scripts/policy_lab_fleet_screen.mjs', import.meta.url);
    const run = spawnSync(process.execPath, [script.pathname, '--sites', 'sites.csv', '--out', 'out'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 2, run.stderr);
    for (const text of [run.stdout, await readFile(path.join(dir, 'out/SCREEN_REPORT.md'), 'utf8')]) {
      assert.match(text, /Data checks: no problems found \(5 of 6 run; 1 unavailable\)/);
      assert.match(text, /Peer comparison: not possible \(0 of 10 neighbours\)/);
    }
    assert.match(await readFile(path.join(dir, 'out/screen.csv'), 'utf8'), /data_checks,peer_comparison/);
    // Use distinct profiles and a separate cell to include PASS and HOLD sites
    // together, without changing the default ten-neighbour requirement.
    const manifest = ['site_id,lat,lon,capacity_kw,file,utc_offset_hours'];
    for (const id of [...new Set(example.trim().split('\n').slice(1).map(line => line.split(',')[1]))]) {
      const data = example.trim().split('\n').slice(1).map(line => line.split(',')).filter(c => c[1] === id);
      await writeFile(path.join(dir, `${id}.csv`), ['timestamp,generation_kwh', ...data.map(c => `${c[0]},${c[2]}`)].join('\n'));
      manifest.push(`${id},-33.86,151.2,5,${id}.csv,10`);
    }
    await writeFile(path.join(dir, 'data.csv'), ['timestamp,generation_kwh', ...lines.map(line => {
      const [time, kwh] = line.split(','); return `${time},${Number(kwh) * 0.5}`;
    })].join('\n'));
    manifest.push('A,-33.86,152.2,5,data.csv,10');
    await writeFile(path.join(dir, 'sites.csv'), manifest.join('\n'));
    const fleet = spawnSync(process.execPath, [script.pathname, '--sites', 'sites.csv', '--out', 'mixed'], { cwd: dir, encoding: 'utf8' });
    assert.equal(fleet.status, 2, fleet.stderr);
    const markdown = await readFile(path.join(dir, 'mixed/SCREEN_REPORT.md'), 'utf8');
    assert.match(markdown, /\| SYNTH-03 \| PASS \| Data checks: passed \(6 of 6 run\) \| Peer comparison: passed \(11 of 10 neighbours\)/);
    assert.match(markdown, /\| A \| HOLD \| Data checks: passed \(6 of 6 run\) \| Peer comparison: not possible \(0 of 10 neighbours\)/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
