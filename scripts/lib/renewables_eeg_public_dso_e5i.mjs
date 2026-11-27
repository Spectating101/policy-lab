/** E5i validates already-public 2025 DSO-level support source, NOT bank payments. */
const REGIONS={'50Hertz':{row:5,children:158},Amprion:{row:165,children:215},TenneT:{row:383,children:350},TransnetBW:{row:735,children:127}};
const CATS=['feed_in_remuneration_eur','market_premium_eur','tenant_solar_eur',
 'flexibility_eur','municipal_participation_eur','project_security_eur',
 'penalty_claims_eur','avoided_grid_fees_eur'];
const need=(v,msg)=>{if(!v)throw Error('E5i public DSO accounting source: '+msg)};
export function verifyPublicDSO(v,e5d,e5f){
 need(v?.schema==='policylab.eeg_2025_public_dso_annual_entitlement_source_inventory_e5i.v0.1','schema mismatch');
 need(v.original_xlsx_sha256===e5d?.workbook_sha256,'Official source XLSX fingerprint mismatch');
 need(v.original_sheet==='Anlage 1h'&&v.reporting_year===2025&&v.original_national_source_row===864,'Source workbook year/table layout mismatch');
 need(v.dso_rows===850&&v.unique_dso_entities_claimed===false,'850 source rows are NOT 850 unique network operators');
 need(v.no_double_count_ubnb_subtotal===true,'Regional intermediate subtotal must not be added to the DSO rows');
 need(v.published_regional_groups?.length===4,'All four operator groups required');
 const seen=new Set();let count=0;let feed=0,premium=0;
 for(const regional of v.published_regional_groups){
  const name=regional.tso,cfg=REGIONS[name];
  need(cfg&&!seen.has(name),'Operator missing or duplicated');
  seen.add(name);
  need(regional.original_annual_parent_row===cfg.row&&regional.original_annual_dso_row_count===cfg.children,'DSO source-region row count/layout changed');
  need(regional.contains_bank_posting_dates===false&&regional.intermediate_tso_subtotal_included_in_child_sum===false,'DSO data wrongly promoted to dated cash journal');
  need(Object.keys(regional.support_categories).sort().join()===CATS.slice().sort().join(),'Incorrect original monetary source categories');
  for(const cat of CATS){
   const d=regional.support_categories[cat];
   need(Number.isSafeInteger(d.regional_total_eur_cents)
     &&Number.isSafeInteger(d.sum_published_dso_rows_eur_cents)
     &&Number.isSafeInteger(d.source_child_rows_minus_region_eur_cents),'Lossy euro-cents source amounts');
   need(d.sum_published_dso_rows_eur_cents-d.regional_total_eur_cents===d.source_child_rows_minus_region_eur_cents,'Published DSO-vs-TSO difference wrong '+name+' '+cat);
   need(Math.abs(d.source_child_rows_minus_region_eur_cents)<=10,'Material discrepancy over EUR0.10 '+name+' '+cat);
  }
  count+=regional.original_annual_dso_row_count;
  feed+=regional.support_categories.feed_in_remuneration_eur.regional_total_eur_cents;
  premium+=regional.support_categories.market_premium_eur.regional_total_eur_cents;
 }
 need(count===850,'Incomplete DSO row population');
 need(feed===945942396775&&premium===813231794045,'Official original 2025 support parent totals changed');
 need(e5f?.annual_initial?.categories_eur_cents?.feed_in_remuneration===feed,'Source parent feed-in does not equal E5f adjusted accounting initial');
 need(e5f?.annual_initial?.categories_eur_cents?.market_premium===premium,'Source parent premium does not equal E5f');
 const am=v.published_regional_groups.find(x=>x.tso==='Amprion');
 need(am.support_categories.market_premium_eur.source_child_rows_minus_region_eur_cents===9,'Amprion original EUR0.09 source variance not retained');
 need(am.support_categories.feed_in_remuneration_eur.source_child_rows_minus_region_eur_cents===-3,'Amprion original EUR-0.03 source variance not retained');
 need(v.research_limits?.length>=5,'Nonidentification limitations are missing');
 return {
  schema:'policylab.de_eeg_2025_dso_publication_and_source_access_e5i.v0.1',
  annual_original_xlsx_source_sha256:v.original_xlsx_sha256,
  regional_dso_rows:850,region_counts:Object.fromEntries(v.published_regional_groups.map(x=>[x.tso,x.original_annual_dso_row_count])),
  original_annual_market_premium_eur_cents:premium,
  original_annual_feed_in_eur_cents:feed,
  regional_dso_source_minor_discrepancies_preserved:true,
  actual_bank_posting_dates_obtained:false,
  eligibility_vintage_to_cash_month_match_obtained:false,
  original_e5f_residual_eur_cents:72369891839,
  publication_basis:'EnFG §51(1)(2)(c) public annual DSO-level categories',
  regulator_data_holder:'Bundesnetzagentur Referat 618, EnFG §59(4) statutory annual data',
  official_bnetza_contact:'eeg-kwkg@bnetza.de',
  tsolink:'https://www.netztransparenz.de/de-de/Impressum/Kontakt',
  external_inquiry_sent:false,
  conclusions:'Public annual DSO rows verified; required actual transfer posting and year-specific settlement references not obtained.',
 };
}
