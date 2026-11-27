import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { CsvImportError, importScreenCsv, screenCsv } from '../../constraint-core/src/screenCsv.js';
import { screenFleet, BENCHMARK_DEFAULT_THRESHOLDS } from '../../constraint-core/src/fleetScreen.js';
import { demoBundle, syntheticExample } from '../scripts/build-demo.mjs';
import { reviewCases } from '../../constraint-core/test/fixtures/screen-review-4.mjs';

const t0 = '2026-06-01T00:00:00Z', t1 = '2026-06-01T00:30:00Z';
const long = (a = '1', b = '2', header = 'timestamp,site,kwh') => `${header}\n${t0},A,${a}\n${t1},A,${b}\n`;
const defaults = { lat: -33.86, lon: 151.2, capacity_kw: 5, utc_offset_hours: 10 };

test('long kWh imports unsorted interleaved sites, aliases, BOM, CRLF and blank physical lines', () => {
  const csv = `\uFEFFtimestamp,site,kwh\r\n\r\n${t1},B,2\r\n${t0},A,1\r\n${t0},B,1\r\n${t1},A,2\r\n`;
  const sites = importScreenCsv(csv, { defaults });
  assert.deepEqual(sites.map(s => s.id), ['B', 'A']);
  assert.equal(sites[0].lat, defaults.lat);
  assert.deepEqual(sites[0].intervals.map(iv => iv.generation_kwh), [1, 2]);
  assert.equal(sites[0].intervals[0].window_end - sites[0].intervals[0].window_start, 1800000);
  assert.deepEqual(importScreenCsv(long('1', '2', 'window_start,site_id,generation_kwh'))[0].intervals, sites[0].intervals);
});
test('wide kWh preserves site names and supports quoted commas/doubled quotes', () => {
  const sites = importScreenCsv(`timestamp,"Roof, A","Roof ""B"""\n${t0},1,3\n${t1},2,4\n`);
  assert.deepEqual(sites.map(s => s.id), ['Roof, A', 'Roof "B"']);
  assert.deepEqual(sites.map(s => s.intervals.map(iv => iv.generation_kwh)), [[1, 2], [3, 4]]);
  assert.equal(importScreenCsv(long('1', '2').replaceAll(',A,', ',"Roof, A",'))[0].id, 'Roof, A');
});
test('long kW with a column or option converts average power by interval length', () => {
  for (const options of [{}, { intervalMinutes: 30 }]) {
    const csv = `timestamp,site,kw,interval_minutes\n${t0},A,2,30\n${t1},A,4,30`;
    assert.deepEqual(importScreenCsv(csv, options)[0].intervals.map(iv => iv.generation_kwh), [1, 2]);
  }
  assert.deepEqual(importScreenCsv(long('2', '4', 'timestamp,site,kw'), { intervalMinutes: 30 })[0].intervals.map(iv => iv.generation_kwh), [1, 2]);
});
test('wide kW with an option or column converts every site, including measured zero', () => {
  const csv = `timestamp,A,B\n${t0},2,0\n${t1},4,6`;
  const expected = [[1, 2], [0, 3]];
  assert.deepEqual(importScreenCsv(csv, { unit: 'kw', intervalMinutes: 30 }).map(s => s.intervals.map(iv => iv.generation_kwh)), expected);
  assert.deepEqual(importScreenCsv(csv.replace('timestamp,A,B', 'timestamp,A,B,interval_minutes').replace(',2,0', ',2,0,30').replace(',4,6', ',4,6,30'), { unit: 'kw' }).map(s => s.intervals.map(iv => iv.generation_kwh)), expected);
});
test('per-site metadata overrides shared context; timestamp offset is never invented', () => {
  const csv = `timestamp,site,kwh,lat,lon,capacity_kw,utc_offset_hours\n${t0},A,1,0,0,2,0\n${t1},A,2,0,0,2,0`;
  const site = importScreenCsv(csv, { defaults })[0];
  assert.equal(site.lat, 0); assert.equal(site.lon, 0); assert.equal(site.capacity_kw, 2); assert.equal(site.utc_offset_hours, 0);
  assert.equal(importScreenCsv(long())[0].lat, undefined);
});

