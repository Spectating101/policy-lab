// Tests that try to get bad input through the readiness check. Each one failed
// before the v0.1 release-candidate fixes (stack review 2026-11-13, H3-H6).
import assert from 'node:assert/strict';
import test from 'node:test';
import { assessClaimReadiness, MAX_RECORD_TOLERANCE } from '../src/claimReadiness.js';

const SITE = {
  capacity_kw: 15,
  commissioning_date: '2025-06-01T00:00:00Z',
  grid_connection_date: '2025-06-15T00:00:00Z',
  permit_reference: 'fictional contract',
  capacity_evidence_reference: 'fictional datasheet',
};

/** Four hourly readings from 08:00 UTC on each given March 2026 day: 10 kWh generated, 6 exported. */
function hourly(days = [1], { exportKwh = 6, generationKwh = 10 } = {}) {
  const pad = (n) => String(n).padStart(2, '0');
  return days.flatMap((day) => [8, 9, 10, 11].map((hour) => ({
    window_start: `2026-03-${pad(day)}T${pad(hour)}:00:00Z`,
    window_end: `2026-03-${pad(day)}T${pad(hour + 1)}:00:00Z`,
    generation_kwh: generationKwh,
    export_kwh: exportKwh,
  })));
}

const dayBill = (day, fields) => ({
  kind: 'bill',
  period_start: `2026-03-${String(day).padStart(2, '0')}T00:00:00Z`,
  period_end: `2026-03-${String(day + 1).padStart(2, '0')}T00:00:00Z`,
  ...fields,
});

const byId = (result, id) => result.checks.find((item) => item.id === id);

function readiness(overrides = {}) {
  return assessClaimReadiness({
    intervals: hourly(),
    claim: { basis: 'export', kwh: 24 },
    site: SITE,
    other_claims: [],
    independent_records: [dayBill(1, { export_kwh: 24 })],
    ...overrides,
  });
}

// --- H3: the claimant cannot widen the record tolerance --------------------

test('H3: a tenfold-inflated file cannot be cleared by raising record_tolerance', async () => {
  // The record says 24 kWh; the file says 240 kWh.
  const inflated = { intervals: hourly([1], { exportKwh: 60, generationKwh: 100 }), claim: { basis: 'export', kwh: 240 }, site: { ...SITE, capacity_kw: 100 } };
  await assert.rejects(readiness({ ...inflated, record_tolerance: 1000 }), /record_tolerance must be at most/);
  await assert.rejects(readiness({ ...inflated, record_tolerance: MAX_RECORD_TOLERANCE + 0.001 }), /record_tolerance must be at most/);
  const atCap = await readiness({ ...inflated, record_tolerance: MAX_RECORD_TOLERANCE });
  assert.equal(byId(atCap, 'MATCHES_INDEPENDENT_RECORD').status, 'BLOCK');
  assert.equal(atCap.status, 'BLOCK');
});

test('H3: the cap is small enough that the tolerance cannot stand in for the record', () => {
  assert.ok(MAX_RECORD_TOLERANCE <= 0.1);
});

// --- H4: the record must cover the claim period and the claimed quantity ---

test('H4: a bill for another day does not clear the claim', async () => {
  // The file is honest on day 1 and inflated on day 3; the honest day-1 bill is attached.
  const intervals = [...hourly([1]), ...hourly([3], { exportKwh: 60, generationKwh: 100 })];
  const result = await readiness({
    intervals,
    site: { ...SITE, capacity_kw: 100 },
    claim: { basis: 'export', kwh: 240, period_start: '2026-03-03T00:00:00Z', period_end: '2026-03-04T00:00:00Z' },
    independent_records: [dayBill(1, { export_kwh: 24 })],
  });
  const item = byId(result, 'MATCHES_INDEPENDENT_RECORD');
  assert.equal(item.status, 'MISSING_EVIDENCE');
  assert.notEqual(result.status, 'PASS');
  assert.ok(item.evidence_needed.length > 0);
});

test('H4: a record shorter than the claim period does not clear the claim', async () => {
  const result = await readiness({
    intervals: hourly([1, 2, 3]),
    claim: { basis: 'export', kwh: 72 },
    independent_records: [dayBill(1, { export_kwh: 24 })],
  });
  assert.equal(byId(result, 'MATCHES_INDEPENDENT_RECORD').status, 'MISSING_EVIDENCE');
});

test('H4: a generation-only record does not clear an export claim', async () => {
  // A swapped or inflated export channel is invisible to a record that states generation only.
  const result = await readiness({ independent_records: [dayBill(1, { generation_kwh: 40 })] });
  const item = byId(result, 'MATCHES_INDEPENDENT_RECORD');
  assert.equal(item.status, 'MISSING_EVIDENCE');
  assert.match(item.explanation, /export/);
});

test('H4: an export-only bill does not clear a generation or self-consumption claim', async () => {
  const generation = await readiness({ claim: { basis: 'generation', kwh: 40 } });
  assert.equal(byId(generation, 'MATCHES_INDEPENDENT_RECORD').status, 'MISSING_EVIDENCE');
  const selfUse = await readiness({ claim: { basis: 'self_consumption', kwh: 16 } });
  assert.equal(byId(selfUse, 'MATCHES_INDEPENDENT_RECORD').status, 'MISSING_EVIDENCE');
});

