import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { evaluateEconomics } from './lib/renewables_economics.mjs';

const options = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!match) throw new Error(`Expected --option=value; got ${arg}`);
  return [match[1], match[2]];
}));
const fields = {
  'solar-mw': 'solar_nameplate_mw',
  'battery-mwh': 'storage_capacity_mwh',
  'battery-mw': 'storage_power_mw',
  'export-mw': 'grid_export_limit_mw',
  'round-trip-efficiency': 'round_trip_efficiency',
  'charge-below': 'charge_below_eur_mwh',
  'discharge-above': 'discharge_above_eur_mwh',
  'curtail-below': 'curtail_below_eur_mwh',
  'cycling-cost': 'discharge_variable_cost_eur_mwh',
};
const p = (v) => v === null ? 'unavailable' : String(v);
const report = (result) => {
  const m = result.market, s = result.modeled_scenario, a = s.scenario_assumptions;
  const format = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 4 });
  return `# Policy Lab — Germany renewable economics v0.1

**Research classification:** observed public market aggregates plus modeled 1 MW PV/battery scenario. No empirical project investment assessment.

**Source label:** ${result.data_source.snapshot_manifest_attached ? 'Bundesnetzagentur | SMARD.de (CC BY 4.0), local manifest digest checked' : 'user-supplied CSV, no SMARD provenance manifest supplied'}. This script expects a DE-LU market-price and DE aggregate-generation schema. Time series uses UTC hourly intervals; source digest: \`${result.source_sha256}\`.

## Observed-market measures (${m.start_utc} to ${m.end_exclusive_utc}, end exclusive)

| Measure | Result |
|---|---:|
| Complete hourly observations | ${m.hours} |
| Average wholesale price (EUR/MWh) | ${format(m.average_day_ahead_eur_mwh)} |
| PV-weighted capture-price proxy (EUR/MWh) | ${p(m.generation_weighted_solar_capture_eur_mwh)} |
| PV capture / average-price ratio | ${p(m.solar_capture_to_average_ratio)} |
| Negative-price hours | ${m.negative_price_hours} (${format(m.negative_price_hour_share * 100)}%) |
| PV output share during negative-price hours | ${p(m.solar_generation_share_in_negative_hours)} |
| Aggregate German solar generation (MWh) | ${format(m.solar_generation_total_mwh)} |

*Capture-price proxy weights Germany-wide hourly solar production by DE-LU prices; this is not a particular solar generator's realized revenue.*

## Declared dispatch counterfactual

The source system's highest observed PV hour is scaled to an illustrative ${a.solar_nameplate_mw} MW maximum output; that creates an **artificial plant profile**, not an observed site, forecast, or capacity-factor estimate.

| Assumption | Value |
|---|---:|
| Storage energy / power | ${a.storage_capacity_mwh} MWh / ${a.storage_power_mw} MW |
| Grid export limit (MW) | ${a.grid_export_limit_mw} |
| Round-trip efficiency | ${a.round_trip_efficiency} |
| Charge only from solar when price <= | EUR ${a.charge_below_eur_mwh}/MWh |
| Discharge when price >= | EUR ${a.discharge_above_eur_mwh}/MWh |
| Curtail solar when price below | EUR ${a.curtail_below_eur_mwh}/MWh |
| Incremental variable cycling cost | EUR ${a.discharge_variable_cost_eur_mwh}/MWh discharged |

| Result over observed window | EUR / MWh as marked |
|---|---:|
| Solar alone revenue (EUR) | ${format(s.baseline_revenue_eur)} |
| Solar + battery gross revenue (EUR) | ${format(s.hybrid_gross_revenue_eur)} |
| Incremental gross revenue (EUR) | ${format(s.gross_revenue_difference_eur)} |
| Storage discharged (MWh) | ${format(s.storage_discharge_output_mwh)} |
| Storage terminal state of charge (MWh) | ${format(s.storage_terminal_soc_mwh)} |
| Discharge hours constrained by export headroom | ${s.discharge_export_constrained_hours} |
| Incremental margin before fixed costs (EUR) | ${format(s.incremental_window_margin_before_fixed_costs_eur)} |

**No investment verdict.** The battery rules are deterministic thresholds, not an optimized bidding strategy or price forecast. No grid-charging, additional network congestion constraints, network fees, CAPEX, finance charges, fixed OPEX, subsidies, merchant risk, ancillary revenue, or bankability is modeled. Terminal stored energy is not liquidated or assigned value. The snapshot period is not annualized.

**Data limitations:** price region DE-LU and generation region DE do not match exactly. Aggregate system generation must not be represented as actual plant measurements or proof of asset profitability. Published data may be revised. An independently verifiable hash demonstrates local file identity, not publisher authentication.

**Reproduce:** \`node scripts/renewables_economics.mjs --csv=docs/research/data/smard_de_2025_06_hourly.csv --manifest=docs/research/data/smard_de_2025_06_manifest.json --out=out/europe-renewables\`
`;
};
async function main() {
  if (!options.csv || !options.out) throw new Error('Usage: node scripts/renewables_economics.mjs --csv=FILE --out=DIRECTORY [--manifest=FILE] [--battery-mwh=N] [--battery-mw=N]');
  const overrides = {};
  for (const [cli, field] of Object.entries(fields)) if (options[cli] !== undefined) overrides[field] = Number(options[cli]);
  const data = await readFile(options.csv, 'utf8');
  const manifest = options.manifest ? JSON.parse(await readFile(options.manifest, 'utf8')) : null;
  const result = evaluateEconomics(data, overrides, manifest);
  await mkdir(options.out, { recursive: true });
  const resultFile = join(options.out, 'results.json');
  const reportFile = join(options.out, 'report.md');
  await Promise.all([
    writeFile(resultFile, JSON.stringify(result, null, 2) + '\n'),
    writeFile(reportFile, report(result)),
  ]);
  console.log(JSON.stringify({ resultFile, reportFile, source_sha256: result.source_sha256, observed_hours: result.market.hours, incremental_window_margin_eur: result.modeled_scenario.incremental_window_margin_before_fixed_costs_eur }, null, 2));
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
