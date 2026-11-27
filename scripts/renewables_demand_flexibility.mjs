import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { evaluateAnnualFlexCsv } from './lib/renewables_demand_flexibility.mjs';

const argv = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const m = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!m) throw new Error('Use --name=value: ' + arg);
  return [m[1], m[2]];
}));
const money = (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
const definition = [
  ['narrow_16_18', 'Narrow task 16:00–18:00 UTC; charging 16:00–17:00', { flexibility_earliest_hour_utc: 16, battery_charge_earliest_hour_utc: 16 }],
  ['medium_12_18', 'Medium task 12:00–18:00 UTC; charging 12:00–17:00', { flexibility_earliest_hour_utc: 12, battery_charge_earliest_hour_utc: 12 }],
  ['broad_08_18', 'Broad task 08:00–18:00 UTC; charging 08:00–17:00', { flexibility_earliest_hour_utc: 8, battery_charge_earliest_hour_utc: 8 }],
  ['unequal_battery_00_18', 'Flex 08:00–18:00 UTC; battery additionally charges from 00:00 (not equal operating windows)', { flexibility_earliest_hour_utc: 8, battery_charge_earliest_hour_utc: 0 }],
];
const createReport = (result) => {
  const { cases, source_sha256 } = result;
  const rows = [
    '# E4a — Germany 2025: earlier flexible electricity consumption versus battery-supplied fixed demand',
    '',
    '**Interpretation: ex-post wholesale-cost counterfactual, NOT observed bill saving, actual capacity value, or recommended capital investment.**',
    '',
    'Each of the 365 UTC days contains a synthetic **1 MWh** electricity-consuming task originally required at **18:00 UTC**. The workload may instead be finished earlier before that deadline, or an AC-coupled grid battery may charge earlier and deliver the 1 MWh at 18:00. All three cases supply identical energy service; no avoided demand or battery grid exports are counted.',
    '',
    'Historical price series: SMARD DE-LU **2025 hourly day-ahead wholesale prices**, **8,760 UTC hours**, pinned annual CSV and manifest. The data contain system PV generation too, but this case deliberately does not infer any plant-level renewable output.',
    '',
    '## Market-hour comparison',
    '',
    '| Scheduling domain | Baseline cost EUR | Flexible cost EUR | Flexible annual saving EUR | Battery cost EUR | Battery annual saving EUR | Battery used (days) |',
    '|---|---:|---:|---:|---:|---:|---:|',
  ];
  for (const c of cases) {
    rows.push('| ' + c.label + ' | ' + money(c.result.baseline_fixed_hour_wholesale_cost_eur) + ' | ' + money(c.result.flexible_demand_wholesale_cost_eur) +
      ' | ' + money(c.result.annual_flexible_demand_wholesale_savings_eur) + ' | ' + money(c.result.battery_supplied_fixed_hour_wholesale_cost_eur) +
      ' | ' + money(c.result.annual_battery_wholesale_savings_after_cycling_cost_eur) + ' | ' + c.result.battery_dispatch_days + ' |');
  }
  rows.push('',
    '## Stylized financial hurdle (2025 repeated; 10 years, 8% nominal discount)',
    '',
    '| Case | Max supportable upfront cost: load flexibility (EUR) | Max supportable upfront cost: battery (EUR) | Battery NPV at placeholder CAPEX + OPEX (EUR) |',
    '|---|---:|---:|---:|');
  for (const c of cases) rows.push('| ' + c.label + ' | ' + money(c.result.flexible_max_supportable_upfront_spend_eur) +
    ' | ' + money(c.result.battery_max_supportable_upfront_spend_eur) + ' | ' + money(c.result.battery_npv_at_declared_cost_eur) + ' |');
  const broad = cases[2].result;
  rows.push('', '**Negative-price timing in broad case:** ' + broad.observed_negative_price_hours +
    ' total observed negative wholesale-price hours; ' + broad.baseline_negative_price_days +
    ' fixed-service days in negative-priced hours; ' + broad.flexible_negative_price_days +
    ' flexible-service days in negative-priced hours; ' + broad.battery_charging_negative_price_days +
    ' actual battery-charging days in negative-priced hours. Negative wholesale prices are **not** equivalent to household/industrial payments to consume electricity.');
  const a = cases[2].result.assumptions;
  rows.push('',
    '**Daily task:** ' + a.daily_service_mwh + ' MWh, one hourly service interval daily, all days including weekends. **Task finish deadline:** ' + a.fixed_delivery_hour_utc + ':00 UTC. This is a synthetic industrial/flexible-load duty, not observed plant scheduling. All historical hours use fixed UTC clock rather than Germany local working shifts (DST differences unmodeled).',
    '',
    '**Battery:** ' + a.battery_capacity_mwh + ' MWh energy, ' + a.battery_charge_power_mw + ' MW grid charge, ' + a.battery_discharge_power_mw +
    ' MW discharge, ' + a.battery_round_trip_efficiency + ' AC-to-AC round-trip efficiency, EUR ' + a.battery_variable_cost_eur_mwh +
    '/MWh delivered battery cycling penalty. Battery may choose to *bypass* and buy at the fixed hour if cycling is not beneficial. It is reset empty each UTC day; there is no cross-day dispatch, electricity resale or ancillary-service stacking.',
    '',
    '**CAPEX/OPEX placeholders:** battery EUR ' + a.battery_capex_eur_kwh + '/kWh × ' + a.battery_capacity_mwh * 1000 + ' kWh = EUR ' +
    money(a.battery_capex_eur_kwh * a.battery_capacity_mwh * 1000) + '; annual battery fixed OPEX EUR ' +
    a.battery_fixed_opex_eur_kwh_year + '/kWh-year. Illustrative flexible-load upfront CAPEX and annual OPEX default to EUR 0 to expose the **gross economic headroom** only. This is emphatically **not evidence that demand-flexibility installation is free**. The maximum supportable upfront expenditure is the PV of yearly saved wholesale energy cost minus declared fixed OPEX, not a market price or funding entitlement.',
    '',
    'All 2025 observed prices are chosen **with hindsight** at the cheapest permitted hour. Price spreads are not a guaranteed customer price signal; retailer pass-through, taxes, grid charges, demand charges, metering and access limitations are not modeled. In practice no energy-cost savings arise from spot-price shifting on a genuinely flat-price tariff absent a separate flexibility contract.',
    '',
    'Even comparing battery and flexible demand at the same deadline does NOT imply equivalent industrial feasibility: changing production time may incur labor, inventory, quality, convenience and process costs. The fourth scenario deliberately grants the battery greater charging-window access and must not be treated as a head-to-head technology effect.',
    '',
    '## Assumptions, external evidence and Policy Lab status',
    '',
    '- Public source: Bundesnetzagentur SMARD DE-LU day-ahead history, CC BY 4.0; all source API URLs and digests in frozen annual manifest.',
    '- Regulatory context: ACER 2025 demand-response barriers report, https://www.acer.europa.eu/monitoring/MMR/barriers-demand-response-2025 (need for dynamic prices, smart meters and aggregators).',
    '- Retail context: ACER 2026 monitoring, https://www.acer.europa.eu/monitoring/energy-retail-2026 (wholesale price incentives are not automatically passed to consumers).',
    '- Cost context: Fraunhofer ISE 2024 German PV and battery LCOE study, https://www.ise.fraunhofer.de/en/press-media/press-releases/2024/photovoltaic-plants-with-battery-cheaper-than-conventional-power-plants.html . E4a EUR 600/kWh is a placeholder, not a 2025–2026 vendor quote.',
    '- This E4a research **does not alter or validate E1–E3 findings** and does not promote Policy Lab R1–R4 claims or establish a European system-welfare conclusion.',
    '',
    '## Reproduction',
    '',
    'From the project root with Node v22:',
    '',
    '    npm run research:europe:flexibility',
    '    npm run research:europe:flexibility-test',
    '',
    'Custom strictly validated JSON parameters may be passed to the runner with --assumptions=FILE and --out=DIR. Output includes all 365 UTC daily choices for every case, to audit date-by-date calculations.',
    '',
    'Annual SMARD CSV SHA-256: ' + source_sha256,
    '',
    '## Evidence needed before making real choices',
    '',
    'Actual industrial duty cycles and earliest/latest admissible timing; day-ahead scheduling lead times; dynamic retail tariff settlement and metering; contracted battery cost and battery life; non-energy revenues; demand-shift lost output or inconvenience; system-wide consequential effects on wholesale prices and network constraints; multiple years and weather/technology scenarios. This single historical year is not an estimate of 2030 electricity economics.',
    '');
  return rows.join('\n');
};
try {
  const [csv, rawManifest] = await Promise.all([
    readFile(argv.csv || 'docs/research/data/smard_de_2025_hourly.csv', 'utf8'),
    readFile(argv.manifest || 'docs/research/data/smard_de_2025_annual_manifest.json', 'utf8'),
  ]);
  const manifest = JSON.parse(rawManifest);
  const overrides = argv.assumptions ? JSON.parse(await readFile(argv.assumptions, 'utf8')) : {};
  const cases = definition.map(([key, label, patch]) => ({
    key, label, result: evaluateAnnualFlexCsv(csv, manifest, { ...overrides, ...patch }),
  }));
  const out = argv.out || 'docs/research/data/europe_de_2025_e4a_outputs';
  const bundle = {
    schema: 'policylab.demand_flexibility_comparison.v0.1',
    source_sha256: cases[0].result.source_sha256,
    observed_year: cases[0].result.observed_year,
    cases,
  };
  await mkdir(out, { recursive: true });
  await writeFile(join(out, 'flexibility_results.json'), JSON.stringify(bundle, null, 2) + '\n');
  await writeFile(join(out, 'flexibility_report.md'), createReport(bundle).trimEnd() + '\n');
  console.log(JSON.stringify({
    year: bundle.observed_year, comparison_cases: cases.length,
    observed_hours: cases[0].result.day_count * 24,
    broad_window_flex_savings_eur: cases[2].result.annual_flexible_demand_wholesale_savings_eur,
    broad_window_battery_savings_eur: cases[2].result.annual_battery_wholesale_savings_after_cycling_cost_eur,
    out,
  }, null, 2));
} catch (e) { console.error(e.message); process.exitCode = 1; }
