import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateApplication, verifyApplicationAssessment } from '../../../packages/policy-foundation/src/index.js';
import { energyClaimRegistry, evidenceFor, surplusSpendPolicy, usualUse } from '../modules.mjs';
import { surplusPermit } from '../pipeline.mjs';

const AT = '2026-12-24T00:00:00Z';
const HOURS = [
  { period: '2026-05-01T11', spare_wh: 9_000_000, used_wh: 1_000_000 }, // more spare than the machine can use
  { period: '2026-05-01T12', spare_wh: 400_000, used_wh: 1_000_000 }, // more use than spare
  { period: '2026-05-01T13', spare_wh: 0, used_wh: 1_000_000 }, // used, but someone would have bought it
  { period: '2026-05-01T14', spare_wh: 9_000_000, used_wh: 0 }, // wasted
];
// A meter record: every hour of `days` days before `day`, using what `use(back, hour)` says.
const past = (day, days, use = () => 0, spare = () => 0) => Array.from({ length: days * 24 }, (_, i) => {
  const back = Math.floor(i / 24) + 1, hour = i % 24;
  return { period: `${new Date(Date.parse(`${day}T00:00:00Z`) - back * 864e5).toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}`, spare_wh: spare(back, hour), used_wh: use(back, hour) };
});
// Every hour of a month, zero use and zero spare, except the hours given.
const month = (m, rows = []) => { const first = `${m}-01`, set = new Map(rows.map((row) => [row.period, row])), out = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); new Date(t).toISOString().slice(0, 7) === m; t += 36e5) { const period = new Date(t).toISOString().slice(0, 13); out.push(set.get(period) ?? { period, spare_wh: 0, used_wh: 0 }); }
  return out; };
const base = { record_start_day: '2026-04-01', history: past('2026-05-01', 30), site_key: 'farm-1', start_day: '2026-05-01', end_day: '2026-06-01', hours: month('2026-05', HOURS),
  spare_evidence_level: 2, use_evidence_level: 2, spending: { kind: 'heat', record_id: 'meter-1' } };
const run = (change, quantity = 1333) => evaluateApplication({ registry: energyClaimRegistry, policy: surplusSpendPolicy(),
  evidence: evidenceFor('surplus-spend', { eventId: 'e1', subject: 'operator', facts: JSON.parse(JSON.stringify({ ...base, ...change })) }),
  request: { subject: 'operator', quantity }, evaluated_at: AT });
const blocked = async (change, id) => {
  const r = await run(change);
  assert.equal(r.decision.decision, 'BLOCKED');
  assert.ok(r.decision.admission.blocking_rules.includes(`surplus-spend:${id}`), `${id} not in ${r.decision.admission.blocking_rules}`);
  assert.equal(r.decision.capacity.admitted_maximum, 0);
};

test('issues only for energy that was spare and spent in the same hour, and replays', async () => {
  const r = await run({});
  assert.equal(r.entitlement, 1333); // floor((1000 + 400) kWh x 0.952380)
  assert.equal(r.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(r)), energyClaimRegistry), true);
});
test('asking for one more than the entitlement is refused', async () => {
  assert.equal((await run({}, 1334)).decision.decision, 'BLOCKED');
});
test('wasted energy and energy with a buyer issue nothing', async () => {
  await blocked({ hours: month('2026-05', [HOURS[3]]) }, 'spare-and-spent-together');
  await blocked({ hours: month('2026-05', [HOURS[2]]) }, 'spare-and-spent-together');
  await blocked({ hours: month('2026-05', [HOURS[2], HOURS[3]]) }, 'spare-and-spent-together'); // spare in one hour, spent in another
});
test('storing is not spending', () => blocked({ spending: { kind: 'storage', record_id: 'b' } }, 'spent-not-stored'));
test('unknown uses and unnamed records are refused', async () => {
  await blocked({ spending: { kind: 'toString', record_id: 'x' } }, 'spent-not-stored');
  await blocked({ spending: { kind: 'heat', record_id: '' } }, 'use-record-named');
  await blocked({ spending: undefined }, 'spent-not-stored');
});
test('both sides need an outside record', async () => {
  for (const level of [0, 1, undefined, '2', 9]) {
    await blocked({ spare_evidence_level: level }, 'surplus-evidenced');
    await blocked({ use_evidence_level: level }, 'spending-evidenced');
  }
});
test('the lower factor applies', async () => {
  const policy = surplusSpendPolicy({ mintFactorPpm: { 3: 990_000, 2: 500_000 } });
  const r = await evaluateApplication({ registry: energyClaimRegistry, policy, evidence: evidenceFor('surplus-spend',
    { eventId: 'e', subject: 'o', facts: { ...base, spare_evidence_level: 3 } }), request: { subject: 'o', quantity: 700 }, evaluated_at: AT });
  assert.equal(r.entitlement, 700);
});
test('earlier draws are taken off, and repeated or malformed hours are refused', async () => {
  assert.equal((await run({ hours: month('2026-05', [{ ...HOURS[0], used_already_wh: 900_000 }]) }, 95)).entitlement, 95);
  assert.equal((await run({ hours: month('2026-05', [{ ...HOURS[0], spare_already_wh: 8_900_000 }]) }, 95)).entitlement, 95);
  await blocked({ hours: [HOURS[0], HOURS[0]] }, 'hours-valid');
  await blocked({ hours: [{ ...HOURS[0], used_already_wh: 1_000_001 }] }, 'hours-valid');
  await blocked({ hours: [{ ...HOURS[0], spare_wh: -5 }] }, 'hours-valid');
  await blocked({ hours: [{ ...HOURS[0], used_wh: 1.5 }] }, 'hours-valid');
  await blocked({ hours: [{ ...HOURS[0], period: '2026-02-30T11' }] }, 'hours-valid');
  await blocked({ hours: [] }, 'hours-valid');
});
test('energy already issued against by another value scheme is refused', () => blocked({ existing_claims: [
  { scheme: 'other-token', layer: 'value', site_key: 'farm-1', basis: 'generation', start_day: '2026-05-01', end_day: '2026-05-02' }] }, 'no-other-value-issuance'));
