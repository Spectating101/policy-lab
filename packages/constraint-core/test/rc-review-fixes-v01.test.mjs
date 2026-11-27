// Tests for the second RC review (2026-11-14, reports/pl-rc-review.md §6: B1, B2, B4, B5, B6).
// Each one tries to get a bad input through, and failed before its fix.
import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalTimestamp } from '../src/stable.js';
import { readGenerationCsv } from '../src/fleetScreen.js';

// --- B1: strict ISO-8601 with a zone directly after the time ----------------

test('B1: year-last and other non-ISO times are refused, whatever they end in', () => {
  for (const raw of [
    '14:00 01-08-2012', '14:00 8-Jan-2012', '08:00 03-01-2026', '14:0001-08-2012',
    '2012-01-08 14:00:00', '2012-01-08T14:00:00', '8 Jan 2012 14:00 +0000', 'Sun, 08 Jan 2012 14:00:00 GMT',
    '1326031200000', '2012-01-08T14:00:00 Z', '2012-01-08T14:00:00 +08:00', '2012-01-08T14:00:00+8:00',
    '2012-13-08T14:00:00Z', '2012-02-30T14:00:00Z', '2012-01-08T24:00:00Z', '2012-01-08T14:00:00+24:00', '',
  ]) {
    assert.throws(() => canonicalTimestamp(raw, 'time'), /time (requires Z or an explicit UTC offset|must be a valid timestamp)/, raw);
  }
});

test('B1: Z, z, +0000, +HH:MM and -HHMM are still read, to the same instant', () => {
  const cases = {
    '2012-01-08T14:00:00Z': '2012-01-08T14:00:00Z',
    '2012-01-08T14:00:00z': '2012-01-08T14:00:00Z',
    '2012-01-08T14:00:00+0000': '2012-01-08T14:00:00Z',
    '2012-01-08T22:00:00+08:00': '2012-01-08T14:00:00Z',
    '2012-01-08T08:30:00-0530': '2012-01-08T14:00:00Z',
    '2012-01-08T14:00:00.000Z': '2012-01-08T14:00:00Z',
    '2012-01-08T14:00:00.250Z': '2012-01-08T14:00:00.250Z',
    '2012-01-08T14:00Z': '2012-01-08T14:00:00Z',
    '2012-01-08 14:00:00Z': '2012-01-08T14:00:00Z',
    '2012-02-29T00:00:00Z': '2012-02-29T00:00:00Z',
    '  2026-03-01T06:00:00+08:00 ': '2026-02-28T22:00:00Z',
  };
  for (const [raw, expected] of Object.entries(cases)) assert.equal(canonicalTimestamp(raw), expected, raw);
});

test('B1: the fleet reader refuses a year-last file instead of reading it in the machine zone', () => {
  const text = 'window_start,window_end,generation_kwh\n14:00 01-08-2012,14:30 01-08-2012,0\n14:30 01-08-2012,15:00 01-08-2012,0\n';
  assert.throws(() => readGenerationCsv(text), /requires Z or an explicit UTC offset/);
});

// --- B2: the library physical check cannot be cancelled or multiplied ------

import { assessClaimReadiness } from '../src/claimReadiness.js';

const SITE = { capacity_kw: 5, commissioning_date: '2025-06-01T00:00:00Z', grid_connection_date: '2025-06-15T00:00:00Z', permit_reference: 'p', capacity_evidence_reference: 'c' };
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const D = (day, hour = 0) => Date.UTC(2026, 2, day, hour);
/** Ten hourly readings 08:00-18:00 UTC on each day (the review's repro helper). */
const hourly = (days, kwh = 1, extra = {}) => days.flatMap((d) => Array.from({ length: 10 }, (_, h) => ({
  window_start: iso(D(d, 8 + h)), window_end: iso(D(d, 9 + h)), generation_kwh: kwh, export_kwh: kwh, ...extra })));
