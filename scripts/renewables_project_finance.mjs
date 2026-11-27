import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { evaluateProjectFinance } from './lib/renewables_project_finance.mjs';

const options = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!match) throw new Error('Expected --option=value: ' + arg);
  return [match[1], match[2]];
}));
const format = (value) => value === null ? 'n/a' : Number(value).toLocaleString('en-US', { maximumFractionDigits: 4 });
function report({ scenario, sensitivities }) {
  const a = scenario.assumptions, s = scenario.solar, h = scenario.solar_plus_storage;
  const table = (key, label) => '| ' + label + ' | ' + format(s[key]) + ' | ' + format(h[key]) + ' |';
  const lines = [
    '# Policy Lab E3 — 2025 Germany illustrative solar and storage project finance',
    '',
    '**Status:** RESEARCH-ONLY SCENARIO; not investment advice, a project valuation, an asset quote, a forecast or a bankable debt-service case.',
    '',
    '**Observed inputs:** 8,760 hours from 2025 SMARD price (DE-LU) and German photovoltaic generation (DE). E3 requires this complete annual snapshot; a June-only file is rejected. All projected years reuse the *same 2025 hourly price/production pattern*, subject only to declared scalars. That replay is not a forecast.',
    '',
    'The physical generation of a hypothetical 1 MW plant is constructed by dividing each historic nationwide solar-production hour by the **maximum nationwide solar-production hour of 2025**, then multiplying by 1 MW. This is a modeled aggregate-shaped proxy, **not a measured project**. Market price capture for real projects can differ strongly.',
    '',
    '## Year-1 merchant economics and project-wide unlevered scenario',
    '',
    '| Metric | Solar alone | Solar plus solar-charged battery |',
    '|---|---:|---:|',
    table('initial_capex_eur', 'Initial modeled CAPEX (EUR)'),
    table('year_1_gross_revenue_eur', '2025-shaped year-1 merchant gross revenue (EUR)'),
    table('year_1_unlevered_cashflow_eur', 'Year-1 pretax cash after stated OPEX (EUR)'),
    table('unlevered_npv_eur', 'Illustrative pretax unlevered NPV (EUR)'),
    table('unlevered_irr', 'Illustrative unlevered IRR (decimal; n/a = no conventional IRR)'),
    table('simple_payback_year', 'Undiscounted payback year (n/a = not reached)'),
    table('required_non_dispatch_export_uplift_eur_mwh_for_npv_zero', 'Fixed-dispatch breakeven export-price uplift (EUR/MWh)'),
    '',
    '**Incremental storage project NPV versus solar alone:** EUR ' + format(scenario.incremental_storage_unlevered_npv_eur) + '. This is **not** realized investment value, and no investment recommendation is implied by its sign.',
    '',
    '## Explicit illustrative assumptions',
    '',
    '| Driver | Assumption |',
    '|---|---:|',
    '| Project horizon | ' + a.project_years + ' years |',
    '| Hypothetical solar peak scale | ' + a.solar_nameplate_mw + ' MW |',
    '| Battery size and maximum output | ' + a.storage_capacity_mwh + ' MWh / ' + a.storage_power_mw + ' MW |',
    '| Grid export limit | ' + a.grid_export_limit_mw + ' MW |',
    '| Solar turnkey CAPEX | EUR ' + a.solar_capex_eur_kw + '/kW |',
    '| Battery installed CAPEX | EUR ' + a.battery_capex_eur_kwh + '/kWh |',
    '| PV fixed OPEX | EUR ' + a.solar_fixed_opex_eur_kw_year + '/kW/year |',
    '| Battery fixed OPEX | EUR ' + a.battery_fixed_opex_eur_kwh_year + '/kWh/year |',
    '| Battery discharge cycling expense | EUR ' + a.variable_cycling_cost_eur_mwh + '/MWh |',
    '| PV annual degradation | ' + a.solar_degradation_rate + ' |',
    '| Storage annual usable-energy fade | ' + a.battery_degradation_rate + ' |',
    '| Battery replacement | end of every ' + a.battery_replacement_interval_years + ' years except final year; fraction ' + a.battery_replacement_cost_fraction + ' of initial battery CAPEX |',
    '| Round-trip efficiency | ' + a.round_trip_efficiency + ' |',
    '| Merchant price multiplier, year 1 | ' + a.merchant_price_multiplier + ' |',
    '| Annual future nominal price escalation | ' + a.price_escalation_rate + ' |',
    '| Annual nominal OPEX escalation | ' + a.opex_escalation_rate + ' |',
    '| Nominal unlevered discount rate | ' + a.nominal_discount_rate + ' |',
    '| Debt share, interest, tenor | ' + a.debt_share + ' / ' + a.debt_interest_rate + ' / ' + a.debt_term_years + ' years |',
    '| Dispatch: charge threshold / discharge threshold | EUR ' + a.charge_below_eur_mwh + ' / EUR ' + a.discharge_above_eur_mwh + ' per MWh |',
    '',
    'These EUR cost inputs are **analyst-set numerical examples, not calibrated to a 2025 German contract quote**. For orientation only, the 2024 Fraunhofer ISE German LCOE study describes broad storage investment-cost heterogeneity (EUR 400–1,000/kWh), while IRENA 2025 global LCOE results cannot be treated as Germany-specific delivered-revenue estimates.',
    '',
    '## Sensitivity, standalone project NPVs (EUR)',
    '',
    '| Counterfactual | Solar only | Solar + storage | Storage incremental NPV |',
    '|---|---:|---:|---:|',
  ];
  for (const test of sensitivities) lines.push('| ' + test.label + ' | ' + format(test.solar_npv_eur) + ' | ' + format(test.solar_storage_npv_eur) + ' | ' + format(test.storage_incremental_npv_eur) + ' |');
  lines.push('',
    '## Finance treatment and excluded costs',
    '',
    '- NPV uses **nominal pretax unlevered free cash flows** = simulated gross exported-energy revenue minus declared variable cycling costs, fixed OPEX and explicitly modeled battery replacements, discounted at the declared nominal hurdle. Initial CAPEX is spent at t=0.',
    '- IRR appears only with one conventional cash-flow sign transition and a numerical root. A null IRR is **not zero**; it means there is no suitable conventional positive return found.',
    '- The *required breakeven uplift* is a financial present-value price addition **on already exported MWh only**, held without redispatch. It is not a verified PPA quote or CfD eligibility.',
    '- Debt share defaults to zero. When nonzero, interest and annuity debt repayment are modeled, but the resulting debt-coverage value is **pretax cash-coverage proxy, NOT lender-approved DSCR**. Real CFADS requires taxes, working capital, reserve accounts and lender covenants.',
    '- **Excluded:** site weather, radiation and orientation; actual MWac/MWdc sizing, transmission and grid development CAPEX, balancing/capture basis, price cannibalization caused by the project, PPA/CfD terms, subsidies and tax policy, insurance not expressly included in OPEX, ancillary-market revenues, capacity revenues, sales taxes and income tax, residual asset values and decommissioning.',
    '- Neither merchant 2025 repetition nor costs here are a 2027–2050 prediction. The comparison tests declared economic sensitivities, **not a decision to finance or build a real asset**.',
    '',
    '## Source and reproduction',
    '',
    '- Market: Bundesnetzagentur SMARD.de, historical 2025 German solar and DE-LU day-ahead hourly market series, CC BY 4.0. See pinned annual dataset manifest for 4 quarter hashes and source URLs.',
    '- Finance context: Fraunhofer ISE, 2024 German LCOE study: https://www.ise.fraunhofer.de/en/press-media/press-releases/2024/photovoltaic-plants-with-battery-cheaper-than-conventional-power-plants.html',
    '- Cost-market context: IRENA, Renewable Power Generation Costs in 2025 (published July 2026): https://www.irena.org/Publications/2026/Jul/Renewable-Power-Generation-Costs-in-2025',
    '- Command: npm run research:europe:finance (or pass --assumptions=FILE to run a new validated JSON scenario).',
    '- Annual snapshot SHA-256: ' + scenario.source_sha256,
    '',
  );
  return lines.join('\n');
}

