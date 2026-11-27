const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile, mkdtemp, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

let finance, econom;
test.before(async () => {
  finance = await import('../scripts/lib/renewables_project_finance.mjs');
  econom = await import('../scripts/lib/renewables_economics.mjs');
});
const annualInputs = async () => {
  const csv = await readFile('docs/research/data/smard_de_2025_hourly.csv', 'utf8');
  const manifest = JSON.parse(await readFile('docs/research/data/smard_de_2025_annual_manifest.json', 'utf8'));
  return { csv, manifest };
};
test('NPV cash-flow conventions and uniqueness-constrained IRR', () => {
  assert.ok(Math.abs(finance.npv(0.1, [-100, 110])) < 1e-10);
  assert.ok(Math.abs(finance.conventionalIrr([-100, 110]) - 0.1) < 1e-9);
  assert.ok(Math.abs(finance.conventionalIrr([-100, 60, 60]) - 0.1306623863) < 1e-8);
  assert.equal(finance.conventionalIrr([-100, 0, 0]), null);
  assert.equal(finance.conventionalIrr([-100, 240, -150]), null);
  assert.equal(finance.conventionalIrr([-100, -10, -20]), null);
});
test('finance schema forbids unmodeled assumptions, nonfinite costs and impossible debt', () => {
  assert.throws(() => finance.validateFinanceAssumptions({ undocumented_tax_rate: 0.25 }), /Unknown/);
  assert.throws(() => finance.validateFinanceAssumptions({ nominal_discount_rate: Infinity }), /Invalid/);
  assert.throws(() => finance.validateFinanceAssumptions({ battery_capex_eur_kwh: -1 }), /Invalid/);
  assert.throws(() => finance.validateFinanceAssumptions({ debt_share: 1 }), /Invalid/);
  assert.throws(() => finance.validateFinanceAssumptions({ charge_below_eur_mwh: 150 }), /inverted/);
  assert.throws(() => finance.validateFinanceAssumptions({ project_years: 2.5 }), /integer/);
  assert.throws(() => finance.validateFinanceAssumptions({ project_years: 10, debt_term_years: 12, debt_share: .5 }), /tenor/);
});
test('annual snapshot requires pinned SHA-256, calendar coverage and 8760 hours; refuses June annualization', async () => {
  const { csv, manifest } = await annualInputs();
  assert.equal(econom.sha256(csv), '0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6');
  assert.equal(manifest.quarterly_components.length, 4);
  assert.equal(manifest.row_count, 8760);
  assert.throws(() => finance.evaluateProjectFinance(csv, { ...manifest, csv_sha256: 'x' }), /matching hash/);
  assert.throws(() => finance.evaluateProjectFinance(csv, { ...manifest, row_count: 999 }), /row count/);
  assert.throws(() => finance.evaluateProjectFinance(csv, { ...manifest, year: 2024 }), /calendar year/);
  const june = await readFile('docs/research/data/smard_de_2025_06_hourly.csv', 'utf8');
  assert.throws(() => finance.evaluateProjectFinance(june, { ...manifest, csv_sha256: econom.sha256(june) }), /calendar year/);
});
test('default case replays full-year price/profile with declared costs and bounded interpretation', async () => {
  const result = finance.evaluateProjectFinance(...Object.values(await annualInputs()));
  assert.equal(result.year, 2025);
  assert.equal(result.observed_market.hours, 8760);
  assert.equal(result.solar.annual_cashflows.length, 25);
  assert.equal(result.solar_plus_storage.annual_cashflows.length, 25);
  assert.equal(result.solar.initial_capex_eur, 1050000);
  assert.equal(result.solar_plus_storage.initial_capex_eur, 2250000);
  assert.equal(result.solar.year_1_gross_revenue_eur, 69858.03432182);
  assert.equal(result.solar.unlevered_npv_eur, -562145.28349601);
  assert.equal(result.solar_plus_storage.unlevered_npv_eur, -2221973.47434411);
  assert.equal(result.incremental_storage_unlevered_npv_eur, -1659828.1908481);
  assert.equal(result.solar_plus_storage.annual_cashflows[11].battery_replacement_capex_eur, 780000);
  assert.equal(result.solar_plus_storage.annual_cashflows[12].battery_replacement_capex_eur, 0);
  assert.equal(result.solar_plus_storage.annual_cashflows[23].battery_replacement_capex_eur, 780000);
  assert.equal(result.evidence_classification.investment_readiness, 'RESEARCH_ONLY_NO_INVESTMENT_VERDICT');
  assert.ok(result.non_claims.some((s) => /no forecast/i.test(s)));
});
test('zero-storage case shares solar baseline and adding initial storage CAPEX is worse at zero revenues', async () => {
  const { csv, manifest } = await annualInputs();
  const result = finance.evaluateProjectFinance(csv, manifest, {
    storage_capacity_mwh: 0, storage_power_mw: 0,
  });
  assert.equal(result.solar_plus_storage.initial_capex_eur, result.solar.initial_capex_eur);
  assert.equal(result.solar_plus_storage.unlevered_npv_eur, result.solar.unlevered_npv_eur);
});
test('higher CAPEX without changed market prices reduces unlevered NPV mechanically', async () => {
  const { csv, manifest } = await annualInputs();
  const base = finance.evaluateProjectFinance(csv, manifest);
  const stressed = finance.evaluateProjectFinance(csv, manifest, { solar_capex_eur_kw: 1260, battery_capex_eur_kwh: 720 });
  assert.equal(stressed.solar.unlevered_npv_eur, base.solar.unlevered_npv_eur - 210000);
  assert.ok(stressed.solar_plus_storage.unlevered_npv_eur < base.solar_plus_storage.unlevered_npv_eur);
});
test('debt model separates interest and principal, leaves unlevered NPV unchanged and labels coverage proxy', async () => {
  const { csv, manifest } = await annualInputs();
  const unlevered = finance.evaluateProjectFinance(csv, manifest);
  const withDebt = finance.evaluateProjectFinance(csv, manifest, { debt_share: 0.6, debt_interest_rate: 0, debt_term_years: 12 });
  assert.equal(withDebt.solar.unlevered_npv_eur, unlevered.solar.unlevered_npv_eur);
  assert.equal(withDebt.solar.initial_debt_eur, 630000);
  assert.equal(withDebt.solar.initial_equity_eur, 420000);
  assert.equal(withDebt.solar.annual_cashflows[0].debt_interest_eur, 0);
  assert.equal(withDebt.solar.annual_cashflows[0].debt_service_eur, 52500);
  assert.equal(withDebt.solar.annual_cashflows[12].debt_service_eur, 0);
  assert.ok(Number.isFinite(withDebt.solar.minimum_debt_coverage_proxy));
  assert.ok(withDebt.non_claims.some((s) => /NOT lender-approved DSCR|debt-coverage proxy/i.test(s)));
});
test('CLI persists complete finance scenario, explicit cash flow and stress results', async () => {
  const out = await mkdtemp(join(tmpdir(), 'policy-lab-e3-'));
  const run = spawnSync(process.execPath, ['scripts/renewables_project_finance.mjs', '--out=' + out], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const json = JSON.parse(await readFile(join(out, 'finance_results.json'), 'utf8'));
  const report = await readFile(join(out, 'finance_report.md'), 'utf8');
  assert.equal(json.scenario.observed_market.hours, 8760);
  assert.equal(json.sensitivities.length, 4);
  assert.equal(json.sensitivities[0].solar_npv_eur, json.scenario.solar.unlevered_npv_eur);
  assert.ok(json.sensitivities[3].solar_storage_npv_eur < json.sensitivities[0].solar_storage_npv_eur);
  assert.match(report, /NOT lender-approved DSCR/);
  assert.match(report, /2025.*hourly price\/production pattern/);
  const overridesFile = join(out, 'overrides.json');
  await writeFile(overridesFile, JSON.stringify({ debt_share: .4, debt_interest_rate: .04 }));
  const withOverride = spawnSync(process.execPath, ['scripts/renewables_project_finance.mjs', '--out=' + join(out, 'debt'), '--assumptions=' + overridesFile], { encoding: 'utf8' });
  assert.equal(withOverride.status, 0, withOverride.stderr);
  const debtResult = JSON.parse(await readFile(join(out, 'debt', 'finance_results.json'), 'utf8'));
  assert.equal(debtResult.scenario.assumptions.debt_share, .4);
});
