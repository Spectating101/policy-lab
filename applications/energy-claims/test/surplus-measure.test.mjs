import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { blankRuns, claimPeriod, measureExtra, measureFile, readMeterCsv } from '../surplus.mjs';
import { PERMIT_BASIS } from '../pipeline.mjs';
import { decideFile, report } from '../../../scripts/surplus_measure.mjs';

const AT = '2026-12-25T00:00:00Z';
const offered = readFileSync(new URL('../../../examples/surplus/offered.csv', import.meta.url), 'utf8');
const others = readFileSync(new URL('../../../examples/surplus/comparison.csv', import.meta.url), 'utf8');
const example = readFileSync(new URL('../../../examples/surplus/homes.csv', import.meta.url), 'utf8');
/** Rows every `minutes` from `from` to `to` (exclusive); line(ms) gives the cells after the timestamp. */
const file = (from, to, line, { header = 'timestamp,spare_kwh,a', minutes = 60, stamp = (ms) => `${new Date(ms).toISOString().slice(0, 16)}Z` } = {}) => {
  const out = [header];
  for (let t = Date.parse(from); t < Date.parse(to); t += minutes * 60_000) out.push(`${stamp(t)},${line(t)}`);
  return out.join('\n');
};
const hour = (t) => new Date(t).getUTCHours();
const day = (t) => new Date(t).getUTCDate();
const spareAt = (t) => hour(t) === 2 && day(t) % 3 === 0;

test('the example: six homes, four of them respond', async () => {
  const m = measureFile(example);
  assert.equal(m.homes.length, 6);
  assert.deepEqual([m.claim.start_day, m.claim.end_day, m.claim.record_start_day], ['2026-03-01', '2026-05-01', '2026-02-15']);
  assert.equal(m.verdict, 'clear');
  assert.ok(m.extra_share > 0.2 && m.extra_share < 0.33, String(m.extra_share));
  assert.equal(m.own_coins, 132);
  assert.equal(m.coins, 0); // people's use, and no comparison group
});

test('your own file issues nothing; independent records issue exactly the measured amount', async () => {
  const own = await decideFile(offered, { others, evaluatedAt: AT });
  assert.equal(own.assessment.decision.decision, 'BLOCKED');
  assert.equal(own.permit, null);
  assert.match(report(own), /Coins allowed: \*\*0\*\*\. The records rest on your own word\. With independent records it would be [1-9]/);
  for (const [spareLevel, useLevel, compareLevel] of [[1, 2, 2], [2, 1, 2], [0, 3, 3], [2, 2, 1]]) assert.equal((await decideFile(offered, { others, spareLevel, useLevel, compareLevel, evaluatedAt: AT })).permit, null);
  const alone = await decideFile(offered, { spareLevel: 2, useLevel: 2, evaluatedAt: AT });
  assert.equal(alone.permit, null);
  assert.match(report(alone), /Coins allowed: \*\*0\*\*\. People can use less on ordinary days/);
  const outside = await decideFile(offered, { others, spareLevel: 2, useLevel: 3, compareLevel: 2, evaluatedAt: AT });
  assert.equal(outside.assessment.entitlement, outside.measured.coins);
  assert.equal(outside.permit.permit.basis, PERMIT_BASIS.generation);
  assert.ok(outside.measured.coins > 0);
});

test('homes that change nothing are not called clear', () => {
  const lines = example.trim().split('\n').map((line) => { const c = line.split(','); return [c[0], c[1], c[6], c[7]].join(','); });
  assert.notEqual(measureFile(lines.join('\n')).verdict, 'clear');
});

