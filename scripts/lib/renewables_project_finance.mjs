import { analyzeObservedMarket, parseHourlyMarketCsv, round, sha256, simulateBatteryScenario } from './renewables_economics.mjs';

const upper = (name, value, min, max) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error('Invalid ' + name + '; expected finite number in [' + min + ', ' + max + ']');
  }
  return value;
};
export const FINANCE_ASSUMPTIONS = Object.freeze({
  project_years: 25,
  solar_nameplate_mw: 1,
  storage_capacity_mwh: 2,
  storage_power_mw: 1,
  grid_export_limit_mw: 2,
  charge_below_eur_mwh: 35,
  discharge_above_eur_mwh: 95,
  curtail_below_eur_mwh: 0,
  round_trip_efficiency: 0.88,
  variable_cycling_cost_eur_mwh: 5,
  solar_capex_eur_kw: 1050,
  battery_capex_eur_kwh: 600,
  solar_fixed_opex_eur_kw_year: 18,
  battery_fixed_opex_eur_kwh_year: 12,
  solar_degradation_rate: 0.005,
  battery_degradation_rate: 0.025,
  battery_replacement_interval_years: 12,
  battery_replacement_cost_fraction: 0.65,
  merchant_price_multiplier: 1,
  price_escalation_rate: 0,
  opex_escalation_rate: 0.02,
  nominal_discount_rate: 0.08,
  debt_share: 0,
  debt_interest_rate: 0.06,
  debt_term_years: 12,
});
export function validateFinanceAssumptions(input = {}) {
  const keys = Object.keys(FINANCE_ASSUMPTIONS);
  const unknown = Object.keys(input).filter((key) => !keys.includes(key));
  if (unknown.length) throw new Error('Unknown finance assumptions: ' + unknown.join(', '));
  const a = { ...FINANCE_ASSUMPTIONS, ...input };
  const ranges = {
    project_years: [1, 40],
    solar_nameplate_mw: [0.001, 1e6],
    storage_capacity_mwh: [0, 1e6],
    storage_power_mw: [0, 1e6],
    grid_export_limit_mw: [0, 1e6],
    charge_below_eur_mwh: [-2000, 10000],
    discharge_above_eur_mwh: [-2000, 10000],
    curtail_below_eur_mwh: [-2000, 10000],
    round_trip_efficiency: [0.001, 1],
    variable_cycling_cost_eur_mwh: [0, 2000],
    solar_capex_eur_kw: [0, 50000],
    battery_capex_eur_kwh: [0, 50000],
    solar_fixed_opex_eur_kw_year: [0, 2000],
    battery_fixed_opex_eur_kwh_year: [0, 2000],
    solar_degradation_rate: [0, 0.15],
    battery_degradation_rate: [0, 0.25],
    battery_replacement_interval_years: [1, 40],
    battery_replacement_cost_fraction: [0, 2],
    merchant_price_multiplier: [0, 5],
    price_escalation_rate: [-0.5, 0.5],
    opex_escalation_rate: [-0.5, 0.5],
    nominal_discount_rate: [0, 0.5],
    debt_share: [0, 0.95],
    debt_interest_rate: [0, 0.5],
    debt_term_years: [1, 40],
  };
  for (const [key, [low, high]] of Object.entries(ranges)) upper(key, a[key], low, high);
  for (const name of ['project_years', 'debt_term_years', 'battery_replacement_interval_years']) {
    if (!Number.isInteger(a[name])) throw new Error(name + ' must be an integer');
  }
  if (a.debt_term_years > a.project_years) throw new Error('Debt tenor cannot exceed project years');
  if (!(a.charge_below_eur_mwh < a.discharge_above_eur_mwh)) throw new Error('Battery dispatch thresholds inverted');
  return a;
}

export function npv(rate, cashFlows) {
  upper('NPV discount', rate, 0, 0.5);
  return cashFlows.reduce((acc, cf, t) => acc + cf / (1 + rate) ** t, 0);
}

/** No asserted IRR if no unique conventional cash-flow sign transition. */
export function conventionalIrr(cashFlows) {
  if (!Array.isArray(cashFlows) || cashFlows.some((x) => !Number.isFinite(x))) throw new Error('Invalid IRR inputs');
  const signs = cashFlows.map((x) => Math.sign(x)).filter(Boolean);
  if (signs.length < 2 || signs.reduce((n, s, i) => n + Number(i > 0 && s !== signs[i - 1]), 0) !== 1) return null;
  let low = -0.999, high = 100;
  const netPresentValue = (rate) => cashFlows.reduce((acc, value, t) => acc + value / (1 + rate) ** t, 0);
  let lhs = netPresentValue(low), rhs = netPresentValue(high);
  if (!Number.isFinite(lhs) || !Number.isFinite(rhs) || lhs * rhs >= 0) return null;
  for (let i = 0; i < 120; i++) {
    const mid = (low + high) / 2, val = netPresentValue(mid);
    if ((val > 0) === (lhs > 0)) { low = mid; lhs = val; } else { high = mid; rhs = val; }
  }
  return (low + high) / 2;
}