// Every importer refusal carries a named physical row and column, not just a generic parse failure.
const errors = [
  ['non-text', null, {}, 1, 'CSV', /text/],
  ['empty', '', {}, 1, 'timestamp', /empty/],
  ['no data', 'timestamp,site,kwh', {}, 2, 'timestamp', /no readings/],
  ['missing timestamp', 'time,site,kwh\nx,A,1', {}, 1, 'timestamp', /missing/],
  ['empty header', 'timestamp,,kwh\nx,A,1', {}, 1, 2, /empty/],
  ['duplicate header', 'timestamp,A,a\nx,1,2', {}, 1, 'a', /duplicate/],
  ['time aliases conflict', 'timestamp,window_start,A\nx,x,1', {}, 1, 'window_start', /ambiguous/],
  ['site aliases conflict', 'timestamp,site,site_id,kwh\nx,A,A,1', {}, 1, 'site_id', /ambiguous/],
  ['energy aliases conflict', 'timestamp,site,kwh,kw\nx,A,1,1', {}, 1, 'kw', /ambiguous/],
  ['missing long value header', 'timestamp,site\nx,A', {}, 1, 'kwh', /need/],
  ['wide no sites', 'timestamp\nx', {}, 1, 'site', /site/],
  ['unknown long column', 'timestamp,site,kwh,capcity\nx,A,1,5', {}, 1, 'capcity', /unknown/],
  ['unknown unit', long(), { unit: 'watts' }, 1, 'unit', /kwh or kw/],
  ['contradicting unit', long(), { unit: 'kw', intervalMinutes: 30 }, 1, 'kwh', /contradicts/],
  ['kW missing interval', long('2', '4', 'timestamp,site,kw'), {}, 1, 'interval_minutes', /needs/],
  ['missing cell', `timestamp,site,kwh\n${t0},A`, {}, 2, 'kwh', /cells/],
  ['extra cell', `timestamp,site,kwh\n${t0},A,1,extra`, {}, 2, 'kwh', /cells/],
  ['unclosed quote', `timestamp,site,kwh\n${t0},"A,1`, {}, 2, 'site', /unclosed/],
  ['stray quote', `timestamp,site,kwh\n${t0},A"B,1`, {}, 2, 'site', /quote/],
  ['text after quote', `timestamp,site,kwh\n${t0},"A"oops,1`, {}, 2, 'site', /closing quote/],
  ['zone missing', long().replace(t0, '2026-06-01T00:00:00'), {}, 2, 'timestamp', /UTC offset/],
  ['bad calendar date', long().replace(t0, '2026-02-30T00:00:00Z'), {}, 2, 'timestamp', /valid timestamp/],
  ['site blank', long().replace(',A,', ',,'), {}, 2, 'site', /required/],
  ['energy blank', long(''), {}, 2, 'kwh', /required/],
  ['energy negative', long('-1'), {}, 2, 'kwh', /non-negative/],
  ['energy NaN', long('NaN'), {}, 2, 'kwh', /finite decimal/],
  ['energy infinite', long('1e400'), {}, 2, 'kwh', /finite decimal/],
  ['energy hexadecimal', long('0x10'), {}, 2, 'kwh', /decimal/],
  ['bad wide cell', `timestamp,A,B\n${t0},1,no\n${t1},1,2`, {}, 2, 'B', /decimal/],
  ['zero interval', long('1', '2', 'timestamp,site,kw'), { intervalMinutes: 0 }, 2, 'interval_minutes', /positive/],
  ['negative interval', long('1', '2', 'timestamp,site,kw'), { intervalMinutes: -30 }, 2, 'interval_minutes', /positive/],
  ['bad interval', long('1', '2', 'timestamp,site,kw'), { intervalMinutes: 'x' }, 2, 'interval_minutes', /decimal/],
  ['interval conflict', `timestamp,site,kw,interval_minutes\n${t0},A,1,30\n${t1},A,2,30`, { intervalMinutes: 60 }, 2, 'interval_minutes', /conflicts/],
  ['interval disagrees with spacing', long('1', '2', 'timestamp,site,kw'), { intervalMinutes: 60 }, 2, 'timestamp', /end does not match/],
  ['conversion overflow', long('1e308', '1', 'timestamp,site,kw'), { intervalMinutes: 60000 }, 2, 'kw', /not finite/],
  ['end overflow', long(), { intervalMinutes: 1e300 }, 2, 'interval_minutes', /out of range/],
  ['duplicate instant', long().replace(t1, '2026-06-01T10:00:00+10:00'), {}, 3, 'timestamp', /duplicate.*row 2/],
  ['short site', `timestamp,site,kwh\n${t0},A,1\n${t1},B,2`, {}, 2, 'timestamp', /two readings/],
  ['invalid spacing', long().replace(t1, '2026-06-01T00:07:00Z'), {}, 2, 'timestamp', /whole number per day/],
  ['bad latitude', long(), { defaults: { lat: 91 } }, 2, 'lat', /-90..90/],
  ['bad longitude', long(), { defaults: { lon: -181 } }, 2, 'lon', /-180..180/],
  ['bad capacity', long(), { defaults: { capacity_kw: 0 } }, 2, 'capacity_kw', /positive/],
  ['bad offset', long(), { defaults: { utc_offset_hours: 15 } }, 2, 'utc_offset_hours', /-14..14/],
  ['nonfinite context', long(), { defaults: { lat: 'Infinity' } }, 2, 'lat', /within/],
  ['conflicting context', `timestamp,site,kwh,lat\n${t0},A,1,0\n${t1},A,2,1`, {}, 3, 'lat', /conflicting/],
  ['physical row after blank', `timestamp,site,kwh\n\n${t0},A,no`, {}, 3, 'kwh', /decimal/],
];
for (const [name, csv, options, row, column, pattern] of errors) test(`named error: ${name}`, () => {
  assert.throws(() => importScreenCsv(csv, options), error => {
    assert(error instanceof CsvImportError); assert.equal(error.row, row); assert.equal(error.column, column);
    assert.match(error.message, pattern); assert.match(error.message, new RegExp(`row ${row}, column`)); return true;
  });
});