test('blank runs match the engine measurement run on the same moved pattern', () => {
  const { rows } = readMeterCsv(example);
  const claim = claimPeriod(rows);
  const all = [...claim.history, ...claim.hours];
  const from = claim.history.length;
  const runs = blankRuns(all, from);
  assert.ok(runs.length > 15);
  for (const run of runs) {
    const moved = (i) => { const j = i - run.shift_days * 24; return i >= from && !(all[i].spare_wh > 0) && j >= from && j < all.length && all[j].spare_wh > 0; };
    const marked = all.map((row, i) => (moved(i) ? { ...row, spare_wh: Number.MAX_SAFE_INTEGER } : row));
    const slow = measureExtra(marked.filter((_, i) => moved(i)), new Map(marked.map((row) => [row.period, row])), claim.record_start_day);
    const sum = (key) => slow.months.reduce((total, x) => total + x[key], 0);
    assert.deepEqual([run.hours, run.net_wh, run.usual_wh, run.used_wh, run.paid_wh], [sum('hours'), sum('net_wh'), sum('usual_wh'), sum('used_wh'), slow.matchedWh], `shift ${run.shift_days}`);
  }
});

test('half-hours, offsets, quotes, a byte-order mark and shuffled rows give the same answer', () => {
  const hourly = measureFile(file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 9 : 0},${spareAt(t) ? 3 : 1}`));
  assert.equal(hourly.total.net_wh, 10 * 2000);
  assert.equal(hourly.own_coins, 19);
  const half = file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 4.5 : 0},${spareAt(t) ? 1.5 : 0.5}`, { minutes: 30 });
  assert.deepEqual(measureFile(half).total, hourly.total);
  const local = file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `"${spareAt(t) ? 9 : 0}",${spareAt(t) ? 3 : 1}`, { stamp: (t) => `${new Date(t + 5.5 * 36e5).toISOString().slice(0, 19)}+05:30` });
  const [head, ...rest] = local.split('\n');
  assert.deepEqual(measureFile(`\uFEFF${[head, ...rest.reverse()].join('\r\n')}\r\n`).total, hourly.total);
});

test('extra is capped by the spare amount, and a yes/no column has no cap to apply', () => {
  const capped = measureFile(file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 0.5 : 0},${spareAt(t) ? 3 : 1}`));
  assert.equal(capped.total.net_wh, 10 * 500);
  const flagged = measureFile(file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 1 : 0},${spareAt(t) ? 3 : 1}`, { header: 'timestamp,spare,a' }));
  assert.equal(flagged.total.net_wh, 10 * 2000);
  assert.equal(flagged.spare_known, 'times');
  // Nothing used in a flagged hour is still a spare hour, and counts as a shortfall.
  assert.equal(measureFile(file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 1 : 0},${spareAt(t) ? 0 : 1}`, { header: 'timestamp,spare,a' })).total.net_wh, -10_000);
});

test('a machine that is normally off is measured, and says the chance test does not apply', () => {
  const m = measureFile(file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 9 : 0},${spareAt(t) ? 3 : 0}`));
  assert.equal(m.verdict, 'normally_off');
  assert.equal(m.total.net_wh, 30_000);
});

