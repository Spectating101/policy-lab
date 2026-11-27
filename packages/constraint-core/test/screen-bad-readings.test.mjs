import assert from 'node:assert/strict';
import test from 'node:test';
import * as intake from '../src/screenCsv.js';
import { BENCHMARK_DEFAULT_THRESHOLDS } from '../src/fleetScreen.js';

const defaults = { lat: 0, lon: 0, capacity_kw: 5, utc_offset_hours: 0 };
const stamp = i => new Date(Date.UTC(2026, 5, 1) + i * 300000).toISOString();
const csv = (values, other = values.map(() => 2)) => [
  `timestamp,A,B,interval_minutes`,
  ...values.map((value, i) => `${stamp(i)},${value},${other[i]},5`),
].join('\n');
const screen = (values, other, unit = 'kw') => intake.screenCsv(csv(values, other), { defaults, unit });
const completeness = result => result.checks.find(c => c.id === 'DATA_COMPLETENESS');

test('a fleet sentinel is missing only for its site; every other site is screened', () => {
  const report = screen([1, 1, '-1e6', 1, 1]);
  assert.deepEqual(report.results.map(r => r.site_id), ['A', 'B']);
  const [a, b] = report.results;
  assert.equal(a.status, 'HOLD');
  assert.match(a.findings.join(' '), /1 readings were not usable:.*negative or placeholder.*rows 4/i);
  assert.equal(a.total_kwh, 0.333);
  assert.equal(completeness(a).metric, 4 / 5);
  assert.equal(completeness(a).threshold, 0.95);
  assert.equal(completeness(b).status, 'PASS');
  assert.equal(b.checks.length, 7); // includes the added capacity bound
  assert.equal(b.total_kwh, 0.833);
  assert.doesNotMatch(b.findings.join(' '), /not usable/);
  assert.deepEqual(report.thresholds, BENCHMARK_DEFAULT_THRESHOLDS);
});

test('a blank energy cell is missing, never a measured zero', () => {
  const report = screen([1, '', 1, 1]);
  assert.equal(completeness(report.results[0]).metric, 3 / 4);
  assert.match(report.results[0].findings.join(' '), /1 readings were not usable:.*rows 3/i);
  const [site] = intake.importScreenCsv(csv([1, '', 1, 1]), { defaults, unit: 'kw' });
  assert.equal(site.intervals.length, 3);
  assert(!site.intervals.some(iv => iv.window_start === Date.parse(stamp(1))));
});

test('small negative night readings are reported separately and remain missing', () => {
  const report = screen([1, -0.05, 1, 1]);
  assert.match(report.results[0].findings.join(' '), /small negative.*standby.*rows 3/i);
  assert.equal(completeness(report.results[0]).metric, 3 / 4);
  assert.equal(report.results[0].total_kwh, 0.25);
});

test('an all-bad file holds clearly without inventing energy or blocking its neighbour', () => {
  const report = screen(['NaN', '', -1e6, -0.05]);
  const [a, b] = report.results;
  assert.equal(a.status, 'HOLD');
  assert.equal(a.total_kwh, 0);
  assert.match(a.reasons.join(' '), /no usable readings/i);
  assert.match(a.findings.join(' '), /4 readings were not usable:.*rows 2-5/i);
  assert.equal(completeness(a).metric, 0);
  assert.equal(completeness(b).status, 'PASS');
  const solo = intake.screenCsv(['timestamp,site,kw,interval_minutes',
    ...['NaN', '', -1e6, -0.05].map((v, i) => `${stamp(i)},A,${v},5`)].join('\n'), { defaults });
  assert.equal(solo.results[0].status, 'HOLD');
  assert.match(solo.results[0].reasons.join(' '), /no usable readings/i);
});

test('the named tolerance labels both sides, including kWh converted to average kW', () => {
  assert.equal(intake.SMALL_NEGATIVE_POWER_TOLERANCE_KW, 0.05);
  for (const unit of ['kw', 'kwh']) {
    const factor = unit === 'kw' ? 1 : 5 / 60;
    const report = screen([1, -0.049 * factor, -0.05 * factor, -0.051 * factor, 1], undefined, unit);
    const problem = report.input.sites[0].intake;
    assert.deepEqual(problem.small_negative_rows, [3, 4]);
    assert.deepEqual(problem.unusable_rows, [3, 4, 5]);
    assert.equal(completeness(report.results[0]).metric, 2 / 5);
  }
});

test('positive zero remains observed; malformed values never become energy', () => {
  for (const bad of ['NaN', 'n/a', 'null', 'Infinity', '1e400', '0x10', '" "']) {
    const report = screen([0, bad, 1, 1]);
    assert.equal(completeness(report.results[0]).metric, 3 / 4, bad);
    assert.equal(report.results[0].total_kwh, 0.167, bad);
  }
  assert.equal(completeness(screen([0, 0, 1, 1]).results[0]).metric, 1);
});

test('dropping most readings preserves cadence and leading/trailing missing intervals', () => {
  const [a, b] = screen(['', -1e6, 1, '', '', '', 1, -1e6]).results;
  assert.equal(completeness(a).metric, 2 / 8);
  assert.equal(a.total_kwh, 0.167);
  assert.equal(completeness(b).metric, 1);
  const lone = intake.screenCsv(['timestamp,site,kw,interval_minutes',
    ...['', 1, 1, ''].map((v, i) => `${stamp(i)},A,${v},5`)].join('\n'), { defaults });
  assert.equal(completeness(lone.results[0]).metric, 2 / 4);
});

test('one usable reading holds that site while other sites still run', () => {
  const [a, b] = screen(['', 1, '', '']).results;
  assert.equal(completeness(a).metric, 1 / 4);
  assert.match(a.reasons.join(' '), /only 1 usable reading/i);
  assert.equal(completeness(b).status, 'PASS');
});

test('bad cells still count as missing above 95%; no completeness rule is relaxed', () => {
  const values = Array(40).fill(1); values[20] = '';
  const [a] = screen(values).results;
  assert.equal(completeness(a).metric, 39 / 40);
  assert.equal(completeness(a).threshold, 0.95);
  assert.equal(completeness(a).status, 'HOLD');
});

test('structural refusals name the row and a repair', () => {
  assert.throws(() => intake.screenCsv('site,kw\nA,1'), /row 1.*timestamp.*[Aa]dd/);
  assert.throws(() => intake.screenCsv(csv([1, 1]).replace(stamp(1), 'yesterday')), /row 3.*timestamp.*ISO 8601/);
});