const bill = (from, to, fields) => ({ kind: 'bill', period_start: iso(D(from)), period_end: iso(D(to)), ...fields });
const assess = (input) => assessClaimReadiness({ site: SITE, other_claims: [], ...input });
const physical = (result) => result.checks.find((c) => c.id === 'PHYSICALLY_POSSIBLE');

test('B2 (R5.f): the same ten hours listed three times is blocked, not 150 kWh on 5 kW in 10 h', async () => {
  const dup = [...hourly([1], 5), ...hourly([1], 5), ...hourly([1], 5)];
  const result = await assess({ intervals: dup, claim: { basis: 'export', kwh: 150 }, independent_records: [bill(1, 2, { export_kwh: 150 })] });
  assert.equal(physical(result).status, 'BLOCK');
  assert.match(physical(result).explanation, /overlap/i);
  assert.equal(result.status, 'BLOCK');
});

test('B2 (R5.g): ten hourly rows plus one 10-hour row over the same hours is blocked', async () => {
  const nested = [...hourly([1], 5), { window_start: iso(D(1, 8)), window_end: iso(D(1, 18)), generation_kwh: 50, export_kwh: 50 }];
  const result = await assess({ intervals: nested, claim: { basis: 'export', kwh: 100 }, independent_records: [bill(1, 2, { export_kwh: 100 })] });
  assert.equal(physical(result).status, 'BLOCK');
  assert.equal(result.status, 'BLOCK');
});

test('B2 (R5.h): a negative curtailed_kwh cannot cancel the capacity bound', async () => {
  const neg = hourly([1], 500, { curtailed_kwh: -500 });
  const result = await assess({ intervals: neg, claim: { basis: 'export', kwh: 5000 }, independent_records: [bill(1, 2, { export_kwh: 5000 })] });
  assert.equal(physical(result).status, 'BLOCK');
  assert.match(JSON.stringify(physical(result)), /negative/);
  assert.equal(result.status, 'BLOCK');
});

test('B2: a negative value in any energy field is blocked', async () => {
  for (const field of ['generation_kwh', 'export_kwh', 'site_load_kwh', 'curtailed_kwh']) {
    const intervals = hourly([1], 1, { site_load_kwh: 0.5 });
    intervals[3] = { ...intervals[3], [field]: -0.1 };
    const result = await assess({ intervals, claim: { basis: 'generation', kwh: 10 }, independent_records: [bill(1, 2, { generation_kwh: 10 })] });
    assert.equal(physical(result).status, 'BLOCK', field);
  }
});

test('B2 control: touching readings, and the review passing controls R1.f and R6.h, still pass', async () => {
  const touching = await assess({ intervals: hourly([1, 2]), claim: { basis: 'export', kwh: 20 }, independent_records: [bill(1, 3, { export_kwh: 20 })] });
  assert.equal(physical(touching).status, 'PASS');
  assert.equal(touching.status, 'PASS');
  // R1.f: unsigned, file 10% over the record at the 0.1 cap.
  const r1f = await assess({ intervals: hourly([1], 1.1), claim: { basis: 'export', kwh: 11 }, independent_records: [bill(1, 2, { export_kwh: 10 })], record_tolerance: 0.1 });
  assert.equal(r1f.status, 'PASS');
  // R6.h: another claim on self-consumption against an export claim on the same monthly reading.
  const big = { ...SITE, capacity_kw: 50 };
  const monthly = [{ window_start: iso(D(1)), window_end: iso(D(31)), generation_kwh: 600, export_kwh: 600 }];
  const r6h = await assessClaimReadiness({ site: big, intervals: monthly, claim: { basis: 'export', kwh: 600 }, independent_records: [bill(1, 32, { export_kwh: 600 })],
    other_claims: [{ scheme: 'cert', covers: 'self_consumption', kwh: 600, period_start: iso(D(1)), period_end: iso(D(31)) }] });
  assert.equal(r6h.status, 'PASS');
});