try {
  const csvPath = options.csv || 'docs/research/data/smard_de_2025_hourly.csv';
  const manifestPath = options.manifest || 'docs/research/data/smard_de_2025_annual_manifest.json';
  const output = options.out || 'docs/research/data/europe_de_2025_e3_outputs';
  const [csv, raw] = await Promise.all([readFile(csvPath, 'utf8'), readFile(manifestPath, 'utf8')]);
  const overrides = options.assumptions ? JSON.parse(await readFile(options.assumptions, 'utf8')) : {};
  const manifest = JSON.parse(raw);
  const scenario = evaluateProjectFinance(csv, manifest, overrides);
  const definitions = [
    ['base', 'Baseline (flat 2025 market price repetition)', {}],
    ['lower_prices', 'Merchant hourly prices 25% lower', { merchant_price_multiplier: 0.75 }],
    ['higher_capex', 'Both project CAPEX components 20% higher', { solar_capex_eur_kw: scenario.assumptions.solar_capex_eur_kw * 1.2, battery_capex_eur_kwh: scenario.assumptions.battery_capex_eur_kwh * 1.2 }],
    ['double_stress', 'Both CAPEX +20%, merchant prices -25%', { merchant_price_multiplier: 0.75, solar_capex_eur_kw: scenario.assumptions.solar_capex_eur_kw * 1.2, battery_capex_eur_kwh: scenario.assumptions.battery_capex_eur_kwh * 1.2 }],
  ];
  const sensitivities = definitions.map(([key, label, patch]) => {
    const result = key === 'base' ? scenario : evaluateProjectFinance(csv, manifest, { ...scenario.assumptions, ...patch });
    return {
      key, label,
      solar_npv_eur: result.solar.unlevered_npv_eur,
      solar_storage_npv_eur: result.solar_plus_storage.unlevered_npv_eur,
      storage_incremental_npv_eur: result.incremental_storage_unlevered_npv_eur,
      exact_assumptions: result.assumptions,
    };
  });
  await mkdir(output, { recursive: true });
  const result = { scenario, sensitivities };
  await writeFile(join(output, 'finance_results.json'), JSON.stringify(result, null, 2) + '\n');
  await writeFile(join(output, 'finance_report.md'), report(result));
  console.log(JSON.stringify({
    observed_hours: scenario.observed_market.hours, year: scenario.year,
    modeled_solar_npv_eur: scenario.solar.unlevered_npv_eur,
    modeled_solar_storage_npv_eur: scenario.solar_plus_storage.unlevered_npv_eur,
    incremental_storage_npv_eur: scenario.incremental_storage_unlevered_npv_eur,
    output,
  }, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
