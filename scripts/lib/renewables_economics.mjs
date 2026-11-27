import { createHash } from 'node:crypto';

const hourMs = 3_600_000;
const asNumber = (value, label) => {
  const number = Number(value);
  if (String(value).trim() === '' || !Number.isFinite(number)) throw new Error(`Invalid ${label}: ${value}`);
  return number;
};
const finiteRange = (value, label, low, high) => {
  const number = asNumber(value, label);
  if (number < low || number > high) throw new Error(`${label} must be between ${low} and ${high}`);
  return number;
};
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
export const round = (value) => Math.round((value + Number.EPSILON) * 1e8) / 1e8;

/** Strict, intentionally narrow SMARD research CSV contract. No arbitrary spreadsheet parsing. */
export function parseHourlyMarketCsv(text) {
  const lines = text.trim().replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = 'timestamp_utc,day_ahead_eur_mwh,solar_generation_mwh';
  if (lines.shift() !== header) throw new Error(`Expected CSV header: ${header}`);
  if (!lines.length) throw new Error('Empty market time series');
  const rows = lines.map((line, index) => {
    const cells = line.split(',');
    if (cells.length !== 3) throw new Error(`Invalid CSV fields at row ${index + 2}`);
    const [timestamp, price, solar] = cells;
    if (!/^\d{4}-\d\d-\d\dT\d\d:00:00\.000Z$/.test(timestamp)) throw new Error(`Invalid UTC hour at row ${index + 2}`);
    const timestampMs = Date.parse(timestamp);
    if (!Number.isFinite(timestampMs) || new Date(timestampMs).toISOString() !== timestamp) throw new Error(`Invalid timestamp at row ${index + 2}`);
    return { timestamp_utc: timestamp, timestampMs, price_eur_mwh: asNumber(price, 'price'), solar_generation_mwh: finiteRange(solar, 'solar generation', 0, Number.MAX_VALUE) };
  });
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].timestampMs - rows[i - 1].timestampMs !== hourMs) throw new Error(`Hourly series has missing, duplicate, or unordered observations at row ${i + 2}`);
  }
  return rows;
}

export const defaultScenario = Object.freeze({
  solar_nameplate_mw: 1,
  storage_capacity_mwh: 2,
  storage_power_mw: 1,
  grid_export_limit_mw: 2,
  round_trip_efficiency: 0.88,
  charge_below_eur_mwh: 35,
  discharge_above_eur_mwh: 95,
  curtail_below_eur_mwh: 0,
  discharge_variable_cost_eur_mwh: 0,
});

/** Observed-market statistics: solar-weighting is SYSTEM generation, not site-specific revenue. */
export function analyzeObservedMarket(rows) {
  if (!rows.length) throw new Error('No market rows');
  let marketTotal = 0, solarTotal = 0, solarValue = 0, negativeHours = 0, solarNegative = 0, negativePriceHoursWithSolar = 0;
  for (const row of rows) {
    const p = row.price_eur_mwh, g = row.solar_generation_mwh;
    marketTotal += p; solarTotal += g; solarValue += g * p;
    if (p < 0) { negativeHours++; solarNegative += g; if (g > 0) negativePriceHoursWithSolar++; }
  }
  const average = marketTotal / rows.length;
  const capture = solarTotal > 0 ? solarValue / solarTotal : null;
  return {
    hours: rows.length,
    start_utc: rows[0].timestamp_utc,
    end_exclusive_utc: new Date(rows.at(-1).timestampMs + hourMs).toISOString(),
    negative_price_hours: negativeHours,
    negative_price_hour_share: round(negativeHours / rows.length),
    negative_price_hours_with_solar: negativePriceHoursWithSolar,
    average_day_ahead_eur_mwh: round(average),
    generation_weighted_solar_capture_eur_mwh: capture === null ? null : round(capture),
    solar_capture_to_average_ratio: capture === null || Math.abs(average) < 1e-12 ? null : round(capture / average),
    solar_generation_total_mwh: round(solarTotal),
    solar_generation_share_in_negative_hours: solarTotal > 0 ? round(solarNegative / solarTotal) : null,
  };
}

