import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {assessObservedSolar2025} from '../scripts/lib/renewables_solar_capture_e6a.mjs';
const D='docs/research/data/';
const load=async()=>Promise.all([
 readFile(D+'smard_de_2025_hourly.csv','utf8'),
 readFile(D+'smard_de_2025_annual_manifest.json','utf8').then(JSON.parse),
]);
const almost=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<=tolerance,actual+' not within '+tolerance+' of '+expected);
test('original SMARD 2025 year is strictly pinned and contains every UTC hour',async()=>{
 const [csv,manifest]=await load(),v=assessObservedSolar2025(csv,manifest);
 assert.equal(manifest.csv_sha256,'0909f90dde2c09afe9285e89cfec5eb43c18f853ee83ab5e0a2356c8c94cf3b6');
 assert.equal(v.year,2025);
 assert.equal(v.annual.hours,8760);
 assert.equal(Object.keys(v.by_utc_calendar_month).length,12);
 assert.equal(Object.values(v.by_utc_calendar_month).reduce((n,m)=>n+m.hours,0),8760);
 assert.equal(Object.values(v.by_wholesale_price_band).reduce((n,m)=>n+m.hours,0),8760);
});
test('negative price hours are 6.54%, but solar generation in them is 24.13%',async()=>{
 const [csv,manifest]=await load(),v=assessObservedSolar2025(csv,manifest),a=v.annual;
 assert.equal(a.negative_price_hours,573);
 almost(a.negative_price_hour_fraction,0.06541096);
 almost(a.negative_price_pv_energy_fraction,0.24134466);
 almost(a.pv_energy_negative_price_mwh,17807335.26,1e-5);
 almost(a.pv_generation_mwh,73783836.57,1e-5);
});
test('2025 wholesale market mean and solar-weighted exposure preserve capture-price gap',async()=>{
 const [csv,manifest]=await load(),v=assessObservedSolar2025(csv,manifest),a=v.annual;
 almost(a.average_day_ahead_eur_mwh,89.32831849);
 almost(a.pv_weighted_market_price_eur_mwh,46.07165655);
 almost(a.pv_capture_ratio,0.51575645);
 almost(a.negative_price_pv_energy_market_value_eur,-242512932.29,0.01);
 almost(a.wholesale_price_times_pv_energy_eur,a.nonnegative_hour_pv_energy_market_value_eur+a.negative_price_pv_energy_market_value_eur,0.01);
});
test('May/June source means expose strongly seasonal PV concentration, not a claim about individual sites',async()=>{
 const [csv,manifest]=await load(),v=assessObservedSolar2025(csv,manifest);
 const may=v.by_utc_calendar_month['2025-05'],jun=v.by_utc_calendar_month['2025-06'];
 assert.equal(may.negative_price_hours,129);
 assert.equal(jun.negative_price_hours,141);
 almost(may.negative_price_pv_energy_fraction,0.4366,0.0002);
 almost(jun.negative_price_pv_energy_fraction,0.46940624);
 almost(may.pv_weighted_market_price_eur_mwh,21.67465092,0.1);
 almost(jun.pv_weighted_market_price_eur_mwh,20.06969366);
 assert.equal(v.source.recipient_contract_terms_observed,false);
 assert.equal(v.source.causal_marginal_capture_as_capacity_grows_identified,false);
});
test('all five mutually exclusive price bands reconstruct annual market, energy and PV market exposure',async()=>{
 const [csv,manifest]=await load(),v=assessObservedSolar2025(csv,manifest),a=v.annual;
 const all=Object.values(v.by_wholesale_price_band);
 almost(all.reduce((n,m)=>n+m.pv_generation_mwh,0),a.pv_generation_mwh,0.001);
 almost(all.reduce((n,m)=>n+m.wholesale_price_times_pv_energy_eur,0),a.wholesale_price_times_pv_energy_eur,0.01);
 assert.equal(v.by_wholesale_price_band.negative.hours,a.negative_price_hours);
});
test('source tampering and incomplete year, disordered hours or changed geography cannot pass verification',async()=>{
 const [csv,manifest]=await load();
 const tampered={...manifest,csv_sha256:'0'.repeat(64)};
 assert.throws(()=>assessObservedSolar2025(csv,tampered),/fingerprint/);
 assert.throws(()=>assessObservedSolar2025(csv.slice(0,-45),manifest),/altered/);
 assert.throws(()=>assessObservedSolar2025(csv,{...manifest,market_price_series:'Different market'}),/DE-LU/);
 assert.throws(()=>assessObservedSolar2025(csv.split('\n').slice(0,-3).join('\n')+'\n',manifest),/altered/);
 const target=csv.replace('2025-01-01T00:00:00.000Z,1.6,9.5','2025-01-01T00:00:00.000Z,999.6,9.5');
 assert.throws(()=>assessObservedSolar2025(target,manifest),/altered/);
});
test('ex-post negative-price screen is only arithmetic; no investor profit or social-welfare claim',async()=>{
 const [csv,manifest]=await load(),v=assessObservedSolar2025(csv,manifest),s=v.ex_post_screening_not_dispatch;
 almost(s.pv_energy_share_omitted,0.24134466);
 assert.equal(s.no_price_or_supply_curve_response_modeled,true);
 assert.equal(s.not_an_achievable_profit_or_welfare_gain,true);
 assert.equal(v.source.grid_constraint_curtailment_measured,false);
 assert.equal(v.limits.some(x=>/revenue physically collected/i.test(x)),true);
});
test('offline source replay writes source-pinned JSON and clear 2025 annual/monthly report',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'e6a-observed-'));
 const run=spawnSync(process.execPath,['scripts/renewables_solar_capture_e6a.mjs','--out='+tmp],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const values=JSON.parse(await readFile(join(tmp,'solar_capture_2025.json'),'utf8'));
 const report=await readFile(join(tmp,'solar_capture_report.md'),'utf8');
 assert.equal(values.annual.negative_price_hours,573);
 assert.match(report,/24.13%/);
 assert.match(report,/46.07\/MWh/);
 assert.match(report,/2025-05/);
 assert.match(report,/NOT generator bank receipts/);
});
