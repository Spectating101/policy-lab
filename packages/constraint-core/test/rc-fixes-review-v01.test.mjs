// Tests for the review of the second-review fixes (2026-11-14, reports/pl-rc-fixes-review.md: N2.f).
// A present energy value that does not read as a finite number made NaN, and NaN switched
// off the capacity bound in checkPhysicallyPossible. Each case below PASSed before the fix.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assessClaimReadiness } from '../src/claimReadiness.js';

const SITE = { capacity_kw: 5, commissioning_date: '2025-06-01T00:00:00Z', grid_connection_date: '2025-06-15T00:00:00Z', permit_reference: 'p', capacity_evidence_reference: 'c' };
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const D = (day, hour = 0) => Date.UTC(2026, 2, day, hour);
const hourly = (kwh, extra = {}) => Array.from({ length: 10 }, (_, h) => ({
  window_start: iso(D(1, 8 + h)), window_end: iso(D(1, 9 + h)), generation_kwh: kwh, export_kwh: kwh, ...extra }));
const bill = (fields) => ({ kind: 'bill', period_start: iso(D(1)), period_end: iso(D(2)), ...fields });
const assess = (input) => assessClaimReadiness({ site: SITE, other_claims: [], ...input });
const physical = (result) => result.checks.find((c) => c.id === 'PHYSICALLY_POSSIBLE');

const NOT_NUMBERS = ['n/a', 'abc', 'NaN', '−500', {}];

test('N2.f: a non-numeric curtailed_kwh cannot switch off the capacity bound (5,000 kWh from 5 kW in 10 h)', async () => {
  for (const bad of NOT_NUMBERS) {
    const result = await assess({ intervals: hourly(500, { curtailed_kwh: bad }), claim: { basis: 'export', kwh: 5000 }, independent_records: [bill({ export_kwh: 5000 })] });
    assert.equal(physical(result).status, 'BLOCK', JSON.stringify(bad));
    assert.equal(result.status, 'BLOCK', JSON.stringify(bad));
  }
});

test('N2.f: the same on a generation-basis claim with curtailed_kwh "n/a"', async () => {
  const result = await assess({ intervals: hourly(500, { curtailed_kwh: 'n/a' }), claim: { basis: 'generation', kwh: 5000 }, independent_records: [bill({ generation_kwh: 5000 })] });
  assert.equal(physical(result).status, 'BLOCK');
  assert.match(physical(result).explanation, /not a finite number/);
  assert.equal(result.status, 'BLOCK');
});

test('N2.f: a non-finite value in any energy field is refused, including Infinity', async () => {
  for (const field of ['generation_kwh', 'export_kwh', 'site_load_kwh', 'curtailed_kwh', 'import_kwh']) {
    for (const bad of [...NOT_NUMBERS, '1e400', Infinity]) {
      const intervals = hourly(1, { site_load_kwh: 0.5 });
      intervals[3] = { ...intervals[3], [field]: bad };
      const result = await assess({ intervals, claim: { basis: 'generation', kwh: 10 }, independent_records: [bill({ generation_kwh: 10 })] });
      assert.equal(physical(result).status, 'BLOCK', `${field}=${JSON.stringify(bad)}`);
    }
  }
});

test('N2.f control: -0 and missing energy fields still pass', async () => {
  const negZero = await assess({ intervals: hourly(1, { curtailed_kwh: -0, import_kwh: -0 }), claim: { basis: 'export', kwh: 10 }, independent_records: [bill({ export_kwh: 10 })] });
  assert.equal(physical(negZero).status, 'PASS');
  assert.equal(negZero.status, 'PASS');
  const missing = hourly(1).map(({ export_kwh, ...rest }) => ({ ...rest, curtailed_kwh: null, site_load_kwh: '' }));
  const gen = await assess({ intervals: missing, claim: { basis: 'generation', kwh: 10 }, independent_records: [bill({ generation_kwh: 10 })] });
  assert.equal(physical(gen).status, 'PASS');
  assert.equal(gen.status, 'PASS');
});

// --- B6 follow-up (N6.a, N6.d): the warning factor was too coarse ------------

import { BENCHMARK_DEFAULT_THRESHOLDS, reviewThresholds } from '../src/fleetScreen.js';

const warned = (review, key) => review.warnings.some((w) => w.startsWith(`${key} `));

test('B6: peer_ratio 3.0 (2.1x the default, enough to clear a +80% site) is warned about', () => {
  const review = reviewThresholds({ ...BENCHMARK_DEFAULT_THRESHOLDS, peer_ratio: 3.0 });
  assert.ok(warned(review, 'peer_ratio'), JSON.stringify(review.warnings));
  assert.equal(review.rows.find((r) => r.key === 'peer_ratio').warn_at, 1.5);
});

test('B6: a threshold exactly at its warning factor is warned about (x10 night, min_peers 1)', () => {
  const night = BENCHMARK_DEFAULT_THRESHOLDS.night_kwh_per_kw_per_day * 10;
  assert.ok(warned(reviewThresholds({ ...BENCHMARK_DEFAULT_THRESHOLDS, night_kwh_per_kw_per_day: night }), 'night_kwh_per_kw_per_day'));
  assert.ok(warned(reviewThresholds(BENCHMARK_DEFAULT_THRESHOLDS, { minPeers: 1 }), 'min_peers'));
  assert.ok(warned(reviewThresholds({ ...BENCHMARK_DEFAULT_THRESHOLDS, peer_ratio: BENCHMARK_DEFAULT_THRESHOLDS.peer_ratio * 1.5 }), 'peer_ratio'));
});

test('B6 control: defaults, peer_ratio 2.0 (1.43x) and night x5 give no warning', () => {
  assert.equal(reviewThresholds(BENCHMARK_DEFAULT_THRESHOLDS).warnings.length, 0);
  assert.equal(reviewThresholds({ ...BENCHMARK_DEFAULT_THRESHOLDS, peer_ratio: 2.0 }).warnings.length, 0);
  assert.equal(reviewThresholds({ ...BENCHMARK_DEFAULT_THRESHOLDS, night_kwh_per_kw_per_day: BENCHMARK_DEFAULT_THRESHOLDS.night_kwh_per_kw_per_day * 5 }).warnings.length, 0);
  assert.equal(reviewThresholds(BENCHMARK_DEFAULT_THRESHOLDS, { minPeers: 2 }).warnings.length, 0);
});
