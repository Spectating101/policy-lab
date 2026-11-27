#!/usr/bin/env node
// Research-only replay: source CLIs, independent raw-value ratios, and exact plants.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseCsv } from '../../packages/constraint-core/src/csv.js';

const root = process.cwd(), local = 'downloads/pvdaq-fixes-recheck';
const before = `${local}/before`, original = `${local}/original`;
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const sha = b => createHash('sha256').update(b).digest('hex');
const hashFile = async p => sha(await readFile(p));
const save = (p, v) => writeFile(p, JSON.stringify(v, null, 2) + '\n');
const pre = await json('docs/real-pass-check/PRE_SCREEN.json');
const historical = await json('docs/real-pass-check/runs.json');
const plants = await json(`${local}/plants-evidence.json`);
const oldPlants = await json('docs/planted-faults/evidence.json');
const trials = [
  ...pre.families.map(f => ({ cohort: `frozen-${f.family}`, fleet: f.fleet_path,
    systems: f.systems.map(s => ({ id: s.system_id, input: s.mapped_path, month: s.month,
      lineage: s.lineage_path, expected_hash: s.mapped_sha256, context: s.context,
      channel: s.channel, sources: s.source_urls })) })),
  { cohort: 'earlier-subdaily', fleet: 'downloads/pvdaq-subdaily/diagnostic-inputs/fleet.csv',
    systems: (await json('docs/pvdaq-subdaily/preparation.json')).systems.map(s => ({
      id: s.system_id, input: s.input_path, month: '2019-05', expected_hash: s.input_sha256,
      context: s.context, channel: s.average_ac_channels[0].column, sources: [s.source_url] })) },
  { cohort: 'earlier-daily', fleet: 'downloads/pvdaq-trial/prepared/fleet.csv',
    systems: (await json('docs/pvdaq-trial/selection.json')).selected.map(s => ({
      id: s.system_id, input: `downloads/pvdaq-trial/prepared/${s.system_id}.csv`, month: '2025-01',
      context: { capacity_kw: Number(s.capacity_kw) }, channel: s.column,
      sources: ['https://oedi-data-lake.s3.amazonaws.com/' + s.source_key] })) },
];