test('property: never above the spare energy, the spent energy, or their hourly overlap', async () => {
  let a = 20261224; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
  for (let c = 0; c < 300; c++) {
    const hours = Array.from({ length: 1 + Math.floor(rnd() * 12) }, (_, i) => ({ period: `2026-06-01T${String(i).padStart(2, '0')}`,
      spare_wh: rnd() < 0.3 ? 0 : Math.floor(rnd() * 5e6), used_wh: rnd() < 0.3 ? 0 : Math.floor(rnd() * 5e6) }));
    const { entitlement } = await run({ hours: month('2026-06', hours), start_day: '2026-06-01', end_day: '2026-07-01', record_start_day: '2026-05-01', history: past('2026-06-01', 12) }, 1);
    const overlap = hours.reduce((s, h) => s + Math.min(h.spare_wh, h.used_wh), 0);
    assert.equal(entitlement, Math.floor((overlap / 1000) * 0.95238 + 1e-7));
    assert.ok(entitlement * 1000 <= Math.min(hours.reduce((s, h) => s + h.spare_wh, 0), hours.reduce((s, h) => s + h.used_wh, 0)));
  }
});

// A comparison group whose use is `use(period)` Wh in every hour of the record.
const others = (facts, use = () => 1000, change = {}) => ({ ...facts, comparison: { homes: 200, record_id: 'retailer export', evidence_level: 2,
  hours: [...(facts.history ?? base.history), ...facts.hours].map((row) => ({ period: row.period, used_wh: use(row.period) })), ...change } });
test('only extra use counts: what the meter usually records is taken off', async () => {
  const one = month('2026-05', [{ period: '2026-05-01T11', spare_wh: 9_000_000, used_wh: 1_310_000 }]);
  const usual = (wh) => others({ hours: one, history: past('2026-05-01', 30, () => wh) });
  assert.equal((await run(usual(1_000_000), 295)).entitlement, 295); // floor(310 kWh x 0.952380): a home that uses 31% more
  await blocked(usual(1_310_000), 'spare-and-spent-together'); // same as always
  await blocked(usual(5_000_000), 'spare-and-spent-together'); // less than usual never goes negative
  assert.equal((await run(usual(0), 1247)).entitlement, 1247); // a machine that waits for spare power
});
test('usual is the ten most recent days without spare energy, rounded up', () => {
  const rows = past('2026-05-01', 40, (back) => (back <= 3 ? 9_000 : back <= 13 ? 100 + (back === 4 ? 1 : 0) : 7_777), (back) => (back <= 3 ? 5 : 0));
  const record = new Map(rows.map((row) => [row.period, row]));
  assert.equal(usualUse('2026-05-01T11', record, '2026-01-01'), 101); // (101 + 9 x 100) / 10 = 100.1
});
test('a high-use day cannot be left out of the record', async () => {
  const history = past('2026-05-01', 30, (back) => (back === 4 ? 8_000_000 : 0));
  const full = await run(others({ hours: month('2026-05', [HOURS[0]]), history }), 190);
  assert.equal(full.entitlement, 190); // usual 800 kWh taken off 1,000
  await blocked({ hours: month('2026-05', [HOURS[0]]), history: history.filter((row) => row.period !== '2026-04-27T11') }, 'usual-use-known');
});
test('too young a record counts for nothing, and a missing start day is refused', async () => {
  await blocked({ record_start_day: '2026-04-25' }, 'spare-and-spent-together');
  for (const record_start_day of [undefined, 'April', '2026-02-30']) await blocked({ record_start_day }, 'usual-use-known');
  await blocked({ history: undefined }, 'usual-use-known');
  await blocked({ history: past('2026-05-01', 30, () => 0, () => 1) , record_start_day: '2026-04-01' }, 'spare-and-spent-together');
});
test('earlier readings must be valid and may not repeat a claimed hour', async () => {
  await blocked({ history: [...base.history, HOURS[0]] }, 'usual-use-known');
  await blocked({ history: [...base.history, { period: '2026-03-01T01', spare_wh: 0, used_wh: -1 }] }, 'usual-use-known');
});
test('hours outside the claimed period are refused', () => blocked({ end_day: '2026-05-01', start_day: '2026-04-30' }, 'hours-in-period'));
test('property: more usual use never raises the amount', async () => {
  for (const spare of [200_000, 900_000, 5_000_000]) { let last = Infinity;
    for (const wh of [0, 1, 50_000, 400_000, 999_999, 1_000_000, 2_000_000]) {
      const { entitlement } = await run({ hours: month('2026-05', [{ period: '2026-05-01T11', spare_wh: spare, used_wh: 1_000_000 }]), history: past('2026-05-01', 10, () => wh) }, 1);
      assert.ok(entitlement <= last); last = entitlement; } }
});

