import { parseHourlyMarketCsv, round, sha256 } from './renewables_economics.mjs';

const range = (v, name, min, max) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error('Invalid ' + name); return v; };
const integer = (v, name, min, max) => { range(v, name, min, max); if (!Number.isInteger(v)) throw new Error(name + ' must be an integer'); };
const pvFactor = (years, rate) => rate === 0 ? years : (1 - (1 + rate) ** -years) / rate;
export const DEFAULT_FLEX = Object.freeze({
  daily_service_mwh: 1, fixed_delivery_hour_utc: 18,
  flexibility_earliest_hour_utc: 8, battery_charge_earliest_hour_utc: 8,
  battery_round_trip_efficiency: 0.88,
  battery_capacity_mwh: 1.2, battery_charge_power_mw: 1.5, battery_discharge_power_mw: 1,
  battery_variable_cost_eur_mwh: 5,
  battery_capex_eur_kwh: 600, battery_fixed_opex_eur_kwh_year: 12,
  flexible_load_capex_eur: 0, flexible_load_fixed_opex_eur_year: 0,
  evaluation_years: 10, nominal_discount_rate: 0.08,
});
export function validateFlexAssumptions(custom = {}) {
  const bad = Object.keys(custom).filter((key) => !Object.hasOwn(DEFAULT_FLEX, key));
  if (bad.length) throw new Error('Unknown inputs: ' + bad.join(', '));
  const a = { ...DEFAULT_FLEX, ...custom };
  range(a.daily_service_mwh, 'daily_service_mwh', 0.000001, 10000);
  for (const k of ['fixed_delivery_hour_utc','flexibility_earliest_hour_utc','battery_charge_earliest_hour_utc'])
    integer(a[k], k, 0, 23);
  if (a.fixed_delivery_hour_utc === 0 || a.flexibility_earliest_hour_utc > a.fixed_delivery_hour_utc) throw new Error('Flexible workload deadline/window invalid');
  if (a.battery_charge_earliest_hour_utc >= a.fixed_delivery_hour_utc) throw new Error('Charge must occur before delivery');
  range(a.battery_round_trip_efficiency, 'battery_round_trip_efficiency', 0.01, 1);
  for (const k of ['battery_capacity_mwh','battery_charge_power_mw','battery_discharge_power_mw','battery_variable_cost_eur_mwh','battery_capex_eur_kwh','battery_fixed_opex_eur_kwh_year','flexible_load_capex_eur','flexible_load_fixed_opex_eur_year']) range(a[k], k, 0, 1e10);
  integer(a.evaluation_years, 'evaluation_years', 1, 40);
  range(a.nominal_discount_rate, 'nominal_discount_rate', 0, 0.5);
  const etaCharge = Math.sqrt(a.battery_round_trip_efficiency);
  if (a.battery_capacity_mwh + 1e-12 < a.daily_service_mwh / etaCharge ||
      a.battery_charge_power_mw + 1e-12 < a.daily_service_mwh / a.battery_round_trip_efficiency ||
      a.battery_discharge_power_mw + 1e-12 < a.daily_service_mwh) throw new Error('Battery capacity/power cannot provide the required hourly service');
  return a;
}
const cheapest = (rows) => {
  if (!rows.length) throw new Error('No admissible hour');
  return rows.reduce((best, next) => next.price_eur_mwh < best.price_eur_mwh ? next : best);
};
/** Same service: 1-MWh workload due at a UTC deadline daily; it may be done earlier or
 * served at deadline via earlier grid charging. Ex-post cheapest-hour scheduling and
 * wholesale pricing are economic upper bounds, not realizable retail customer bills.
 * No resale, cross-day storage, ancillary markets, or network/tax charges.
 */