async function screen(input, label, version) {
  const dir = `${local}/reports/${version}`;
  await mkdir(dir, { recursive: true });
  const dest = `${dir}/${label}.json`;
  const cliRoot = version === 'before' ? before : version === 'original' ? original : '.';
  const command = [path.resolve(cliRoot, 'packages/policy-lab/bin/screen.mjs'), path.resolve(input), '--out', path.resolve(dest)];
  const r = spawnSync(process.execPath, command, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert([0, 2].includes(r.status), `${label}/${version}: ${r.stderr || r.error}`);
  await writeFile(dest.replace(/\.json$/, '.log'), r.stdout + r.stderr);
  const report = await json(dest);
  return { report, record: { input, input_sha256: await hashFile(input), path: dest,
    sha256: await hashFile(dest), exit: r.status, command: [process.execPath, ...command] } };
}

const ids = r => r.findings.map(f => f.split(':')[0]);
const short = r => ({ site_id: r.site_id, status: r.status, findings: ids(r),
  checks: r.checks, data_checks: r.data_checks, peer_comparison: r.peer_comparison, total_kwh: r.total_kwh });
const comparisons = [], profiles = [];
const intervalRatios = { subdaily: [], daily: [] };
for (const t of trials) {
  for (const s of t.systems) {
    const bytes = await readFile(s.input);
    if (s.expected_hash) assert.equal(sha(bytes), s.expected_hash);
    const { rows } = parseCsv(bytes.toString());
    let peak = null, negative = 0, invalid = 0, usable = 0, aboveOne = 0, aboveMargin = 0;
    const minutes = Number(rows[0].interval_minutes ?? 1440);
    for (const [i, r] of rows.entries()) {
      const value = Number(r.kw ?? r.kwh);
      if (!String(r.kw ?? r.kwh).trim() || !Number.isFinite(value)) { invalid++; continue; }
      if (value < 0) { negative++; continue; }
      usable++;
      const hours = Number(r.interval_minutes ?? 1440) / 60;
      const energy = 'kw' in r ? value * hours : value;
      const ratio = energy / (Number(r.capacity_kw) * hours);
      intervalRatios[minutes < 1440 ? 'subdaily' : 'daily'].push(ratio);
      aboveOne += ratio > 1 ? 1 : 0; aboveMargin += ratio > 1.5 ? 1 : 0;
      if (!peak || ratio > peak.ratio) peak = { ratio, mapped_csv_row: i + 2, timestamp: r.timestamp,
        raw_value: r.kw ?? r.kwh, raw_unit: 'kw' in r ? 'kW' : 'kWh', energy_kwh: energy,
        capacity_kw: Number(r.capacity_kw), interval_minutes: minutes };
    }
    if (s.lineage) peak.source = (await json(s.lineage))[peak.mapped_csv_row - 2];
    profiles.push({ ...s, cohort: t.cohort, input_sha256: sha(bytes), rows: rows.length,
      usable, negative, invalid, above_one: aboveOne, above_margin: aboveMargin, peak });
  }
  for (const [scope, input] of [['fleet', t.fleet], ...t.systems.map(s => [String(s.id), s.input])]) {
    const label = `${t.cohort}-${scope}`;
    const b = await screen(input, label, 'before'), a = await screen(input, label, 'after');
    assert.deepEqual(a.report.thresholds, b.report.thresholds);
    const originalRun = t.cohort.startsWith('frozen-') ? await screen(input, label, 'original') : null;
    if (originalRun) {
      const frozen = historical.find(r => r.family === t.cohort.slice(7) && r.scope === scope);
      assert.deepEqual(originalRun.report.results, frozen.results, `Original ledger mismatch: ${label}`);
      assert.deepEqual(originalRun.report.thresholds, a.report.thresholds);
    }
    const sites = b.report.results.map((old, i) => {
      const next = a.report.results[i];
      assert.equal(old.site_id, next.site_id);
      const p = profiles.find(p => `PVDAQ-${p.id}` === next.site_id && p.cohort === t.cohort);
      assert(Math.abs(next.checks.find(c => c.id === 'CAPACITY_BOUND').metric - p.peak.ratio) < 1e-12);
      for (const c of old.checks) assert.deepEqual(c.threshold, next.checks.find(n => n.id === c.id).threshold);
      return { before: short(old), after: short(next),
        ...(originalRun ? { original: short(originalRun.report.results[i]) } : {}),
        added_findings: next.findings.filter(f => !old.findings.includes(f)),
        removed_findings: old.findings.filter(f => !next.findings.includes(f)),
        changed_checks: old.checks.filter(c => !isDeepStrictEqual(c, next.checks.find(n => n.id === c.id))).map(c => c.id) };
    });
    comparisons.push({ cohort: t.cohort, scope, before: b.record, after: a.record,
      ...(originalRun ? { original: originalRun.record } : {}), sites });
    console.log(label, sites.map(s => `${s.after.site_id}:${s.before.status}->${s.after.status};+${s.added_findings.map(f => f.split(':')[0])}`).join(' '));
  }
}

const plantComparisons = [];
for (const p of plants.plants) {
  const input = plants.runs.find(r => r.key === p.key).input;
  const b = await screen(input, p.key, 'before'), a = await screen(input, p.key, 'after');
  const frozen = oldPlants.runs.find(r => r.key === p.key);
  assert.equal(b.record.input_sha256, frozen.input_sha256);
  assert.deepEqual(b.report.results, frozen.results, `PR #174 result mismatch: ${p.key}`);
  assert.deepEqual(a.report.results, plants.runs.find(r => r.key === p.key).results);
  const control = comparisons.find(r => r.scope === String(p.system_id) && r.cohort.startsWith('frozen-')).sites[0];
  const newIds = ids(a.report.results[0]).filter(id => !control.after.findings.includes(id));
  plantComparisons.push({ key: p.key, before: b.record, after: a.record,
    old_classification: oldPlants.plants.find(o => o.key === p.key).classification,
    new_classification: newIds.length ? 'caught' : 'missed', new_finding_ids: newIds,
    old_result: short(b.report.results[0]), new_result: short(a.report.results[0]) });
}

// New fault type, on both bases: multiply every observed power and declared capacity.
for (const id of [2107, 4901]) {
  const control = plants.runs.find(r => r.key === `${id}-control`);
  const { headers, rows } = parseCsv(await readFile(control.input, 'utf8'));
  const changed = rows.map(r => ({ ...r, kw: String(Number(r.kw) * 1000), capacity_kw: String(Number(r.capacity_kw) * 1000) }));
  const key = `${id}-power-and-capacity-x1000`, input = `${local}/${key}.csv`;
  await writeFile(input, [headers.join(','), ...changed.map(r => headers.map(h => r[h]).join(','))].join('\n') + '\n');
  const b = await screen(input, key, 'before'), a = await screen(input, key, 'after');
  const base = comparisons.find(r => r.scope === String(id) && r.cohort.startsWith('frozen-')).sites[0];
  plantComparisons.push({ key, before: b.record, after: a.record,
    old_classification: ids(b.report.results[0]).some(n => !base.before.findings.includes(n)) ? 'caught' : 'missed',
    new_classification: ids(a.report.results[0]).some(n => !base.after.findings.includes(n)) ? 'caught' : 'missed',
    new_finding_ids: ids(a.report.results[0]).filter(n => !base.after.findings.includes(n)),
    old_result: short(b.report.results[0]), new_result: short(a.report.results[0]) });
}

const quantile = (a, p) => { const h = (a.length - 1) * p, i = Math.floor(h); return a[i] + (a[Math.ceil(h)] - a[i]) * (h - i); };
const distribution = values => { const a = [...values].sort((a, b) => a - b); return { n: a.length,
  min: a[0], p25: quantile(a, .25), p50: quantile(a, .5), p75: quantile(a, .75),
  p90: quantile(a, .9), p95: quantile(a, .95), max: a.at(-1), above_1_5: a.filter(n => n > 1.5).length }; };
const distributions = {
  system_maxima_all: distribution(profiles.map(p => p.peak.ratio)),
  system_maxima_subdaily: distribution(profiles.filter(p => p.peak.interval_minutes < 1440).map(p => p.peak.ratio)),
  system_maxima_daily: distribution(profiles.filter(p => p.peak.interval_minutes === 1440).map(p => p.peak.ratio)),
  intervals_subdaily: distribution(intervalRatios.subdaily), intervals_daily: distribution(intervalRatios.daily),
};
await save(`${local}/replay.json`, { schema: 'policylab.pvdaq_fixes_recheck.v1',
  commits: { original: '592ff5340c83d265eb709dd958d267db94a24d9e', before: 'e1167c44db448ceea0d0ba4bb35c50504a174b6c',
    after: '067ae0bcfcf60cb32bbb031468530f4a307869a9' }, node: process.version,
  profiles, distributions, comparisons, plant_comparisons: plantComparisons });
console.log(JSON.stringify(distributions, null, 2));