function annualDebt(capex, a) {
  const initial = capex * a.debt_share, horizon = Math.min(a.debt_term_years, a.project_years);
  if (initial === 0) return { initial: 0, principal_by_year: [], debt_service_by_year: [], interest_by_year: [] };
  const r = a.debt_interest_rate;
  const constantPayment = r === 0 ? initial / horizon : initial * r / (1 - (1 + r) ** (-horizon));
  let remaining = initial;
  const principal_by_year = [], debt_service_by_year = [], interest_by_year = [];
  for (let year = 1; year <= a.project_years; year++) {
    const interest = year <= horizon ? remaining * r : 0;
    const service = year <= horizon ? (year === horizon ? remaining + interest : constantPayment) : 0;
    const principal = service - interest;
    remaining = Math.max(0, remaining - principal);
    principal_by_year.push(principal);
    interest_by_year.push(interest);
    debt_service_by_year.push(service);
  }
  return { initial, principal_by_year, debt_service_by_year, interest_by_year };
}

function simulateAnnual(rows, a, year, isHybrid) {
  const elapsed = year - 1;
  const yearsSinceReplacement = elapsed % a.battery_replacement_interval_years;
  const annualPriceScale = a.merchant_price_multiplier * (1 + a.price_escalation_rate) ** elapsed;
  const solarScale = (1 - a.solar_degradation_rate) ** elapsed;
  const inputRows = rows.map((row) => ({ ...row, price_eur_mwh: row.price_eur_mwh * annualPriceScale }));
  const simulation = simulateBatteryScenario(inputRows, {
    solar_nameplate_mw: a.solar_nameplate_mw * solarScale,
    storage_capacity_mwh: isHybrid ? a.storage_capacity_mwh * (1 - a.battery_degradation_rate) ** yearsSinceReplacement : 0,
    storage_power_mw: isHybrid ? a.storage_power_mw : 0,
    grid_export_limit_mw: a.grid_export_limit_mw,
    round_trip_efficiency: a.round_trip_efficiency,
    charge_below_eur_mwh: a.charge_below_eur_mwh,
    discharge_above_eur_mwh: a.discharge_above_eur_mwh,
    curtail_below_eur_mwh: a.curtail_below_eur_mwh,
    discharge_variable_cost_eur_mwh: a.variable_cycling_cost_eur_mwh,
  });
  // Existing simulator preserves separate PV baseline; no site metering is introduced here.
  return {
    gross_revenue_eur: isHybrid ? simulation.hybrid_gross_revenue_eur : simulation.baseline_revenue_eur,
    exported_mwh: isHybrid ? simulation.hybrid_export_mwh : simulation.baseline_solar_energy_mwh - simulation.baseline_curtailed_mwh,
    variable_cost_eur: isHybrid ? simulation.modeled_variable_cycling_cost_eur : 0,
    battery_discharge_mwh: isHybrid ? simulation.storage_discharge_output_mwh : 0,
  };
}
export function modelProject(rows, raw = {}, isHybrid = false) {
  const a = validateFinanceAssumptions(raw);
  const capexSolar = a.solar_nameplate_mw * 1000 * a.solar_capex_eur_kw;
  const capexBattery = isHybrid ? a.storage_capacity_mwh * 1000 * a.battery_capex_eur_kwh : 0;
  const capex = capexSolar + capexBattery;
  const debt = annualDebt(capex, a);
  const annual = [];
  const cashFlows = [-capex], equityFlows = [-capex + debt.initial];
  let unleveredCumulative = -capex, simplePayback = null, minDebtCoverage = null, upliftDenominator = 0;
  for (let year = 1; year <= a.project_years; year++) {
    const shape = simulateAnnual(rows, a, year, isHybrid);
    const escalation = (1 + a.opex_escalation_rate) ** (year - 1);
    const opex = (a.solar_nameplate_mw * 1000 * a.solar_fixed_opex_eur_kw_year +
       (isHybrid ? a.storage_capacity_mwh * 1000 * a.battery_fixed_opex_eur_kwh_year : 0)) * escalation;
    const replacement = isHybrid && year < a.project_years && year % a.battery_replacement_interval_years === 0
      ? capexBattery * a.battery_replacement_cost_fraction : 0;
    const operatingMargin = shape.gross_revenue_eur - shape.variable_cost_eur - opex;
    const pretaxFreeCash = operatingMargin - replacement;
    const service = debt.debt_service_by_year[year - 1] || 0;
    const coverage = service > 0 ? pretaxFreeCash / service : null;
    if (coverage !== null) minDebtCoverage = minDebtCoverage === null ? coverage : Math.min(minDebtCoverage, coverage);
    cashFlows.push(pretaxFreeCash);
    equityFlows.push(pretaxFreeCash - service);
    upliftDenominator += shape.exported_mwh / (1 + a.nominal_discount_rate) ** year;
    unleveredCumulative += pretaxFreeCash;
    if (simplePayback === null && unleveredCumulative >= 0) simplePayback = year;
    annual.push({
      year,
      gross_market_revenue_eur: round(shape.gross_revenue_eur),
      exported_mwh: round(shape.exported_mwh),
      battery_discharge_mwh: round(shape.battery_discharge_mwh),
      variable_cost_eur: round(shape.variable_cost_eur),
      fixed_opex_eur: round(opex),
      battery_replacement_capex_eur: round(replacement),
      pretax_operating_margin_eur: round(operatingMargin),
      pretax_unlevered_cashflow_eur: round(pretaxFreeCash),
      debt_interest_eur: round(debt.interest_by_year[year - 1] || 0),
      debt_service_eur: round(service),
      debt_coverage_proxy: coverage === null ? null : round(coverage),
    });
  }
  const projectNpv = npv(a.nominal_discount_rate, cashFlows);
  const projectIrr = conventionalIrr(cashFlows);
  return {
    technology_case: isHybrid ? 'solar_plus_solar_charged_storage' : 'solar_only',
    initial_capex_eur: round(capex),
    initial_debt_eur: round(debt.initial),
    initial_equity_eur: round(capex - debt.initial),
    unlevered_npv_eur: round(projectNpv),
    unlevered_irr: projectIrr === null ? null : round(projectIrr),
    pretax_equity_irr: debt.initial > 0 ? (conventionalIrr(equityFlows) === null ? null : round(conventionalIrr(equityFlows))) : null,
    simple_payback_year: simplePayback,
    minimum_debt_coverage_proxy: minDebtCoverage === null ? null : round(minDebtCoverage),
    required_non_dispatch_export_uplift_eur_mwh_for_npv_zero: upliftDenominator <= 0 ? null : round(Math.max(0, -projectNpv / upliftDenominator)),
    year_1_gross_revenue_eur: annual[0].gross_market_revenue_eur,
    year_1_unlevered_cashflow_eur: annual[0].pretax_unlevered_cashflow_eur,
    annual_cashflows: annual,
    unsupported: ['taxes and tax shields', 'working capital', 'decommissioning and salvage', 'PPA and CfD settlement', 'time-varying future wholesale prices and dispatch strategy', 'site-specific generation and curtailment', 'grid and development costs unless deliberately embedded in CAPEX assumption', 'debt covenant and reserve mechanics'],
  };
}
export function evaluateProjectFinance(csv, manifest, raw = {}) {
  if (!manifest || manifest.schema !== 'policylab.smard_annual_snapshot.v0.1' || manifest.csv_sha256 !== sha256(csv)) {
    throw new Error('A pinned full-calendar-year SMARD snapshot with matching hash is required; a single month cannot be annualized');
  }
  const rows = parseHourlyMarketCsv(csv);
  const year = manifest.year;
  const expectedHours = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3_600_000;
  if (!Number.isInteger(year) || year < 2015 || rows.length !== expectedHours ||
      rows[0].timestamp_utc !== new Date(Date.UTC(year, 0, 1)).toISOString() ||
      rows.at(-1).timestamp_utc !== new Date(Date.UTC(year + 1, 0, 1) - 3_600_000).toISOString()) {
    throw new Error('Input must cover exactly one full UTC calendar year without gaps, overlaps or missing hours');
  }
  if (manifest.row_count !== rows.length) throw new Error('Annual snapshot row count mismatch');
  const a = validateFinanceAssumptions(raw);
  const solar = modelProject(rows, a, false), hybrid = modelProject(rows, a, true);
  return {
    schema: 'policylab.renewables_project_finance_scenario.v0.1',
    evidence_classification: {
      market_price_and_system_generation: 'OBSERVED_PUBLIC_HISTORICAL_AGGREGATE',
      project_generation: 'MODELED_SYSTEM_MAX_NORMALIZED_SHAPE_NOT_A_SITE',
      future_price_and_weather: 'REPEATED_SINGLE_HISTORICAL_YEAR_COUNTERFACTUAL',
      costs_and_debt_terms: 'ANALYST_DECLARED_ILLUSTRATIVE_NOT_QUOTED_COSTS',
      investment_readiness: 'RESEARCH_ONLY_NO_INVESTMENT_VERDICT',
    },
    year,
    observed_market: analyzeObservedMarket(rows),
    source_sha256: sha256(csv),
    assumptions: a,
    solar,
    solar_plus_storage: hybrid,
    incremental_storage_unlevered_npv_eur: round(hybrid.unlevered_npv_eur - solar.unlevered_npv_eur),
    break_even_caution: 'Uplift adds €/MWh only to fixed modeled exported volumes, without redispatch or changing merchant price bands',
    non_claims: [
      'No empirical project value, PPA financing case, or bankability finding',
      'Do not interpret debt-coverage proxy as bank-grade DSCR',
      'Historic system profile normalized by annual maximum is not a measured 1 MW solar asset',
      'No forecast: same weather shape and 2025 price pattern are replayed across future years',
      'No R4 monetary claim validation or assurance promotion',
    ],
  };
}
