// E5g verifies operator-published 2025 EEG movement lines against annual
// recipient claims, not actual bank-account posting dates.
// Money: integer 1/1,000,000 EUR. Energy: integer 1/1,000 kWh.
const TSOS=['50Hertz','Amprion','TenneT','TransnetBW'];
const FORMS={1:'Einspeiseverguetung',2:'Marktpraemie',3:'Mieterstromzuschlag',4:'Ausfallverguetung',5:'Sonstiges'};
const must=(x,msg)=>{if(!x)throw Error('E5g movement source gate: '+msg)};
const sane=n=>Number.isSafeInteger(n);
const cols=['row_count','electricity_millikwh','eeg_payments_microeur','eeg_receipts_microeur'];
const monCols=['records','electricity_millikwh','eeg_payments_microeur','eeg_receipts_microeur'];
const total=(a,key)=>a.reduce((n,r)=>n+r[key],0);
export function validateE5g(v,e5d,e5f){
 must(v?.schema==='policylab.de_eeg_2025_movement_data_e5g.v0.1','unknown source schema');
 must(v.reporting_year===2025&&v.source_release==='2026-09-04','report period or release');
 must(v.original_xlsx_sha256===e5d?.workbook_sha256&&v.original_pdf_sha256===e5d?.pdf_sha256,'source XLSX/PDF fingerprint mismatch');
 must(v.monatsfeld_interpretation==='MONTH_OF_ANNUAL_MARKET_PREMIUM_ENTITLEMENT_NOT_CASH_TRANSFER_DATE'&&v.blank_month_treatment.startsWith('PRESERVED_AS_SEPARATE'),'reference month misrepresented as bank date');
 must(v.privacy_restriction.includes('No installation'),'plant identifiers must not be published');
 must(Object.keys(v.all_four_tso).sort().join()===[...TSOS].sort().join(),'incomplete four-operator source archive');
 must(JSON.stringify(v.marketing_form_codes)===JSON.stringify(FORMS),'wrong published marketing code legend');
 const rows=[],diff=[];
 for(const ts of TSOS){
  const operator=v.all_four_tso[ts];
  must(operator?.source_url?.startsWith('https://www.netztransparenz.de/'),'official source archive URL '+ts);
  must(/^[a-f0-9]{64}$/.test(operator.zip_sha256)&&operator.zip_bytes>1_000_000,'source archive fingerprint absent '+ts);
  must(operator.remuneration_month_is_cash_transfer_date===false,'invalid EEG movement posting date claim '+ts);
  must(operator.row_count>0&&operator.csv_member_count>=1,'empty operator movement archive '+ts);
  must(Object.keys(operator.by_marketing_form).sort().join()==Object.keys(FORMS).sort().join(),'missing marketing-form source records '+ts);
  let observed=0;
  for(const [code,label] of Object.entries(FORMS)){
   const form=operator.by_marketing_form[code];
   must(form.label===label,'marketing form label '+ts+' '+code);
   for(const key of cols)must(sane(form[key]),'not an exact numeric aggregate '+ts+' '+code+' '+key);
   must(form.row_count>=0&&form.reference_months?.length===14,'source entitlement months '+ts+' '+code);
   for(let mon=0;mon<=13;mon++){
    const m=form.reference_months[mon];
    must(m?.reference_month===(mon===13?'UNASSIGNED_BLANK':mon),'missing entitlement month '+mon);
    for(const key of monCols)must(sane(m[key]),'noninteger source aggregate '+key);
   }
   for(const key of cols)must(total(form.reference_months,key==='row_count'?'records':key)===form[key],'monthly source aggregate inconsistent '+ts+' '+code+' '+key);
   observed+=form.row_count;
  }
  must(observed===operator.row_count,'source files lost/duplicated during CSV aggregation '+ts);
  const m=operator.by_marketing_form['2'];
  const orig=operator.official_annual_premium_microeur,delta=operator.difference_movement_form2_vs_annual_premium_microeur;
  must(sane(orig)&&sane(delta)&&m.eeg_payments_microeur-orig===delta,'published premium annual comparison invalid '+ts);
  // Materially significant variance is flagged; EUR 0.001 detail may differ.
  must(Math.abs(delta)<1000*1e6,'Source movement-to-annual market premium discrepancy exceeds €1,000; do not mask '+ts);
  diff.push({operator:ts,annual_2025_reference_premium_eur:orig/1e6,
    movement_2025_market_premium_eur:m.eeg_payments_microeur/1e6,
    difference_eur:delta/1e6,
    matching_to_cent:Math.abs(delta)<5000,
    records:operator.row_count,
    extra_source_fields_rows:operator.extra_undeclared_trailing_data_rows,
    unknown_nonzero_source_extra_rows:operator.unknown_nonzero_extra_rows,
    source_sha256:operator.zip_sha256});
  rows.push(operator.row_count);
 }
 must(rows.reduce((a,b)=>a+b,0)>1_000_000,'Source data count suspiciously low');
 must(e5f?.reconciliation_arithmetic?.cash_minus_adjusted_annual_eur_cents===72369891839,'E5f unresolved cash-vs-entitlement gap was altered');
 return {
  schema:'policylab.de_2025_eeg_annual_movement_primary_source_audit_e5g.v0.1',
  reporting_year:2025,
  downloaded_official_zip_archives:4,
  total_original_annual_source_rows:rows.reduce((a,b)=>a+b,0),
  by_tso:diff,
  source_relation:'MOVEMENT_ENTITLEMENT_ROWS_CHECKED_AGAINST_ANNUAL_TSO_2025_PAYMENT_CATEGORIES',
  payment_posting_date_available:false,
  exact_bank_cash_reconciliation_supported:false,
  previous_adjusted_cash_vs_entitlement_difference_eur:723698918.39,
  remaining_unmatched_actual_cash_transfer_eur:723698918.39,
  interpretation:'2025 source movement rows explain recipient-year entitlements; no value on individual bank transfer date, no allocation of cross-vintage gap is established',
  individual_installation_identifiers_published:false,
  approved_for_policy_effect_claims:false,
 };
}