test('a home with a missing reading is left out and named', () => {
  const m = measureFile(file('2026-03-15T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 9 : 0},${spareAt(t) ? 3 : 1},${hour(t) === 5 && day(t) === 7 ? '' : 1}`, { header: 'timestamp,spare_kwh,a,b' }));
  assert.deepEqual(m.homes, ['a']);
  assert.deepEqual(m.left_out, [{ name: 'b', missing: 1 }]);
});

test('files that cannot be measured say why', () => {
  const good = (t) => `${spareAt(t) ? 9 : 0},1`;
  const base = file('2026-03-15T00:00Z', '2026-05-01T00:00Z', good);
  const cases = [
    ['', /header row/], ['a,b\n1,2', /"timestamp" column/], ['timestamp,a\n2026-01-01T00:00Z,1', /one spare column/],
    ['timestamp,spare,spare_kwh,a\n2026-01-01T00:00Z,1,1,1', /one spare column/], ['timestamp,spare\n2026-01-01T00:00Z,1', /at least one column of kWh/],
    [base.replace('2026-03-20T04:00Z', '2026-03-20 04:00'), /write the time like/], [base.replace('2026-03-20T04:00Z', '2026-03-20T03:00Z'), /appears twice/],
    [base.replace(/2026-03-20T04:00Z.*\n/, ''), /There is no reading for 2026-03-20 04:00 UTC/], [base.replace(/(2026-03-20T04:00Z,0),1/, '$1,-1'), /zero or more/],
    [base.replace(/(2026-03-20T04:00Z,0),1/, '$1,1,2'), /has 4 columns/], [base.replace('spare_kwh', 'spare'), /spare must be 1 or 0/],
    [base.replace(/(2026-03-20T04:00Z,0),1/, '$1,'), /none can be measured/],
    [file('2026-03-05T00:00Z', '2026-03-28T00:00Z', good), /one whole calendar month/],
    [file('2026-03-15T00:20Z', '2026-05-01T00:00Z', good), /start on the hour/],
  ];
  for (const [text, pattern] of cases) assert.throws(() => measureFile(text), pattern, String(pattern));
});

test('claiming from a later month uses the earlier ones only as history', () => {
  const whole = measureFile(example);
  const april = measureFile(example, { from: '2026-04' });
  assert.deepEqual([april.claim.start_day, april.claim.record_start_day], ['2026-04-01', '2026-02-15']);
  assert.deepEqual(april.extra.months, whole.extra.months.slice(1));
  for (const from of ['2026-02', '2026-05']) assert.throws(() => measureFile(example, { from }), /does not hold the whole of/);
  assert.throws(() => measureFile(example, { from: '2026-13' }), /like 2026-05/);
});

test('too little earlier record counts for nothing', () => {
  const m = measureFile(file('2026-04-01T00:00Z', '2026-05-01T00:00Z', (t) => `${spareAt(t) ? 9 : 0},${spareAt(t) ? 3 : 1}`));
  assert.ok(m.extra.unknownHours > 0);
  assert.equal(m.extra.unknownHours + m.total.hours, 10);
});

test('two files: the comparison group takes off what the old measure overpaid', () => {
  const m = measureFile(offered, { others });
  const right = 356.4; // kWh really added; see make_offered_example.mjs
  assert.equal(m.verdict, 'clear');
  assert.ok(m.comparison.own_net_wh > m.comparison.group_net_wh);
  assert.ok(m.own_coins > 1.15 * right * 0.95238, `own ${m.own_coins}`);
  assert.ok(Math.abs(m.total.net_wh / 1000 - right) < 0.02 * right, `net ${m.total.net_wh}`);
  assert.equal(measureFile(offered, { others }).comparison.redraw.shares.join(), m.comparison.redraw.shares.join());
});
test('homes that got no offer are not clear against each other', () => {
  const rows = others.trim().split('\n').map((line) => line.split(','));
  const spare = offered.trim().split('\n').map((line) => line.split(',')[1]);
  const a = rows.map((c, i) => [c[0], spare[i], ...c.slice(1, 17)].join(',')).join('\n'), b = rows.map((c) => [c[0], ...c.slice(17)].join(',')).join('\n');
  const m = measureFile(a, { others: b });
  assert.notEqual(m.verdict, 'clear');
  assert.ok(m.coins < 0.03 * m.total.used_wh / 1000, `${m.coins}`);
  assert.equal(measureFile(rows.map((c, i) => [c[0], spare[i], ...c.slice(1, 6)].join(',')).join('\n'), { others: b }).verdict === 'clear', false);
});
test('comparison files that cannot be used say why', () => {
  const lines = others.trim().split('\n');
  const bad = (text, words) => assert.throws(() => measureFile(offered, { others: text }), words);
  bad(offered, /must not have a spare column/);
  bad(others.replace('other 1,', 'home 1,'), /"home 1" is in both files/);
  bad(lines.slice(0, 2000).join('\n'), /It must cover the same hours/);
  const cut = (text) => { const l = text.trim().split('\n'); return [l[0], ...l.slice(1 + 24 * 40)].join('\n'); };
  assert.throws(() => measureFile(cut(offered), { others: cut(others) }), /at least 28 whole days before the first spare hour/);
  const few = lines.map((line) => line.split(',').slice(0, 11).join(',')).join('\n');
  assert.equal(measureFile(offered, { others: few }).verdict, 'too_few_homes');
});
