#!/usr/bin/env node
// Prospective supplemental placement recorded in PLAN.md before this run.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../packages/constraint-core/src/csv.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
assert.equal(process.cwd(), root.replace(/\/$/, ''));
const out = path.join(root, 'downloads/planted-faults');
const recordPath = path.join(root, 'docs/planted-faults/evidence.json');
const evidence = JSON.parse(await readFile(recordPath, 'utf8'));
const key = '4901-drop-50pct-5d';
const index = evidence.plants.findIndex(p => p.key === key);
assert.equal(evidence.plants[index].classification, 'blocked');
const control = evidence.runs.find(r => r.key === '4901-control');
const { headers, rows } = parseCsv(await readFile(path.join(root, control.input), 'utf8'));
const selected = rows.flatMap((r, i) => r.timestamp.slice(0, 10) >= '2017-09-01'
  && r.timestamp.slice(0, 10) < '2017-09-06' ? [i] : []);
const planted = rows.map(r => ({ ...r }));
selected.forEach(i => { planted[i].kw = String(Number(rows[i].kw) * 0.5); });
const input = path.join(out, `plants/${key}.csv`);
const report = path.join(out, `reports/${key}.json`);
const log = path.join(out, `reports/${key}.log`);
await writeFile(input, [headers.join(','), ...planted.map(r => headers.map(h => r[h]).join(','))].join('\n') + '\n');
const args = ['--no-install', 'policy-lab', 'screen', input, '--out', report];
const r = spawnSync('npx', args, { cwd: path.join(out, 'installed'), encoding: 'utf8',
  env: { ...process.env, npm_config_cache: path.join(out, 'npm-cache'), npm_config_offline: 'true' } });
await writeFile(log, (r.stdout ?? '') + (r.stderr ?? ''));
assert([0, 2].includes(r.status), r.stderr);
const result = JSON.parse(await readFile(report, 'utf8'));
assert.deepEqual(result.thresholds, control.thresholds);
const hash = data => createHash('sha256').update(data).digest('hex');
const hashFile = async p => hash(await readFile(p));
const rel = p => path.relative(root, p);
const changed = rows.flatMap((row, i) => row.kw !== planted[i].kw ? [i + 2] : []);
await writeFile(path.join(out, `plants/${key}.lineage.json`), JSON.stringify({
  base: control.input, base_lineage: 'downloads/planted-faults/inputs/4901.lineage.json',
  affected_csv_rows: selected.map(i => i + 2), changed_csv_rows: changed, donor_csv_rows: [],
}, null, 2) + '\n');
const baselineIds = new Set(control.results[0].findings.map(f => f.split(':')[0]));
const newFindings = result.results[0].findings.filter(f => !baselineIds.has(f.split(':')[0]));
const sum = rr => rr.reduce((n, row) => n + Number(row.kw) * Number(row.interval_minutes) / 60, 0);
const plan = spawnSync('git', ['log', '-1', '--format=%H', '--', 'docs/planted-faults/PLAN.md'], { cwd: root, encoding: 'utf8' });
assert.equal(plan.status, 0);
evidence.plants[index] = { key, system_id: 4901, fault: 'drop-50pct-5d',
  classification: newFindings.length ? 'caught' : 'missed', new_findings: newFindings,
  original_disposition: evidence.plants[index], supplemental_plan_commit: plan.stdout.trim(),
  details: { factor: 0.5, local_dates: ['2017-09-01', '2017-09-02', '2017-09-03', '2017-09-04', '2017-09-05'],
    expected_window_intervals: 7200, observed_window_intervals: selected.length,
    missing_window_intervals: 7200 - selected.length, placement_deviation: 'Five calendar days; existing gaps retained.',
    original_window_kwh: sum(selected.map(i => rows[i])), planted_window_kwh: sum(selected.map(i => planted[i])) },
  cadence_minutes: 1, affected_csv_rows: [selected[0] + 2, selected.at(-1) + 2],
  affected_intervals: selected.length, changed_intervals: changed.length,
  changed_rows_sha256: hash(JSON.stringify(changed)), start_local: rows[0].timestamp,
  end_local_exclusive: '2017-09-06T00:00:00-05:00', original_total_kwh: sum(rows),
  planted_total_kwh: sum(planted), run_key: key };
evidence.runs.push({ key, command: ['npx', ...args], cwd: 'downloads/planted-faults/installed', exit: r.status,
  input: rel(input), input_sha256: await hashFile(input), report: rel(report), report_sha256: await hashFile(report),
  log: rel(log), log_sha256: await hashFile(log), thresholds: result.thresholds, results: result.results });
await writeFile(recordPath, JSON.stringify(evidence, null, 2) + '\n');
console.log(`${key}: ${evidence.plants[index].classification}; ${selected.length}/7200 observed intervals halved, gaps retained.`);
