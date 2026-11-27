#!/usr/bin/env node
// Run from the checkout root after the TRY_IT offline installation in README.md.
// Only reads the supplied archive; all meter files and full reports stay ignored.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../packages/constraint-core/src/csv.js';
import { solarElevationDeg } from '../../packages/constraint-core/src/contextChecks.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
assert.equal(process.cwd(), root.replace(/\/$/, ''), 'Run from the checkout root');
const archive = path.resolve(process.argv[2] ?? '../pl-real-pass-check/downloads/real-pass-check');
const out = path.join(root, 'downloads/planted-faults');
const installed = path.join(out, 'installed');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashFile = async p => sha(await readFile(p));
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const save = async (p, v) => writeFile(p, JSON.stringify(v, null, 2) + '\n');
const relative = p => path.relative(root, p);
const originalPath = p => path.join(archive, p.replace(/^downloads\/real-pass-check\//, ''));
const checkedPath = (base, p) => {
  const full = path.resolve(base, p);
  assert(full.startsWith(path.resolve(base) + path.sep), 'Path must stay inside its root');
  return full;
};
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const planCommit = git('log', '-1', '--format=%H', '--', 'docs/planted-faults/PLAN.md');
assert(planCommit, 'Commit the plan before running');
for (const dir of ['inputs', 'plants', 'reports', 'raw']) await mkdir(path.join(out, dir), { recursive: true });

const preScreen = await json(path.join(root, 'docs/real-pass-check/PRE_SCREEN.json'));
const systems = preScreen.families.flatMap(f => f.systems.map(s => ({ ...s, family: f.family })))
  .sort((a, b) => a.system_id - b.system_id);
assert.equal(systems.length, 12);
// The archived mapping is a locator, not evidence of current screen behaviour.
const requests = (await json(path.join(root, 'docs/real-pass-check/manifest.json'))).requests;
const sourceRecords = [];
for (const s of systems) {
  s.input = path.join(out, `inputs/${s.system_id}.csv`);
  s.lineage = path.join(out, `inputs/${s.system_id}.lineage.json`);
  for (const [src, dst, expected] of [
    [s.mapped_path, s.input, s.mapped_sha256],
    [s.lineage_path, s.lineage, s.lineage_sha256],
  ]) {
    assert.equal(await hashFile(originalPath(src)), expected, `Archive hash: ${src}`);
    await copyFile(originalPath(src), dst);
    assert.equal(await hashFile(dst), expected, `Copied hash: ${dst}`);
  }
  const parsed = parseCsv(await readFile(s.input, 'utf8'));
  assert.equal(parsed.rows.length, s.rows);
  assert.equal((await json(s.lineage)).length, s.rows);
  s.parsed = parsed;
}

// Confirm the installed engine is exactly the current checked-in source.
const coreDir = path.join(installed, 'node_modules/policy-lab-verification/dist/core');
const moduleHashes = {};
for (const name of ['screenCsv.js', 'fleetScreen.js', 'contextChecks.js', 'screenOutcomes.js', 'csv.js']) {
  const hash = await hashFile(path.join(root, 'packages/constraint-core/src', name));
  assert.equal(await hashFile(path.join(coreDir, name)), hash);
  moduleHashes[name] = hash;
}
const runs = [];
async function screen(input, key) {
  const report = path.join(out, `reports/${key}.json`);
  const args = ['--no-install', 'policy-lab', 'screen', input, '--out', report];
  const r = spawnSync('npx', args, { cwd: installed, encoding: 'utf8',
    env: { ...process.env, npm_config_cache: path.join(out, 'npm-cache'), npm_config_offline: 'true' },
    maxBuffer: 16 * 1024 * 1024 });
  await writeFile(path.join(out, `reports/${key}.log`), (r.stdout ?? '') + (r.stderr ?? ''));
  assert([0, 2].includes(r.status), `${key}: CLI failed ${r.status}: ${r.error ?? r.stderr}`);
  const data = await json(report);
  const run = { key, command: ['npx', ...args], cwd: relative(installed), exit: r.status,
    input: relative(input), input_sha256: await hashFile(input),
    report: relative(report), report_sha256: await hashFile(report),
    log: `downloads/planted-faults/reports/${key}.log`,
    log_sha256: await hashFile(path.join(out, `reports/${key}.log`)),
    thresholds: data.thresholds, results: data.results };
  runs.push(run);
  return run;
}
const example = await screen(path.join(installed, 'node_modules/policy-lab-verification/dist/demo/example.csv'), 'example');
assert.equal(example.results.filter(r => r.status === 'PASS').length, 10);
assert.equal(example.results.filter(r => r.status === 'HOLD').length, 2);
for (const s of systems) {
  s.control = await screen(s.input, `${s.system_id}-control`);
  assert.equal(s.control.results.length, 1);
  assert.equal(s.control.results[0].site_id, `PVDAQ-${s.system_id}`);
  console.log(`control ${s.system_id}: ${s.control.results[0].findings.map(f => f.split(':')[0]).join(', ') || 'no data findings'}`);
}
const coreIds = ['DATA_COMPLETENESS', 'DAYLIGHT_FLATLINE', 'REPEATED_DAYS', 'NIGHT_OUTPUT'];
const ran = s => coreIds.every(id => s.control.results[0].checks.some(c => c.id === id && !c.could_not_check));
const clean = s => ran(s) && s.control.results[0].findings.length === 0;
const primary = systems.find(s => s.system_id === 2107);
assert(clean(primary), 'Primary control is not clean; stop and document before planting');
const others = systems.filter(s => s !== primary);
const strict = others.filter(clean).slice(0, 2);
const fallback = others.filter(s => !strict.includes(s) && ran(s)
  && s.control.results[0].findings.length === 1
  && s.control.results[0].findings[0].startsWith('DATA_COMPLETENESS:')
  && s.control.results[0].checks.find(c => c.id === 'DATA_COMPLETENESS').metric >= 0.95
  && coreIds.slice(1).every(id => s.control.results[0].checks.find(c => c.id === id).status === 'PASS'))
  .slice(0, 2 - strict.length);
const selected = [primary, ...strict, ...fallback];
console.log('selected bases:', selected.map(s => s.system_id).join(', '));

const csvCell = v => /[",\r\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v);
const csvText = (headers, rows) => [headers, ...rows.map(r => headers.map(h => r[h]))]
  .map(cells => cells.map(csvCell).join(',')).join('\n') + '\n';
const energy = rows => rows.reduce((n, r) => n + Number(r.kw) * Number(r.interval_minutes) / 60, 0);
const plantRecords = [];
for (const s of selected) {
  const { headers, rows } = s.parsed;
  assert(headers.includes('kw'));
  const minutes = Number(rows[0].interval_minutes), step = minutes * 60_000;
  const context = s.context;
  const byDate = new Map();
  rows.forEach((r, i) => {
    const day = r.timestamp.slice(0, 10);
    if (!byDate.has(day)) byDate.set(day, []);
    byDate.get(day).push(i);
    assert.equal(Number(r.interval_minutes), minutes);
  });
  const full = [...byDate].filter(([, ii]) => ii.length === 1440 / minutes
    && ii.every((i, j) => j === 0 || Date.parse(rows[i].timestamp) - Date.parse(rows[ii[j - 1]].timestamp) === step));
  const productive = full.filter(([, ii]) => {
    const total = energy(ii.map(i => rows[i]));
    return total > 0 && total >= 0.1 * context.capacity_kw;
  });
  assert(productive.length >= 2, `Insufficient productive full days: ${s.system_id}`);
  let stuck = null;
  const count6 = 360 / minutes;
  assert(Number.isInteger(count6));
  for (const [, ii] of full) {
    for (let start = 0; start + count6 <= ii.length; start++) {
      const window = ii.slice(start, start + count6);
      const power = Number(rows[window[0]].kw);
      if (power >= 0.05 * context.capacity_kw && power < 0.90 * context.capacity_kw
        && window.every(i => solarElevationDeg(Date.parse(rows[i].timestamp) + step / 2, context.lat, context.lon) > 10)) {
        stuck = window; break;
      }
    }
    if (stuck) break;
  }
  // Select consecutive complete local days, never bridge an unobserved day.
  let dropDays = null;
  for (let i = 0; i + 5 <= full.length; i++) {
    const block = full.slice(i, i + 5);
    if (Date.parse(block[4][0]) - Date.parse(block[0][0]) === 4 * 86400000) {
      dropDays = block; break;
    }
  }
  for (const fault of ['copied-day', 'stuck-2h', 'stuck-6h', 'clock-30m', 'clock-60m', 'drop-50pct-5d']) {
    const key = `${s.system_id}-${fault}`;
    if ((fault.startsWith('stuck') && !stuck) || (fault.startsWith('drop') && !dropDays)) {
      plantRecords.push({ key, system_id: s.system_id, fault, classification: 'blocked',
        reason: 'No window satisfying the preregistered placement rule; no alternative planted.' });
      continue;
    }
    const planted = rows.map(r => ({ ...r }));
    let targets = [], details = {};
    if (fault === 'copied-day') {
      const [donor, target] = productive.slice(0, 2);
      targets = target[1];
      targets.forEach((i, j) => { planted[i].kw = rows[donor[1][j]].kw; });
      details = { donor_date: donor[0], target_date: target[0], donor_csv_rows: [donor[1][0] + 2, donor[1].at(-1) + 2] };
    } else if (fault.startsWith('stuck')) {
      targets = stuck.slice(0, (fault === 'stuck-2h' ? 120 : 360) / minutes);
      targets.forEach(i => { planted[i].kw = rows[stuck[0]].kw; });
      details = { duration_minutes: targets.length * minutes, seed_csv_row: stuck[0] + 2,
        seed_fraction_of_capacity: Number(rows[stuck[0]].kw) / context.capacity_kw,
        // The raw seed cell remains only in ignored input/plant files.
        minimum_midpoint_elevation_deg: Math.min(...targets.map(i => solarElevationDeg(Date.parse(rows[i].timestamp) + step / 2, context.lat, context.lon))) };
    } else if (fault.startsWith('clock')) {
      const shift = fault === 'clock-30m' ? 30 : 60;
      targets = rows.map((_, i) => i);
      for (const i of targets) {
        const offset = rows[i].timestamp.slice(-6);
        assert(/^[+-]\d\d:\d\d$/.test(offset));
        const local = rows[i].timestamp.slice(0, -6);
        planted[i].timestamp = new Date(Date.parse(local + 'Z') + shift * 60_000).toISOString().slice(0, 19) + offset;
      }
      details = { shift_minutes: shift, edge_policy: 'Keep every shifted row; no crop, wrap, fill or energy edit.' };
    } else {
      targets = dropDays.flatMap(([, ii]) => ii);
      targets.forEach(i => { planted[i].kw = String(Number(rows[i].kw) * 0.5); });
      details = { factor: 0.5, local_dates: dropDays.map(([d]) => d), original_window_kwh: energy(targets.map(i => rows[i])),
        planted_window_kwh: energy(targets.map(i => planted[i])) };
    }
    const input = path.join(out, `plants/${key}.csv`);
    await writeFile(input, csvText(headers, planted));
    const affectedRows = targets.map(i => i + 2);
    const changedRows = rows.flatMap((r, i) => headers.some(h => r[h] !== planted[i][h]) ? [i + 2] : []);
    // Full row linkage stays ignored; committed manifests use ranges and hashes.
    await save(path.join(out, `plants/${key}.lineage.json`), {
      base: relative(s.input), base_lineage: relative(s.lineage), affected_csv_rows: affectedRows, changed_csv_rows: changedRows,
      donor_csv_rows: fault === 'copied-day' ? productive[0][1].map(i => i + 2) : [],
    });
    const run = await screen(input, key);
    const baselineIds = new Set(s.control.results[0].findings.map(f => f.split(':')[0]));
    const newFindings = run.results[0].findings.filter(f => !baselineIds.has(f.split(':')[0]));
    const record = { key, system_id: s.system_id, fault, classification: newFindings.length ? 'caught' : 'missed',
      new_findings: newFindings, details, cadence_minutes: minutes,
      affected_csv_rows: [affectedRows[0], affectedRows.at(-1)], affected_intervals: targets.length,
      changed_intervals: changedRows.length, changed_rows_sha256: sha(JSON.stringify(changedRows)),
      start_local: rows[targets[0]].timestamp,
      end_local_exclusive: new Date(Date.parse(rows[targets.at(-1)].timestamp) + step).toISOString(),
      original_total_kwh: energy(rows), planted_total_kwh: energy(planted), run_key: key };
    plantRecords.push(record);
    console.log(`${key}: ${record.classification} (${newFindings.map(f => f.split(':')[0]).join(', ') || 'no new data findings'})`);
  }
  // Preserve and verify exactly the acquisition objects supplying these bases.
  const lineage = await json(s.lineage);
  const urls = [...new Set(lineage.map(entry => entry[0]))];
  for (const url of urls) {
    const record = requests.find(r => r.url === url && r.status === 200);
    assert(record, `No acquisition record: ${url}`);
    const src = checkedPath(archive, record.path.replace(/^downloads\/real-pass-check\//, ''));
    assert.equal(await hashFile(src), record.sha256);
    const dst = path.join(out, 'raw', `${record.sha256}.bin`);
    await copyFile(src, dst);
    sourceRecords.push({ system_id: s.system_id, ...record, path: relative(dst) });
  }
}

const evidence = {
  schema: 'policylab.planted_faults.v1', plan_commit: planCommit,
  initial_plan_commit: git('log', '--reverse', '--format=%H', '--', 'docs/planted-faults/PLAN.md').split('\n')[0],
  source_commit: git('rev-parse', 'HEAD'),
  node: process.version, npm: spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout.trim(),
  tarball_sha256: await hashFile(path.join(out, 'policy-lab-verification-0.1.0-rc.1.tgz')),
  module_sha256: moduleHashes, selected_systems: selected.map(s => s.system_id),
  selection: { strict: strict.map(s => s.system_id), completeness_only_fallback: fallback.map(s => s.system_id) },
  controls: systems.map(s => ({ system_id: s.system_id, month: s.month, family: s.family, channel: s.channel,
    context: s.context, cadence_minutes: s.minutes, source_alignment: s.alignment, time_column: s.time_column,
    input: relative(s.input), input_sha256: s.mapped_sha256, lineage: relative(s.lineage), lineage_sha256: s.lineage_sha256,
    source_urls: s.source_urls, rows: s.rows, expected: s.expected, run_key: s.control.key,
    findings: s.control.results[0].findings.map(f => f.length <= 1400 ? f : f.slice(0, 1400) + ' [see full ignored report]'),
    checks: s.control.results[0].checks, data_checks: s.control.results[0].data_checks,
    eligible_strict: clean(s), selected: selected.includes(s) })),
  sources: sourceRecords, plants: plantRecords,
  // Full reports contain no interval values. Preserve selected reports verbatim as
  // inspectable raw check evidence; bulky rejected-cohort reports stay ignored.
  runs: runs.map(r => {
    const keep = r.key === 'example' || selected.some(s => r.key.startsWith(`${s.system_id}-`));
    if (keep) return r;
    const { results, ...rest } = r;
    return { ...rest, results_omitted: 'Rejected base; see controls for metrics and ignored report for full row diagnostics.' };
  }),
};
await save(path.join(root, 'docs/planted-faults/evidence.json'), evidence);
console.log(`Saved evidence: ${plantRecords.filter(p => p.classification === 'caught').length} caught, ${plantRecords.filter(p => p.classification === 'missed').length} missed, ${plantRecords.filter(p => p.classification === 'blocked').length} blocked.`);
