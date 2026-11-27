const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile,mkdtemp}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {spawnSync}=require('node:child_process');
let e5,market;
test.before(async()=>{
 e5=await import('../scripts/lib/renewables_policy_incidence_e5.mjs');
 market=await import('../scripts/lib/renewables_economics.mjs');
});
const input=async()=>{
 const p='docs/research/data/';
 const [csv,json]=await Promise.all([readFile(p+'smard_de_2025_hourly.csv','utf8'),readFile(p+'smard_de_2025_annual_manifest.json','utf8')]);
 return {csv,manifest:JSON.parse(json)};
};
const sample=(prices,production)=>prices.map((price,i)=>({
 timestamp_utc:new Date(Date.UTC(2025,0,1,i)).toISOString(),
 timestampMs:Date.UTC(2025,0,1,i),price_eur_mwh:price,solar_generation_mwh:production[i],
}));
const sum=(line)=>['producer_cash_eur','market_buyers_cash_eur','private_offtaker_cash_eur','public_counterparty_cash_eur','vulnerable_final_customer_rebate_eur','other_final_customer_rebate_eur'].reduce((s,k)=>s+line[k],0);

test('pure merchant market: producer receives spot proceeds and market buyer pays opposite amount',()=>{
 const row=sample([50],[100]);const r=e5.settleE5Case(row,{settlement_technology:'merchant',settlement_volume_fraction:0,final_customer_rebate_fraction:0});
 assert.equal(r.producer_total_receipt_eur,50);
 assert.equal(r.producer_spot_receipt_eur,50);
 assert.equal(r.public_net_before_customer_rebate_eur,0);
 assert.equal(r.private_offtaker_net_cash_eur,0);
 assert.equal(r.ledger[0].market_buyers_cash_eur,-50);
 assert.equal(r.final_settlement_ledger_sum_eur,0);
});
test('private as-produced PPA leaves physical production unchanged and transfers price risk',()=>{
 const s=sample([40,100],[100,100]);
 const r=e5.settleE5Case(s,{settlement_technology:'private_ppa',strike_eur_mwh:70,final_customer_rebate_fraction:0});
 assert.equal(r.producer_spot_receipt_eur,140);
 assert.equal(r.producer_total_receipt_eur,140);
 assert.equal(r.private_offtaker_net_cash_eur,0);
 assert.equal(r.exported_mwh,2);
 assert.equal(r.ledger[0].private_offtaker_cash_eur,-30);
 assert.equal(r.ledger[1].private_offtaker_cash_eur,30);
 assert.ok(r.ledger.every(line=>Math.abs(sum(line))<1e-6));
});
test('CfD high strike pays producer, reduces public balance; lower strike recovers for public',()=>{
 const s=sample([40,100],[100,100]);
 const r=e5.settleE5Case(s,{settlement_technology:'cfd',strike_eur_mwh:90});
 assert.equal(r.producer_total_receipt_eur,180);
 assert.equal(r.public_net_before_customer_rebate_eur,-40);
 assert.equal(r.public_gross_support_hourly_payments_eur,50);
 assert.equal(r.public_gross_positive_hourly_collections_eur,10);
 const c=e5.settleE5Case(s,{settlement_technology:'cfd',strike_eur_mwh:60});
 assert.equal(c.public_net_before_customer_rebate_eur,20);
 assert.equal(c.final_customer_total_lump_sum_rebate_eur,16);
 assert.equal(c.vulnerable_final_customer_lump_sum_eur,9.6);
 assert.equal(c.other_final_customer_lump_sum_eur,6.4);
 assert.equal(c.public_net_after_rebate_eur,4);
 assert.ok(c.ledger.every(line=>Math.abs(sum(line))<1e-6));
});
test('negative-price CfD suspension avoids production incentive, while unguarded CfD does not',()=>{
 const s=sample([-100,80],[100,100]);
 const guarded=e5.settleE5Case(s,{settlement_technology:'cfd',strike_eur_mwh:90});
 const unguarded=e5.settleE5Case(s,{settlement_technology:'cfd',strike_eur_mwh:90,negative_hour_export:true,negative_hour_support:true});
 assert.equal(guarded.exported_mwh,1);
 assert.equal(unguarded.exported_mwh,2);
 assert.equal(guarded.producer_total_receipt_eur,90);
 assert.equal(unguarded.producer_total_receipt_eur,180);
 assert.equal(guarded.public_net_before_customer_rebate_eur,-10);
 assert.equal(unguarded.public_net_before_customer_rebate_eur,-200);
 assert.equal(unguarded.ledger[0].generator_spot_receipt_eur,-100);
 assert.ok(unguarded.ledger.every(line=>Math.abs(sum(line))<1e-6));
});
test('rebate is capped by positive NET public receipts, never by gross hourly proceeds or a public deficit',()=>{
 const s=sample([40,100],[100,100]);
 const publicPayout=e5.settleE5Case(s,{settlement_technology:'cfd',strike_eur_mwh:90});
 assert.equal(publicPayout.public_net_before_customer_rebate_eur,-40);
 assert.equal(publicPayout.final_customer_total_lump_sum_rebate_eur,0);
 const publicNet=e5.settleE5Case(s,{settlement_technology:'cfd',strike_eur_mwh:60});
 assert.ok(publicNet.final_customer_total_lump_sum_rebate_eur<=publicNet.public_net_before_customer_rebate_eur);
 assert.equal(publicNet.final_settlement_ledger_sum_eur,0);
});
test('invalid synthetic fiscal terms, settlement types and unsupported implicit hedging are rejected',()=>{
 assert.throws(()=>e5.validateE5({hidden_tax_surcharge:50}),/Unknown/);
 assert.throws(()=>e5.validateE5({strike_eur_mwh:Infinity}),/Invalid/);
 assert.throws(()=>e5.validateE5({settlement_volume_fraction:1.1}),/Invalid/);
 assert.throws(()=>e5.validateE5({final_customer_rebate_fraction:-.01}),/Invalid/);
 assert.throws(()=>e5.validateE5({negative_hour_export:'yes'}),/boolean/);
 assert.throws(()=>e5.validateE5({settlement_technology:'subsidy'}),/technology/);
 assert.throws(()=>e5.validateE5({settlement_technology:'private_ppa'}),/rebates/);
 assert.throws(()=>e5.validateE5({settlement_technology:'merchant',settlement_volume_fraction:1,final_customer_rebate_fraction:0}),/hedged volume/);
 assert.throws(()=>e5.settleE5Case([]),/No market/);
});
test('pinned 2025 full calendar-year profile, five scenario baselines, and zero-sum accounting',async()=>{
 const {csv,manifest}=await input(),r=e5.evaluateE5Annual(csv,manifest);
 assert.equal(r.year,2025);
 assert.equal(r.source_sha256,'0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6');
 assert.equal(Object.keys(r.results).length,5);
 assert.equal(r.results.merchant.hours,8760);
 assert.equal(r.results.merchant.producer_total_receipt_eur,69858.03432123);
 assert.equal(r.results.private_ppa_70.producer_total_receipt_eur,75161.82577372);
 assert.equal(r.results.cfd_90.producer_total_receipt_eur,96636.63313748);
 assert.equal(r.results.cfd_50_rebate.public_net_before_customer_rebate_eur,16171.01591165);
 assert.equal(r.results.cfd_50_rebate.final_customer_total_lump_sum_rebate_eur,12936.81272932);
 assert.equal(r.hypothetical_negative_supported_extra_export_mwh,341.58002501);
 assert.equal(r.hypothetical_negative_supported_extra_public_cost_eur,35394.08150813);
 for(const scenario of Object.values(r.results)){
  assert.equal(scenario.ledger.length,8760);
  assert.equal(scenario.monthly.length,12);
  assert.ok(Math.abs(scenario.final_settlement_ledger_sum_eur)<1e-6);
  assert.ok(scenario.ledger.every(line=>Math.abs(sum(line))<3e-7));
  assert.ok(Math.abs(scenario.eligible_hedged_generation_mwh-scenario.exported_mwh)<1e-5 || scenario.scheme==='merchant');
 }
 assert.ok(r.unsupported_claims.some(c=>c.includes('July 17 2027')));
});
test('year boundary, checksum and June extrapolation checks are enforced',async()=>{
 const {csv,manifest}=await input();
 assert.throws(()=>e5.evaluateE5Annual(csv,{...manifest,csv_sha256:'no'}),/SHA-256/);
 const june=await readFile('docs/research/data/smard_de_2025_06_hourly.csv','utf8');
 assert.throws(()=>e5.evaluateE5Annual(june,{...manifest,csv_sha256:market.sha256(june)}),/full UTC 2025/);
 assert.throws(()=>e5.evaluateE5Annual(csv,{...manifest,year:2024}),/full UTC 2025/);
});
test('independently replayed CLI report documents policy limitation and net public distributions',async()=>{
 const out=await mkdtemp(join(tmpdir(),'policy-e5a-'));
 const cmd=spawnSync(process.execPath,['scripts/renewables_policy_incidence_e5.mjs','--out='+out],{encoding:'utf8'});
 assert.equal(cmd.status,0,cmd.stderr);
 const result=JSON.parse(await readFile(join(out,'incidence_results.json'),'utf8'));
 const ledger=await readFile(join(out,'incidence_hourly_ledger.csv'),'utf8');
 const report=await readFile(join(out,'incidence_report.md'),'utf8');
 assert.equal(Object.keys(result.results).length,5);
 assert.equal(result.hourly_ledger_rows,43800);
 assert.equal(market.sha256(ledger),result.hourly_ledger_sha256);
 assert.equal(ledger.trimEnd().split('\n').length,43801);
 assert.match(ledger.split('\n')[0],/^scenario,timestamp_utc,day_ahead_eur_mwh/);
 assert.equal(result.results.merchant.ledger,undefined);
 assert.equal(result.results.cfd_50_rebate.final_customer_total_lump_sum_rebate_eur,12936.81272932);
 assert.match(report,/17 July 2027/);
 assert.match(report,/not actual/i);
 assert.match(report,/positive net-year CfD collections/);
});
