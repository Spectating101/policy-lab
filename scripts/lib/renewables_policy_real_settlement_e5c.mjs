import {createHash} from 'node:crypto';

const KNOWN_DE_PDF_SHA='a582ff7d91fce66acdf135418e760557a7765ba5a54f51c02c3c8e9ab42ae0e9';
const KNOWN_ES_PDF_SHA='d756df7a71dd3026638426a51058d5252ceb9eacaace967b6708038863c89465';
const REQUIRED=['producer_receipts_eur','auction_energy_mwh','price_exempt_energy_mwh','total_settled_energy_mwh',
  'price_exempt_market_periods','domestic_acquisition_allocation_eur','domestic_acquisition_eligible_demand_mwh'];
const sum=(rows,key)=>rows.reduce((t,r)=>t+r[key],0);
const r=(x)=>Math.round((x+Number.EPSILON)*1e8)/1e8;
function close(actual,expected,tol=0){return Number.isFinite(actual)&&Math.abs(actual-expected)<=tol;}
export function assertE5CRegistry(v) {
 if(v?.schema!=='policylab.europe_2025_actual_support_settlements_e5c.v0.1'||v.frozen_as_of!=='2026-10-19')
  throw new Error('E5c vintage/schema mismatch');
 const sources=v.sources;
 if(sources?.de_tso_annual_pdf?.sha256!==KNOWN_DE_PDF_SHA ||
   sources?.es_omie_annual_pdf?.sha256!==KNOWN_ES_PDF_SHA)
   throw new Error('E5c source PDF fingerprint mismatch; re-check publisher data');
 const g=v.germany_eeg_annual_accounts_2025,s=v.spain_reer_annual_settlement_2025;
 if(g?.period!=='2025'||g.currency!=='EUR'||s?.months?.length!==10)
  throw new Error('Unmatched 2025 source accounting period');
 const f=g.feed_in,p=g.market_premium;
 for(const [val,expected] of [
  [f.solar_electricity_kwh,39078150815],
  [f.solar_feed_in_remuneration_eur,8928349025.53],
  [p.solar_electricity_kwh,23942099936],
  [p.solar_market_premium_eur,1776316928.14],
  [f.all_renewables_feed_in_remuneration_eur,9459423967.75],
  [p.all_renewables_market_premium_eur,8132317940.45],
 ])if(!close(val,expected,0.005))throw new Error('German 2025 TSO accounts source mismatch');
 const a=s.annual_reported;
 for(const [k,val] of Object.entries({
  producer_receipts_eur:1391881,
  auction_energy_mwh:26433,
  price_exempt_energy_mwh:3917,
  total_settled_energy_mwh:30350,
  price_exempt_market_periods:929,
  domestic_acquisition_allocation_eur:-335490,
  domestic_acquisition_eligible_demand_mwh:189443474,
  reported_unit_burden_eur_mwh:0.001771,
 }))if(!close(a?.[k],val,1e-9))throw new Error('OMIE reported annual REER totals mismatch '+k);
 const seen=new Set();
 for(const item of s.months) {
  if(!/^2025-(0[3-9]|1[0-2])$/.test(item.month)||seen.has(item.month))throw new Error('Invalid/duplicate OMIE month');
  seen.add(item.month);
  for(const k of ['producer_income_eur','auction_energy_mwh','market_exempt_energy_mwh','total_settled_energy_mwh','market_exemption_periods','acquisition_demand_mwh']) {
   if(!Number.isInteger(item[k])||item[k]<0)throw new Error('Invalid OMIE month category '+k);
  }
  if(!Number.isInteger(item.acquisition_unit_allocation_eur))throw new Error('Invalid monthly counterparty signed allocation');
  if(Math.abs(item.auction_energy_mwh+item.market_exempt_energy_mwh-item.total_settled_energy_mwh)>1)
   throw new Error('OMIE row energy reconciliation failed');
  if(Math.abs(-item.acquisition_unit_allocation_eur/item.acquisition_demand_mwh-item.reported_unit_cost_eur_mwh)>1e-6)
   throw new Error('OMIE row demand cost denominator mismatch');
 }
 const mapped={
  producer_receipts_eur:'producer_income_eur',auction_energy_mwh:'auction_energy_mwh',
  price_exempt_energy_mwh:'market_exempt_energy_mwh',total_settled_energy_mwh:'total_settled_energy_mwh',
  price_exempt_market_periods:'market_exemption_periods',
  domestic_acquisition_allocation_eur:'acquisition_unit_allocation_eur',
  domestic_acquisition_eligible_demand_mwh:'acquisition_demand_mwh',
 };
 for(const [annual,month] of Object.entries(mapped)){
  if(!close(sum(s.months,month),a[annual],['producer_receipts_eur','total_settled_energy_mwh'].includes(annual)?1:0))
   throw new Error('OMIE monthly rows inconsistent with reported annual '+annual);
 }
 if(v.germany_federal_budget_2025?.published_rounded_all_renewables_eeg_subsidy_billion_eur!==16.5||
    !v.germany_federal_budget_2025.source_url.includes('bundesfinanzministerium.de'))
    throw new Error('Germany budget context cannot be stated without official evidence');
 if(v.classification_constraints.length<5)throw new Error('E5c scope and non-claims were omitted');
 return true;
}
export function summarizeE5C(v){
 assertE5CRegistry(v);
 const g=v.germany_eeg_annual_accounts_2025,s=v.spain_reer_annual_settlement_2025;
 const f=g.feed_in,p=g.market_premium,a=s.annual_reported;
 const fundingOfSolar=f.solar_feed_in_remuneration_eur+p.solar_market_premium_eur;
 const supportedSolar=f.solar_electricity_kwh+p.solar_electricity_kwh;
 const monthly=s.months.map((x)=>({
  month:x.month,
  auction_eligible_energy_mwh:x.auction_energy_mwh,
  market_exempt_energy_mwh:x.market_exempt_energy_mwh,
  settled_total_energy_mwh:x.total_settled_energy_mwh,
  generator_receipt_eur:x.producer_income_eur,
  acquisition_allocation_eur:x.acquisition_unit_allocation_eur,
  quoted_demand_burden_eur_mwh:x.reported_unit_cost_eur_mwh,
  positive_acquisition_deficit:x.acquisition_unit_allocation_eur<0,
 }));
 return {
  schema:'policylab.europe_e5c_payment_scope_reconciliation.v0.1',
  year:2025,
  source_digest_sha256:createHash('sha256').update(JSON.stringify(v)).digest('hex'),
  germany_solar_2025:{
   feed_in_payment_eur:r(f.solar_feed_in_remuneration_eur),
   feed_in_eligible_energy_mwh:r(f.solar_electricity_kwh/1000),
   feed_in_average_remuneration_eur_per_eligible_mwh:r(1000*f.solar_feed_in_remuneration_eur/f.solar_electricity_kwh),
   market_premium_payment_eur:r(p.solar_market_premium_eur),
   market_premium_eligible_energy_mwh:r(p.solar_electricity_kwh/1000),
   market_premium_average_only_eur_per_eligible_mwh:r(1000*p.solar_market_premium_eur/p.solar_electricity_kwh),
   two_reported_categories_solar_total_eur:r(fundingOfSolar),
   two_reported_categories_energy_mwh:r(supportedSolar/1000),
   other_renewable_support_categories_excluded_from_solar_sum:true,
   gross_support_payment_scope:'All four TSO 2025 EEG solar feed-in and market premium categories, including legacy cohorts; NOT asset profitability nor net federal financing',
  },
  germany_eeg_federal_financing_context:{
   approximate_federal_budget_all_EEG_billion_eur:v.germany_federal_budget_2025.published_rounded_all_renewables_eeg_subsidy_billion_eur,
   fiscal_source:v.germany_federal_budget_2025.source_url,
   funding_year:2025,
   separate_scope:'Rounded federal-budget cash financing of all EEG, not reconciled to EEG 2025 eligible-solar support categories or this report as double entry',
  },
  spain_reer_2025:{
   auction_energy_mwh:a.auction_energy_mwh,
   price_exempt_energy_mwh:a.price_exempt_energy_mwh,
   total_settled_energy_mwh:a.total_settled_energy_mwh,
   producer_reer_income_eur:a.producer_receipts_eur,
   acquisition_unit_allocated_deficit_eur:-a.domestic_acquisition_allocation_eur,
   acquiring_unit_apportionment_energy_mwh:a.domestic_acquisition_eligible_demand_mwh,
   reported_burden_eur_per_acquisition_mwh:a.reported_unit_burden_eur_mwh,
   calculated_burden_eur_per_acquisition_mwh:r(-a.domestic_acquisition_allocation_eur/a.domestic_acquisition_eligible_demand_mwh),
   monthly_with_acquisition_deficit:monthly.filter(x=>x.positive_acquisition_deficit).length,
   monthly_with_acquisition_surplus:monthly.filter(x=>!x.positive_acquisition_deficit).length,
   settlement_operator:'OMIE',
   scope:'REER first operating facilities settled from 15 March 2025; NOT Spain all renewable subsidies, state spending or retail customer bills',
  },
  monthly_spain:monthly,
  comparison_admissibility:{
   same_calendar_year:true,
   same_energy_cohorts:false,
   same_remuneration_mechanism:false,
   same_financing_counterparty:false,
   observed_individual_customer_bills:false,
   matched_eur_per_mwh_policy_efficiency_ranking:false,
   primary_evidence_reconciliation_status:'SUPPORTED_WITH_DIFFERENT_EVIDENCE_SCOPES',
  },
  no_claims:v.classification_constraints,
 };
}