/** Stylized ex-post dispatch; charge only from the normalized solar proxy; no grid purchases or forecasts. */
export function simulateBatteryScenario(rows, overrides = {}) {
  const cfg = { ...defaultScenario, ...overrides };
  for (const name of ['solar_nameplate_mw','storage_capacity_mwh','storage_power_mw','grid_export_limit_mw']) finiteRange(cfg[name], name, 0, 1e9);
  finiteRange(cfg.round_trip_efficiency, 'round_trip_efficiency', 0.001, 1);
  for (const name of ['charge_below_eur_mwh','discharge_above_eur_mwh','curtail_below_eur_mwh']) finiteRange(cfg[name], name, -1e6, 1e6);
  finiteRange(cfg.discharge_variable_cost_eur_mwh, 'discharge_variable_cost_eur_mwh', 0, 1e6);
  if (!(cfg.charge_below_eur_mwh < cfg.discharge_above_eur_mwh)) throw new Error('Charge threshold must be lower than discharge threshold');
  if (!rows.length) throw new Error('No market rows');
  const peakGeneration = Math.max(...rows.map((r) => r.solar_generation_mwh));
  if (peakGeneration === 0) throw new Error('No solar generation for profile normalization');
  const efficiency = Math.sqrt(cfg.round_trip_efficiency);
  let soc = 0, baseline = 0, hybrid = 0, curtailedBaseline = 0, charged = 0, discharged = 0, chargedHours = 0, dischargedHours = 0;
  let renewableMwh = 0, exportedHybrid = 0, dischargeExportConstrainedHours = 0;
  for (const row of rows) {
    // 1 MW profile is max-normalized from system-wide generation, not an observed plant output.
    const solarMwh = row.solar_generation_mwh / peakGeneration * cfg.solar_nameplate_mw;
    const p = row.price_eur_mwh;
    renewableMwh += solarMwh;
    const baselineExport = p >= cfg.curtail_below_eur_mwh ? Math.min(solarMwh, cfg.grid_export_limit_mw) : 0;
    baseline += baselineExport * p;
    curtailedBaseline += solarMwh - baselineExport;
    let batteryCharge = 0, batteryExport = 0;
    if (p <= cfg.charge_below_eur_mwh && cfg.storage_capacity_mwh > 0 && cfg.storage_power_mw > 0) {
      batteryCharge = Math.min(solarMwh, cfg.storage_power_mw, Math.max(0, cfg.storage_capacity_mwh - soc) / efficiency);
      soc = Math.min(cfg.storage_capacity_mwh, soc + batteryCharge * efficiency);
      charged += batteryCharge;
      if (batteryCharge > 1e-12) chargedHours++;
    } else if (p >= cfg.discharge_above_eur_mwh && soc > 0) {
      const solarExportPriority = p >= cfg.curtail_below_eur_mwh ? Math.min(solarMwh, cfg.grid_export_limit_mw) : 0;
      const headroom = Math.max(0, cfg.grid_export_limit_mw - solarExportPriority);
      if (headroom + 1e-12 < Math.min(cfg.storage_power_mw, soc * efficiency)) dischargeExportConstrainedHours++;
      batteryExport = Math.min(cfg.storage_power_mw, soc * efficiency, headroom);
      soc = Math.max(0, soc - batteryExport / efficiency);
      discharged += batteryExport;
      if (batteryExport > 1e-12) dischargedHours++;
    }
    const solarExport = p >= cfg.curtail_below_eur_mwh ? Math.min(solarMwh - batteryCharge, cfg.grid_export_limit_mw) : 0;
    exportedHybrid += solarExport + batteryExport;
    hybrid += (solarExport + batteryExport) * p;
  }
  const cyclingCost = discharged * cfg.discharge_variable_cost_eur_mwh;
  return {
    scenario_assumptions: cfg,
    source_profile: 'German system-level hourly photovoltaic generation, divided by observed-window maximum; stylized 1 MW equivalent; not plant data',
    dispatch_rule: 'charge solar below threshold, discharge above threshold, curtail below threshold; deterministic rule, not optimal dispatch',
    baseline_solar_energy_mwh: round(renewableMwh),
    baseline_curtailed_mwh: round(curtailedBaseline),
    baseline_revenue_eur: round(baseline),
    storage_charge_input_mwh: round(charged),
    storage_discharge_output_mwh: round(discharged),
    storage_charge_hours: chargedHours,
    storage_discharge_hours: dischargedHours,
    discharge_export_constrained_hours: dischargeExportConstrainedHours,
    storage_terminal_soc_mwh: round(soc),
    hybrid_export_mwh: round(exportedHybrid),
    hybrid_gross_revenue_eur: round(hybrid),
    gross_revenue_difference_eur: round(hybrid - baseline),
    modeled_variable_cycling_cost_eur: round(cyclingCost),
    incremental_window_margin_before_fixed_costs_eur: round(hybrid - baseline - cyclingCost),
    excluded_costs: ['PV and battery CAPEX', 'fixed OPEX', 'grid tariffs', 'taxes', 'financing', 'insurance', 'replacement', 'balancing and ancillary services', 'degradation except optional per-MWh variable cycling cost'],
  };
}

export function evaluateEconomics(csv, overrides = {}, manifest = null) {
  if (manifest && (manifest.schema !== 'policylab.smard_snapshot.v0.1' || manifest.csv_sha256 !== sha256(csv))) throw new Error('Snapshot manifest schema or CSV SHA-256 mismatch');
  const rows = parseHourlyMarketCsv(csv);
  return {
    schema: 'policylab.renewables_economics_case.v0.1',
    classification: { market_inputs: manifest ? 'PUBLISHED_SMARD_SNAPSHOT_WITH_MATCHING_LOCAL_MANIFEST' : 'UNVERIFIED_SUPPLIED_SERIES', battery_dispatch: 'MODELED_COUNTERFACTUAL', cost_assumptions: 'DECLARED', results: 'DERIVED' },
    data_source: manifest
      ? { snapshot_manifest_attached: true, publisher: manifest.publisher, price: 'SMARD 4169 DE-LU hourly', solar: 'SMARD 4068 DE hourly', license: manifest.license, geography_caveat: 'DE-LU bidding-zone price joined to DE solar aggregate; non-identical geography' }
      : { snapshot_manifest_attached: false, publisher: null, declared_input: 'Unverified user-provided CSV matching a German SMARD-shaped research schema' },
    source_sha256: sha256(csv),
    snapshot_manifest: manifest ? { csv_sha256: manifest.csv_sha256, period_start_inclusive_utc: manifest.period_start_inclusive_utc, period_end_exclusive_utc: manifest.period_end_exclusive_utc, source_urls: manifest.sources } : null,
    market: analyzeObservedMarket(rows),
    modeled_scenario: simulateBatteryScenario(rows, overrides),
    non_claims: ['No observed plant-level revenue or meter verification', 'No project investment valuation or bankability assessment', 'No forecast or dispatch optimization', 'No R4 monetary performance, SPK issuance, or legal claim assessment'],
  };
}
