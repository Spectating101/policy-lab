const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

let sources, compare, common;
test.before(async () => {
  sources = await import('../scripts/lib/renewables_spain_sources.mjs');
  compare = await import('../scripts/lib/renewables_europe_compare.mjs');
  common = await import('../scripts/lib/renewables_economics.mjs');
});
const fixtureOmieDay = (date) => {
  const [year, month, day] = date.split('-');
  return 'MARGINALPDBC;\r\n' +
    Array.from({ length: 24 }, (_, i) => [year, month, day, i + 1, 1000 + i, 10 + i, ''].join(';')).join('\r\n') + '\r\n*\r\n';
};
const quarterFixture = (startUtcMs, count, solar = 4) => ({
  schema_version: '2.0', endpoint: 'public_power', country: 'es',
  unit: 'MW', timezone: 'Europe/Madrid', interval_minutes: 15,
  license: 'CC BY 4.0, attribution: energy-charts.info',
  series: [{ id: 'solar', name: 'Solar' }],
  data: Array.from({ length: count }, (_, i) => ({
    timestamp: new Date(startUtcMs + i * 900_000).toISOString().replace('Z', '+00:00'),
    values: { solar },
  })),
});
const readInputs = async () => {
  const paths = [
    'docs/research/data/smard_de_2025_06_hourly.csv',
    'docs/research/data/smard_de_2025_06_manifest.json',
    'docs/research/data/omie_energycharts_es_2025_06_hourly.csv',
    'docs/research/data/omie_energycharts_es_2025_06_manifest.json',
  ];
  const [germanyCsv, germanyMeta, spainCsv, spainMeta] = await Promise.all(paths.map((x) => readFile(x, 'utf8')));
  return { germanyCsv, germanyManifest: JSON.parse(germanyMeta), spainCsv, spainManifest: JSON.parse(spainMeta) };
};

