import {analyzeObservedMarket,parseHourlyMarketCsv,sha256,round} from './renewables_economics.mjs';

const EXPECTED_2025_SHA='0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6';
const ensure=(v,msg)=>{if(!v)throw new Error('E6a observed solar capture audit: '+msg);};
const bins=[
 {name:'negative',test:p=>p<0},
 {name:'zero_to_25',test:p=>p>=0&&p<25},
 {name:'25_to_50',test:p=>p>=25&&p<50},
 {name:'50_to_100',test:p=>p>=50&&p<100},
 {name:'100_plus',test:p=>p>=100},
];
function blank(){
 return {hours:0,negative_price_hours:0,zero_price_hours:0,price_sum:0,
  energy_mwh:0,energy_negative_price_mwh:0,negative_price_value_eur:0,
  energy_weighted_market_value_eur:0,positive_price_value_eur:0};
}
function update(acc,r){
 const p=r.price_eur_mwh,q=r.solar_generation_mwh;
 acc.hours++;acc.price_sum+=p;acc.energy_mwh+=q;
 acc.energy_weighted_market_value_eur+=p*q;
 if(p<0){acc.negative_price_hours++;acc.energy_negative_price_mwh+=q;acc.negative_price_value_eur+=p*q;}
 else {acc.positive_price_value_eur+=p*q;if(p===0)acc.zero_price_hours++;}
}
function finalize(a){
 const {hours,energy_mwh:q}=a;
 const average=hours?a.price_sum/hours:null, capture=q>0?a.energy_weighted_market_value_eur/q:null;
 const pvWithoutNegative=q-a.energy_negative_price_mwh;
 return {
  hours:a.hours,
  negative_price_hours:a.negative_price_hours,
  negative_price_hour_fraction:hours?round(a.negative_price_hours/hours):null,
  pv_generation_mwh:round(q),
  pv_energy_negative_price_mwh:round(a.energy_negative_price_mwh),
  negative_price_pv_energy_fraction:q>0?round(a.energy_negative_price_mwh/q):null,
  average_day_ahead_eur_mwh:average===null?null:round(average),
  pv_weighted_market_price_eur_mwh:capture===null?null:round(capture),
  pv_capture_ratio:capture===null||Math.abs(average)<1e-12?null:round(capture/average),
  wholesale_price_times_pv_energy_eur:round(a.energy_weighted_market_value_eur),
  negative_price_pv_energy_market_value_eur:round(a.negative_price_value_eur),
  nonnegative_hour_pv_energy_market_value_eur:round(a.positive_price_value_eur),
  pv_energy_in_nonnegative_hours_mwh:round(pvWithoutNegative),
  ex_post_pv_weighted_price_nonnegative_only_eur_mwh:pvWithoutNegative>0?round(a.positive_price_value_eur/pvWithoutNegative):null,
 };
}
function groupRows(rows,fn){
 const grouped=new Map();
 for(const r of rows){
  const k=fn(r);
  if(!grouped.has(k))grouped.set(k,blank());
  update(grouped.get(k),r);
 }
 return Object.fromEntries([...grouped.entries()].map(([k,v])=>[k,finalize(v)]));
}
export function assessObservedSolar2025(csv,manifest){
 ensure(manifest?.schema==='policylab.smard_annual_snapshot.v0.1'&&manifest.year===2025,'Wrong annual snapshot or date');
 ensure(manifest.row_count===8760&&manifest.csv_sha256===EXPECTED_2025_SHA,'Input original 2025 SMARD manifest fingerprint changed');
 ensure(sha256(csv)===EXPECTED_2025_SHA,'Hourly solar/market source file altered');
 ensure(manifest.period_start_inclusive_utc==='2025-01-01T00:00:00.000Z'&&manifest.period_end_exclusive_utc==='2026-01-01T00:00:00.000Z','Wrong UTC year coverage');
 ensure(manifest.market_price_series.includes('4169')&&manifest.solar_generation_series.includes('4068'),'Expected actual DE-LU price and DE PV');
 const rows=parseHourlyMarketCsv(csv);
 ensure(rows.length===8760&&rows[0].timestamp_utc==='2025-01-01T00:00:00.000Z'
  &&rows.at(-1).timestamp_utc==='2025-12-31T23:00:00.000Z','Incomplete observed 2025 series');
 const a=blank();const buckets=Object.fromEntries(bins.map(b=>[b.name,blank()]));
 for(const r of rows){
  update(a,r);
  const bin=bins.find(b=>b.test(r.price_eur_mwh));ensure(bin,'A source price interval was unclassified');
  update(buckets[bin.name],r);
 }
 const annual=finalize(a);
 const months=groupRows(rows,r=>r.timestamp_utc.slice(0,7));
 const quarters=groupRows(rows,r=>'Q'+(Math.floor((Number(r.timestamp_utc.slice(5,7))-1)/3)+1));
 const segments=Object.fromEntries(Object.entries(buckets).map(([k,v])=>[k,finalize(v)]));
 const checkObserved=analyzeObservedMarket(rows);
 ensure(checkObserved.negative_price_hours===annual.negative_price_hours,'Independent negative-price hour baseline does not match');
 ensure(Math.abs(checkObserved.generation_weighted_solar_capture_eur_mwh-annual.pv_weighted_market_price_eur_mwh)<1e-7,'Independent weighted-market capture does not match');
 ensure(Object.values(months).reduce((n,v)=>n+v.hours,0)===8760,'Monthly hours lost');
 ensure(Object.values(segments).reduce((n,v)=>n+v.hours,0)===8760,'Price bins do not partition all observed hours');
 ensure(Math.abs(annual.wholesale_price_times_pv_energy_eur-annual.negative_price_pv_energy_market_value_eur-annual.nonnegative_hour_pv_energy_market_value_eur)<0.001,'Positive/negative weighted-value identity fails');
 const observability={
  source_classification:'OBSERVED_HOURLY_SMARD_PV_AND_DAY_AHEAD_PRICE',
  unit_price:'EUR_per_MWh',unit_pv_energy:'MWh_in_hour',
  pricing_zone:'DE-LU',pv_generation_zone:'DE',
  source_sha256:EXPECTED_2025_SHA,
  market_value_definition:'SUM(price_hour * reported_PV_energy_hour), a WEIGHTED WHOLESALE EXPOSURE not observed revenue received or a monetary transfer',
  ex_post_nonnegative_filter:'POST_HOC_ACCOUNTING_FILTER_ONLY; no physical curtailment, market-price feedback, subsidy eligibility or achieved plant revenue claim',
  all_installations_pooled:true,recipient_contract_terms_observed:false,
  intra_hour_prices_or_15_min_settlement: 'NOT_ASSESSED',
  grid_constraint_curtailment_measured:false,
  generation_below_self_consumption_excluded:true,
  source_published_revisions_may_differ:true,
  causal_marginal_capture_as_capacity_grows_identified:false,
 };
 return {
  schema:'policylab.de_2025_public_solar_capture_e6a.v0.1',
  source:observability,
  year:2025,
  annual,
  by_utc_calendar_month:months,
  by_utc_quarter:quarters,
  by_wholesale_price_band:segments,
  ex_post_screening_not_dispatch:{
   amount_of_pv_energy_that_would_be_omitted_mwh:annual.pv_energy_negative_price_mwh,
   pv_energy_share_omitted:annual.negative_price_pv_energy_fraction,
   signed_negative_hour_market_valuation_eur:annual.negative_price_pv_energy_market_value_eur,
   no_price_or_supply_curve_response_modeled:true,
   not_an_achievable_profit_or_welfare_gain:true,
  },
  next_testable_question:'Compare same 2024 and 2025 price+PV hourly definitions and control for price regime/weather/capacity; avoid inferring marginal deployment welfare from calendar-year coincidence',
  limits:[
   'PV wholesale-weighted value is NOT the revenue physically collected under FIT, MP, CfD, PPA, subsidy, self-consumption or retail contracts.',
   'SMARD German PV generation joined to Germany-Luxembourg day-ahead bidding zone, a geographical scope mismatch.',
   'Negative-price hours do not prove actual curtailment, negative compensation, or physical energy wasted. Technology/age-specific EEG contracts differ.',
   '2025 hourly prices are endogenous to generation, interconnection, weather, load and flexibility; this is descriptive not causal evidence.',
   'Solar actual generation, not weather-adjusted potential generation; it excludes production that never entered the generation series.',
   'Post-hoc removing negative-price hours does not model price feedback, displaced generation, carbon effects, dispatch response or opportunity costs.',
   'Annual statistics cannot establish lifetime project finance, future revenue forecasts, national policy efficiency, or final payer/taxpayer incidence.',
  ],
 };
}
