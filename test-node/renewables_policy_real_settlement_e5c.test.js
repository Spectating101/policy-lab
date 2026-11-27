const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile,mkdtemp,writeFile}=require('node:fs/promises');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {spawnSync}=require('node:child_process');
let engine;
test.before(async()=>engine=await import('../scripts/lib/renewables_policy_real_settlement_e5c.mjs'));
const frozen=async()=>JSON.parse(await readFile('docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json','utf8'));
const copy=x=>JSON.parse(JSON.stringify(x));

test('2025 official operator snapshots have verified original PDF hashes and separate XLSX source cross-reference',async()=>{
 const v=await frozen();
 assert.equal(engine.assertE5CRegistry(v),true);
 assert.equal(v.sources.de_tso_annual_pdf.sha256,'a582ff7d91fce66acdf135418e760557a7765ba5a54f51c02c3c8e9ab42ae0e9');
 assert.equal(v.sources.es_omie_annual_pdf.sha256,'d756df7a71dd3026638426a51058d5252ceb9eacaace967b6708038863c89465');
 assert.equal(v.sources.de_tso_annual_xlsx_cross_reference.sha256,'3a2375c45c25544ec627f2d3df72316bf7ff09f42f1d7a60a2847eb47c7746ac');
});
test('Germany 2025 feed-in and market-premium annual source categories preserve distinct financial meaning',async()=>{
 const v=await frozen(),s=engine.summarizeE5C(v);
 assert.equal(s.germany_solar_2025.feed_in_payment_eur,8928349025.53);
 assert.equal(s.germany_solar_2025.market_premium_payment_eur,1776316928.14);
 assert.equal(s.germany_solar_2025.two_reported_categories_solar_total_eur,10704665953.67);
 assert.equal(s.germany_solar_2025.feed_in_eligible_energy_mwh,39078150.815);
 assert.equal(s.germany_solar_2025.market_premium_eligible_energy_mwh,23942099.936);
 assert.equal(s.germany_solar_2025.two_reported_categories_energy_mwh,63020250.751);
 assert.ok(Math.abs(s.germany_solar_2025.market_premium_average_only_eur_per_eligible_mwh-74.19219421)<1e-7);
 assert.ok(Math.abs(s.germany_solar_2025.feed_in_average_remuneration_eur_per_eligible_mwh-228.47419439)<1e-7);
 assert.equal(s.germany_solar_2025.other_renewable_support_categories_excluded_from_solar_sum,true);
});
test('2025 Germany all-technology fiscal support is separate and only provisionally rounded',async()=>{
 const v=await frozen(),s=engine.summarizeE5C(v);
 assert.equal(s.germany_eeg_federal_financing_context.approximate_federal_budget_all_EEG_billion_eur,16.5);
 assert.match(s.germany_eeg_federal_financing_context.separate_scope,/not reconciled/i);
 assert.match(v.germany_federal_budget_2025.no_arithmetic_bridge_to_tso,/Do not subtract/);
});
test('10 Spanish REER months reproduce published annual totals with acknowledged independent row rounding',async()=>{
 const v=await frozen(),s=engine.summarizeE5C(v);
 assert.equal(s.monthly_spain.length,10);
 assert.equal(s.monthly_spain[0].month,'2025-03');
 assert.equal(s.monthly_spain.at(-1).month,'2025-12');
 assert.equal(s.spain_reer_2025.auction_energy_mwh,26433);
 assert.equal(s.spain_reer_2025.price_exempt_energy_mwh,3917);
 assert.equal(s.spain_reer_2025.total_settled_energy_mwh,30350);
 assert.equal(s.spain_reer_2025.producer_reer_income_eur,1391881);
 assert.equal(v.spain_reer_annual_settlement_2025.sum_of_rounded_monthly_values.producer_receipts_eur,1391882);
 assert.equal(v.spain_reer_annual_settlement_2025.sum_of_rounded_monthly_values.total_settled_energy_mwh,30351);
 assert.equal(s.monthly_spain.reduce((a,b)=>a+b.acquisition_allocation_eur,0),-335490);
});
test('Spain domestic purchasing demand, not renewable plant generation, is the €0.001771 cost denominator',async()=>{
 const s=engine.summarizeE5C(await frozen()).spain_reer_2025;
 assert.equal(s.acquisition_unit_allocated_deficit_eur,335490);
 assert.equal(s.acquiring_unit_apportionment_energy_mwh,189443474);
 assert.equal(s.reported_burden_eur_per_acquisition_mwh,0.001771);
 assert.ok(Math.abs(s.calculated_burden_eur_per_acquisition_mwh-0.00177092)<1e-7);
 assert.equal(s.monthly_with_acquisition_deficit,9);
 assert.equal(s.monthly_with_acquisition_surplus,1);
});
test('no matched scheme or customer welfare evidence exists in the audited 2025 cross-country comparison',async()=>{
 const s=engine.summarizeE5C(await frozen());
 assert.equal(s.comparison_admissibility.same_calendar_year,true);
 assert.equal(s.comparison_admissibility.same_energy_cohorts,false);
 assert.equal(s.comparison_admissibility.same_remuneration_mechanism,false);
 assert.equal(s.comparison_admissibility.observed_individual_customer_bills,false);
 assert.equal(s.comparison_admissibility.matched_eur_per_mwh_policy_efficiency_ranking,false);
 assert.match(s.no_claims.join(' '),/No final-consumer tax or retail pass-through/);
});
test('corrupted source, annual euros, monthly kWh and fiscal accounting are rejected',async()=>{
 const v=await frozen();
 const scenarios=[
  x=>x.sources.de_tso_annual_pdf.sha256='wrong',
  x=>x.sources.es_omie_annual_pdf.sha256='wrong',
  x=>x.germany_eeg_annual_accounts_2025.feed_in.solar_feed_in_remuneration_eur+=100,
  x=>x.spain_reer_annual_settlement_2025.annual_reported.domestic_acquisition_eligible_demand_mwh=30350,
  x=>x.spain_reer_annual_settlement_2025.months[0].producer_income_eur+=10,
  x=>x.spain_reer_annual_settlement_2025.months[0].reported_unit_cost_eur_mwh=10,
  x=>x.spain_reer_annual_settlement_2025.months[2].auction_energy_mwh=0,
  x=>x.germany_federal_budget_2025.published_rounded_all_renewables_eeg_subsidy_billion_eur=10.7,
 ];
 for(const patch of scenarios) {
  const bad=copy(v);patch(bad);
  assert.throws(()=>engine.assertE5CRegistry(bad));
 }
});
test('offline CLI generates reproducible source-backed study without customer savings claim',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'policylab-e5c-'));
 const run=spawnSync(process.execPath,['scripts/renewables_policy_real_settlement_e5c.mjs','--out='+tmp],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const s=JSON.parse(await readFile(join(tmp,'e5c_account_reconciliation.json'),'utf8'));
 const text=await readFile(join(tmp,'e5c_actual_settlement_report.md'),'utf8');
 assert.equal(s.spain_reer_2025.producer_reer_income_eur,1391881);
 assert.equal(s.germany_solar_2025.two_reported_categories_solar_total_eur,10704665953.67);
 assert.match(text,/NOT/i);
 assert.match(text,/not a normalized policy efficiency ranking/i);
 assert.match(text,/€0\.001771\/MWh/i);
 assert.match(text,/rounded values/i);
});
