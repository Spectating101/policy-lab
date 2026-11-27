const test=require('node:test');
const assert=require('node:assert/strict');
const { readFile,mkdtemp }=require('node:fs/promises');
const { join }=require('node:path');
const { tmpdir }=require('node:os');
const { spawnSync }=require('node:child_process');
let source;
test.before(async()=>source=await import('../scripts/lib/renewables_policy_real_awards_e5b.mjs'));
const input=async()=>JSON.parse(await readFile('docs/research/data/europe_policy_real_auctions_e5b_registry.json','utf8'));
const copy=(x)=>JSON.parse(JSON.stringify(x));
test('strict primary evidence schema validates 12 independent official 2021–2026 awards',async()=>{
 const v=await input();
 assert.equal(source.assertRegistry(v),true);
 assert.equal(v.awards.length,12);
 assert.equal(new Set(v.awards.map(r=>r.case_id)).size,12);
 assert.equal(v.awards.filter(r=>r.country==='DE').length,10);
 assert.equal(v.awards.filter(r=>r.country==='ES').length,2);
 assert.equal(v.awards.filter(r=>r.award_date.startsWith('2025')).length,6);
 assert.ok(v.awards.every(r=>r.award_date<=v.as_of_date));
});
test('German reported ct/kWh values converted exactly at factor of ten to EUR/MWh',async()=>{
 const v=await input();
 for(const row of v.awards.filter(r=>r.country==='DE')){
  assert.ok(Math.abs(row.source_rounded_value_ct_kwh*10-row.auction_award_price_eur_mwh)<1e-9);
  assert.ok(row.lowest_award_eur_mwh<=row.auction_award_price_eur_mwh);
  assert.ok(row.highest_award_eur_mwh>=row.auction_award_price_eur_mwh);
 }
 assert.deepEqual(v.awards.filter(r=>r.country==='DE'&&r.segment==='ground_mounted'&&r.award_date.startsWith('2025'))
   .map(r=>r.auction_award_price_eur_mwh),[46.6,48.4,50]);
 assert.deepEqual(v.awards.filter(r=>r.country==='DE'&&r.segment==='rooftop'&&r.award_date.startsWith('2025'))
   .map(r=>r.auction_award_price_eur_mwh),[91,92.2,96.6]);
});
test('German capacity-weighting only within valid same-year same-technology segments',async()=>{
 const v=await input(), out=source.summarizeRealAwards(v);
 assert.equal(out.grouped_de.length,4);
 const ground=out.grouped_de.find(x=>x.year===2025&&x.segment==='ground_mounted');
 const roof=out.grouped_de.find(x=>x.year===2025&&x.segment==='rooftop');
 assert.equal(ground.rounds,3);
 assert.equal(ground.awarded_capacity_mw,7250.63);
 assert.equal(ground.capacity_weighted_award_mean_eur_mwh,48.26);
 assert.equal(roof.awarded_capacity_mw,853.17);
 assert.equal(roof.capacity_weighted_award_mean_eur_mwh,93.2);
 assert.ok(ground.capacity_weighted_award_mean_eur_mwh<roof.capacity_weighted_award_mean_eur_mwh);
 assert.match(ground.computation_note,/rounded official round means/);
});
test('Spain 2021 REER awards are pinned as published awards, not actual 2025 wholesale revenue',async()=>{
 const v=await input();
 const es=v.awards.filter(r=>r.country==='ES');
 assert.deepEqual(es.map(r=>r.award_date),['2021-01-26','2021-10-19']);
 assert.deepEqual(es.map(r=>r.auction_award_price_eur_mwh),[24.47,31.65]);
 assert.deepEqual(es.map(r=>r.awarded_capacity_mw),[2036,866]);
 assert.ok(es.every(r=>r.award_status.includes('NOT_METERED_DELIVERY')));
});
test('OMIE real observed REER 2025 settlement aggregates stay separate; not balanced artificially',async()=>{
 const v=await input(),out=source.summarizeRealAwards(v);
 assert.equal(out.es_real_2025_settlement.producer_settlement_income_eur,1391881);
 assert.equal(out.es_real_2025_settlement.market_acquisition_units_allocated_deficit_eur,335490);
 assert.equal(out.es_real_2025_settlement.year,2025);
 assert.equal(out.es_real_2025_settlement.report_pdf_page_one_based,9);
 assert.match(out.stop_rules.join(' '),/do not|do NOT|Do not/i);
 assert.match(out.stop_rules.join(' '),/accounting bridge/i);
 assert.equal(out.evidence_classes.German_total_2025_EEG_fiscal_transfers,'NOT_INCLUDED');
});
test('unsupported fiscal and social-welfare claims cannot be assigned official evidence classifications',async()=>{
 const v=await input();
 for(const patch of [
  x=>x.awards[0].auction_award_price_eur_mwh*=10,
  x=>x.awards[0].award_status='OFFICIAL_PAID_SUBSIDY_EUR',
  x=>x.awards[0].awarded_capacity_mw=0,
  x=>x.awards[0].award_date='2027-03-01',
  x=>x.awards[0].source_rounded_value_ct_kwh=24.47,
  x=>x.awards.push(x.awards[0]),
  x=>x.source_documents.omie_2025.source_sha256='hacked',
  x=>x.actual_settlement_es_2025.market_acquisition_units_allocated_deficit_eur=1391881,
 ]){
  const item=copy(v);patch(item);
  assert.throws(()=>source.assertRegistry(item));
 }
});
test('no source page bytes mirrored; five source SHA-256s and exact live-refresh urls stored',async()=>{
 const v=await input();
 assert.equal(Object.keys(v.source_documents).length,5);
 for(const value of Object.values(v.source_documents)){
  assert.match(value.url,/^https:\/\//);
  assert.match(value.source_sha256,/^[a-f0-9]{64}$/);
  assert.ok(value.source_bytes>1000);
 }
 assert.equal(v.source_documents.omie_2025.source_sha256,'d756df7a71dd3026638426a51058d5252ceb9eacaace967b6708038863c89465');
 assert.equal(v.source_documents.es_oct.source_sha256,'8557f04631d7fab7ba4904d6f46a31c960165a9227fe02136b5ef83bb58e563a');
});
test('offline CLI produces reproducible report without assuming bid prices are disbursements',async()=>{
 const target=await mkdtemp(join(tmpdir(),'policy-e5b-'));
 const run=spawnSync(process.execPath,['scripts/renewables_policy_real_awards_e5b.mjs','--out='+target],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const result=JSON.parse(await readFile(join(target,'e5b_verified_evidence_summary.json'),'utf8'));
 const report=await readFile(join(target,'e5b_real_auctions_report.md'),'utf8');
 assert.equal(result.es_real_2025_settlement.producer_settlement_income_eur,1391881);
 assert.equal(result.award_vintages_by_country.DE.rounds,10);
 assert.match(report,/Do not claim German fiscal outlay/i);
 assert.match(report,/not directly comparable/i);
 assert.match(report,/15 March 2025/i);
 assert.match(report,/Article 19d/i);
});
