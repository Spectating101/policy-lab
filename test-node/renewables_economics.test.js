const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
let parseHourlyMarketCsv, analyzeObservedMarket, simulateBatteryScenario, evaluateEconomics, sha256;
test.before(async () => {
  ({ parseHourlyMarketCsv, analyzeObservedMarket, simulateBatteryScenario,
     evaluateEconomics, sha256 } = await import('../scripts/lib/renewables_economics.mjs'));
});

const csv = (rows) => 'timestamp_utc,day_ahead_eur_mwh,solar_generation_mwh\n' + rows.map(([hour, price, pv]) => `2025-06-01T${String(hour).padStart(2, '0')}:00:00.000Z,${price},${pv}`).join('\n') + '\n';
const sample = csv([[0, -10, 0], [1, 20, 10], [2, 120, 10], [3, 40, 0]]);

test('observed market: time-weighted versus solar-weighted prices are separate', () => {
  const result = analyzeObservedMarket(parseHourlyMarketCsv(sample));
  assert.equal(result.hours, 4);
  assert.equal(result.average_day_ahead_eur_mwh, 42.5);
  assert.equal(result.generation_weighted_solar_capture_eur_mwh, 70);
  assert.equal(result.solar_capture_to_average_ratio, 1.64705882);
  assert.equal(result.negative_price_hour_share, 0.25);
  assert.equal(result.solar_generation_total_mwh, 20);
});

test('battery stores solar at low price and discharges at high price with no grid charging', () => {
  const result = simulateBatteryScenario(parseHourlyMarketCsv(sample), {
    storage_capacity_mwh: 1, storage_power_mw: 1, round_trip_efficiency: 1,
    charge_below_eur_mwh: 20, discharge_above_eur_mwh: 100,
  });
  assert.equal(result.baseline_revenue_eur, 140);
  assert.equal(result.hybrid_gross_revenue_eur, 240);
  assert.equal(result.gross_revenue_difference_eur, 100);
  assert.equal(result.storage_charge_input_mwh, 1);
  assert.equal(result.storage_discharge_output_mwh, 1);
  assert.equal(result.storage_terminal_soc_mwh, 0);
});

test('curtail negative-price solar without imposing uneconomic mandatory export', () => {
  const data = csv([[0, -10, 10], [1, 120, 0]]);
  const result = simulateBatteryScenario(parseHourlyMarketCsv(data), {
    storage_capacity_mwh: 1, storage_power_mw: 1, round_trip_efficiency: 1,
  });
  assert.equal(result.baseline_revenue_eur, 0);
  assert.equal(result.baseline_curtailed_mwh, 1);
  assert.equal(result.hybrid_gross_revenue_eur, 120);
  assert.equal(result.storage_charge_input_mwh, 1);
  assert.equal(result.storage_discharge_output_mwh, 1);
});

test('zero-capacity storage exactly reproduces no-storage revenue', () => {
  const result = simulateBatteryScenario(parseHourlyMarketCsv(sample), { storage_capacity_mwh: 0 });
  assert.equal(result.hybrid_gross_revenue_eur, result.baseline_revenue_eur);
  assert.equal(result.storage_terminal_soc_mwh, 0);
});

test('battery round-trip losses and variable costs are accounted separately', () => {
  const result = simulateBatteryScenario(parseHourlyMarketCsv(sample), {
    storage_capacity_mwh: 1, storage_power_mw: 1,
    round_trip_efficiency: 0.64,
    charge_below_eur_mwh: 20, discharge_above_eur_mwh: 100,
    discharge_variable_cost_eur_mwh: 10,
  });
  assert.equal(result.storage_charge_input_mwh, 1);
  assert.equal(result.storage_discharge_output_mwh, 0.64);
  assert.equal(result.modeled_variable_cycling_cost_eur, 6.4);
  assert.equal(result.hybrid_gross_revenue_eur, 196.8);
  assert.equal(result.incremental_window_margin_before_fixed_costs_eur, 50.4);
});