export function evaluateDayAheadFlex(rows, overrides = {}) {
  const a = validateFlexAssumptions(overrides);
  if (!rows.length || rows.length % 24 !== 0) throw new Error('Input must contain complete UTC days');
  const daily = [], eta = a.battery_round_trip_efficiency;
  let baseline = 0, flexible = 0, battery = 0;
  for (let offset = 0; offset < rows.length; offset += 24) {
    const day = rows.slice(offset, offset + 24);
    const startMs = day[0].timestampMs;
    if (startMs % 86_400_000 !== 0 || day.some((r, h) => r.timestampMs !== startMs + h * 3_600_000))
      throw new Error('Hourly input must contain consecutive UTC days');
    const target = day[a.fixed_delivery_hour_utc];
    const flex = cheapest(day.slice(a.flexibility_earliest_hour_utc, a.fixed_delivery_hour_utc + 1));
    const charge = cheapest(day.slice(a.battery_charge_earliest_hour_utc, a.fixed_delivery_hour_utc));
    const baselineDay = target.price_eur_mwh * a.daily_service_mwh;
    const flexDay = flex.price_eur_mwh * a.daily_service_mwh;
    const inputMwh = a.daily_service_mwh / eta;
    const proposedBatteryDay = charge.price_eur_mwh * inputMwh + a.battery_variable_cost_eur_mwh * a.daily_service_mwh;
    const usedBattery = proposedBatteryDay < baselineDay;
    const batteryDay = usedBattery ? proposedBatteryDay : baselineDay;
    baseline += baselineDay; flexible += flexDay; battery += batteryDay;
    daily.push({
      date_utc: day[0].timestamp_utc.slice(0, 10),
      fixed_hour_utc: a.fixed_delivery_hour_utc, fixed_price_eur_mwh: target.price_eur_mwh,
      flexible_hour_utc: Number(flex.timestamp_utc.slice(11, 13)),
      flexible_price_eur_mwh: flex.price_eur_mwh,
      battery_charge_hour_utc: usedBattery ? Number(charge.timestamp_utc.slice(11, 13)) : null,
      battery_charge_input_mwh: usedBattery ? round(inputMwh) : 0,
      battery_used: usedBattery,
      battery_charge_price_eur_mwh: usedBattery ? charge.price_eur_mwh : null,
      baseline_cost_eur: round(baselineDay), flexible_cost_eur: round(flexDay),
      battery_cost_eur: round(batteryDay),
      flexible_saving_eur: round(baselineDay - flexDay),
      battery_saving_eur: round(baselineDay - batteryDay),
    });
  }
  const savingFlex = baseline - flexible, savingBattery = baseline - battery;
  const factor = pvFactor(a.evaluation_years, a.nominal_discount_rate);
  const flexAnnualNet = savingFlex - a.flexible_load_fixed_opex_eur_year;
  const batteryAnnualOpex = a.battery_capacity_mwh * 1000 * a.battery_fixed_opex_eur_kwh_year;
  const batteryAnnualNet = savingBattery - batteryAnnualOpex;
  const batteryCapex = a.battery_capacity_mwh * 1000 * a.battery_capex_eur_kwh;
  const flexSupportable = flexAnnualNet * factor;
  const batterySupportable = batteryAnnualNet * factor;
  return {
    schema: 'policylab.renewables_flexibility_equal_service.v0.1', assumptions: a,
    service_definition: 'Each UTC day, one fixed-energy task must be completed by the specified UTC hour; direct execution can move earlier, whereas a grid-charged battery serves the fixed load at its original hour',
    evidence_classification: {
      observed_prices: 'PUBLISHED_HISTORICAL_SMARD_DE_LU',
      workload: 'ARTIFICIAL_SERVICE_DEFINITION',
      scheduling: 'HINDSIGHT_MIN_PRICE_EX_POST_UPPER_BOUND',
      investment_costs: 'ANALYST_DECLARED_NOT_SITE_QUOTES',
      actual_dynamic_retail_contracts: 'NOT_OBSERVED',
      grid_and_environmental_value: 'NOT_MEASURED',
    },
    day_count: daily.length, served_energy_mwh: round(daily.length * a.daily_service_mwh),
    baseline_fixed_hour_wholesale_cost_eur: round(baseline),
    flexible_demand_wholesale_cost_eur: round(flexible),
    battery_supplied_fixed_hour_wholesale_cost_eur: round(battery),
    annual_flexible_demand_wholesale_savings_eur: round(savingFlex),
    annual_battery_wholesale_savings_after_cycling_cost_eur: round(savingBattery),
    battery_dispatch_days: daily.filter((d) => d.battery_used).length,
    observed_negative_price_hours: rows.filter((r) => r.price_eur_mwh < 0).length,
    baseline_negative_price_days: daily.filter((d) => d.fixed_price_eur_mwh < 0).length,
    flexible_negative_price_days: daily.filter((d) => d.flexible_price_eur_mwh < 0).length,
    battery_charging_negative_price_days: daily.filter((d) => d.battery_used && d.battery_charge_price_eur_mwh < 0).length,
    flex_dispatch_days: daily.filter((d) => d.flexible_hour_utc !== a.fixed_delivery_hour_utc).length,
    battery_nominal_initial_capex_eur: round(batteryCapex), nominal_pv_factor: round(factor),
    flexible_max_supportable_upfront_spend_eur: round(flexSupportable),
    battery_max_supportable_upfront_spend_eur: round(batterySupportable),
    flexible_npv_at_declared_cost_eur: round(flexSupportable - a.flexible_load_capex_eur),
    battery_npv_at_declared_cost_eur: round(batterySupportable - batteryCapex),
    maximum_supportable_battery_price_eur_kwh: round(batterySupportable / (a.battery_capacity_mwh * 1000)),
    monthly: Array.from({ length: 12 }, (_, i) => {
      const month = rows[0].timestamp_utc.slice(0, 4) + '-' + String(i + 1).padStart(2, '0');
      const days = daily.filter((d) => d.date_utc.startsWith(month));
      return {
        month, days: days.length,
        flexible_saving_eur: round(days.reduce((s, d) => s + d.flexible_saving_eur, 0)),
        battery_saving_eur: round(days.reduce((s, d) => s + d.battery_saving_eur, 0)),
        battery_dispatch_days: days.filter((d) => d.battery_used).length,
      };
    }),
    daily,
    non_claims: [
      'No observed customer dispatch, contracted bill saving, or demonstrable consumer welfare effect',
      'Wholesale prices cannot substitute for customer dynamic-tariff, taxes, network fees and balancing charges',
      'No actual load inconvenience or production constraints; perfect price knowledge makes an upper bound',
      'No forecast; 2025 annual spread is repeated across the illustrative evaluation horizon',
      'No grid congestion, carbon-emissions displacement, security, or public-sector cost/benefit estimate',
      'No battery resale, ancillary revenues, or storage between UTC calendar days',
    ],
  };
}
export function evaluateAnnualFlexCsv(csv, manifest, overrides = {}) {
  if (!manifest || manifest.schema !== 'policylab.smard_annual_snapshot.v0.1' || manifest.csv_sha256 !== sha256(csv))
    throw new Error('Annual SMARD source must be SHA-256-pinned');
  const rows = parseHourlyMarketCsv(csv), year = manifest.year;
  if (!Number.isInteger(year) || year < 2015 ||
      rows.length !== (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3_600_000 ||
      rows[0].timestampMs !== Date.UTC(year, 0, 1) ||
      rows.at(-1).timestampMs !== Date.UTC(year + 1, 0, 1) - 3_600_000 ||
      manifest.row_count !== rows.length) throw new Error('Input must cover exactly one UTC calendar year; no monthly annualization');
  return { ...evaluateDayAheadFlex(rows, overrides), observed_year: year, source_sha256: sha256(csv) };
}
