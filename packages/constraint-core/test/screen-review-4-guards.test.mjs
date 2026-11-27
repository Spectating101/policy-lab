import assert from 'node:assert/strict';
import test from 'node:test';
import { importScreenCsv, screenCsv } from '../src/screenCsv.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, DC_AC_CAPACITY_MARGIN, calibrateFleet, screenFleet, reviewThresholds } from '../src/fleetScreen.js';
import { example, exampleRows, toCsv, reviewCases } from './fixtures/screen-review-4.mjs';

const check = (result, id) => result.checks.find(c => c.id === id);
const site = (report, id = 'SYNTH-05') => report.results.find(r => r.site_id === id);

test('peer yield uses the full lattice period even when a target omits zero readings', () => {
  const clean = site(screenCsv(example));
  const missingZeros = exampleRows().filter(row => row.site !== 'SYNTH-05' || Number(row.kwh) !== 0);
  const damaged = site(screenCsv(toCsv(missingZeros)));
  assert.equal(damaged.status, 'HOLD');
  assert.equal(check(damaged, 'DATA_COMPLETENESS').status, 'HOLD');
  assert.equal(check(damaged, 'PEER_YIELD').metric, check(clean, 'PEER_YIELD').metric);
  assert.equal(damaged.peer_comparison.neighbours, 11);
});

test('peer numerator and denominator cover the same screening period, including during calibration', () => {
  const clean = screenCsv(example);
  const rows = exampleRows();
  // Extra full days on one site lie outside the majority's four-day period.
  for (const row of exampleRows().filter(row => row.site === 'SYNTH-05')) {
    rows.push({ ...row, timestamp: new Date(Date.parse(row.timestamp) - 4 * 86400000).toISOString(), kwh: String(Number(row.kwh) * 2) });
  }
  const padded = screenCsv(toCsv(rows));
  for (const result of padded.results) {
    assert.equal(check(result, 'PEER_YIELD').metric, check(site(clean, result.site_id), 'PEER_YIELD').metric);
  }
  assert.deepEqual(calibrateFleet({ sites: importScreenCsv(toCsv(rows)) }), calibrateFleet({ sites: importScreenCsv(example) }));
});

test('calibration also excludes incomplete neighbours and retains the benchmark floors', () => {
  const thresholds = calibrateFleet({ sites: importScreenCsv(reviewCases().find(c => c.id === 'L1.c').csv) });
  assert.equal(thresholds.counts.peer_comparisons, 0);
  assert.equal(thresholds.peer_ratio, BENCHMARK_DEFAULT_THRESHOLDS.peer_ratio);
  assert(thresholds.night_kwh_per_kw_per_day >= BENCHMARK_DEFAULT_THRESHOLDS.night_kwh_per_kw_per_day);
});

test('peer denominator correction does not increase the existing night allowance', () => {
  const clean = site(screenCsv(example), 'NIGHT-OUTPUT');
  const rows = exampleRows();
  rows.splice(rows.findIndex(row => row.site === 'NIGHT-OUTPUT' && Number(row.kwh) === 0), 1);
  const missing = site(screenCsv(toCsv(rows)), 'NIGHT-OUTPUT');
  assert.equal(check(missing, 'NIGHT_OUTPUT').threshold, BENCHMARK_DEFAULT_THRESHOLDS.night_kwh_per_kw_per_day * (191 * 1800000 / 86400000));
  assert(check(missing, 'NIGHT_OUTPUT').threshold < check(clean, 'NIGHT_OUTPUT').threshold);
  assert.equal(check(missing, 'NIGHT_OUTPUT').status, 'HOLD');
});

test('capacity bound is strict above 1.5 at multiple cadences, in kWh and average kW', () => {
  const defaults = { lat: 0, lon: 0, capacity_kw: 5, utc_offset_hours: 0 };
  for (const minutes of [5, 15, 30, 60]) for (const unit of ['kwh', 'kw']) {
    const limit = 5 * (unit === 'kw' ? 1 : minutes / 60) * 1.5;
    for (const [value, status] of [[limit, 'PASS'], [limit + 0.000001, 'HOLD']]) {
      const csv = ['timestamp,site,' + unit,
        `2026-06-01T00:00:00Z,A,${value}`,
        `${new Date(Date.UTC(2026, 5, 1) + minutes * 60000).toISOString()},A,0`].join('\n');
      const result = screenCsv(csv, { defaults, intervalMinutes: minutes }).results[0];
      assert.equal(check(result, 'CAPACITY_BOUND').status, status, `${unit}, ${minutes} minutes, ${value}`);
      assert.equal(check(result, 'CAPACITY_BOUND').threshold, 1.5);
    }
  }
  assert.equal(DC_AC_CAPACITY_MARGIN, 1.5);
  const review = reviewThresholds(BENCHMARK_DEFAULT_THRESHOLDS).rows.find(row => row.key === 'dc_ac_capacity_margin');
  assert.equal(review.value, 1.5);
  assert.equal(review.default, 1.5);
  assert.equal(review.fixed, true);
});

test('capacity bound uses original cadence after omission, even with a padded claimed end', () => {
  const rows = exampleRows();
  rows.find(row => row.site === 'SYNTH-05' && row.timestamp.includes('T12:00')).kwh = '25';
  rows.find(row => row.site === 'SYNTH-05' && row.timestamp.includes('T12:30')).kwh = '';
  const sites = importScreenCsv(toCsv(rows));
  for (const iv of sites.find(s => s.id === 'SYNTH-05').intervals) iv.window_end += 12 * 3600000;
  const result = screenFleet({ sites, thresholds: BENCHMARK_DEFAULT_THRESHOLDS }).find(r => r.site_id === 'SYNTH-05');
  assert.equal(check(result, 'CAPACITY_BOUND').status, 'HOLD');
  assert.equal(check(result, 'CAPACITY_BOUND').metric, 10);
});

test('one usable over-capacity reading still gets a plain capacity finding', () => {
  const result = screenCsv('timestamp,site,kwh,lat,lon,capacity_kw,utc_offset_hours\n2026-06-01T00:00:00Z,A,25,0,0,5,0\n2026-06-01T00:30:00Z,A,NaN,0,0,5,0').results[0];
  assert.equal(result.status, 'HOLD');
  assert.equal(check(result, 'CAPACITY_BOUND').status, 'HOLD');
  assert(result.findings.some(f => f.startsWith('CAPACITY_BOUND:')));
});
