import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRepeatedDays } from '../src/contextChecks.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, checkDataCompleteness, screenFleet } from '../src/fleetScreen.js';
import { importScreenCsv } from '../src/screenCsv.js';

const DAY = 86_400_000;

// Small synthetic daily-rollup fixtures shaped like PVDAQ 10083, 10000 and
// 10081. These are not downloaded observations or physical-truth labels.
function daily(id, offset, days = [1, 2, 3, 4, 5, 6, 7, 8, 9], energy = days.map(d => d + 0.123)) {
  const zone = `-${String(-offset).padStart(2, '0')}:00`;
  return days.map((d, i) => `2025-01-${String(d).padStart(2, '0')}T00:00:00${zone},${id},${energy[i]},44.914573,-93.162525,5.85,${offset}`);
}
function sites(...rows) {
  return importScreenCsv(['timestamp,site,kwh,lat,lon,capacity_kw,utc_offset_hours', ...rows.flat()].join('\n'));
}
function fleet(includeGap = false) {
  return sites(
    daily('10000', -6),
    daily('10081', -5, includeGap ? [1, 2, 3, 4, 5, 7, 8, 9] : undefined),
    daily('median', -7), daily('later', -8), daily('hawaii', -10),
  );
}
const screen = input => screenFleet({ sites: input, thresholds: BENCHMARK_DEFAULT_THRESHOLDS });
const completeness = result => result.checks.find(c => c.id === 'DATA_COMPLETENESS');

test('10083-shaped equal daily totals cannot establish a repeated profile', () => {
  const [site] = sites(daily('10083', -10, [9, 10, 11], [17.199, 18.123, 17.199]));
  const check = checkRepeatedDays(site.intervals, { capacityKw: 4.59, intervalsPerDay: 1 });
  assert.equal(check.status, 'NOT_APPLICABLE');
  assert.match(check.explanation, /one interval per day|daily total/i);
  assert.match(check.explanation, /profile|resolution/i);
});

test('different daily totals also leave repeated-profile evidence unavailable', () => {
  const [site] = sites(daily('10083', -10, [9, 10, 11], [17.199, 18.123, 19.456]));
  assert.equal(checkRepeatedDays(site.intervals, { capacityKw: 4.59, intervalsPerDay: 1 }).status, 'NOT_APPLICABLE');
});

test('daily resolution holds as unavailable evidence, not a repeated-day data finding', () => {
  const [result] = screen(sites(daily('10083', -10, [9, 10, 11], [17.199, 18.123, 17.199])));
  const check = result.checks.find(c => c.id === 'REPEATED_DAYS');
  assert.equal(result.status, 'HOLD');
  assert.equal(check.status, 'HOLD');
  assert.equal(check.could_not_check, true);
  assert.match(result.not_checked.join(' '), /REPEATED_DAYS:.*one interval per day|REPEATED_DAYS:.*daily total/i);
});

test('10000-shaped complete local dates cover each site lattice across fleet UTC boundaries', () => {
  const input = fleet(), before = structuredClone(input);
  const results = screen(input);
  for (const result of results) {
    assert.equal(completeness(result).status, 'PASS', result.site_id);
    assert.equal(completeness(result).metric, 1, result.site_id);
    assert.equal(completeness(result).threshold, 0.95);
  }
  assert.deepEqual(input, before, 'no interval timestamp or energy may be moved');
});

test('10081-shaped January 6 gap remains exactly one missing day on its own lattice', () => {
  const result = screen(fleet(true)).find(r => r.site_id === '10081');
  const check = completeness(result);
  assert.equal(result.status, 'HOLD');
  assert.equal(check.status, 'HOLD');
  assert.equal(check.metric, 8 / 9, 'only January 6 is missing; no extra UTC-boundary loss');
  assert.equal(check.could_not_check, undefined, 'a real gap is a finding');
  assert.match(result.reasons.join(' '), /1 internal interval readings are missing/);
  assert.doesNotMatch(result.reasons.join(' '), /absent from the fleet/);
});

test('a truly absent leading or trailing day still holds against the fleet period', () => {
  const [site] = sites(daily('10000', -6));
  const period = { start: Date.parse('2025-01-01T07:00:00Z'), end: Date.parse('2025-01-10T07:00:00Z') };
  for (const intervals of [site.intervals.slice(1), site.intervals.slice(0, -1)]) {
    assert.equal(checkDataCompleteness(intervals, DAY, period).status, 'HOLD');
  }
});

test('subdaily repeated-profile comparison keeps the 0.0005 kWh tolerance', () => {
  const readings = delta => [0.5, 0.6, 0.5 + delta, 0.6 + delta].map(generation_kwh => ({ generation_kwh }));
  const options = { capacityKw: 1, intervalsPerDay: 2 };
  assert.equal(checkRepeatedDays(readings(0.00049), options).status, 'HOLD');
  assert.equal(checkRepeatedDays(readings(0.00051), options).status, 'PASS');
});