test('B1: the readiness library refuses a zoneless or year-last reading time', async () => {
  for (const bad of ['08:00 03-01-2026', '2026-03-01T08:00:00', '2026-03-01 08:00']) {
    const intervals = hourly([1]);
    intervals[0] = { ...intervals[0], window_start: bad };
    await assert.rejects(assess({ intervals, claim: { basis: 'export', kwh: 10 } }), /requires Z or an explicit UTC offset/, bad);
  }
});

// --- B4 and B5: a fleet check that compared nothing cannot clear a site -----

import { checkRepeatedDays } from '../src/contextChecks.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, screenFleet } from '../src/fleetScreen.js';

const DAY = 86_400_000;
const START = Date.parse('2012-01-09T00:00:00+10:00');
function honestFleet(count = 14, days = 7) {
  const cloud = [1, 0.7, 0.95, 0.5, 1, 0.85, 0.9];
  return Array.from({ length: count }, (_, s) => {
    const efficiency = 0.92 + (s % 5) * 0.03;
    const intervals = [];
    for (let d = 0; d < days; d += 1) {
      for (let i = 0; i < 48; i += 1) {
        const sun = i >= 12 && i <= 38 ? Math.sin(((i - 12) / 26) * Math.PI) : 0;
        const kwh = Math.round(2 * 0.5 * sun * cloud[d] * efficiency * (1 + ((s * 7 + d * 3 + i) % 11) / 200) * 1000) / 1000;
        intervals.push({ window_start: START + d * DAY + i * 1_800_000, window_end: START + d * DAY + (i + 1) * 1_800_000, generation_kwh: kwh });
      }
    }
    return { id: `site-${s + 1}`, lat: -33.8 + s * 0.01, lon: 151.1, capacity_kw: 2, utc_offset_hours: 10, intervals };
  });
}
const byId = (results) => Object.fromEntries(results.map((r) => [r.site_id, r]));

test('B4: a copy of a site whose own file is cut short is held for COPIED_SERIES', () => {
  const fleet = honestFleet();
  fleet.push({ ...fleet[2], id: 'copy', lat: -33.7, intervals: fleet[2].intervals.map((iv) => ({ ...iv })) });
  fleet[2].intervals = fleet[2].intervals.slice(0, 40);
  const results = byId(screenFleet({ sites: fleet, thresholds: BENCHMARK_DEFAULT_THRESHOLDS }));
  assert.equal(results.copy.status, 'HOLD');
  assert.equal(results.copy.checks.find((c) => c.id === 'COPIED_SERIES').status, 'HOLD');
  assert.equal(results['site-1'].status, 'PASS', 'an honest complete site is not held by the incomplete one');
});

test('B4: a neighbour too incomplete to compare at all is "could not check" for the complete site', () => {
  const fleet = honestFleet();
  fleet[5].intervals = fleet[5].intervals.slice(0, 12); // six night hours: no shared readings with output
  const results = byId(screenFleet({ sites: fleet, thresholds: BENCHMARK_DEFAULT_THRESHOLDS }));
  const copied = results['site-1'].checks.find((c) => c.id === 'COPIED_SERIES');
  assert.equal(copied.status, 'HOLD');
  assert.equal(copied.could_not_check, true);
});

test('B5: REPEATED_DAYS with one productive day compared nothing, so it is NOT_APPLICABLE', () => {
  const day = honestFleet(1, 1)[0].intervals;
  assert.equal(checkRepeatedDays(day, { capacityKw: 2 }).status, 'NOT_APPLICABLE');
  const twoDays = honestFleet(1, 2)[0].intervals;
  assert.equal(checkRepeatedDays(twoDays, { capacityKw: 2 }).status, 'PASS', 'two different productive days are still compared and pass');
  const fleet = honestFleet(14, 1);
  for (const result of screenFleet({ sites: fleet, thresholds: BENCHMARK_DEFAULT_THRESHOLDS })) {
    assert.equal(result.status, 'HOLD', result.site_id);
    assert.equal(result.checks.find((c) => c.id === 'REPEATED_DAYS').could_not_check, true);
  }
});
