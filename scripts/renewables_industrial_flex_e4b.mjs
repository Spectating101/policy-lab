import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { analyzeMeasuredIndustrialE4B } from './lib/renewables_industrial_flex_e4b.mjs';

const options=Object.fromEntries(process.argv.slice(2).map((s)=>{
  const match=/^--([a-z-]+)=(.+)$/.exec(s);
  if(!match) throw new Error('Use --option=value');
  return [match[1],match[2]];
}));
const number=(x)=>Number(x).toLocaleString('en-US',{maximumFractionDigits:2});
const comparisons=[
  ['spot','100% wholesale spot price pass-through',{wholesale_passthrough_fraction:1,shift_operating_cost_eur_mwh:0,incremental_peak_charge_eur_kw_year:0}],
  ['friction','100% spot pass-through, EUR 20/MWh shifting cost',{wholesale_passthrough_fraction:1,shift_operating_cost_eur_mwh:20,incremental_peak_charge_eur_kw_year:0}],
  ['partial','50% spot pass-through, EUR 20/MWh shifting cost, EUR 50/kW-year incremental peak cost',{wholesale_passthrough_fraction:.5,shift_operating_cost_eur_mwh:20,incremental_peak_charge_eur_kw_year:50}],
  ['flat','Flat energy price, 0% hourly wholesale pass-through',{wholesale_passthrough_fraction:0,shift_operating_cost_eur_mwh:0,incremental_peak_charge_eur_kw_year:0}],
];
function report(bundle) {
 const out=[
 '# E4b — German industrial 2016 measured shapes under 2025 market-hour and tariff counterfactuals',
 '',
 '**RESEARCH COUNTERFACTUAL ONLY.** OPSD provides **2016 cumulative metering** for submetered equipment in a small German industrial/research-institute building. This study differences consecutive meter readings to produce 2016 hourly consumption (kWh), excludes differences with flagged interpolation at either endpoint, and derives a month × weekday/weekend × Europe/Berlin hour average. It places that **historical shape, not actual observed 2025 consumption**, onto 2025 calendar days and prices. No measured 2025 industrial response or customer bill is claimed.',
 '',
 'OPSD valid derived hourly observations: '+bundle.counts.valid_derived_hourly_rows+'. Excluded for flagged interpolation: '+bundle.counts.excluded_interpolated_endpoint+'. 2016 is a leap year. The difference between cumulative readings at t and t+1 is assigned to the interval **starting at t**, not the following hour. Europe/Berlin local days have 23, 24 or 25 hours; the scheduler preserves those time differences instead of assuming uniform local days. The UTC year window contains two **partial Berlin-local boundary days**, which are deliberately excluded from daily scheduling rather than claimed as complete service days.',
 '',
 '## Illustrative constrained scheduling outcomes',
 '',
 '| Contract access | Equipment submeter | Constructed 2025 consumption (kWh) | Shifted energy (kWh) | Gross spot saving (EUR) | Net declared benefit (EUR) |',
 '|---|---|---:|---:|---:|---:|',
 ];
 for(const entry of Object.values(bundle.cases)) for(const result of Object.values(entry.data.scenario_outputs)) out.push(
 '| '+entry.label+' | '+result.channel+' | '+number(result.input_reconstructed_2025_total_energy_kwh)+
 ' | '+number(result.shifted_energy_kwh)+' | '+number(result.wholesale_cost_reduction_eur)+
 ' | '+number(result.net_declared_annual_savings_eur)+' |');
 out.push('',
 '## What the scenarios change',
 '',
 'Twenty percent of the original submeter demand in each eligible donor hour (12:00–20:00 Germany local) is assumed movable earlier by at most four actual elapsed hours, to an eligible earlier hour starting at 08:00 local. The receiving hour cannot exceed 115% of the original local-day submeter peak. Shifts never move across a local day, add electricity consumption, or reschedule an hour that did not exist. Greedy shifting prioritizes larger positive net price differences; it is not a globally optimized or operationally validated schedule. In particular, there is no evidence that the observed compressors or cooling equipment can safely run earlier without production loss.',
 '',
 'The tariff-switch scenarios deliberately separate wholesale commodity value from customer access. A flat retail/industrial energy-price agreement does not transmit the SMARD hourly spread to the customer; zero-pass-through yields no modeled energy saving. Half pass-through, EUR 20/MWh shifting friction, and EUR 50/kW-year incremental peak charge are **numerical what-ifs**, NOT actual negotiated industrial electricity prices or German approved 2029 network charges. The peak charge is applied only to an increase in the modeled *submeter* annual peak; actual grid charging can depend on contracted facility capacity, voltage and system coincidence.',
 '',
 'Germany electricity network reform: Bundesnetzagentur began a consultation on 6 August 2026 for the proposed AgNes general tariff reform. It anticipated a decision late in 2026 and transition in 2029; the draft is NOT presently enacted as a final rule. Source: https://www.bundesnetzagentur.de/SharedDocs/Pressemitteilungen/EN/2026/20260806_Agnes.html . Real industrial pilots do not validate these modeled tariffs.',
 '',
 '## Sources, provenance and reproducibility',
 '',
 '- OPSD, Household Data, release 2020-04-15, CoSSMic, CC BY International, primary original 2016 small-business/research institute meters: https://data.open-power-system-data.org/household_data/2020-04-15 . Publisher notes linear/previous-day filling and interpolation; flagged intervals are removed, but unflagged data limitations can remain.',
 '- Source original 60-minute multichannel CSV is **not committed** (about 15.7MB). Download from the OPSD dataset and reproduce derived cumulative differences using Python scripts/renewables_opsd_extract.py. The local provenance manifest pins full original SHA-256, derivative SHA-256 and all column labels.',
 '- German DE-LU 2025 SMARD hourly day-ahead prices (E3 pinned full-year 8,760-hour archive); the 2016 load pattern is paired against 2025 wholesale observations **across different years as a hypothetical scenario**.',
 '- Run npm run research:europe:industrial-flex, npm run research:europe:industrial-flex-test under Node.js 22, with Python 3.9+ for source re-extraction.',
 '',
 'OPSD derived snapshot SHA-256: '+bundle.measured_source_sha256,
 'SMARD 2025 snapshot SHA-256: '+bundle.price_sha256,
 '',
 '## Explicit exclusion and next evidence gate',
 '',
 'This module is a research-only *technical-potential diagnostic*, not a private investment valuation, realized tariff saving, 2025 actual load, process control proof, representative population inference, avoided congestion/CO2 claim, economic welfare estimate, or verified Policy Lab R4 monetary claim. To promote it, obtain actual contemporary facility intervals, verified controllable-load buffers, qualified retailer price pass-through and grid charges, process opportunity costs and independent observations of the response to incentives.',
 '');
 return out.join('\n');
}
try{
 const base='docs/research/data';
 const [load,loadManifest,market,marketManifest]=await Promise.all([
  readFile(options['load-csv']||base+'/opsd_de_industrial3_2016_hourly.csv','utf8'),
  readFile(options['load-manifest']||base+'/opsd_de_industrial3_2016_manifest.json','utf8'),
  readFile(options['price-csv']||base+'/smard_de_2025_hourly.csv','utf8'),
  readFile(options['price-manifest']||base+'/smard_de_2025_annual_manifest.json','utf8'),
 ]);
 const loadInfo=JSON.parse(loadManifest), priceInfo=JSON.parse(marketManifest);
 const custom=options.assumptions?JSON.parse(await readFile(options.assumptions,'utf8')):{};
 const cases={};
 for(const [key,label,assumptions] of comparisons)
  cases[key]={label,data:analyzeMeasuredIndustrialE4B(load,loadInfo,market,priceInfo,{...custom,...assumptions})};
 const bundle={
  schema:'policylab.renewables_industrial_tariff_counterfactual.v0.1',
  measured_source_sha256:cases.spot.data.measured_source_sha256,
  price_sha256:cases.spot.data.observed_price_sha256,
  counts:loadInfo.counts,cases
 };
 const out=options.out||base+'/europe_de_2016_measured_shape_2025_e4b_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'industrial_flex_results.json'),JSON.stringify(bundle,null,2)+'\n');
 await writeFile(join(out,'industrial_flex_report.md'),report(bundle).trimEnd()+'\n');
 console.log(JSON.stringify({source_measured_hours:loadInfo.counts.valid_derived_hourly_rows,
  matched_2025_spot_hours:cases.spot.data.scenario_outputs.compressor_kwh.observed_2025_price_hours,
  compressor_spot_benefit_eur:cases.spot.data.scenario_outputs.compressor_kwh.net_declared_annual_savings_eur,
  compressor_partial_benefit_eur:cases.partial.data.scenario_outputs.compressor_kwh.net_declared_annual_savings_eur,
  out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
