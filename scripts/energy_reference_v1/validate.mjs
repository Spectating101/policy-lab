/** Independent JS physical-state verifier for frozen, entirely synthetic DC lab.
 * Does NOT import the Python oracle or Policy Lab's own physics validators.
 * A numerically plausible CSV remains L0/SYNTHETIC, never a certified meter.
 */
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';

export const HEADERS=['start_utc','pv_w','load_w','charge_bus_w','discharge_bus_w',
 'spill_w','grid_export_w','secondary_pv_wh','secondary_load_wh'];
export const checksum=s=>createHash('sha256').update(s).digest('hex');
const ok=(v,m)=>{if(!v)throw new Error('DC_REFERENCE_INVALID: '+m)};
const near=(a,b,tol=1e-7)=>Math.abs(a-b)<=tol;
const strictNumber=(raw,name)=>{
 ok(typeof raw==='string'&&/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw),
   'expected non-negative decimal '+name);
 const x=Number(raw);ok(Number.isFinite(x)&&x>=0,'nonfinite/negative '+name);
 return x;
};
const normalize=txt=>{
 ok(typeof txt==='string'&&txt.length>0&&Buffer.byteLength(txt,'utf8')<=100000,
  'missing or oversized input');
 const lines=txt.trimEnd().split(/\r?\n/);
 ok(lines.length>=3&&lines.length<=10003,'fixture 2..10000 intervals');
 ok(lines[0]===HEADERS.join(','),'bad units or exact header order');
 return lines.slice(1).map((line,i)=>{
  const cells=line.split(',');
  ok(cells.length===HEADERS.length,'bad column count '+i);
  const time=cells[0];
  ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/.test(time),'strict explicit UTC required '+i);
  const t=Date.parse(time);
  ok(Number.isFinite(t)&&new Date(t).toISOString()===time.replace('Z','.000Z'),
   'invalid time '+i);
  const value={start_utc:time};
  for(let j=1;j<HEADERS.length;j++)value[HEADERS[j]]=strictNumber(cells[j],HEADERS[j]+' '+i);
  return {t,...value};
 });
};
export function assessDcBusCsv(csvText,protocol){
 ok(protocol?.schema==='policylab.reference_station_dc_plant.v1.frozen',
  'unsupported reference protocol');
 ok(protocol?.site_type==='ISOLATED_OFF_GRID_DC_BUS',
  'grid-connected plant not supported by off-grid reference');
 const m=protocol.measurement,r=protocol.rated;
 const profile=normalize(csvText);
 const minutes=Number(protocol.cadence_minutes);
 ok(Number.isInteger(minutes)&&minutes>0&&minutes<=60,'bad cadence');
 const dtHours=minutes/60;
 const limits={pv_w:Number(r.pv_max_w),load_w:Number(r.load_max_w),
  charge_bus_w:Number(r.charge_bus_max_w),discharge_bus_w:Number(r.discharge_bus_max_w)};
 const storage=Number(r.battery_capacity_wh);
 let soc=Number(r.initial_soc_wh),loss=0,busResidualWh=0;
 const chargeEfficiency=Number(r.battery_charge_efficiency_decimal),
  dischargeEfficiency=Number(r.battery_discharge_efficiency_decimal);
 ok(chargeEfficiency>0&&chargeEfficiency<=1&&
    dischargeEfficiency>0&&dischargeEfficiency<=1,'bad efficiency');
 let prev=NaN;
 const sums=Object.fromEntries([...HEADERS.slice(1,7).map(x=>x.replace('_w','_wh')),
   'secondary_pv_wh','secondary_load_wh'].map(x=>[x,0]));
 for (const [i,x] of profile.entries()){
  if(i>0)ok(x.t===prev+minutes*60000,'interval gap or overlap '+i);
  prev=x.t;
  for(const [name,max] of Object.entries(limits)){
   ok(x[name]<=max+1e-10,'power nameplate exceeded '+name+' '+i);
  }
  ok(x.grid_export_w===0,'no grid-export meter exists in isolated off-grid fixture '+i);
  ok(!(x.charge_bus_w>0&&x.discharge_bus_w>0),
   'battery simultaneous charge and discharge '+i);
  const residual=x.pv_w+x.discharge_bus_w-x.load_w-x.charge_bus_w-x.spill_w-x.grid_export_w;
  ok(near(residual,0,1e-8),'bus conservation failure row '+i);
  busResidualWh+=residual*dtHours;
  const chargeWh=x.charge_bus_w*dtHours;
  const dischargeWh=x.discharge_bus_w*dtHours;
  soc+=chargeWh*chargeEfficiency-dischargeWh/dischargeEfficiency;
  loss+=chargeWh*(1-chargeEfficiency)+dischargeWh*(1/dischargeEfficiency-1);
  ok(soc>=-1e-8&&soc<=storage+1e-8,'battery SOC out of 0..capacity '+i);
  for(const field of HEADERS.slice(1,7))sums[field.replace('_w','_wh')]+=x[field]*dtHours;
  for(const [meter,watts] of [['secondary_pv_wh','pv_w'],['secondary_load_wh','load_w']]){
   ok(near(x[meter],x[watts]*dtHours,
     Number(m.secondary_per_interval_tolerance_wh)+1e-9),
      'secondary observer discrepancy '+meter+' '+i);
   sums[meter]+=x[meter];
  }
 }
 for(const [key,primary] of [['secondary_pv_wh','pv_wh'],['secondary_load_wh','load_wh']]){
  ok(near(sums[key],sums[primary],Number(m.secondary_totals_tolerance_wh)+1e-9),
   'secondary total drift '+key);
 }
 ok(near(soc,Number(m.terminal_soc_observer_wh),
  Number(m.soc_tolerance_wh)+1e-9),'independent simulated SOC observer mismatch');
 const fullResidual=sums.pv_wh-sums.load_wh-sums.spill_wh-
   (soc-Number(r.initial_soc_wh))-loss;
 ok(near(fullResidual,0,1e-7),'whole-system conservation failure');
 ok(near(busResidualWh,0,1e-7),'bus energy residual nonzero');
 const finish=Number(soc.toFixed(9));
 const totals=Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,Number(v.toFixed(9))]));
 return {
  schema:'policylab.reference_dc_assessment.v1',
  measurement_class:'ENTIRELY_SYNTHETIC_OFF_GRID_DC_BUS',
  provenance:'L0_UNVERIFIED',source_instrument_authentic:false,
  distinct_physical_meters_verified:false,site_grid_connection:false,
  real_grid_export_meter:false,eligible_grid_export_wh:0,
  can_support_spk_issuance:false,energy_certificate_eligibility:false,
  rows:profile.length,totals,battery_soc_final_wh:finish,
  battery_internal_loss_wh:Number(loss.toFixed(9)),
  bus_energy_residual_wh:Number(busResidualWh.toFixed(9)),
  whole_system_residual_wh:Number(fullResidual.toFixed(9)),
  physics_screen:'PASS_SYNTHETIC_ONLY',
  warnings:['Synthetically generated secondary instrument values are not independently calibrated readings.',
   'No grid connection or directional grid-export meter: PV generation or battery discharge is not grid export.',
   'Arithmetic/model agreement does not authenticate custody, meter identities or legal energy rights.']
 };
}
export function validateFrozenReference(csvText,oracleJson,protocolText){
 const oracle=JSON.parse(oracleJson),protocol=JSON.parse(protocolText);
 ok(oracle?.schema==='policylab.plrs4_decimal_oracle.v1','invalid independent oracle schema');
 ok(oracle.source_frozen_protocol_sha256===checksum(protocolText),
  'source protocol fingerprint mismatch');
 ok(oracle.csv_sha256===checksum(csvText),'source CSV fingerprint mismatch');
 ok(oracle.source_assurance==='SYNTHETIC_NOT_MEASURED'&&
    !oracle.source_signature_verified&&!oracle.physical_instrument_calibrated,
   'source erroneously claims actual instrument assurance');
 const result=assessDcBusCsv(csvText,protocol);
 ok(result.rows===Number(protocol.expected.rows),'frozen row count mismatch');
 for(const [key,value] of Object.entries(result.totals)){
  ok(near(value,Number(protocol.expected[key]),1e-7),
   'independent frozen expected value mismatch '+key);
  ok(near(value,Number(oracle.totals[key]),1e-7),
   'Python Decimal vs Node JS disagreement '+key);
 }
 ok(near(result.battery_soc_final_wh,Number(protocol.expected.soc_final_wh),1e-7),
  'frozen SOC mismatch');
 ok(near(result.battery_internal_loss_wh,Number(protocol.expected.battery_loss_wh),1e-7),
  'frozen battery internal loss mismatch');
 ok(near(result.battery_soc_final_wh,Number(oracle.battery_soc_final_wh),1e-7),
  'Python vs Node battery SOC mismatch');
 ok(result.totals.grid_export_wh===0&&result.eligible_grid_export_wh===0,
   'invalid grid-export inference');
 return {
  ...result, independent_python_oracle_agrees:true,
  frozen_protocol_sha256:checksum(protocolText),
  frozen_csv_sha256:checksum(csvText),
  release_gate:{physical_reference_built:false,real_instrument_calibrated:false,
   grid_export_authenticated:false,actual_spk_issuance_allowed:false,
   software_energy_arithmetic_reference:true}
 };
}
const isCLI=process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname);
if(isCLI){
 try{
  const args=process.argv.slice(2);
  ok(args.length===6&&args[0]==='--csv'&&args[2]==='--oracle'&&args[4]==='--out',
   'usage --csv file --oracle file --out ignored-folder');
  const root=process.cwd(),out=path.resolve(args[5]);
  ok(out.startsWith(path.join(root,'dist/research/energy-reference-v1/') ),
   'write only ignored private reference scratch');
  const [csv,oracle,protocol]=await Promise.all([readFile(args[1],'utf8'),
   readFile(args[3],'utf8'),readFile('docs/product/energy_reference_v1/FROZEN_PROTOCOL.json','utf8')]);
  const r=validateFrozenReference(csv,oracle,protocol);
  await mkdir(out,{recursive:true});
  await writeFile(path.join(out,'JS_VALIDATION.json'),JSON.stringify(r,null,2)+'\n');
  console.log(JSON.stringify(r,null,2));
 }catch(err){console.error(err.message);process.exitCode=1;}
}
