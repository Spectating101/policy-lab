import { createHash } from 'node:crypto';
const money=(n)=>Math.round((n+Number.EPSILON)*100)/100;
const finite=(n)=>typeof n==='number' && Number.isFinite(n);
const euroDate=(s)=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const expectedIds=new Set([
 'DE_ground_mounted_2025_03','DE_ground_mounted_2025_07','DE_ground_mounted_2025_12',
 'DE_ground_mounted_2026_03','DE_ground_mounted_2026_07',
 'DE_rooftop_2025_02','DE_rooftop_2025_06','DE_rooftop_2025_10',
 'DE_rooftop_2026_02','DE_rooftop_2026_06',
 'ES_REER_SOLAR_2021_01','ES_REER_SOLAR_2021_10',
]);
const ids=Object.freeze(Object.fromEntries([...expectedIds].map((id)=>[id,true])));
/** Strict research evidence contract: no fiscal or welfare extrapolation from auction results.
 * This validates provenance metadata and aggregate consistency, not original publisher authentication.
 * Re-fetch original primary documents and regenerate with Python to verify source.
 */
export function assertRegistry(data) {
 if(data?.schema!=='policylab.europe_real_renewables_auction_registry.e5b.v0.1'
    || data.as_of_date!=='2026-10-19' || !Array.isArray(data.awards) || data.awards.length!==12)
   throw new Error('Wrong E5b primary evidence registry schema/vintage or award count');
 const docs=data.source_documents;
 const names=['de_ground','de_rooftop','es_jan','es_oct','omie_2025'];
 if (!docs||Object.keys(docs).length!==5)throw new Error('Missing primary-source documents');
 for(const key of names){
  const doc=docs[key];
  if(!doc?.url?.startsWith('https://') ||
     !/^[a-f0-9]{64}$/.test(doc.source_sha256) ||
     !Number.isInteger(doc.source_bytes)||doc.source_bytes<1000 ||
     !['text/html','application/pdf'].includes(doc.media_type))
    throw new Error('Missing/invalid source file provenance for '+key);
 }
 const seen=new Set();
 for(const row of data.awards){
  if(!expectedIds.has(row.case_id)||seen.has(row.case_id))throw new Error('Unexpected or duplicate award '+row.case_id);
  seen.add(row.case_id);
  if(!euroDate(row.award_date) || row.award_date>'2026-10-19' ||
     !['DE','ES'].includes(row.country) || row.technology!=='solar_pv' ||
     !Number.isInteger(row.award_date.slice(0,4)*1))throw new Error('Invalid auction record country/technology/date');
  for(const field of ['auction_award_price_eur_mwh','awarded_capacity_mw'])
   if(!finite(row[field])||row[field]<=0)throw new Error('Invalid '+field);
  if(!['PUBLISHED_AUCTION_RESULT_CAPACITY_NOT_EVIDENCE_OF_OPERATION','PUBLISHED_AUCTION_RESULT_NOT_METERED_DELIVERY'].includes(row.award_status))
   throw new Error('Award confused with observed generation');
  if(!docs[row.publication_source])throw new Error('Missing primary publisher for award');
  if(row.country==='DE'){
    if(!['ground_mounted','rooftop'].includes(row.segment)||!['2025','2026'].includes(row.award_date.slice(0,4)))
      throw new Error('German award vintage/segment mismatch');
    if(!finite(row.source_rounded_value_ct_kwh)||
       Math.abs(row.source_rounded_value_ct_kwh*10-row.auction_award_price_eur_mwh)>0.005)
      throw new Error('Source ct/kWh converted incorrectly to EUR/MWh');
    if(!Number.isInteger(row.winner_count)||row.winner_count<1 || row.award_mechanism!=='Pay-as-bid')
      throw new Error('German auction methodology invalid');
    if(!finite(row.lowest_award_eur_mwh)||!finite(row.highest_award_eur_mwh)||
      row.lowest_award_eur_mwh>row.auction_award_price_eur_mwh ||
      row.highest_award_eur_mwh<row.auction_award_price_eur_mwh)
      throw new Error('Published German award bounds failed');
  }else if(!row.segment.startsWith('REER_2021')||row.award_date.slice(0,4)!=='2021'||
      row.auction_average_units_original!=='EUR/MWh')
      throw new Error('Spanish 2021 award vintage/units mismatch');
 }
 if(seen.size!==expectedIds.size)throw new Error('Missing one official documented award');
 const actual=data.actual_settlement_es_2025;
 if(actual?.type!=='REPORTED_ACTUAL_OPERATOR_SETTLEMENT_AGGREGATES'||
    actual.publication_source!=='omie_2025'||actual.year!==2025||
    actual.producer_settlement_income_eur!==1391881||
    actual.market_acquisition_units_allocated_deficit_eur!==335490)
   throw new Error('OMIE 2025 reported gross settlement measures changed; require a fresh primary document verification');
 if(!Array.isArray(data.interpretation_limits)||
   data.interpretation_limits.length<4)throw new Error('Missing no-claim evidence limitations');
 return true;
}
export function summarizeRealAwards(data) {
 assertRegistry(data);
 const groups=new Map();
 for(const row of data.awards){
  if(row.country!=='DE')continue;
  const year=Number(row.award_date.slice(0,4)),key=year+':'+row.segment;
  if(!groups.has(key))groups.set(key,{year,segment:row.segment,rounds:0,
    totalMW:0,weightedTotal:0,min:null,max:null});
  const g=groups.get(key);
  g.rounds++;
  g.totalMW+=row.awarded_capacity_mw;
  g.weightedTotal+=row.awarded_capacity_mw*row.auction_award_price_eur_mwh;
  g.min=g.min===null?row.auction_award_price_eur_mwh:Math.min(g.min,row.auction_award_price_eur_mwh);
  g.max=g.max===null?row.auction_award_price_eur_mwh:Math.max(g.max,row.auction_award_price_eur_mwh);
 }
 const grouped_de=[...groups.values()].sort((x,y)=>x.year-y.year||x.segment.localeCompare(y.segment)).map((g)=>({
  year:g.year,segment:g.segment,rounds:g.rounds,
  awarded_capacity_mw:money(g.totalMW),
  capacity_weighted_award_mean_eur_mwh:money(g.weightedTotal/g.totalMW),
  min_round_weighted_award_eur_mwh:g.min,max_round_weighted_award_eur_mwh:g.max,
  computation_note:'Derived from capacity-weighting rounded official round means; not a raw winning-bid distribution or producer receipts',
 }));
 const spanByCountry=Object.fromEntries(['DE','ES'].map((country)=>{
  const d=data.awards.filter((r)=>r.country===country);
  return [country,{earliest_award:d[0].award_date,latest_award:d.at(-1).award_date,
   rounds:d.length,country_scheme:country==='DE'?'EEG sliding market premium':'REER market-settled auction price'}];
 }));
 return {
  schema:'policylab.real_auction_e5b_evidence_summary.v0.1',
  as_of_date:data.as_of_date,source_digest_sha256:createHash('sha256').update(JSON.stringify(data)).digest('hex'),
  evidence_classes:{
    de_and_es_auction_results:'OFFICIAL_PUBLISHED_ALLOCATION_INFORMATION',
    Spanish_2025_REER_income_deficit:'PRIMARY_OPERATOR_ANNUAL_SETTLEMENT',
    German_total_2025_EEG_fiscal_transfers:'NOT_INCLUDED',
    Spanish_plant_level_REER_2025_generation:'NOT_INCLUDED',
    country_normalized_project_returns:'NOT_ESTABLISHED',
    policy_causal_effect_and_welfare:'NOT_ESTABLISHED',
  },
  grouped_de,
  award_vintages_by_country:spanByCountry,
  es_2021_pv_auctions:data.awards.filter((r)=>r.country==='ES').map((r)=>({
    id:r.case_id,award_date:r.award_date,awarded_capacity_mw:r.awarded_capacity_mw,
    auction_award_price_eur_mwh:r.auction_award_price_eur_mwh,cohort_technology:r.segment,
  })),
  es_real_2025_settlement:data.actual_settlement_es_2025,
  legislative_basis:[
    {jurisdiction:'DE',law:'EEG 2023 Annex 1 (as amended) and §51; scheme is floating market premium, not straight two-way CfD',
      url:'https://www.gesetze-im-internet.de/eeg_2014/anlage_1.html',source_class:'ENACTED_WITH_VINTAGE_APPLICATION_CONDITIONS'},
    {jurisdiction:'ES',law:'Real Decreto 960/2020 Articles 18 and 23; REER participants settled by OMIE',
      url:'https://www.boe.es/buscar/act.php?id=BOE-A-2020-13591',source_class:'ENACTED_WITH_AUCTION_AND_DELIVERY_CONDITIONS'},
    {jurisdiction:'EU',law:'2024/1747 Article 19d prospective two-way CfD requirement for certain new direct price support investment contracts from 2027',
      url:'https://eur-lex.europa.eu/eli/reg/2024/1747/oj/eng',source_class:'ENACTED_PROSPECTIVE_APPLICATION'},
  ],
  stop_rules:[
    'Award averages never treated as observed realized generator receipts or public support expenditures',
    'Do not combine Spain OMIE 2025 settled amounts with German awarded MW to produce €/MW country efficiency rankings',
    'Do not compare Germany 2025–2026 versus Spain 2021 awards as simultaneous identical contract terms',
    'Do not represent Spain REER market operator domestic acquiring-unit allocation as automatically direct tax-funded subsidy',
    'Do not claim OMIE 2025 income and domestic deficit equal opposing ledger legs without the full accounting bridge',
    'No causal or social-welfare or retail-customer bill estimate',
  ],
 };
}
