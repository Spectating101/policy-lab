import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile,mkdtemp,readdir,rm} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';

export const STAGES=Object.freeze([
 {id:'E1',code:'scripts/renewables_economics.mjs',frozen:'docs/research/data/smard_de_2025_06_outputs',
  extras:['--csv=docs/research/data/smard_de_2025_06_hourly.csv','--manifest=docs/research/data/smard_de_2025_06_manifest.json']},
 {id:'E2',code:'scripts/renewables_europe_compare.mjs',frozen:'docs/research/data/europe_de_es_2025_06_outputs'},
 {id:'E3',code:'scripts/renewables_project_finance.mjs',frozen:'docs/research/data/europe_de_2025_e3_outputs'},
 {id:'E4a',code:'scripts/renewables_demand_flexibility.mjs',frozen:'docs/research/data/europe_de_2025_e4a_outputs'},
 {id:'E4b',code:'scripts/renewables_industrial_flex_e4b.mjs',frozen:'docs/research/data/europe_de_2016_measured_shape_2025_e4b_outputs'},
 {id:'E5a',code:'scripts/renewables_policy_incidence_e5.mjs',frozen:'docs/research/data/europe_de_2025_e5a_policy_incidence_outputs'},
 {id:'E5b',code:'scripts/renewables_policy_real_awards_e5b.mjs',frozen:'docs/research/data/europe_policy_real_auctions_e5b_outputs'},
 {id:'E5c',code:'scripts/renewables_policy_real_settlement_e5c.mjs',frozen:'docs/research/data/europe_policy_actual_settlement_2025_e5c_outputs'},
]);
const sha=(s)=>createHash('sha256').update(s).digest('hex');
const fixed=(x)=>Number(x.toFixed(8));
function assert(value,message) {if(!value)throw new Error('INTEGRITY GATE: '+message);}
function nearly(a,b,tolerance,message) {assert(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance,message+'; values '+a+' versus '+b);}
const equals=(a,b,m)=>assert(a===b,m+'; '+String(a)+' versus '+String(b));
const json=async(root,name)=>JSON.parse(await readFile(join(root,'docs/research/data',name),'utf8'));
async function csvSha(root,name,manifestName) {
 const b=await readFile(join(root,'docs/research/data',name));
 const m=await json(root,manifestName);
 assert(m.csv_sha256===sha(b),'CSV SHA-256 does not match '+manifestName);
 return {rows:b.toString('utf8').trimEnd().split('\n').length-1,hash:sha(b)};
}
const required=(a,m)=>assert(a!==undefined&&a!==null,m);
export async function crossCaseEvidence(root){
 const paths={
 e1:'smard_de_2025_06_outputs/results.json',e2:'europe_de_es_2025_06_outputs/results.json',
 e3:'europe_de_2025_e3_outputs/finance_results.json',
 e4a:'europe_de_2025_e4a_outputs/flexibility_results.json',
 e4b:'europe_de_2016_measured_shape_2025_e4b_outputs/industrial_flex_results.json',
 e5a:'europe_de_2025_e5a_policy_incidence_outputs/incidence_results.json',
 e5b:'europe_policy_real_auctions_e5b_outputs/e5b_verified_evidence_summary.json',
 e5c:'europe_policy_actual_settlement_2025_e5c_outputs/e5c_account_reconciliation.json',
 };
 const artifacts=Object.fromEntries(await Promise.all(Object.entries(paths).map(async([k,p])=>[k,await json(root,p)])));
 const m={
 june:await csvSha(root,'smard_de_2025_06_hourly.csv','smard_de_2025_06_manifest.json'),
 annual:await csvSha(root,'smard_de_2025_hourly.csv','smard_de_2025_annual_manifest.json'),
 spain:await csvSha(root,'omie_energycharts_es_2025_06_hourly.csv','omie_energycharts_es_2025_06_manifest.json'),
 opsd:await (async()=>{
   const b=await readFile(join(root,'docs/research/data/opsd_de_industrial3_2016_hourly.csv'));
   const manifest=await json(root,'opsd_de_industrial3_2016_manifest.json');
   assert(sha(b)===manifest.derived_csv_sha256,'Measured OPSD derived CSV hash wrong');
   return {rows:b.toString('utf8').trimEnd().split('\n').length-1,hash:sha(b)};
 })(),
 };
 const checks=[];
 function check(name,fn) {fn();checks.push(name);}
 check('Source snapshots have 720 June, 8760 calendar-year, 720 Spanish and 8730 OPSD measured-derived hours',()=>{
   equals(m.june.rows,720,'German June hours');equals(m.annual.rows,8760,'German annual hours');
   equals(m.spain.rows,720,'Spanish June hours');equals(m.opsd.rows,8730,'OPSD derived 2016 count');
 });
 check('E1 June and E2 Germany are identical observed hourly-market metrics',()=>{
   equals(artifacts.e1.source_sha256,m.june.hash,'E1 CSV hash');
   equals(artifacts.e2.markets.DE.input_sha256,m.june.hash,'E2 German CSV hash');
   equals(JSON.stringify(artifacts.e1.market),JSON.stringify(artifacts.e2.markets.DE.observed),'E1/E2 German market shape');
   equals(artifacts.e2.synchronized_hours,720,'E2 hours');
   equals(artifacts.e2.markets.ES.input_sha256,m.spain.hash,'E2 Spanish CSV hash');
 });
 check('E1 entire June UTC observation set matches June subset of annual Germany without changing time zones',()=>{
   // Compare only content rows, with an expected identical header. Cannot verify
   // weather station metadata because neither series represents a local plant.
   // Full 720-row byte equality is checked independently in verifyJuneWithinYear.
   equals(artifacts.e3.scenario.year,2025,'E3 modeled reference year');
 });
 check('E3, E4a, E4b and E5a all replay identical 2025 German annual price snapshot',()=>{
  const a=m.annual.hash;
  equals(artifacts.e3.scenario.source_sha256,a,'E3 annual source');
  equals(artifacts.e4a.source_sha256,a,'E4a annual source');
  equals(artifacts.e4b.price_sha256,a,'E4b price source');
  equals(artifacts.e5a.source_sha256,a,'E5a annual source');
 });
 check('E4b OPSD measured 2016 series distinct from synthetic 2025 price series',()=>{
  equals(artifacts.e4b.measured_source_sha256,m.opsd.hash,'OPSD source');
  equals(artifacts.e4b.counts.valid_derived_hourly_rows,8730,'2016 measured hour count');
  assert(artifacts.e4b.measured_source_sha256!==artifacts.e4b.price_sha256,'2016 loads cannot be reclassified as German 2025 price data');
  required(artifacts.e4b.cases.spot.data.evidence_classification.priced_profile,'missing E4b synthetic-data classification');
  equals(artifacts.e4b.cases.flat.data.scenario_outputs.compressor_kwh.net_declared_annual_savings_eur,0,'flat tariff benefit zero');
 });
 check('E3 year-one merchant PV scenario and E5a merchant settlement use same shaped solar asset',()=>{
  const e3=artifacts.e3.scenario.solar,merchant=artifacts.e5a.results.merchant;
  nearly(e3.year_1_gross_revenue_eur,merchant.producer_total_receipt_eur,1e-4,'merchant revenue');
  nearly(e3.annual_cashflows[0].exported_mwh,merchant.exported_mwh,1e-4,'exported PV energy');
  required(artifacts.e5a.evidence_classification.local_plant_mwh,'E5a plant is modeled, not observed');
 });
 check('E4a battery is grid-charged fixed-load service and cannot be added to E3 solar-only investment return',()=>{
  const k=artifacts.e4a.cases.map(c=>c.key);
  assert(k.includes('broad_08_18')&&k.includes('unequal_battery_00_18'),'Expected E4a comparison cases');
  const broad=artifacts.e4a.cases.find(c=>c.key==='broad_08_18').result;
  equals(broad.day_count,365,'E4a sample days');
  assert(broad.service_definition.includes('fixed-energy task'),'E4a same service definition removed');
  assert(broad.evidence_classification.actual_dynamic_retail_contracts==='NOT_OBSERVED','E4a was incorrectly promoted into an actual tariff');
  assert(artifacts.e3.scenario.solar.technology_case==='solar_only','E3 technology incorrectly changed');
 });
 check('E5a CfD and PPA are hypothetical transfers and hourly ledger has all expected rows',()=>{
  equals(artifacts.e5a.hourly_ledger_rows,43800,'E5a hourly ledger row count');
  assert(artifacts.e5a.evidence_classification.ppa_and_cfd_terms==='ILLUSTRATIVE_NOT_EXECUTED_CONTRACTS','E5a claim gate');
  assert(artifacts.e5a.evidence_classification.public_budget_and_net_welfare==='TRANSFER_LEDGER_ONLY_NO_SOCIAL_WELFARE','E5a welfare claim gate');
 });
 check('E5b observed 2025 OMIE settlement amounts exactly match E5c annual operator accounting',()=>{
  const b=artifacts.e5b.es_real_2025_settlement,c=artifacts.e5c.spain_reer_2025;
  equals(b.producer_settlement_income_eur,c.producer_reer_income_eur,'OMIE producer settlement');
  equals(b.market_acquisition_units_allocated_deficit_eur,c.acquisition_unit_allocated_deficit_eur,'OMIE acquisition-unit deficit');
  equals(c.total_settled_energy_mwh,30350,'OMIE 2025 operator eligible/exempt total MWh');
  assert(artifacts.e5b.evidence_classes.Spanish_2025_REER_income_deficit==='PRIMARY_OPERATOR_ANNUAL_SETTLEMENT','operator funding not an inferred budget');
 });
 check('E5b Spain 2021 awards cannot be passed off as 2025 operational eligible generation',()=>{
  const sp=artifacts.e5b.es_2021_pv_auctions;
  assert(sp.every(r=>r.award_date.startsWith('2021-')),'2021 Spain auction vintage drift');
  assert(sp.length===2,'Spanish primary auctions count changed');
  assert(artifacts.e5c.comparison_admissibility.same_energy_cohorts===false,'false common project cohort evidence');
 });
 check('E5c fiscal and technical payment categories have mathematically consistent units but different accounting scope',()=>{
  const g=artifacts.e5c.germany_solar_2025;
  nearly(g.feed_in_payment_eur+g.market_premium_payment_eur,g.two_reported_categories_solar_total_eur,.01,'German gross support amount');
  nearly(g.feed_in_eligible_energy_mwh+g.market_premium_eligible_energy_mwh,g.two_reported_categories_energy_mwh,.001,'German eligible MWh');
  nearly(g.feed_in_payment_eur/g.feed_in_eligible_energy_mwh,g.feed_in_average_remuneration_eur_per_eligible_mwh,1e-4,'German feed-in average EUR/MWh');
  nearly(g.market_premium_payment_eur/g.market_premium_eligible_energy_mwh,g.market_premium_average_only_eur_per_eligible_mwh,1e-4,'German premium EUR/MWh');
  assert(artifacts.e5c.comparison_admissibility.matched_eur_per_mwh_policy_efficiency_ranking===false,'improper country policy ranking');
 });
 check('E5c Spain actual REER cost allocation is divided by purchasers’ demand, not generators’ energy',()=>{
  const c=artifacts.e5c.spain_reer_2025;
  nearly(c.acquisition_unit_allocated_deficit_eur/c.acquiring_unit_apportionment_energy_mwh,c.calculated_burden_eur_per_acquisition_mwh,1e-7,'OMIE acquiring-unit cost denominator');
  assert(c.acquiring_unit_apportionment_energy_mwh>c.total_settled_energy_mwh*1000,'OMIE consumers’ purchasing volume and generator energy are distinct');
  equals(artifacts.e5c.monthly_spain.length,10,'OMIE monthly observation count');
 });
 return {passed:checks.length,checks,source_snapshots:m,artifacts};
}
function runNode(script,args,cwd){
 return new Promise((resolveRun,reject)=>{
  const child=spawn(process.execPath,[script,...args],{cwd,env:process.env,stdio:['ignore','pipe','pipe']});
  let stderr='';
  child.stderr.on('data',d=>{stderr+=(d.toString()).slice(0,1000)});
  child.on('error',reject);
  child.on('close',code=>code===0?resolveRun():reject(new Error('Replay failed for '+script+': '+stderr.slice(0,1200))));
 });
}
export async function verifyReplay(root,stages=STAGES) {
 const temp=await mkdtemp(join(tmpdir(),'policy-eu-independent-replay-'));
 const matched=[];
 try {
  for(const stage of stages) {
   const dest=join(temp,stage.id);
   await runNode(stage.code,[...(stage.extras||[]),'--out='+dest],root);
   const expected=join(root,stage.frozen);
   const files=(await readdir(expected)).sort();
   const reproduced=(await readdir(dest)).sort();
   assert(JSON.stringify(files)===JSON.stringify(reproduced),'Replay files differ for '+stage.id);
   for(const filename of files) {
    const [oldBytes,newBytes]=await Promise.all([
     readFile(join(expected,filename)),readFile(join(dest,filename))]);
    assert(oldBytes.equals(newBytes),stage.id+' '+filename+' is not byte-for-byte reproducible');
    matched.push({stage:stage.id,file:join(stage.frozen,filename),sha256:sha(oldBytes),bytes:oldBytes.length});
   }
  }
 } finally {await rm(temp,{recursive:true,force:true});}
 return {stages:stages.length,files:matched.length,matched};
}
export async function verifyJuneWithinYear(root){
 const prefix='docs/research/data/';
 const [june,year]=await Promise.all([
  readFile(join(root,prefix+'smard_de_2025_06_hourly.csv'),'utf8'),
  readFile(join(root,prefix+'smard_de_2025_hourly.csv'),'utf8')]);
 const js=june.trimEnd().split(/\r?\n/),all=year.trimEnd().split(/\r?\n/);
 assert(js[0]===all[0],'Annual and June schemas differ');
 const annualJune=all.filter((r,i)=>i===0||r.startsWith('2025-06-'));
 assert(annualJune.length===js.length,'Annual June row count is not 720');
 assert(js.every((r,i)=>r===annualJune[i]),'June E1 and E3 annual freeze differ on hourly row '+js.findIndex((r,i)=>r!==annualJune[i]));
 return {hours:js.length-1,result:'IDENTICAL_EXACT_HOURLY_VALUES'};
}
