#!/usr/bin/env node
/** Source-level review of the six isolated HOLDs. No thresholds are changed. */
import { readFile, writeFile } from 'node:fs/promises';
import { parseCsv } from '../packages/constraint-core/src/csv.js';
import { solarElevationDeg } from '../packages/constraint-core/src/contextChecks.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const after = process.argv.includes('--after-intake-fix');
const preparation = JSON.parse(await readFile('docs/pvdaq-subdaily/preparation.json', 'utf8'));
const manifest = JSON.parse(await readFile('docs/pvdaq-subdaily/manifest.json', 'utf8'));
const diagnostics = JSON.parse(await readFile(`docs/pvdaq-subdaily/${after ? 'after-intake-fix-runs' : 'diagnostic-runs'}.json`, 'utf8'));
const fleet = diagnostics.runs.find(r => r.name === 'fleet');
const reviews = [];
for (const run of diagnostics.runs.filter(r => r.results && r.name !== 'fleet')) {
  const site = preparation.systems.find(s => String(s.system_id) === run.name);
  const source = manifest.requests.find(r => r.url === site.source_url);
  const column = site.average_ac_channels[0].column;
  const bytes = await readFile(source.path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), source.sha256, source.path);
  const raw = parseCsv(bytes.toString('utf8')).rows
    .map((r, i) => ({ ...r, source_line: i + 2 }))
    .filter(r => r.measured_on.startsWith('2019-05') && r[column] !== '');
  const invalid = after ? raw.filter(r => !Number.isFinite(Number(r[column])) || Number(r[column]) < 0) : [];
  const observed = raw.filter(r => !invalid.includes(r));
  const times = observed.map(r => Date.parse(r.measured_on.replace(' ', 'T') + '-07:00'));
  const gaps = [];
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] > 300000) gaps.push({
      before_line: observed[i - 1].source_line, before: observed[i - 1].measured_on,
      after_line: observed[i].source_line, after: observed[i].measured_on,
      absent_intervals: (times[i] - times[i - 1]) / 300000 - 1,
    });
  }
  const counts = new Map();
  for (const row of observed) {
    const day = row.measured_on.slice(0, 10);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  // Locate the reported rounded-energy plateau; retain raw precision for review.
  let current = [], longest = [], previousKey, previousTime;
  for (let i = 0; i < observed.length; i++) {
    const power = Number(observed[i][column]);
    const active = power >= Number(site.context.capacity_kw) * 0.05
      && power < Number(site.context.capacity_kw) * 0.90
      && solarElevationDeg(times[i] + 150000, Number(site.context.lat), Number(site.context.lon)) > 10;
    if (!active) { current = []; previousKey = undefined; previousTime = undefined; continue; }
    const key = Math.round(power * (5 / 60) * 1000);
    current = times[i] - previousTime === 300000 && key === previousKey ? [...current, observed[i]] : [observed[i]];
    if (current.length > longest.length) longest = current;
    previousKey = key; previousTime = times[i];
  }
  const missing = 31 * 288 - new Set(times).size;
  const result = after ? fleet.results.find(r => r.site_id === `PVDAQ-${site.system_id}`) : run.results[0];
  if (after) {
    assert.equal(result.checks.find(c => c.id === 'DATA_COMPLETENESS').metric, observed.length / (31 * 288));
    assert.equal(result.checks.find(c => c.id === 'DATA_COMPLETENESS').threshold, 0.95);
    assert.equal(result.total_kwh, Math.round(observed.reduce((sum, r) => sum + Number(r[column]) * (5 / 60), 0) * 1000) / 1000);
  }
  const powers = longest.map(r => Number(r[column]));
  reviews.push({
    system_id: site.system_id, source_url: site.source_url, source_sha256: source.sha256,
    source_column: column, observed_intervals: raw.length, expected_intervals: 31 * 288,
    ...(after ? { usable_intervals: observed.length, unusable_count: invalid.length,
      unusable_source_lines: invalid.map(r => r.source_line), fleet_status: result.status } : {}),
    absent_intervals: missing, sum_internal_gap_intervals: gaps.reduce((s, g) => s + g.absent_intervals, 0),
    complete_local_days: [...counts.values()].filter(n => n === 288).length,
    first_gap: gaps[0], largest_gap: gaps.reduce((a, b) => a.absent_intervals > b.absent_intervals ? a : b),
    first_declared_local_midnight_reading: { source_line: raw[0].source_line,
      measured_on: raw[0].measured_on, published_kw: raw[0][column] },
    rounded_plateau: { intervals: longest.length, first_source_line: longest[0]?.source_line,
      last_source_line: longest.at(-1)?.source_line, start: longest[0]?.measured_on,
      end: longest.at(-1)?.measured_on, distinct_raw_values: new Set(powers).size,
      raw_min_kw: Math.min(...powers), raw_max_kw: Math.max(...powers),
      rounded_interval_kwh: Math.round(powers[0] * (5 / 60) * 1000) / 1000 },
    verdict: 'true problem: observed file coverage is insufficient; no physical meter-fault claim',
    finding_verdicts: { DATA_COMPLETENESS: 'true problem: direct raw timestamp count and gaps',
      ...(invalid.length ? { DATA_READINGS: 'true data problem: negative cells omitted as missing, never zeroed or used as energy' } : {}),
      NIGHT_OUTPUT: 'unclear: positive readings under declared local clock; underlying timestamp basis unresolved',
      ...(result.findings.some(f => f.startsWith('DAYLIGHT_FLATLINE:'))
        ? { DAYLIGHT_FLATLINE: 'unclear: rounded-energy plateau; raw values vary, freezing not established' } : {}) },
    unavailable_evidence: after ? result.not_checked : ['REPEATED_DAYS: zero complete local days',
      'PEER_YIELD and COPIED_SERIES: single-site diagnostics; fleet import was refused'],
  });
}
await writeFile(`docs/pvdaq-subdaily/${after ? 'after-intake-fix-review' : 'raw-review'}.json`, JSON.stringify({
  scope: after ? 'All 20 fleet HOLDs reviewed against hash-verified raw coverage and nonnegative-energy sums; no PASS audit possible' : 'Six isolated HOLDs only; no fleet output exists and no PASS audit was possible', reviews,
}, null, 2) + '\n');
console.log(JSON.stringify(reviews.map(r => ({ id: r.system_id, missing: r.absent_intervals,
  first_gap: r.first_gap, plateau: r.rounded_plateau })), null, 2));
