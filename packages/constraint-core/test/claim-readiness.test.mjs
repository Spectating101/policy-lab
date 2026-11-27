import assert from 'node:assert/strict';
import test from 'node:test';
import { assessClaimReadiness, normalizeGenericCsv, renderClaimReadinessMarkdown } from '../src/index.js';

// Four fictional hourly readings on 2026-03-01 (UTC): 10 kWh generated per hour,
// 6 kWh exported, so 4 kWh self-consumed. Totals: 40 generated, 24 exported, 16 self-used.
function intervals({ exportKwh = 6, generationKwh = 10, startHour = 8 } = {}) {
  const rows = ['window_start,window_end,generation_kwh,export_kwh,meter_id,site_id'];
  for (let hour = startHour; hour < startHour + 4; hour += 1) {
    const h = String(hour).padStart(2, '0');
    const n = String(hour + 1).padStart(2, '0');
    rows.push(`2026-03-01T${h}:00:00Z,2026-03-01T${n}:00:00Z,${generationKwh},${exportKwh},M1,S1`);
  }
  return normalizeGenericCsv(`${rows.join('\n')}\n`, {
    timestamp: 'window_start', window_end: 'window_end', generation_kwh: 'generation_kwh',
    export_kwh: 'export_kwh', meter_id: 'meter_id', site_id: 'site_id',
  }).intervals;
}

const SITE = {
  capacity_kw: 15,
  commissioning_date: '2025-06-01T00:00:00Z',
  grid_connection_date: '2025-06-15T00:00:00Z',
  permit_reference: 'TPC-CONTRACT-0001 (fictional)',
  capacity_evidence_reference: 'inverter datasheet + installer certificate (fictional)',
};
const BILL = {
  kind: 'surplus_sale_bill',
  period_start: '2026-03-01T00:00:00Z',
  period_end: '2026-03-02T00:00:00Z',
  export_kwh: 24,
  import_kwh: 3,
  reference: 'fictional Taipower bill',
};

function byId(result, id) {
  return result.checks.find((item) => item.id === id);
}

async function readiness(overrides = {}) {
  return assessClaimReadiness({
    intervals: intervals(),
    claim: { basis: 'export', kwh: 24 },
    site: SITE,
    other_claims: [],
    independent_records: [BILL],
    ...overrides,
  });
}