test('missing context holds the whole fleet without fabricated checks', () => {
  const report = screenCsv(long());
  assert.equal(report.results[0].status, 'HOLD');
  assert.match(report.results[0].reasons[0], /missing A: lat.*capacity_kw.*utc_offset_hours/);
  assert.deepEqual(report.results[0].checks, []);
  assert.equal(report.results[0].not_run.length, 8); // includes the added capacity bound
  const mixed = `timestamp,site,kwh,lat,lon,capacity_kw,utc_offset_hours\n${t0},A,1,0,0,5,0\n${t1},A,2,0,0,5,0\n${t0},B,1,,,5,0\n${t1},B,2,,,5,0`;
  const held = screenCsv(mixed);
  assert(held.results.every(r => r.status === 'HOLD' && r.checks.length === 0));
  assert.match(held.results[0].reasons[0], /B: lat.*B: lon/);
});
test('synthetic example uses unchanged engine and has exactly the two intended holds', () => {
  const csv = syntheticExample(), sites = importScreenCsv(csv);
  const report = screenCsv(csv);
  assert.deepEqual(report.results, screenFleet({ sites, thresholds: BENCHMARK_DEFAULT_THRESHOLDS }));
  assert.deepEqual(report.results.filter(r => r.status === 'HOLD').map(r => r.site_id), ['COPY-DAY', 'NIGHT-OUTPUT']);
  assert.deepEqual(report.results[0].checks.filter(c => c.status === 'HOLD').map(c => c.id), ['REPEATED_DAYS']);
  assert.deepEqual(report.results[1].checks.filter(c => c.status === 'HOLD').map(c => c.id), ['NIGHT_OUTPUT']);
});
test('checked-in file:// classic bundle matches maintained core, example and decisions', async () => {
  const bundle = await readFile(new URL('../demo/engine.js', import.meta.url), 'utf8');
  assert.equal(bundle, await demoBundle(), 'regenerate demo with node scripts/build-demo.mjs');
  assert.equal(await readFile(new URL('../demo/example.csv', import.meta.url), 'utf8'), syntheticExample());
  const context = vm.createContext({}); vm.runInContext(bundle, context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.PolicyLab.screenCsv(context.PolicyLab.example))), screenCsv(syntheticExample()));
  for (const fixture of reviewCases()) {
    const report = JSON.parse(JSON.stringify(context.PolicyLab.screenCsv(fixture.csv)));
    assert.deepEqual(report, screenCsv(fixture.csv), fixture.id);
    assert.equal(report.results.find(r => r.site_id === fixture.target).status, 'HOLD', fixture.id);
  }
  assert.throws(() => context.PolicyLab.importScreenCsv(long('no')), /row 2, column "kwh"/);
});
