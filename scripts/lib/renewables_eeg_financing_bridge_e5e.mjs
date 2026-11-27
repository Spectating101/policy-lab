/** Compare the cash-basis EnFG EEG account to later 2025 technology-recipient
 * categories. All stored monetary amounts are INTEGER EUR CENTS.
 * Do not infer a solar tax allocation from all-technology federal transfers.
 */
export const EXPECTED_EEG_ACCOUNT={
 federal_government_contribution:1648783945695,
 eeg_market_sales_revenue:225089155160,
 all_income_total:2039228284080,
 primary_eeg_support_outlays:1851261395602,
 all_expense_total:1956445267592,
 monthly_net_account_movement:82783016488,
};
const moneyCent=(n)=>Number.isSafeInteger(n);
const guard=(cond,m)=>{if(!cond)throw Error('E5e cash-bridge verification: '+m)};
const sum=(ns)=>ns.reduce((a,b)=>a+b,0);
const close=(a,b,t=2)=>Number.isFinite(a)&&Math.abs(a-b)<=t;
export function validateAccount(v,e5c,e5d){
 guard(v?.schema==='policylab.de_2025_eeg_tso_account_federal_financing_e5e.v0.1','Wrong cash bridge version');
 guard(v.frozen_at==='2026-10-20','Wrong case time');
 guard(v.source?.sha256==='2430842aab15715fb3378ea0b1cf55fac2df10e6c9a404c009ec007e06662016','Account primary PDF fingerprint mismatch');
 guard(v.source?.url?.startsWith('https://www.netztransparenz.de/')&&v.source?.as_of==='2025-12-31','Wrong publisher/period');
 guard(v.reporting_basis.includes('all supported technologies'),'All-technology EEG account scope removed');
 guard(v.monthly_keys?.length===12,'EEG 12 months required');
 guard(v.monthly_keys.every((key,i)=>key==='2025-'+String(i+1).padStart(2,'0')),'Months not 2025-Jan to Dec');
 guard(Object.keys(v.lines).sort().join()===Object.keys(EXPECTED_EEG_ACCOUNT).sort().join(),'EEG account categories changed');
 for(const [k,n] of Object.entries(EXPECTED_EEG_ACCOUNT)){
  const line=v.lines[k];
  guard(line&&moneyCent(line.annual_eur_cents)&&line.annual_eur_cents===n,'Published EEG account total mismatch '+k);
  guard(line.monthly_eur_cents?.length===12&&line.monthly_eur_cents.every(moneyCent),'Monthly values missing/invalid '+k);
  guard(Math.abs(sum(line.monthly_eur_cents)-line.annual_eur_cents)<=12,'Month-to-year sum not reconciled '+k);
 }
 const entries=v.lines;
 const monthly=[];
 for(let i=0;i<12;i++){
  const rev=entries.all_income_total.monthly_eur_cents[i],exp=entries.all_expense_total.monthly_eur_cents[i];
  const net=entries.monthly_net_account_movement.monthly_eur_cents[i];
  guard(rev-exp===net,'EEG monthly double-entry accounts do not balance for '+(i+1));
  monthly.push({
   month:v.monthly_keys[i],
   federal_receipts_eur_cents:entries.federal_government_contribution.monthly_eur_cents[i],
   electricity_market_sales_eur_cents:entries.eeg_market_sales_revenue.monthly_eur_cents[i],
   total_eeg_cash_income_eur_cents:rev,
   direct_eeg_support_outflow_eur_cents:entries.primary_eeg_support_outlays.monthly_eur_cents[i],
   total_eeg_cash_expense_eur_cents:exp,
   net_cashflow_eur_cents:net,
  });
 }
 const gross=entries.all_income_total.annual_eur_cents,
   out=entries.all_expense_total.annual_eur_cents,
   gov=entries.federal_government_contribution.annual_eur_cents,
   market=entries.eeg_market_sales_revenue.annual_eur_cents,
   principal=entries.primary_eeg_support_outlays.annual_eur_cents,
   otherCashIn=gross-gov-market,otherCashOut=out-principal,
   net=gross-out;
 guard(otherCashIn>0&&otherCashOut>0,'Accounting residual categories have invalid signs');
 guard(net===entries.monthly_net_account_movement.annual_eur_cents,'2025 income minus expenditures is not EEG account annual movement');
 guard(v.account_opening_2024_year_end_eur_cents===71149187906,'Opening account December 2024 changed');
 guard(v.account_dec_2025_book_balance_eur_cents===153932204394,'EEG closing book account amount changed');
 guard(v.account_opening_2024_year_end_eur_cents+net===v.account_dec_2025_book_balance_eur_cents,'Opening + annual movement != closing');
 const corr=v.prior_year_account_corrections_eur_cents;
 guard(moneyCent(corr?.income_adjustment)&&corr.income_adjustment===27514826,'Prior-year income correction');
 guard(moneyCent(corr?.expense_adjustment)&&corr.expense_adjustment===-40579952,'Prior-year expense correction');
 guard(corr.net_adjustment===corr.income_adjustment-corr.expense_adjustment,'Net correction arithmetic');
 guard(corr.not_2025_monthly_operations===true,'Prior-year correction cannot be called 2025 cash-flow operations');
 guard(v.account_dec_2025_book_balance_eur_cents+corr.net_adjustment===v.account_post_correction_balance_eur_cents,'Restated account closing mismatch');
 guard(v.account_post_correction_balance_eur_cents===154000299172,'Restated EEG December 2025 cash balance changed');
 guard(v.federal_finance_ministry_rounding_check?.reported_official_2025_federal_eeg_outlay_billion_eur===16.5,'BMF rounded 2025 support source changed');
 guard(Math.round((gov/1e11)*10)/10===16.5,'TSO observed federal transfer does not round to BMF EUR16.5bn');
 guard(v.federal_finance_ministry_rounding_check.not_taxpayer_group_incidence===true,'No taxpayer incidence can be inferred');
 const historical=e5c?.germany_eeg_annual_accounts_2025;
 const workbook=e5d?.tables;
 guard(historical&&workbook?.length===5,'Existing original 2025 technology evidence not provided');
 const annualFeed=Math.round(historical.feed_in.all_renewables_feed_in_remuneration_eur*100);
 const annualPremium=Math.round(historical.market_premium.all_renewables_market_premium_eur*100);
 guard(annualFeed===945942396775 && annualPremium===813231794045,'Four TSO later recipient-vintage annual totals changed');
 const laterYearSum=annualFeed+annualPremium;
 guard(workbook.find(x=>x.section==='feed_in_remuneration_eur')?.all_technology_reported_total===historical.feed_in.all_renewables_feed_in_remuneration_eur,'Official PDF/XLSX cash category row differed');
 guard(workbook.find(x=>x.section==='market_premium_payment_eur')?.all_technology_reported_total===historical.market_premium.all_renewables_market_premium_eur,'Official PDF/XLSX market premium category row differed');
 guard(laterYearSum===v.e5c_annual_2025_technology_payment_context.technology_two_categories_total_eur_cents,
   'E5c later report annual two-category total changed');
 guard(v.e5c_annual_2025_technology_payment_context.account_primary_eeg_outlays_minus_annual_two_categories_eur_cents===principal-laterYearSum,
   'E5e-vs-E5c financial scope residual changed');
 guard(v.warnings?.length>=5&&v.warnings.some(x=>x.includes('NOT an identified transfer')||x.includes('NOT an identified')),'Non-identification scope blocker missing');
 return {
  schema:'policylab.de_2025_eeg_account_financing_summary_e5e.v0.1',
  period:'2025',primary_source_sha256:v.source.sha256,
  all_technology_eeg_2025:{
   federal_cash_in_eur_cents:gov,
   eeg_electricity_market_sales_eur_cents:market,
   other_recorded_income_eur_cents:otherCashIn,
   cash_receipts_eur_cents:gross,
   principal_support_cash_expenses_eur_cents:principal,
   other_recorded_expense_eur_cents:otherCashOut,
   cash_expenses_eur_cents:out,
   net_account_movement_eur_cents:net,
   opening_balance_before_audit_adjustments_eur_cents:v.account_opening_2024_year_end_eur_cents,
   closing_balance_before_audit_adjustments_eur_cents:v.account_dec_2025_book_balance_eur_cents,
   prior_year_adjustments_eur_cents:corr.net_adjustment,
   closing_balance_after_audit_adjustments_eur_cents:v.account_post_correction_balance_eur_cents,
  },
  monthly,
  cross_report_scope_gap:{
   later_four_TSO_2025_all_technology_feed_in_plus_market_premium_eur_cents:laterYearSum,
   early_2025_EEG_account_principal_support_outlays_eur_cents:principal,
   early_cash_outlays_minus_later_category_reports_eur_cents:principal-laterYearSum,
   status:'UNALLOCATED_DIFFERENT_REPORT_VINTAGE_BASIS_AND_CATEGORY_SCOPE_NOT_IDENTIFIED_BENEFICIARY',
   reconciliation_is_complete:false,
  },
  source_classification:'OFFICIAL_2025_EEG_ACCOUNT_CASHFLOW_PRIMARY_SOURCE_INDEPENDENT_OF_LATER_TECH_RECIPIENT_REPORT',
  bmf_rounded_cross_source_agreement:'2025 16.488bn TSO federal cash receipts round to official 16.5bn federal budget EEG expenditure',
  final_tax_incidence_measured:false,
  retail_tariff_pass_through_measured:false,
  causal_welfare_impacts_measured:false,
 };
}
