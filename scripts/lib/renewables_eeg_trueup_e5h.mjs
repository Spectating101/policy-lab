/** E5h: validate primary-source EEG 2025->2026 cash settlement-window evidence.
 *
 * All euro amounts stored as safe exact integer cents. Does not assign
 * a particular §19/20 2026 payment to a specific 2025 support entitlement.
 */
const assert=(pass,message)=>{if(!pass)throw Error('E5h cash-window gate: '+message)};
const money=(x)=>Number.isSafeInteger(x);
const add=x=>x.reduce((a,b)=>a+b,0);
const EXPECTED={
 recoveries_enfg_18_19_20_income:126267704128,
 federal_advance_to_eeg_income:1259217944288,
 correction_enfg20_expense:27484356120,
 repayment_enfg19_expense:54796630323,
 main_eeg_plant_support_outflow:1317214486366,
 federal_repayment_enfg6_7_expense:154026565447,
 total_income:1665402596658,
 total_expense:1588432546498,
 net_cash_movement:76970050160,
};
const SOURCE_2025='2430842aab15715fb3378ea0b1cf55fac2df10e6c9a404c009ec007e06662016';
const SOURCE_2026='e03caf908a70db67f4399a7d5e8f94c1a2093a0927c6c7abe54133b702ff00fd';
const expectedSept={recoveries_enfg_18_19_20_income:125187678953,correction_enfg20_expense:27313607585,repayment_enfg19_expense:54393928000};
const expectedPrior={recoveries_enfg_18_19_20_income:129337176293,correction_enfg20_expense:20163372376,repayment_enfg19_expense:35311378854};
export function validateE5h(source,e5e,e5f){
 assert(source?.schema==='policylab.de_2025_to_2026_eeg_clearing_channel_e5h.v0.1','Wrong source registry version');
 assert(source.source2025?.sha256===SOURCE_2025&&source.source2026?.sha256===SOURCE_2026,'Official original PDF source checksum mismatch');
 assert(source.source2026.release_date==='2026-10-09'&&source.source2026.accounting_period.includes('September 2026'),'2026 reporting window wrong');
 assert(source.source2025.accounting_period==='2025 full calendar year','2025 reporting window wrong');
 assert(source.source_scope.includes('NOT_TRANSACTION_POSTING_IDS'),'No bank transaction identifiers found in publication');
 assert(source.legal_timing?.prior_year_settlement_due_date==='2026-08-31'
   &&source.legal_timing.payment_claim_due_date==='2026-09-15','Published EnFG §19 dates changed');
 assert(source.legal_timing.match_2025_beneficiaries_from_2026_aggregate===false,'Illegal leap from aggregate to beneficiary identities');
 assert(e5e?.source?.sha256===SOURCE_2025,'E5e earlier cash account does not match');
 assert(e5f?.reconciliation_arithmetic?.cash_minus_adjusted_annual_eur_cents===72369891839,'E5f residual evidence changed');
 assert(Object.keys(source.entries).sort().join()===Object.keys(EXPECTED).sort().join(),'Cash statement revenue/expense categories incomplete');
 const m=Array.from({length:9},(_,i)=>({month:'2026-'+String(i+1).padStart(2,'0')}));
 for(const [code,expected] of Object.entries(EXPECTED)){
  const row=source.entries[code];
  assert(row&&row.monthly_eur_cents?.length===12,'Statement month data incomplete '+code);
  assert(row.monthly_eur_cents.every(money),'Statement has fractional/unsafe EUR cents '+code);
  assert(money(row.year_to_date_eur_cents)&&row.year_to_date_eur_cents===expected,'Published cumulative amount changed '+code);
  assert(Math.abs(add(row.monthly_eur_cents)-expected)<=12,'Individual months do not reconcile to published YTD '+code);
  assert(row.monthly_eur_cents.slice(9).every(x=>x===0),'Future Oct-Dec 2026 fabricated '+code);
  assert(row.reference==='OBSERVED_MONTH_CASH_BOOKING_NOT_GENERATION_ENTITLEMENT_YEAR','Cash date misrepresented as support eligibility-year '+code);
  for(let i=0;i<9;i++)m[i][code+'_eur_cents']=row.monthly_eur_cents[i];
 }
 for(let i=0;i<9;i++){
  assert(m[i].total_income_eur_cents-m[i].total_expense_eur_cents===m[i].net_cash_movement_eur_cents,'Monthly account income-expense fails '+m[i].month);
 }
 for(const [code,expected] of Object.entries(expectedSept))
  assert(source.entries[code].monthly_eur_cents[8]===expected,'September 2026 statutory settlement channel drift '+code);
 assert(source.entries.federal_repayment_enfg6_7_expense.monthly_eur_cents[4]===154026565447,'Observed May 2026 federal balance refund drift');
 assert(source.entries.federal_repayment_enfg6_7_expense.monthly_eur_cents.every((x,i)=>i===4||x===0),'Unexpected additional original 2026 federal refund');
 assert(source.recovered_prior_year_account_opening_eur_cents===153932204394&&source.published_2025_account_audit_adjustment_eur_cents===68094778&&source.audited_prior_year_end_balance_eur_cents===154000299172,'Prior-year account audited bank balance changed');
 assert(source.audited_prior_year_end_balance_eur_cents===e5e.account_post_correction_balance_eur_cents,'Audited 2025 balance differs from E5e');
 assert(source.recovered_prior_year_account_opening_eur_cents===e5e.account_dec_2025_book_balance_eur_cents,'Unadjusted 2025 source balance differs from E5e');
 assert(source.reported_september_2026_book_balance_eur_cents===230902254554,'Official September 2026 account bank stock drift');
 assert(source.recovered_prior_year_account_opening_eur_cents+EXPECTED.net_cash_movement===source.reported_september_2026_book_balance_eur_cents,'January-September 2026 account identity invalid');
 assert(source.actual_may_2026_federal_remittance_eur_cents===154026565447,'Actual 2026 federal refund changed');
 assert(source.may_remittance_minus_audited_2025_year_end_balance_eur_cents===26266275,'Unmatched government refund vs annual audited balance changed');
 const details=source.actual_september_2026_settlement_related_eur_cents;
 assert(details?.mixed_18_19_20_recoveries_in_eur_cents===expectedSept.recoveries_enfg_18_19_20_income,'Mixed income category changed');
 assert(details['20_correction_out_eur_cents']===expectedSept.correction_enfg20_expense,'§20 actual September expense changed');
 assert(details['19_repayment_out_eur_cents']===expectedSept.repayment_enfg19_expense,'§19 actual September expense changed');
 const selection=expectedSept.recoveries_enfg_18_19_20_income-expectedSept.correction_enfg20_expense-expectedSept.repayment_enfg19_expense;
 assert(details.net_of_selected_account_categories_eur_cents===selection,'September settlement-category subtotal wrong');
 assert(details.NO_CAUSAL_ASSIGNMENT_TO_2025===true,'Cannot attribute mixed 2026 cash flows to specific 2025 contracts');
 for(const [code,v] of Object.entries(expectedPrior))
  assert(source.prior_2025_account_selected_channels_eur_cents?.[code]===v,'Earlier 2025 comparable source channel changed '+code);
 assert(source.remaining_e5f_cash_to_entitlement_gap_eur_cents===72369891839,'Cash versus entitlements incorrectly claimed reconciled');
 assert(source.underlying_transfer_reconciliation_completed===false,'No transaction-level transfer evidence supplied');
 assert(source.limitations?.length>=5&&source.limitations.some(x=>x.toLowerCase().includes('cash statement is aggregated')),'Missing fundamental non-identifiability limitation');
 return {
  schema:'policylab.de_eeg_2025_to_2026_statutory_trueup_window_audit_e5h.v0.1',
  period:'January–September 2026 observed cash account',
  reported_months:m.length,
  original_primary_sources:{cash2025:SOURCE_2025,cash2026:SOURCE_2026},
  legal_deadlines:{year_end_2025_accounts:'2026-08-31',trueup_claim_payment:'2026-09-15'},
  prior_2025_account:{
   unadjusted_2025_year_end_balance_eur_cents:source.recovered_prior_year_account_opening_eur_cents,
   original_2025_audit_correction_eur_cents:source.published_2025_account_audit_adjustment_eur_cents,
   audited_2025_year_end_balance_eur_cents:source.audited_prior_year_end_balance_eur_cents,
  },
  observed_2026:{
   refund_to_federal_government_may_eur_cents:source.actual_may_2026_federal_remittance_eur_cents,
   may_refund_less_audited_2025_balance_eur_cents:source.may_remittance_minus_audited_2025_year_end_balance_eur_cents,
   sept_mixed_18_19_20_cash_recoveries_eur_cents:details.mixed_18_19_20_recoveries_in_eur_cents,
   sept_20_correction_out_eur_cents:details['20_correction_out_eur_cents'],
   sept_19_refunds_out_eur_cents:details['19_repayment_out_eur_cents'],
   sept_selected_channels_net_in_eur_cents:selection,
   january_to_september_net_account_movement_eur_cents:EXPECTED.net_cash_movement,
   september_book_account_balance_eur_cents:source.reported_september_2026_book_balance_eur_cents,
  },
  cash_months:m,
  entity_id_2025_to_2026_cash_journal_linked:false,
  original_unmatched_2025_cash_vs_2026_entitlement_year_eur_cents:72369891839,
  cash_receiver_tax_incidence_derived:false,
  causal_policy_effect_derived:false,
  conclusion:'2026 statutory settlement cashflow exists, exact 2025-basis attribution blocked by aggregated account categories',
 };
}
