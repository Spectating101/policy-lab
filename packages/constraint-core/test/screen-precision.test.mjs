import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDataCompleteness, checkDaylightFlatline } from '../src/fleetScreen.js';
import { importScreenCsv } from '../src/screenCsv.js';

// NIST PVDAQ-4903, ac_power_inv_14539, 2017-09-12 source CSV lines 485–494.
// CC BY 4.0, NREL PVDAQ Public Datasets, DOI 10.25984/1846021.
// Local instrument time is UTC-5: these starts are 13:10–13:19 UTC.
// Source: https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv/pvdata/system_id=4903/year=2017/month=9/day=12/system_4903__date_2017_09_12.csv
const nistKw = [11.14, 11.16, 11.14, 11.16, 11.16, 11.13, 11.13, 11.16, 11.16, 11.18];
const context = { lat: 39.1354, lon: -77.2156, capacityKw: 73.7 };

for (const unit of ['kw', 'kwh']) test(`4903 ten-reading fixture keeps source precision through ${unit} intake`, () => {
  const start = Date.parse('2017-09-12T13:10:00Z');
  const csv = [`timestamp,site,${unit},interval_minutes`, ...nistKw.map((kw, i) =>
    `${new Date(start + i * 60_000).toISOString()},NIST-4903,${unit === 'kw' ? kw : kw / 60},1`)].join('\n');
  const [site] = importScreenCsv(csv);
  assert.equal(new Set(site.intervals.map(iv => Math.round(iv.generation_kwh * 1000))).size, 1,
    'the base implementation collapses all ten readings into one 1 Wh bucket');
  const check = checkDaylightFlatline(site.intervals, context);
  assert.equal(check.status, 'PASS');
  assert.equal(check.metric, 2);
  assert.equal(check.threshold, 6);
});

for (const minutes of [1, 5, 15]) test(`constant six-hour daylight reading still holds at ${minutes}-minute cadence`, () => {
  const start = Date.parse('2017-09-12T15:00:00Z'); // 10:00 instrument time
  const count = 360 / minutes;
  const csv = ['timestamp,site,kw,interval_minutes', ...Array.from({ length: count }, (_, i) =>
    `${new Date(start + i * minutes * 60_000).toISOString()},constant,11.14,${minutes}`)].join('\n');
  const check = checkDaylightFlatline(importScreenCsv(csv)[0].intervals, context);
  assert.equal(check.status, 'HOLD');
  assert.equal(check.metric, count);
  assert.equal(check.threshold, 6);
});

test('completeness states the zero-gap contract beside its unchanged 95% threshold', () => {
  const start = Date.parse('2026-06-01T00:00:00Z'), step = 1_800_000;
  const intervals = Array.from({ length: 48 }, (_, i) => ({ window_start: start + i * step, window_end: start + (i + 1) * step, generation_kwh: i / 100 }));
  intervals.splice(20, 1);
  const check = checkDataCompleteness(intervals, step, { start, end: start + 48 * step });
  assert.equal(check.status, 'HOLD');
  assert.equal(check.threshold, 0.95);
  assert(check.metric > check.threshold);
  assert.match(check.requirement, /any missing interval inside the screening period holds the site/i);
});
