import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {assessObservedSolar2025} from './lib/renewables_solar_capture_e6a.mjs';
const options=Object.fromEntries(process.argv.slice(2).map(s=>{
 const m=/^--([a-z-]+)=(.+)$/.exec(s);if(!m)throw Error('Expected --key=value');
 return [m[1],m[2]];
}));
const money=(x)=>x.toLocaleString('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
const percent=x=>(x*100).toFixed(2)+'%';
const TWH=x=>(x/1e6).toFixed(3);
function report(v){
 const a=v.annual;
 const lines=[
 '# E6a — Actual 2025 German photovoltaic wholesale-value exposure',
 '',
 '**Observed public 8,760-hour Bundesnetzagentur/SMARD data. Descriptive, noncausal, and NOT generator bank receipts.**',
 '',
 'The year-long 2025 SMARD feed provides actual German PV generation (SMARD 4068 DE) and day-ahead price (SMARD 4169 DE-LU) for every UTC hour. The price and generation have related but **not identical geographical coverage**, and both may be revised after publication. Original observation snapshot SHA-256 '+v.source.source_sha256+'.',
 '',
 '## Main 2025 numerical finding',
 '',
 '| System measure | Value |',
 '|---|---:|',
 '| Yearly hours of observed source | '+a.hours.toLocaleString()+' |',
 '| Average day-ahead price | €'+money(a.average_day_ahead_eur_mwh)+'/MWh |',
 '| PV-generation-weighted day-ahead price | **€'+money(a.pv_weighted_market_price_eur_mwh)+'/MWh** |',
 '| PV capture price / average price | **'+percent(a.pv_capture_ratio)+'** |',
 '| PV grid-reporting total in analyzed hourly snapshot | '+TWH(a.pv_generation_mwh)+' TWh |',
 '| Day-ahead negative-price hours | '+a.negative_price_hours.toLocaleString()+' ('+percent(a.negative_price_hour_fraction)+') |',
 '| PV electricity generated during negative-price hours | '+TWH(a.pv_energy_negative_price_mwh)+' TWh |',
 '| Share of PV source energy in those hours | **'+percent(a.negative_price_pv_energy_fraction)+'** |',
 '| Ex-post negative-hour PV × price exposure | €'+money(a.negative_price_pv_energy_market_value_eur)+' |',
 '',
 'Hourly price exposure is Σ(hourly day-ahead € per MWh × actual hourly German solar MWh), not sale proceeds, subsidies, customer bills or the cash economics of individual plants.',
 '',
 '## Seasonal decomposition (UTC month)',
 '',
 '| UTC month | Negative-price hours | PV energy TWh | PV energy in negative hours | PV capture €/MWh | Average market €/MWh |',
 '|---|---:|---:|---:|---:|---:|',
 ...Object.entries(v.by_utc_calendar_month).map(([k,m])=>
  '| '+k+' | '+m.negative_price_hours+' | '+TWH(m.pv_generation_mwh)+' | '+percent(m.negative_price_pv_energy_fraction)+' | '+money(m.pv_weighted_market_price_eur_mwh)+' | '+money(m.average_day_ahead_eur_mwh)+' |'),
 '',
 '## Wholesale-price condition — partition of the same source hours',
 '',
 '| Price band | Hours | PV energy TWh | Source PV×price market exposure (€) |',
 '|---|---:|---:|---:|',
 ...Object.entries(v.by_wholesale_price_band).map(([k,m])=>'| '+k+' | '+m.hours+' | '+TWH(m.pv_generation_mwh)+' | '+money(m.wholesale_price_times_pv_energy_eur)+' |'),
 '',
 '## Why this matters — and why it cannot be used as a financial claim',
 '',
 'Negative wholesale prices occupied only '+percent(a.negative_price_hour_fraction)+' of hours, but represented '+percent(a.negative_price_pv_energy_fraction)+' of the measured PV energy volume. This is a **generation-price coincidence measurement**, indicating solar market-value concentration risk and helping frame flexibility research. It does **not** prove the incremental cost of another PV installation or a causal relationship between solar penetration and price.',
 '',
 'A simple ex-post screen dropping every PV MWh during negative-price hours would omit '+TWH(v.ex_post_screening_not_dispatch.amount_of_pv_energy_that_would_be_omitted_mwh)+' TWh of electricity and mechanically remove €'+money(Math.abs(v.ex_post_screening_not_dispatch.signed_negative_hour_market_valuation_eur))+' of negative signed market valuation. This is **only an accounting thought experiment at fixed historical prices**. It is *not* dispatchable storage, wind/PV curtailment actually observed, a realizable profit opportunity, or society saving those euros. Any such action changes system-wide output and potentially prices and creates energy-opportunity costs.',
 '',
 'Crucially, the 2025 German market statistic can be cross-checked with the Bundesnetzagentur’s official annual report: it published **573 negative-price hours**, an average 2025 day-ahead price around €89.32/MWh, and **about 74.1 TWh** of PV grid feed-in, while this separately frozen API vintage contains '+TWH(a.pv_generation_mwh)+' TWh. The small difference reflects potentially differing source vintages/coverage and must not be artificially normalized away. Official report: https://www.bundesnetzagentur.de/SharedDocs/Pressemitteilungen/EN/2026/20260104_SMARD.html',
 '',
 '## Existing cross-country comparison restriction',
 '',
 'E2 already examined **June 2025 Germany versus Spain** and found that the Spanish market capture comparison uses Fraunhofer Energy-Charts *aggregate solar*, not independently verified PV-only, and covers only one month. We therefore **do not** compare 2025 full-year German PV capture against a June Spanish figure or infer market design causality. A later Spain 2025 full-year same-definition study is a separate data-sourcing gate.',
 '',
 '## Source replay, data and verification',
 '',
 '- Inputs: docs/research/data/smard_de_2025_hourly.csv and smard_de_2025_annual_manifest.json (source-pinned 8,760 UTC hours).',
 '- Calculations: scripts/lib/renewables_solar_capture_e6a.mjs, runner scripts/renewables_solar_capture_e6a.mjs.',
 '- Output JSON: docs/research/data/europe_de_2025_e6a_capture_outputs/solar_capture_2025.json, this report beside it.',
 '- Tests include record validity, strict SHA-256, full UTC hour continuity, independent capture/stat checks, source bounds, partition closure and explicit non-inferences.',
 '',
 '    npm run research:europe:solar-capture',
 '    npm run research:europe:solar-capture-test',
 '',
 '**No §51 EEG subsidy entitlement, dispatch, plant-level realized financial return, additionality, carbon impact, market-price causation, or R4 monetary claim is established.** The frozen source data, while real 2025 observations, are not a market-equilibrium simulator.',
 ];
 return lines.join('\n');
}
try{
 const csv=await readFile(options.csv||'docs/research/data/smard_de_2025_hourly.csv','utf8');
 const manifest=JSON.parse(await readFile(options.manifest||'docs/research/data/smard_de_2025_annual_manifest.json','utf8'));
 const result=assessObservedSolar2025(csv,manifest);
 const out=options.out||'docs/research/data/europe_de_2025_e6a_capture_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'solar_capture_2025.json'),JSON.stringify(result,null,2)+'\n');
 await writeFile(join(out,'solar_capture_report.md'),report(result).trimEnd()+'\n');
 console.log(JSON.stringify({hours:result.annual.hours,pv_energy_mwh:result.annual.pv_generation_mwh,
  mean_eur_mwh:result.annual.average_day_ahead_eur_mwh,capture_eur_mwh:result.annual.pv_weighted_market_price_eur_mwh,
  pv_negative_price_energy_fraction:result.annual.negative_price_pv_energy_fraction,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