test('H4: records that together cover the claim period and quantity still pass', async () => {
  const twoRecords = await readiness({
    claim: { basis: 'self_consumption', kwh: 16 },
    independent_records: [dayBill(1, { export_kwh: 24 }), { ...dayBill(1, { generation_kwh: 40 }), kind: 'generation meter' }],
  });
  assert.equal(byId(twoRecords, 'MATCHES_INDEPENDENT_RECORD').status, 'PASS');
  const oneRecord = await readiness({ claim: { basis: 'generation', kwh: 40 }, independent_records: [dayBill(1, { export_kwh: 24, generation_kwh: 40 })] });
  assert.equal(byId(oneRecord, 'MATCHES_INDEPENDENT_RECORD').status, 'PASS');
  assert.equal(oneRecord.status, 'PASS');
});

test('H4: a disagreeing record still blocks even when it does not cover the claim', async () => {
  const result = await readiness({
    intervals: hourly([1, 2]),
    claim: { basis: 'export', kwh: 24, period_start: '2026-03-02T00:00:00Z', period_end: '2026-03-03T00:00:00Z' },
    independent_records: [dayBill(1, { export_kwh: 2 })],
  });
  assert.equal(byId(result, 'MATCHES_INDEPENDENT_RECORD').status, 'BLOCK');
});

// --- H5: zero-duration readings cannot carry energy -------------------------

test('H5: a reading with no duration cannot add energy to the claim', async () => {
  // One honest day on a 5 kW site plus a single start = end row holding 5,000 kWh.
  const intervals = [
    ...hourly([1], { exportKwh: 2.5, generationKwh: 2.5 }),
    { window_start: '2026-03-01T13:00:00Z', window_end: '2026-03-01T13:00:00Z', generation_kwh: 5000, export_kwh: 5000 },
  ];
  const result = await readiness({
    intervals,
    site: { ...SITE, capacity_kw: 5 },
    claim: { basis: 'export', kwh: 5010 },
    independent_records: [dayBill(1, { export_kwh: 5010 })], // a record the claimant wrote to match
  });
  const item = byId(result, 'PHYSICALLY_POSSIBLE');
  assert.equal(item.status, 'BLOCK');
  assert.match(item.explanation, /no duration/);
  assert.equal(result.status, 'BLOCK');
});

test('H5: a reading that ends before it starts is blocked the same way', async () => {
  const intervals = [
    ...hourly([1], { exportKwh: 2.5, generationKwh: 2.5 }),
    { window_start: '2026-03-01T14:00:00Z', window_end: '2026-03-01T13:00:00Z', generation_kwh: 3, export_kwh: 3 },
  ];
  const result = await readiness({ intervals, site: { ...SITE, capacity_kw: 5 }, claim: { basis: 'export', kwh: 10 }, independent_records: [] });
  assert.equal(byId(result, 'PHYSICALLY_POSSIBLE').status, 'BLOCK');
});

test('H5: an empty zero-duration marker row carries no energy and is not blocked', async () => {
  const intervals = [
    ...hourly([1], { exportKwh: 2.5, generationKwh: 2.5 }),
    { window_start: '2026-03-01T13:00:00Z', window_end: '2026-03-01T13:00:00Z', generation_kwh: 0, export_kwh: 0 },
  ];
  const result = await readiness({ intervals, site: { ...SITE, capacity_kw: 5 }, claim: { basis: 'export', kwh: 10 }, independent_records: [dayBill(1, { export_kwh: 10 })] });
  assert.equal(byId(result, 'PHYSICALLY_POSSIBLE').status, 'PASS');
});

// --- H6: partly covered intervals count in full ------------------------------

test('H6: a certificate covering 30 days of a 31-day monthly reading blocks a second full claim', async () => {
  const monthly = [{ window_start: '2026-03-01T00:00:00Z', window_end: '2026-04-01T00:00:00Z', generation_kwh: 600, export_kwh: 600 }];
  const result = await readiness({
    intervals: monthly,
    claim: { basis: 'export', kwh: 600 },
    independent_records: [],
    other_claims: [{ scheme: 'T-REC', covers: 'export', kwh: 600, period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-31T00:00:00Z' }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.status, 'BLOCK');
  assert.equal(item.already_claimed_kwh, 600);
  assert.match(item.explanation, /counted twice/);
});

test('H6: an interval the other claim only partly covers is counted at its full energy', async () => {
  // The other claim starts at 10:30. It may hold all of the 10-11 reading, so 10-11 and 11-12 count: 12 kWh.
  const result = await readiness({
    claim: { basis: 'export', kwh: 13 },
    other_claims: [{ scheme: 'net metering credit', covers: 'export', kwh: 100, period_start: '2026-03-01T10:30:00Z', period_end: '2026-03-02T00:00:00Z' }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.already_claimed_kwh, 12);
  assert.equal(item.status, 'BLOCK'); // 13 + 12 > 24
});