test('Spain daily OMIE period is 1-based and Spain is sixth field rather than Portugal fifth', () => {
  const data = sources.parseOmieDay(fixtureOmieDay('2025-06-01'), '2025-06-01');
  assert.equal(data.size, 24);
  assert.equal(data.get(1), 10);
  assert.equal(data.get(3), 12);
  assert.equal(data.get(24), 33);
});
test('OMIE input fails closed for malformed, duplicate, missing or out-of-scope period', () => {
  const valid = fixtureOmieDay('2025-06-01');
  assert.throws(() => sources.parseOmieDay(valid.replace('MARGINALPDBC;', 'MARGINALPDC;'), '2025-06-01'), /header/);
  assert.throws(() => sources.parseOmieDay(valid.replace('2025;06;01;1;', '2025;06;02;1;'), '2025-06-01'), /date/);
  assert.throws(() => sources.parseOmieDay(valid.replace('2025;06;01;2;', '2025;06;01;1;'), '2025-06-01'), /Duplicate/);
  assert.throws(() => sources.parseOmieDay(valid.split('\r\n').filter((line) => !line.includes(';24;')).join('\r\n'), '2025-06-01'), /Incomplete/);
  assert.throws(() => sources.parseOmieDay(valid.replace('2025;06;01;2;', '2025;06;01;25;'), '2025-06-01'), /24-hour/);
});
test('Europe/Madrid joins UTC June boundary hours correctly; no fixed UTC offset hardcoded', () => {
  assert.deepEqual(sources.madridPeriodKey(Date.parse('2025-06-01T00:00:00Z')), { date: '2025-06-01', period: 3 });
  assert.deepEqual(sources.madridPeriodKey(Date.parse('2025-06-30T22:00:00Z')), { date: '2025-07-01', period: 1 });
  assert.deepEqual(sources.madridPeriodKey(Date.parse('2025-01-01T00:00:00Z')), { date: '2025-01-01', period: 2 });
});
test('quarter-hour MW integrates to hourly MWh, with strict 4 readings each', () => {
  const start = Date.parse('2025-06-01T00:00:00Z');
  const solar = sources.hourlySpanishSolar(quarterFixture(start, 8, 4), start, start + 2 * sources.HOUR_MS);
  assert.equal(solar.get(start), 4);
  assert.equal(solar.get(start + sources.HOUR_MS), 4);
  assert.throws(() => sources.hourlySpanishSolar(quarterFixture(start, 7, 4), start, start + 2 * sources.HOUR_MS), /Missing/);
  const dup = quarterFixture(start, 8, 4);
  dup.data.push(dup.data[2]);
  assert.throws(() => sources.hourlySpanishSolar(dup, start, start + 2 * sources.HOUR_MS), /Duplicate/);
  const negative = quarterFixture(start, 4, 4);
  negative.data[0].values.solar = -1;
  assert.throws(() => sources.hourlySpanishSolar(negative, start, start + sources.HOUR_MS), /Negative/);
});
test('two-hour end-to-end UTC join selects Spanish column and 15-min solar', () => {
  const start = Date.parse('2025-06-01T00:00:00Z');
  const csv = sources.buildSpainHourlyCsv({
    omieDayFiles: { '2025-06-01': fixtureOmieDay('2025-06-01') },
    energyChartsData: quarterFixture(start, 8, 10),
    startUtcMs: start, endUtcMs: start + 2 * sources.HOUR_MS,
  });
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '2025-06-01T00:00:00.000Z,12,10');
  assert.equal(lines[2], '2025-06-01T01:00:00.000Z,13,10');
});
test('frozen Spain market snapshot reproduces 720 paired hours and pinned SHA-256', async () => {
  const args = await readInputs();
  assert.equal(common.sha256(args.spainCsv), 'b00f483ac23cf0dedab82836bd5c363ea8fc2a70816c054123908afc9bff0225');
  assert.equal(args.spainManifest.solar.license.includes('CC BY 4.0'), true);
  assert.equal(args.spainManifest.price.urls_and_raw_sha256.length, 31);
  assert.equal(args.spainManifest.solar.converted_unit, 'MWh per hourly interval');
  const result = compare.buildEuropeanComparison(args);
  assert.equal(result.synchronized_hours, 720);
  assert.equal(result.markets.ES.observed.negative_price_hours, 55);
  assert.equal(result.markets.ES.observed.average_day_ahead_eur_mwh, 72.80863889);
  assert.equal(result.markets.ES.observed.generation_weighted_solar_capture_eur_mwh, 37.76479547);
  assert.equal(result.synchronized_price_descriptives.both_negative_price_hours, 45);
  assert.equal(result.synchronized_price_descriptives.pearson_hourly_day_ahead_price, 0.68628943);
  assert.match(compare.renderEuropeanComparison(result), /cannot be read as a harmonized PV-specific performance contest/);
});
test('paired market comparison rejects modified values and mismatched time periods', async () => {
  const args = await readInputs();
  assert.throws(() => compare.buildEuropeanComparison({ ...args, spainCsv: args.spainCsv.replace(',35.01,', ',999,') }), /digest mismatch|digest/);
  assert.throws(() => compare.buildEuropeanComparison({ ...args, spainManifest: { ...args.spainManifest, csv_sha256: 'a' } }), /digest mismatch|digest/);
  const sameContent = args.spainCsv.replace('2025-06-01T00:00:00.000Z', '2025-06-01T01:00:00.000Z');
  assert.throws(() => compare.buildEuropeanComparison({
    ...args, spainCsv: sameContent, spainManifest: { ...args.spainManifest, csv_sha256: common.sha256(sameContent) },
  }), /duplicate|ordered|missing/);
});
test('comparison CLI rebuilds reproducible outputs without network', async () => {
  const out = await mkdtemp(join(tmpdir(), 'policy-lab-europe-e2-'));
  const result = spawnSync(process.execPath, ['scripts/renewables_europe_compare.mjs', '--out=' + out], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const saved = JSON.parse(await readFile(join(out, 'results.json'), 'utf8'));
  assert.equal(saved.synchronized_hours, 720);
  assert.equal(saved.markets.DE.observed.negative_price_hours, 141);
  assert.equal(saved.markets.ES.observed.negative_price_hours, 55);
});