test('hours below usual are taken off the hours above it, within the month', async () => {
  const steady = { history: past('2026-05-01', 30, () => 1_000_000) };
  const day = (rows) => others({ ...steady, hours: month('2026-05', rows) });
  const at = (d, used_wh) => ({ period: `2026-05-${d}T11`, spare_wh: 5_000_000, used_wh });
  assert.equal((await run(day([at('01', 1_500_000)]), 476)).entitlement, 476);
  assert.equal((await run(day([at('01', 1_500_000), at('02', 800_000)]), 285)).entitlement, 285); // 500 - 200
  await blocked(day([at('01', 1_500_000), at('02', 500_000)]), 'spare-and-spent-together');
  await blocked(day([at('01', 1_500_000), at('02', 0)]), 'spare-and-spent-together'); // switched off counts as a shortfall too
});
test('a bad month does not reach into the next one', async () => {
  const hours = [...month('2026-05', [{ period: '2026-05-01T11', spare_wh: 5_000_000, used_wh: 0 }]), ...month('2026-06', [{ period: '2026-06-20T11', spare_wh: 5_000_000, used_wh: 1_000_000 }])];
  assert.equal((await run(others({ hours, end_day: '2026-07-01', history: past('2026-05-01', 30, () => 1_000_000) }, (period) => (period < '2026-06' ? 1000 : 0)), 952)).entitlement, 952);
});
test('part of a month, or a month with an hour left out, is refused', async () => {
  const all = month('2026-05', HOURS);
  await blocked({ hours: all.filter((row) => row.period !== '2026-05-20T03') }, 'whole-months');
  await blocked({ hours: all.filter((row) => row.period < '2026-05-02'), end_day: '2026-05-02' }, 'whole-months');
  await blocked({ hours: all.filter((row) => row.period >= '2026-05-02'), start_day: '2026-05-02' }, 'whole-months');
});
test('a meter whose owner does nothing earns little', async () => {
  let a = 7; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; }, use = () => Math.floor(rnd() * 2_000_000);
  const rows = month('2026-05').map((row) => ({ ...row, used_wh: use(), spare_wh: row.period.endsWith('T11') || rnd() < 0.4 ? 9_000_000 : 0 }));
  const { entitlement } = await run({ hours: rows, history: past('2026-05-01', 40, use), record_start_day: '2026-04-01' }, 1);
  const spareUse = rows.reduce((sum, row) => sum + (row.spare_wh ? row.used_wh : 0), 0) / 1000;
  assert.ok(entitlement < 0.12 * spareUse, `${entitlement} of ${spareUse}`);
});
test('an admitted decision gives a permit that never mints more; an edited or refused one gives none', async () => {
  const r = JSON.parse(JSON.stringify(await run({}))), { permit, recorded_claim } = await surplusPermit(r);
  const units = BigInt(permit.expected_chain_units);
  assert.ok(units <= 1333n * 10n ** 18n && units > 1332n * 10n ** 18n + 999n * 10n ** 15n);
  assert.deepEqual([permit.startDay, permit.endDay, permit.basis, permit.evidenceLevel], [20574, 20605, 1, 2]);
  assert.equal(await surplusPermit(await run({}, 1334)), null);
  const low = await evaluateApplication({ registry: energyClaimRegistry, policy: surplusSpendPolicy({ mintFactorPpm: { 2: 500_000 } }),
    evidence: evidenceFor('surplus-spend', { eventId: 'e', subject: 'o', facts: base }), request: { subject: 'o', quantity: 700 }, evaluated_at: AT });
  assert.ok(BigInt((await surplusPermit(low)).permit.expected_chain_units) <= 700n * 10n ** 18n); // the chain's own factor is higher
  const edited = JSON.parse(JSON.stringify(r)); edited.entitlement = 9999;
  await assert.rejects(surplusPermit(edited));
  await blocked({ existing_claims: [recorded_claim] }, 'no-other-value-issuance'); // the same energy twice
});

