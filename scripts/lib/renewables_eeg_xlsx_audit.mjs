import {createHash} from 'node:crypto';
const nearly=(a,b,t=0.01)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=t;
const ensure=(x,message)=>{if(!x)throw Error('EEG primary-source audit: '+message);};
export const EEG_EXPECTED={
 feed_in_eligible_kwh:[39078150815,42682719294,'kWh'],
 feed_in_remuneration_eur:[8928349025.53,9459423967.75,'EUR'],
 market_premium_payment_eur:[1776316928.14,8132317940.45,'EUR'],
 market_premium_eligible_kwh:[23942099936,164889717134,'kWh'],
 other_direct_marketing_kwh:[5885544088,33916865621,'kWh'],
};
export function validateEEGWorkbookAudit(v,e5c){
 ensure(v?.schema==='policylab.germany_2025_eeg_workbook_primary_source_reconciliation.v0.1','source audit schema mismatch');
 ensure(v.as_of_date==='2026-10-20','audit date drift');
 ensure(v.workbook_sha256===e5c?.sources?.de_tso_annual_xlsx_cross_reference?.sha256,'Source workbook hash inconsistent with E5c original');
 ensure(v.pdf_sha256===e5c?.sources?.de_tso_annual_pdf?.sha256,'Source PDF hash inconsistent with E5c original');
 ensure(v.workbook_sheet_count===10,'Missing original workbook tabs');
 ensure(v.validation_cells===275,'XLSX↔PDF numeric check count incomplete');
 ensure(v.maximum_unrounded_xlsx_vs_pdf_difference<.01,'XLSX numeric cache / printed PDF precision disagreement');
 ensure(v.tables?.length===5,'All five core EEG categories required');
 const found=new Set();
 let operatorChecks=0;
 for(const row of v.tables){
  ensure(Object.hasOwn(EEG_EXPECTED,row.section)&&!found.has(row.section),'Unexpected or repeated EEG category');
  found.add(row.section);
  const [expected,all,units]=EEG_EXPECTED[row.section];
  ensure(row.units===units,'EEG category units mismatch');
  ensure(nearly(row.solar_reported_total,expected,.005)&&nearly(row.all_technology_reported_total,all,.005),
   'Solar or other-renewables 2025 total mismatch '+row.section);
  ensure(row.solar_column==='H'&&row.checked_operator_and_total_rows===5&&row.technology_columns_plus_all===8,
   'Incomplete four-TSO technology-cell evidence '+row.section);
  ensure(row.per_transmission_operator_solar?.length===5,'Incomplete regional EEG values '+row.section);
  const names=['50Hertz','Amprion','TenneT','TransnetBW','Summe'];
  for(const [i,regional] of row.per_transmission_operator_solar.entries()){
   ensure(regional.transmission_operator===names[i],'TSO order mismatch '+row.section);
   ensure(nearly(regional.pdf_reported_solar,regional.xlsx_cached_solar,.005),'Regional XLSX/PDF mismatch '+row.section+' '+names[i]);
   operatorChecks++;
  }
  ensure(nearly(row.per_transmission_operator_solar.slice(0,4).reduce((s,r)=>s+r.pdf_reported_solar,0),
    row.solar_reported_total,.03),'Regional solar values do not sum '+row.section);
 }
 ensure(v.additional_cross_tab_checks?.length===5,'Missing all-technology summary-sheet checks');
 ensure(nearly(v.solar_other_direct_marketing_mwh,5885544.088,1e-8),'Misstated unsupported other-marketing volume');
 const g=e5c.germany_eeg_annual_accounts_2025;
 ensure(nearly(g.feed_in.solar_electricity_kwh,EEG_EXPECTED.feed_in_eligible_kwh[0],.005),
   'E5c expected feed-in kWh changed');
 ensure(nearly(g.feed_in.solar_feed_in_remuneration_eur,EEG_EXPECTED.feed_in_remuneration_eur[0],.005),
   'E5c expected feed-in support changed');
 ensure(nearly(g.market_premium.solar_electricity_kwh,EEG_EXPECTED.market_premium_eligible_kwh[0],.005),
   'E5c expected market-premium kWh changed');
 ensure(nearly(g.market_premium.solar_market_premium_eur,EEG_EXPECTED.market_premium_payment_eur[0],.005),
   'E5c expected market-premium EUR changed');
 ensure(v.scope_limitations.some(x=>x.includes('not establish national physical injected PV generation')||x.includes('physical national injected generation total')),
  'Scope blocker for nominal category sums removed');
 return {schema:'policylab.eeg_xlsx_cross_source_review_summary.v0.1',
  reporting_year:2025,original_official_xlsx_sha256:v.workbook_sha256,
  original_official_pdf_sha256:v.pdf_sha256,
  confirmed_comparison_numeric_checks:v.validation_cells,
  categories:found.size,regional_solar_cells_reviewed:operatorChecks,
  other_direct_marketing_solar_mwh:v.solar_other_direct_marketing_mwh,
  feed_in_solar_payment_eur:g.feed_in.solar_feed_in_remuneration_eur,
  market_premium_only_solar_eur:g.market_premium.solar_market_premium_eur,
  comparison_result:'PINNED_2025_OFFICIAL_PDF_XLSX_AGREE_FOR_275_CHECKS',
  source_certification:'INTERNAL_STRUCTURAL_CROSS_SOURCE_REPRODUCTION_NOT_EXTERNAL_FINANCIAL_AUDIT',
  scope_gates:{
   claims_actual_new_solar_project_cost:false,
   claims_all_physical_solar_grid_injection:false,
   claims_entire_german_solar_revenue:false,
   claims_net_eeg_federal_budget:false,
   per_payer_or_taxpayer_cost:false,
   reconciled_2025_gross_support_categories:true,
  }};
}
