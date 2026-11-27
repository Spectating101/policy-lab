const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile, writeFile, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
let flex, market;
test.before(async () => {
  flex = await import('../scripts/lib/renewables_demand_flexibility.mjs');
  market = await import('../scripts/lib/renewables_economics.mjs');
});
const day = (values = {}) => Array.from({ length: 24 }, (_, hour) => {
  const timestampMs = Date.UTC(2025, 0, 1, hour);
  return {
    timestampMs, timestamp_utc: new Date(timestampMs).toISOString(),
    price_eur_mwh: Object.hasOwn(values, hour) ? values[hour] : 100,
    solar_generation_mwh: 0,
  };
});
const snapshot = async () => ({
  csv: await readFile('docs/research/data/smard_de_2025_hourly.csv', 'utf8'),
  manifest: JSON.parse(await readFile('docs/research/data/smard_de_2025_annual_manifest.json', 'utf8')),
});
test('base and two alternatives deliver exact same service without surplus grid sales', () => {
  const r = flex.evaluateDayAheadFlex(day({ 8: 20, 18: 100 }));
  assert.equal(r.day_count, 1);
  assert.equal(r.served_energy_mwh, 1);
  assert.equal(r.baseline_fixed_hour_wholesale_cost_eur, 100);
  assert.equal(r.flexible_demand_wholesale_cost_eur, 20);
  assert.ok(Math.abs(r.battery_supplied_fixed_hour_wholesale_cost_eur - (20 / .88 + 5)) < 1e-7);
  assert.equal(r.battery_dispatch_days, 1);
  assert.equal(r.daily[0].battery_charge_hour_utc, 8);
  assert.equal(r.daily[0].flexible_hour_utc, 8);
  assert.equal(r.daily[0].battery_charge_input_mwh, 1.13636364);
});
test('battery may bypass and must never create a worse energy outcome before fixed OPEX', () => {
  const r = flex.evaluateDayAheadFlex(day());
  assert.equal(r.annual_battery_wholesale_savings_after_cycling_cost_eur, 0);
  assert.equal(r.annual_flexible_demand_wholesale_savings_eur, 0);
  assert.equal(r.battery_dispatch_days, 0);
  assert.equal(r.daily[0].battery_charge_hour_utc, null);
});
test('negative wholesale prices can make extra charging-loss consumption more attractive (not a retail claim)', () => {
  const r = flex.evaluateDayAheadFlex(day({ 8: -100, 18: 100 }));
  assert.equal(r.flexible_demand_wholesale_cost_eur, -100);
  assert.ok(r.battery_supplied_fixed_hour_wholesale_cost_eur < r.flexible_demand_wholesale_cost_eur);
  assert.equal(r.battery_dispatch_days, 1);
});
test('operating window cannot worsen the optimized direct consumption cost', () => {
  const rows = day({ 8: -40, 16: 20, 17: 70, 18: 100 });
  const narrow = flex.evaluateDayAheadFlex(rows, { flexibility_earliest_hour_utc: 16, battery_charge_earliest_hour_utc: 16 });
  const broad = flex.evaluateDayAheadFlex(rows, { flexibility_earliest_hour_utc: 8, battery_charge_earliest_hour_utc: 8 });
  assert.ok(broad.flexible_demand_wholesale_cost_eur < narrow.flexible_demand_wholesale_cost_eur);
  assert.ok(broad.battery_supplied_fixed_hour_wholesale_cost_eur <= narrow.battery_supplied_fixed_hour_wholesale_cost_eur);
  assert.equal(narrow.flexible_demand_wholesale_cost_eur, 20);
});
test('strict inputs reject unmodeled costs, invalid dates, physically impossible battery sizing', () => {
  assert.throws(() => flex.validateFlexAssumptions({ secret_subsidy: 5000 }), /Unknown/);
  assert.throws(() => flex.validateFlexAssumptions({ nominal_discount_rate: NaN }), /Invalid/);
  assert.throws(() => flex.validateFlexAssumptions({ fixed_delivery_hour_utc: 24 }), /Invalid/);
  assert.throws(() => flex.validateFlexAssumptions({ flexibility_earliest_hour_utc: 19 }), /deadline/);
  assert.throws(() => flex.validateFlexAssumptions({ battery_charge_earliest_hour_utc: 18 }), /Charge/);
  assert.throws(() => flex.validateFlexAssumptions({ battery_capacity_mwh: 1 }), /capacity/);
  assert.throws(() => flex.validateFlexAssumptions({ battery_charge_power_mw: 1 }), /capacity/);
  assert.throws(() => flex.validateFlexAssumptions({ battery_discharge_power_mw: 0.5 }), /capacity/);
  assert.throws(() => flex.evaluateDayAheadFlex(day().slice(1)), /complete UTC days/);
  assert.throws(() => flex.evaluateDayAheadFlex(day().map((r, i) => i === 8 ? { ...r, timestampMs: r.timestampMs + 3_600_000 } : r)), /consecutive UTC days/);
});
test('discounted supportable upfront cost is NPV of annual energy savings net operating costs', () => {
  const rows = day({ 8: 20, 18: 100 });
  const r = flex.evaluateDayAheadFlex(rows, { evaluation_years: 1, nominal_discount_rate: 0, flexible_load_fixed_opex_eur_year: 10, flexible_load_capex_eur: 3, battery_capex_eur_kwh: 0, battery_fixed_opex_eur_kwh_year: 0 });
  assert.equal(r.flexible_max_supportable_upfront_spend_eur, 70);
  assert.equal(r.flexible_npv_at_declared_cost_eur, 67);
  assert.equal(r.nominal_pv_factor, 1);
  assert.ok(r.battery_max_supportable_upfront_spend_eur > 0);
  assert.equal(r.battery_npv_at_declared_cost_eur, r.battery_max_supportable_upfront_spend_eur);
});
test('full-year checksum and contiguous UTC coverage are required; no June times-twelve', async () => {
  const { csv, manifest } = await snapshot();
  assert.equal(manifest.csv_sha256, market.sha256(csv));
  assert.equal(flex.evaluateAnnualFlexCsv(csv, manifest).day_count, 365);
  assert.throws(() => flex.evaluateAnnualFlexCsv(csv, { ...manifest, csv_sha256: 'not genuine' }), /SHA-256/);
  assert.throws(() => flex.evaluateAnnualFlexCsv(csv, { ...manifest, row_count: 123 }), /calendar year/);
  const june = await readFile('docs/research/data/smard_de_2025_06_hourly.csv', 'utf8');
  assert.throws(() => flex.evaluateAnnualFlexCsv(june, { ...manifest, csv_sha256: market.sha256(june) }), /calendar year/);
});
test('pinned broad window 2025 result and monthly conservation', async () => {
  const { csv, manifest } = await snapshot();
  const r = flex.evaluateAnnualFlexCsv(csv, manifest);
  assert.equal(r.source_sha256, '0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6');
  assert.equal(r.day_count, 365);
  assert.equal(r.served_energy_mwh, 365);
  assert.equal(r.baseline_fixed_hour_wholesale_cost_eur, 50124.48);
  assert.equal(r.annual_flexible_demand_wholesale_savings_eur, 34366.72);
  assert.equal(r.annual_battery_wholesale_savings_after_cycling_cost_eur, 30941.99727273);
  assert.equal(r.battery_dispatch_days, 323);
  assert.ok(r.observed_negative_price_hours > 0);
  assert.ok(r.battery_charging_negative_price_days > 0);
  assert.ok(r.flexible_negative_price_days > r.baseline_negative_price_days);
  assert.equal(r.battery_nominal_initial_capex_eur, 720000);
  assert.equal(r.monthly.reduce((a, m) => a + m.days, 0), 365);
  assert.ok(Math.abs(r.monthly.reduce((a, m) => a + m.flexible_saving_eur, 0) - r.annual_flexible_demand_wholesale_savings_eur) < .0001);
  assert.ok(r.non_claims.some((x) => /wholesale prices cannot substitute/i.test(x)));
});
test('runner writes four cases and a useful report, supports declared scenario overrides', async () => {
  const out = await mkdtemp(join(tmpdir(), 'policylab-flex-'));
  const run = spawnSync(process.execPath, ['scripts/renewables_demand_flexibility.mjs', '--out=' + out], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(await readFile(join(out, 'flexibility_results.json'), 'utf8'));
  const report = await readFile(join(out, 'flexibility_report.md'), 'utf8');
  assert.equal(result.cases.length, 4);
  assert.equal(result.cases[0].result.day_count, 365);
  assert.equal(result.cases[2].result.assumptions.flexibility_earliest_hour_utc, 8);
  assert.ok(result.cases[3].result.battery_supplied_fixed_hour_wholesale_cost_eur < result.cases[2].result.battery_supplied_fixed_hour_wholesale_cost_eur);
  assert.match(report, /NOT observed bill saving/);
  assert.match(report, /wholesale-cost counterfactual/);
  const config = join(out, 'custom.json');
  await writeFile(config, JSON.stringify({ flexible_load_fixed_opex_eur_year: 1000 }));
  const runCustom = spawnSync(process.execPath, ['scripts/renewables_demand_flexibility.mjs', '--out=' + join(out, 'custom'), '--assumptions=' + config], { encoding: 'utf8' });
  assert.equal(runCustom.status, 0, runCustom.stderr);
  const custom = JSON.parse(await readFile(join(out, 'custom', 'flexibility_results.json'), 'utf8'));
  assert.ok(custom.cases[2].result.flexible_max_supportable_upfront_spend_eur < result.cases[2].result.flexible_max_supportable_upfront_spend_eur);
});