test('a complete, consistent export claim passes every check with a stable identity', async () => {
  const first = await readiness();
  const second = await readiness();
  assert.equal(first.status, 'PASS');
  assert.deepEqual(first.checks.map((item) => item.status), ['PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
  assert.equal(first.readiness_id, second.readiness_id);
  assert.match(first.readiness_id, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.evidence_needed, []);
});

test('a claim larger than the file shows is blocked', async () => {
  const result = await readiness({ claim: { basis: 'export', kwh: 30 } });
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').status, 'BLOCK');
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').observed_kwh, 24);
  assert.equal(result.status, 'BLOCK');
});

test('self-consumption is generation minus export, the basis of Taiwan self-use certificates', async () => {
  const result = await readiness({ claim: { basis: 'self_consumption', kwh: 16 } });
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').status, 'PASS');
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').observed_kwh, 16);
  const over = await readiness({ claim: { basis: 'self_consumption', kwh: 17 } });
  assert.equal(byId(over, 'CLAIM_WITHIN_FILE').status, 'BLOCK');
});

test('self-consumption from generation and load (no export column) is the smaller of the two', async () => {
  const rows = ['window_start,window_end,generation_kwh,site_load_kwh,meter_id,site_id'];
  for (let hour = 8; hour < 12; hour += 1) {
    rows.push(`2026-03-01T${String(hour).padStart(2, '0')}:00:00Z,2026-03-01T${String(hour + 1).padStart(2, '0')}:00:00Z,10,7,M1,S1`);
  }
  const loadIntervals = normalizeGenericCsv(`${rows.join('\n')}\n`, {
    timestamp: 'window_start', window_end: 'window_end', generation_kwh: 'generation_kwh',
    site_load_kwh: 'site_load_kwh', meter_id: 'meter_id', site_id: 'site_id',
  }).intervals;
  const result = await readiness({ intervals: loadIntervals, claim: { basis: 'self_consumption', kwh: 28 }, independent_records: [] });
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').observed_kwh, 28);
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').status, 'PASS');
});

test('a zero claim is valid input', async () => {
  const result = await readiness({ claim: { basis: 'export', kwh: 0 } });
  assert.equal(byId(result, 'CLAIM_WITHIN_FILE').status, 'PASS');
});

test('intervals cut by the claim period are excluded and reported, not counted', async () => {
  // 09:00-11:30: 09-10 and 10-11 are inside (12 kWh export); 11-12 is cut; 08-09 only touches the start.
  const early = await readiness({
    claim: { basis: 'export', kwh: 12, period_start: '2026-03-01T09:00:00Z', period_end: '2026-03-01T11:30:00Z' },
  });
  const item = byId(early, 'CLAIM_WITHIN_FILE');
  assert.equal(item.observed_kwh, 12);
  assert.equal(item.partial_intervals_excluded, 1);
  assert.equal(item.status, 'WARNING');
  // 08:30-11:00: 08-09 is cut; 11-12 only touches the end.
  const late = await readiness({
    claim: { basis: 'export', kwh: 12, period_start: '2026-03-01T08:30:00Z', period_end: '2026-03-01T11:00:00Z' },
  });
  assert.equal(byId(late, 'CLAIM_WITHIN_FILE').partial_intervals_excluded, 1);
});

// --- Check: not already claimed elsewhere ---------------------------------

test('undeclared other claims are missing evidence, not a silent pass', async () => {
  const result = await readiness({ other_claims: null });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.status, 'MISSING_EVIDENCE');
  assert.equal(result.status, 'MISSING_EVIDENCE');
  assert.ok(result.evidence_needed.some((text) => /declaration of every other certificate/.test(text)));
});

test('exported energy already sold under a feed-in tariff cannot be claimed again', async () => {
  const result = await readiness({
    other_claims: [{
      scheme: 'feed-in tariff surplus sale', covers: 'export', kwh: 24,
      period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z',
    }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.status, 'BLOCK');
  assert.equal(item.already_claimed_kwh, 24);
  assert.match(item.explanation, /counted twice/);
});

test('a claim on self-used energy does not collide with a claim on exported energy', async () => {
  const result = await readiness({
    claim: { basis: 'self_consumption', kwh: 16 },
    other_claims: [{
      scheme: 'feed-in tariff surplus sale', covers: 'export', kwh: 24,
      period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z',
    }],
  });
  assert.equal(byId(result, 'NOT_CLAIMED_ELSEWHERE').status, 'PASS');
});

test('an overlapping claim is assumed to cover all shared energy in the overlap, not an even share of time', async () => {
  // A 40 kWh T-REC over two days overlaps the 4-hour file window. Solar output is not
  // spread evenly, so all 40 kWh generated in that window may already be claimed.
  const result = await readiness({
    claim: { basis: 'generation', kwh: 25 },
    other_claims: [{
      scheme: 'T-REC', covers: 'generation', kwh: 40,
      period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-03T00:00:00Z',
    }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.already_claimed_kwh, 40);
  assert.equal(item.status, 'BLOCK');
});

test('another claim whose period does not overlap the claim period is not counted', async () => {
  const result = await readiness({
    other_claims: [{
      scheme: 'T-REC', covers: 'generation', kwh: 40,
      period_start: '2026-02-01T00:00:00Z', period_end: '2026-03-01T00:00:00Z',
    }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.already_claimed_kwh, 0);
  assert.equal(item.status, 'PASS');
  assert.match(item.explanation, /do not overlap this claim/);
});

test('energy in readings wholly outside the overlap window does not count against the claim', async () => {
  // The other claim starts at 10:00, on a reading boundary, so it can only share the 10-12 export
  // (12 kWh), not all 24. A reading the window cuts through counts in full: see the H6 tests in
  // readiness-must-fix-v01.test.mjs.
  const result = await readiness({
    claim: { basis: 'export', kwh: 20 },
    other_claims: [{
      scheme: 'net metering credit', covers: 'export', kwh: 100,
      period_start: '2026-03-01T10:00:00Z', period_end: '2026-03-02T00:00:00Z',
    }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.already_claimed_kwh, 12);
  assert.equal(item.status, 'BLOCK');
});

test('an export claim shares only exported energy with a generation-wide certificate', async () => {
  // The T-REC covers all 40 kWh generated, but an export claim can only collide with the 24 exported.
  const result = await readiness({
    claim: { basis: 'export', kwh: 1 },
    other_claims: [{
      scheme: 'T-REC', covers: 'generation', kwh: 40,
      period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z',
    }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.already_claimed_kwh, 24);
  assert.equal(item.overlapping_claims[0].overlap_basis, 'export');
});

test('an overlapping claim smaller than the shared energy is counted at its own size', async () => {
  const result = await readiness({
    claim: { basis: 'export', kwh: 20 },
    other_claims: [{
      scheme: 'net metering credit', covers: 'export', kwh: 4,
      period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z',
    }],
  });
  const item = byId(result, 'NOT_CLAIMED_ELSEWHERE');
  assert.equal(item.already_claimed_kwh, 4);
  assert.equal(item.status, 'PASS'); // 20 + 4 = 24, exactly the exported energy
});

test('a token mint counts as another claim on the same energy', async () => {
  const result = await readiness({
    claim: { basis: 'export', kwh: 10, purpose: 'token mint' },
    other_claims: [{
      scheme: 'SPK token mint', covers: 'export', kwh: 20,
      period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z',
    }],
  });
  assert.equal(byId(result, 'NOT_CLAIMED_ELSEWHERE').status, 'BLOCK');
});

// --- Check: matches an independent record ---------------------------------

test('no independent record means a swapped channel cannot be ruled out', async () => {
  const result = await readiness({ independent_records: [] });
  assert.equal(byId(result, 'MATCHES_INDEPENDENT_RECORD').status, 'MISSING_EVIDENCE');
});

test('a swapped import/export channel is caught by the bill, and named as a swap', async () => {
  // The file labels 3 kWh/h as export (12 kWh); the bill says export 24 and import 12.3 for the day.
  const result = await readiness({
    intervals: intervals({ exportKwh: 3 }),
    claim: { basis: 'export', kwh: 12 },
    independent_records: [{ ...BILL, export_kwh: 24, import_kwh: 12.3 }],
  });
  const item = byId(result, 'MATCHES_INDEPENDENT_RECORD');
  assert.equal(item.status, 'BLOCK');
  assert.match(item.explanation, /look swapped/);
  assert.equal(item.records[0].comparisons[0].looks_swapped_with_import, true);
});

test('a plain disagreement with the bill blocks without claiming a swap', async () => {
  const result = await readiness({ independent_records: [{ ...BILL, export_kwh: 30, import_kwh: 3 }] });
  const item = byId(result, 'MATCHES_INDEPENDENT_RECORD');
  assert.equal(item.status, 'BLOCK');
  assert.doesNotMatch(item.explanation, /swapped/);
});

test('small meter-versus-bill differences inside the tolerance pass', async () => {
  const result = await readiness({ independent_records: [{ ...BILL, export_kwh: 24.9 }] });
  assert.equal(byId(result, 'MATCHES_INDEPENDENT_RECORD').status, 'PASS');
});

test('a record for a period the file and claim do not cover is missing evidence, not a pass', async () => {
  const april = { ...BILL, period_start: '2026-04-01T00:00:00Z', period_end: '2026-04-02T00:00:00Z' };
  const result = await readiness({ independent_records: [april] });
  assert.equal(byId(result, 'MATCHES_INDEPENDENT_RECORD').status, 'MISSING_EVIDENCE');
  // Beside a record that does cover the claim, the uncomparable one is still a warning.
  const both = await readiness({ independent_records: [BILL, april] });
  assert.equal(byId(both, 'MATCHES_INDEPENDENT_RECORD').status, 'WARNING');
});

// --- Check: physically possible -------------------------------------------

test('readings above the declared capacity are blocked', async () => {
  const result = await readiness({ site: { ...SITE, capacity_kw: 5 } });
  const item = byId(result, 'PHYSICALLY_POSSIBLE');
  assert.equal(item.status, 'BLOCK');
  assert.match(item.explanation, /exceeds the declared 5 kW capacity over 1 h/);
  assert.equal(item.problem_count, 8); // generation and export, in each of the 4 hours
});

test('a generation-only inverter file can be screened against capacity', async () => {
  const inverter = normalizeGenericCsv(
    'window_start,window_end,generation_kwh,site_load_kwh,meter_id,site_id\n'
    + '2026-03-01T08:00:00Z,2026-03-01T09:00:00Z,4,0,INV1,S1\n'
    + '2026-03-01T09:00:00Z,2026-03-01T10:00:00Z,4.5,0,INV1,S1\n',
    { timestamp: 'window_start', window_end: 'window_end', generation_kwh: 'generation_kwh',
      site_load_kwh: 'site_load_kwh', meter_id: 'meter_id', site_id: 'site_id' },
  ).intervals.map(({ site_load_kwh, ...rest }) => ({ ...rest, site_load_kwh: null }));
  const ok = await readiness({ intervals: inverter, claim: { basis: 'generation', kwh: 8 }, independent_records: [], site: { ...SITE, capacity_kw: 5 } });
  assert.equal(byId(ok, 'PHYSICALLY_POSSIBLE').status, 'PASS');
  const tooSmall = await readiness({ intervals: inverter, claim: { basis: 'generation', kwh: 8 }, independent_records: [], site: { ...SITE, capacity_kw: 4 } });
  assert.equal(byId(tooSmall, 'PHYSICALLY_POSSIBLE').status, 'BLOCK'); // 4.5 kWh > 4 kW x 1 h x 1.10
});

test('export larger than generation is physically impossible for a solar-only site', async () => {
  const result = await readiness({ intervals: intervals({ exportKwh: 11 }), claim: { basis: 'export', kwh: 1 } });
  assert.match(byId(result, 'PHYSICALLY_POSSIBLE').explanation, /export 11 kWh exceeds generation 10 kWh/);
});

test('no declared capacity, or a capacity of zero, is missing evidence', async () => {
  const result = await readiness({ site: { ...SITE, capacity_kw: null } });
  assert.equal(byId(result, 'PHYSICALLY_POSSIBLE').status, 'MISSING_EVIDENCE');
  const zero = await readiness({ site: { ...SITE, capacity_kw: 0 } });
  assert.equal(byId(zero, 'PHYSICALLY_POSSIBLE').status, 'MISSING_EVIDENCE');
});

// --- Check: site records ---------------------------------------------------

test('readings before the declared install date are blocked (backdated installation)', async () => {
  const result = await readiness({ site: { ...SITE, commissioning_date: '2026-03-01T10:00:00Z' } });
  const item = byId(result, 'SITE_RECORDS');
  assert.equal(item.status, 'BLOCK');
  assert.match(item.explanation, /before it is installed/);
});

test('export before the declared grid connection is blocked', async () => {
  const result = await readiness({ site: { ...SITE, grid_connection_date: '2026-03-01T09:30:00Z' } });
  const item = byId(result, 'SITE_RECORDS');
  assert.equal(item.status, 'BLOCK');
  assert.match(item.explanation, /2 interval\(s\) show export before/);
});

test('missing install, permit and capacity documents are listed as what to collect', async () => {
  const result = await readiness({ site: { capacity_kw: 15 } });
  const item = byId(result, 'SITE_RECORDS');
  assert.equal(item.status, 'MISSING_EVIDENCE');
  assert.equal(item.evidence_needed.length, 4);
});

// --- Input discipline and output ------------------------------------------

test('malformed inputs are rejected rather than guessed', async () => {
  await assert.rejects(readiness({ claim: { basis: 'imports', kwh: 1 } }), /claim.basis must be one of/);
  await assert.rejects(readiness({ claim: { basis: 'export', kwh: -1 } }), /claim.kwh must be a non-negative number/);
  await assert.rejects(readiness({ other_claims: 'none' }), /other_claims must be an array/);
  await assert.rejects(readiness({ independent_records: [{ kind: 'bill', period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-02T00:00:00Z' }] }),
    /needs export_kwh or generation_kwh/);
  await assert.rejects(readiness({ site: { ...SITE, commissioning_date: '2025-06-01' } }), /requires Z or an explicit UTC offset/);
});

test('the Markdown report states the result, the reasons and what to collect next', async () => {
  const result = await readiness({ other_claims: null, independent_records: [] });
  const markdown = renderClaimReadinessMarkdown(result);
  assert.match(markdown, /\*\*Result: Missing evidence\.\*\*/);
  assert.match(markdown, /## What to collect next/);
  assert.match(markdown, /Not a certificate, verification, audit or issuance right/);
  assert.ok(markdown.includes(result.readiness_id));
});