// Homes that used 1,000 Wh every hour, then were offered the 11:00 hour on six days in May.
const joined = (ordinary, spare) => ({ history: past('2026-05-01', 30, () => 1_000_000), hours: month('2026-05').map((row) => (/-(01|08|12|18|22|28)T11$/.test(row.period) ? { ...row, spare_wh: 9e9, used_wh: spare } : { ...row, used_wh: ordinary })) });
test('using less on ordinary days no longer makes spare hours look extra', async () => {
  const fell = joined(900_000, 1_000_000);
  await blocked(others(fell), 'spare-and-spent-together');
  const { measureExtra } = await import('../surplus.mjs');
  const alone = measureExtra(fell.hours, new Map([...fell.history, ...fell.hours].map((row) => [row.period, row])), '2026-04-01');
  assert.ok(alone.matchedWh > 200_000, 'the old measure paid for this');
  assert.equal((await run(others(joined(900_000, 1_200_000)), 1142)).entitlement, 1142); // floor(6 x 200 kWh x 0.952380)
});
test('a warm spell that lowers everyone is not a shortfall, and one that raises everyone is not extra', async () => {
  const warm = (period) => (period < '2026-05' ? 1000 : 500);
  assert.equal((await run(others(joined(500_000, 1_000_000), warm), 1)).decision.decision, 'ADMIT_WITH_LIMIT');
  await blocked(others(joined(1_000_000, 1_200_000), (period) => (period < '2026-05' ? 1000 : 1200)), 'spare-and-spent-together');
});
test('use with a usual level needs a proper comparison group', async () => {
  const facts = joined(1_000_000, 1_500_000);
  assert.equal((await run(others(facts), 2857)).entitlement, 2857);
  await blocked(facts, 'compared-with-others');
  for (const change of [{ homes: 19 }, { homes: '200' }, { record_id: '' }, { hours: [] }, { hours: null }]) await blocked(others(facts, undefined, change), 'compared-with-others');
  const { comparison } = others(facts);
  for (const hours of [comparison.hours.slice(1), comparison.hours.filter((row) => row.period !== '2026-05-08T11'), [...comparison.hours, comparison.hours[0]], comparison.hours.map((row) => ({ ...row, used_wh: -1 })), comparison.hours.map((row) => ({ ...row, used_wh: row.period < '2026-05' ? 0 : 1000 }))]) await blocked({ ...facts, comparison: { ...comparison, hours } }, 'compared-with-others');
  for (const evidence_level of [0, 1, undefined, '2']) await blocked(others(facts, undefined, { evidence_level }), 'comparison-evidenced');
});
test('the comparison needs 28 days from before the first offer', async () => {
  const facts = joined(1_000_000, 1_500_000);
  const offeredEarly = { ...facts, history: facts.history.map((row) => (row.period === '2026-04-20T11' ? { ...row, spare_wh: 1 } : row)) };
  await blocked(others(offeredEarly), 'compared-with-others');
});
test('a machine that is normally off needs no comparison group, and a stray one changes nothing', async () => {
  assert.equal((await run({})).entitlement, 1333);
  assert.equal((await run(others({ hours: base.hours }))).entitlement, 1333);
});
test('property: a comparison group never raises the amount', async () => {
  const { measureAgainstGroup, measureExtra } = await import('../surplus.mjs');
  let seed = 7; const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 25; i += 1) {
    const facts = joined(0, 0); for (const row of [...facts.history, ...facts.hours]) row.used_wh = Math.floor(rnd() * 2e6);
    const record = new Map([...facts.history, ...facts.hours].map((row) => [row.period, row]));
    const alone = measureExtra(facts.hours, record, '2026-04-01'), held = measureAgainstGroup(facts.hours, record, '2026-04-01', new Map([...record.keys()].map((k) => [k, 1 + Math.floor(rnd() * 5e6)])));
    assert.ok(Number.isSafeInteger(held.matchedWh) && held.matchedWh <= alone.matchedWh);
  }
});
