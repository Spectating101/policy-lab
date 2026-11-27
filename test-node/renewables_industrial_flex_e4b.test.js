const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile,writeFile,mkdtemp}=require('node:fs/promises');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {spawnSync}=require('node:child_process');
let model,base;
test.before(async()=>{
 model=await import('../scripts/lib/renewables_industrial_flex_e4b.mjs');
 base=await import('../scripts/lib/renewables_economics.mjs');
});
const input=async()=>{
 const p='docs/research/data/';
 const [load,loadInfo,price,priceInfo]=await Promise.all([
  readFile(p+'opsd_de_industrial3_2016_hourly.csv','utf8'),
  readFile(p+'opsd_de_industrial3_2016_manifest.json','utf8'),
  readFile(p+'smard_de_2025_hourly.csv','utf8'),
  readFile(p+'smard_de_2025_annual_manifest.json','utf8'),
 ]);
 return {load,loadInfo:JSON.parse(loadInfo),price,priceInfo:JSON.parse(priceInfo)};
};
test('OPSD source is actual 2016 measured cumulative difference, pin both original and derived data',async()=>{
 const v=await input(), rows=model.parseMeasured2016(v.load,v.loadInfo);
 assert.equal(v.loadInfo.input_full_source_sha256,'15956440b27465686eae2abf5895cbc3dab80f934a891bcb2f4f944428e97d60');
 assert.equal(base.sha256(v.load),'716ccb416f03578bd184737788bf90b25b352386df83e9d6823f6f042c647bef');
 assert.equal(rows.length,8730);
 assert.equal(v.loadInfo.counts.excluded_interpolated_endpoint,54);
 assert.equal(rows[0].timestamp_utc,'2016-01-01T00:00:00.000Z');
 assert.equal(rows.at(-1).timestamp_utc,'2016-12-31T23:00:00.000Z');
 assert.equal(rows[0].compressor_kwh,1.898);
 assert.ok(rows.every(r=>model.CHANNELS.every(k=>Number.isFinite(r[k])&&r[k]>=0)));
 assert.throws(()=>model.parseMeasured2016(v.load,{...v.loadInfo,derived_csv_sha256:'wrong'}),/SHA-256/);
});
test('archetype has month × weekday/weekend × local hour bins, with multiple observations',async()=>{
 const v=await input(),rows=model.parseMeasured2016(v.load,v.loadInfo);
 const bins=model.buildMeasuredArchetype(rows);
 assert.equal(bins.length,576);
 assert.ok(bins.every(b=>b.observations>=2));
 assert.ok(bins.every(b=>Number.isFinite(b.compressor_kwh)&&b.compressor_kwh>=0));
});
test('2025 Berlin local day includes DST 23 and 25 hours, without artificial nonexistent local times',async()=>{
 const v=await input(),rows=model.parseMeasured2016(v.load,v.loadInfo);
 const market=base.parseHourlyMarketCsv(v.price);
 const profile=model.construct2025Profile(market,model.buildMeasuredArchetype(rows));
 const counts=new Map();
 for(const r of profile)counts.set(r.local_date,(counts.get(r.local_date)||0)+1);
 assert.equal(counts.get('2025-03-30'),23);
 assert.equal(counts.get('2025-10-26'),25);
 assert.equal([...counts.values()].reduce((a,b)=>a+b,0),8760);
 assert.equal(profile[0].local_date,'2025-01-01');
 assert.equal(profile.at(-1).local_date,'2026-01-01');
});
test('baseline and shifted energy are conserved each local day, peak is bounded',async()=>{
 const v=await input();
 const result=model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,v.price,v.priceInfo);
 assert.equal(result.source_meters_count,8730);
 assert.equal(result.archetype_bins,576);
 for(const o of Object.values(result.scenario_outputs)){
   assert.equal(o.observed_2025_price_hours,8760);
   assert.equal(o.day_count,364);
   assert.equal(o.excluded_boundary_partial_days,2);
   assert.equal(o.evaluated_complete_local_day_hours,8736);
   assert.equal(o.daily[0].local_date,'2025-01-02');
   assert.equal(o.daily.at(-1).local_date,'2025-12-31');
   assert.ok(o.shifted_energy_kwh>=0);
   for(const d of o.daily){
     assert.ok(Math.abs(d.original_energy_kwh-d.after_energy_kwh)<1e-6);
     assert.ok(d.after_peak_kw<=d.original_peak_kw*1.15+1e-6);
   }
   assert.ok(o.net_declared_annual_savings_eur>=0);
 }
});
test('flat tariff blocks all shifting even with observed wholesale price variation',async()=>{
 const v=await input();
 const r=model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,v.price,v.priceInfo,{wholesale_passthrough_fraction:0});
 for(const o of Object.values(r.scenario_outputs)){
  assert.equal(o.shifted_energy_kwh,0);
  assert.equal(o.net_declared_annual_savings_eur,0);
  assert.equal(o.wholesale_cost_reduction_eur,0);
 }
});
test('frictions reduce potential; charging for increased peak may overwhelm commodity value',async()=>{
 const v=await input();
 const spot=model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,v.price,v.priceInfo);
 const friction=model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,v.price,v.priceInfo,{shift_operating_cost_eur_mwh:20});
 const partial=model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,v.price,v.priceInfo,{wholesale_passthrough_fraction:.5,shift_operating_cost_eur_mwh:20,incremental_peak_charge_eur_kw_year:50});
 assert.equal(spot.scenario_outputs.compressor_kwh.net_declared_annual_savings_eur,90.58449107);
 assert.equal(spot.scenario_outputs.cooling_aggregate_kwh.net_declared_annual_savings_eur,246.74756076);
 for(const key of model.CHANNELS) {
  const a=spot.scenario_outputs[key],b=friction.scenario_outputs[key],c=partial.scenario_outputs[key];
  assert.ok(b.shifted_energy_kwh<=a.shifted_energy_kwh+1e-6);
  assert.ok(b.net_declared_annual_savings_eur<=a.net_declared_annual_savings_eur+1e-6);
  assert.ok(c.net_declared_annual_savings_eur<=b.net_declared_annual_savings_eur+1e-6);
 }
 assert.ok(partial.scenario_outputs.compressor_kwh.net_declared_annual_savings_eur<0);
});
test('invalid schedule, peaks, assumed prices and unlisted channels are rejected',()=>{
 assert.throws(()=>model.validateAssumptions({hidden_subsidy:20}),/Unknown/);
 assert.throws(()=>model.validateAssumptions({shiftable_fraction:1.1}),/Invalid/);
 assert.throws(()=>model.validateAssumptions({wholesale_passthrough_fraction:NaN}),/Invalid/);
 assert.throws(()=>model.validateAssumptions({donor_earliest_local_hour:8}),/window/);
 assert.throws(()=>model.validateAssumptions({peak_multiplier:0.9}),/Peak/);
 assert.throws(()=>model.validateAssumptions({maximum_advance_hours:4.5}),/integer/);
 assert.throws(()=>model.dispatchMeasuredShape([], 'unknown'),/Unsupported/);
});
test('one cannot quietly replace 2025 market data with June or a missing fingerprint',async()=>{
 const v=await input();
 assert.throws(()=>model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,v.price,{...v.priceInfo,csv_sha256:'bad'}),/hash/);
 const june=await readFile('docs/research/data/smard_de_2025_06_hourly.csv','utf8');
 assert.throws(()=>model.analyzeMeasuredIndustrialE4B(v.load,v.loadInfo,june,{...v.priceInfo,csv_sha256:base.sha256(june)}),/full 2025/);
});
test('standalone CLI generates all 4 scenario outputs and machine-reviewable report',async()=>{
 const out=await mkdtemp(join(tmpdir(),'policy-e4b-'));
 const r=spawnSync(process.execPath,['scripts/renewables_industrial_flex_e4b.mjs','--out='+out],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 const result=JSON.parse(await readFile(join(out,'industrial_flex_results.json'),'utf8'));
 const report=await readFile(join(out,'industrial_flex_report.md'),'utf8');
 assert.equal(Object.keys(result.cases).length,4);
 assert.equal(result.cases.spot.data.scenario_outputs.compressor_kwh.observed_2025_price_hours,8760);
 assert.match(report,/not actual observed 2025 consumption/i);
 assert.match(report,/NOT actual negotiated industrial electricity prices/);
 const assumptions=join(out,'test.json');
 await writeFile(assumptions,JSON.stringify({shiftable_fraction:.1,peak_multiplier:1.05}));
 const custom=spawnSync(process.execPath,['scripts/renewables_industrial_flex_e4b.mjs','--assumptions='+assumptions,'--out='+join(out,'custom')],{encoding:'utf8'});
 assert.equal(custom.status,0,custom.stderr);
 const edited=JSON.parse(await readFile(join(out,'custom','industrial_flex_results.json'),'utf8'));
 assert.ok(edited.cases.spot.data.scenario_outputs.compressor_kwh.shifted_energy_kwh<result.cases.spot.data.scenario_outputs.compressor_kwh.shifted_energy_kwh);
});