test('input parser rejects gaps, overlaps, malformed UTC times, nonfinite and negative PV', () => {
  assert.throws(() => parseHourlyMarketCsv(csv([[0, 1, 1], [2, 2, 2]])), /missing/);
  assert.throws(() => parseHourlyMarketCsv(csv([[0, 1, 1], [0, 2, 2]])), /duplicate/);
  assert.throws(() => parseHourlyMarketCsv(csv([[0, 1, -1]])), /solar generation/);
  assert.throws(() => parseHourlyMarketCsv(csv([[0, 'NaN', 1]])), /price/);
  assert.throws(() => parseHourlyMarketCsv('time,price,pv\n2025-06-01,5,1\n'), /header/);
  assert.throws(() => parseHourlyMarketCsv('timestamp_utc,day_ahead_eur_mwh,solar_generation_mwh\n2025-06-01T24:00:00.000Z,1,1\n'), /timestamp/);
});

test('scenario validation rejects impossible efficiency, threshold and costs', () => {
  const data = parseHourlyMarketCsv(sample);
  assert.throws(() => simulateBatteryScenario(data, { round_trip_efficiency: 1.1 }), /efficiency/);
  assert.throws(() => simulateBatteryScenario(data, { charge_below_eur_mwh: 150 }), /threshold/);
  assert.throws(() => simulateBatteryScenario(data, { discharge_variable_cost_eur_mwh: -1 }), /cost/);
});

test('joint grid-export headroom limits battery discharge and blocks double export', () => {
  const data = parseHourlyMarketCsv(sample);
  const result = simulateBatteryScenario(data, {
    storage_capacity_mwh: 1, storage_power_mw: 1, grid_export_limit_mw: 1,
    round_trip_efficiency: 1, charge_below_eur_mwh: 20, discharge_above_eur_mwh: 100,
  });
  assert.equal(result.baseline_revenue_eur, 140);
  assert.equal(result.storage_discharge_output_mwh, 0);
  assert.equal(result.storage_terminal_soc_mwh, 1);
  assert.equal(result.discharge_export_constrained_hours, 1);
  assert.equal(result.hybrid_gross_revenue_eur, 120);
});

test('frozen SMARD research snapshot remains bitwise-identical and reproducible', async () => {
  const dataset = await readFile('docs/research/data/smard_de_2025_06_hourly.csv', 'utf8');
  const manifest = JSON.parse(await readFile('docs/research/data/smard_de_2025_06_manifest.json', 'utf8'));
  const result = evaluateEconomics(dataset, {}, manifest);
  assert.equal(result.source_sha256, 'ae6e2e2a6d5d2c6083eea0624f59facd93708eeb422f739ade6548a7ccc6b96b');
  assert.equal(result.market.hours, 720);
  assert.equal(result.market.negative_price_hours, 141);
  assert.equal(result.market.generation_weighted_solar_capture_eur_mwh, 20.06969366);
  assert.equal(result.modeled_scenario.incremental_window_margin_before_fixed_costs_eur, 5738.17482741);
});

test('manifest digest mismatch fails; missing manifest remains unverified data', () => {
  const metadata = { schema: 'policylab.smard_snapshot.v0.1', csv_sha256: sha256(sample), sources: {} };
  assert.equal(evaluateEconomics(sample, {}, metadata).classification.market_inputs, 'PUBLISHED_SMARD_SNAPSHOT_WITH_MATCHING_LOCAL_MANIFEST');
  assert.equal(evaluateEconomics(sample).classification.market_inputs, 'UNVERIFIED_SUPPLIED_SERIES');
  assert.throws(() => evaluateEconomics(sample, {}, { ...metadata, csv_sha256: 'deadbeef' }), /mismatch/);
  assert.equal(JSON.stringify(evaluateEconomics(sample)), JSON.stringify(evaluateEconomics(sample)));
});

test('CLI writes reproducible local report with no dependency on network', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'policylab-eu-test-'));
  const input = join(dir, 'input.csv'), output = join(dir, 'output');
  await writeFile(input, sample);
  const proc = spawnSync(process.execPath, ['scripts/renewables_economics.mjs', `--csv=${input}`, `--out=${output}`, '--round-trip-efficiency=1', '--battery-mwh=1', '--charge-below=20', '--discharge-above=100'], { encoding: 'utf8' });
  assert.equal(proc.status, 0, proc.stderr);
  const result = JSON.parse(await readFile(join(output, 'results.json'), 'utf8'));
  const report = await readFile(join(output, 'report.md'), 'utf8');
  assert.equal(result.modeled_scenario.gross_revenue_difference_eur, 100);
  assert.match(report, /No investment verdict/);
  assert.match(report, /unverified|system-level|artificial plant profile/i);
});
