// Source-certified German 2025 EEG entitlements and §20 corrections,
// contrasted with E5e early cash-account payments. Euros in integer cents.
const names=['feed_in_remuneration','market_premium','tenant_solar','flexibility','municipal_participation','project_security','penalty_claims','avoided_grid_fees'];
const signs=[1,1,1,1,1,1,-1,-1];
const base=[945942396775,813231794045,77099626,18080570813,3583288108,824645416,3389748557,24526177434];
const correction=[17868844725,6156323382,16397114,501568973,536716662,130335615,-76717575,219269075];
const require_=(x,m)=>{if(!x)throw Error('E5f provenance gate: '+m)};
const net=row=>names.reduce((s,k,i)=>s+signs[i]*row.categories_eur_cents[k],0);
export function validateE5f(v,e5e,e5d){
 require_(v?.schema==='policylab.de_eeg_2025_adjustment_crosswalk_e5f.v0.1','schema');
 require_(v.annual_report_published==='2026-09-04'&&v.early_account_snapshot_as_of==='2025-12-31','report vintages');
 require_(v.source_annual_pdf_sha256===e5d?.pdf_sha256&&v.source_annual_xlsx_sha256===e5d.workbook_sha256,'original report source digest');
 require_(v.source_early_account_sha256===e5e?.source?.sha256,'original E5e account source digest');
 for(const [part,expected] of [['annual_initial',base],['prior_year_corrections',correction]]){
  const row=v[part];
  require_(row&&Object.keys(row.categories_eur_cents).sort().join()===[...names].sort().join(),'missing component');
  require_(Object.keys(row.category_signs).sort().join()===[...names].sort().join(),'missing component signs');
  for(let i=0;i<names.length;i++){
   const key=names[i];
   require_(Number.isSafeInteger(row.categories_eur_cents[key])&&row.categories_eur_cents[key]===expected[i],part+' source '+key);
   require_(row.category_signs[key]===signs[i],part+' sign '+key);
  }
  require_(net(row)===row.net_eur_cents,part+' net balance');
 }
 const naïve=base[0]+base[1],b=v.annual_initial.net_eur_cents,c=v.prior_year_corrections.net_eur_cents,
       adjusted=v.annual_adjusted_support_total_eur_cents, cash=e5e.lines.primary_eeg_support_outlays.annual_eur_cents,
       a=v.reconciliation_arithmetic;
 require_(b===1753823868792&&c===25067634971&&adjusted===1778891503763&&b+c===adjusted,'reported adjusted total');
 require_(cash===v.e5e_cash_account_main_outlays_eur_cents&&cash===1851261395602,'early cash');
 const checks={
   naive_feed_in_plus_premium_eur_cents:naïve,
   base_additional_categories_net_eur_cents:b-naïve,
   prior_year_corrections_net_eur_cents:c,
   combined_increment_to_naive_eur_cents:adjusted-naïve,
   old_cash_minus_two_categories_eur_cents:cash-naïve,
   cash_minus_adjusted_annual_eur_cents:cash-adjusted,
 };
 for(const [key,expect] of Object.entries(checks))require_(a[key]===expect&&Number.isSafeInteger(a[key]),'comparison value '+key);
 require_(cash-naïve===92087204782&&adjusted-naïve===19717312943&&cash-adjusted===72369891839,'comparison amounts changed');
 require_(Math.abs(a.share_of_naive_gap_reduced_in_adjusted_report-(adjusted-naïve)/(cash-naïve))<1e-8,'comparison fraction');
 require_(v.classification?.proven_same_transaction_level_reconciliation===false&&v.classification.remaining_difference_identified_recipient==='NOT_IDENTIFIED','invalid cash/recipient claim');
 require_(v.classification.accounting_basis_equivalent.startsWith('NO_')&&v.classification.taxpayer_or_customer_welfare==='NOT_OBSERVED','invalid welfare claim');
 require_(v.known_limitations?.length>=4,'missing limitations');
 return {
  schema:'policylab.de_2025_eeg_adjustment_comparison_summary.e5f.v0.1',
  evidence_period:2025,
  report_sources:{early_cash:e5e.source.sha256,annual_pdf:e5d.pdf_sha256,annual_xlsx:e5d.workbook_sha256},
  recipient_annual:{
   feed_in_plus_premium_eur_cents:naïve,
   other_categories_net_eur_cents:b-naïve,
   pre_correction_recipient_total_eur_cents:b,
   prior_year_adjustment_eur_cents:c,
   final_adjusted_recipient_total_eur_cents:adjusted,
  },
  cash_account_difference:{
   earlier_2025_main_cash_outlay_eur_cents:cash,
   previous_naive_comparison_gap_eur_cents:cash-naïve,
   additional_amount_visible_using_adjusted_annual_report_eur_cents:adjusted-naïve,
   remaining_unmatched_accounting_difference_eur_cents:cash-adjusted,
   fraction_of_naive_gap_narrowed:Number(((adjusted-naïve)/(cash-naïve)).toFixed(8)),
   transaction_level_bridge_completed:false,
   classification:'UNMATCHED_DIFFERENT_CASH_TIMING_REPORT_VINTAGE_AND_RECIPIENT_COVERAGE',
  },
  recipient_of_remaining_gap_identified:false,
  final_taxpayer_incidence_measured:false,
  policy_welfare_established:false,
 };
}
