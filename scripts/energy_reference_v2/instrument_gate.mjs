/** PLRS-5 — purely SYNTHETIC instrument-path independence and data checks.
 * A positive result is never physical-source attestation or actual SPK eligibility.
 */
import {createHash} from 'node:crypto';
const ok=(v,m)=>{if(!v)throw Error('PLRS5_CAPTURE_INVALID: '+m)};
const hash=text=>createHash('sha256').update(text).digest('hex');
const preciseIso=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x)&&
 Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x.replace('Z','.000Z');
const positive=(x,m)=>{ok(typeof x==='number'&&Number.isFinite(x)&&x>=0,m);return x};
const channels=['pv','load'];
const profiles={
 pv:['pv_w','secondary_pv_wh'],
 load:['load_w','secondary_load_wh']
};
export function makeSyntheticCapture(protocol,plrs4Protocol,sourceRaw){
 ok(protocol.schema==='policylab.plrs5_instrument_gate_protocol.v1','wrong protocol');
 ok(plrs4Protocol.schema==='policylab.reference_station_dc_plant.v1.frozen','invalid input oracle');
 const samples=plrs4Protocol.time_series;
 const result={schema:'policylab.plrs5_synthetic_two_path_capture.v1',
  capture_kind:'SYNTHETIC_NOT_INSTALLED',source_oracle_sha256:hash(sourceRaw),
  no_installed_electrical_devices:true,certified_calibration_records_verified:false,
  real_grid_export_meter:false,measured_grid_export_wh:null,
  source_assurance:'L0_SYNTHETIC',
  source_rated_bus_voltage_v:protocol.design.nominal_bus_volts,
  source_rated_power_w:protocol.design.max_power_w,
  current_sensor_safe_max_a:protocol.design.primary_monitor_high_range_max_amps,
  channels:{}};
 for(const channel of channels){
  const [input,observer]=profiles[channel];
  result.channels[channel]={
   primary:{device_id:'SIM_P_'+channel.toUpperCase(),logger_id:'SIM_LOG_P_'+channel.toUpperCase(),
    instrument_family:'INA228_BREAKOUT_CANDIDATE',method:'SHUNT_ADC',
    serial:'SIM_NO_REAL_SERIAL',calibration_certificate:null},
   reference:{device_id:'SIM_R_'+channel.toUpperCase(),logger_id:'SIM_LOG_R_'+channel.toUpperCase(),
    instrument_family:'LAB_DMM_CANDIDATE',method:'REFERENCE_DMM_SHUNT',
    serial:'SIM_NO_REAL_SERIAL',calibration_certificate:null},
   readings:samples.map(x=>({
    start_utc:x.start_utc,primary_clock_utc:x.start_utc,reference_clock_utc:x.start_utc,
    primary_wh:Number((Number(x[input])*plrs4Protocol.cadence_minutes/60).toFixed(8)),
    reference_wh:Number(x[observer])
   }))
  };
 }
 return result;
}
export function auditSyntheticInstrumentPaths({capture,protocol,plrs4Protocol,sourceRaw}){
 ok(protocol?.schema==='policylab.plrs5_instrument_gate_protocol.v1','protocol schema');
 ok(capture?.schema==='policylab.plrs5_synthetic_two_path_capture.v1',
  'unrecognized capture schema');
 ok(capture.capture_kind==='SYNTHETIC_NOT_INSTALLED'&&
  capture.no_installed_electrical_devices===true&&
  capture.certified_calibration_records_verified===false,'cannot claim physical calibration');
 ok(capture.source_assurance==='L0_SYNTHETIC'&&capture.real_grid_export_meter===false&&
  capture.measured_grid_export_wh===null,'offgrid export/instrument truth cannot be promoted');
 ok(capture.source_oracle_sha256===hash(sourceRaw),'PLRS4 original frozen source fingerprint mismatch');
 ok(capture.source_rated_bus_voltage_v===protocol.design.nominal_bus_volts &&
  capture.source_rated_power_w===protocol.design.max_power_w,'candidate rating changed');
 const current=positive(capture.source_rated_power_w,'bad rated watts')/
  positive(capture.source_rated_bus_voltage_v,'bad rated voltage');
 ok(Number.isFinite(current)&&capture.source_rated_bus_voltage_v>0,
  'zero voltage or invalid nameplate');
 const maxCurrent=positive(capture.current_sensor_safe_max_a,'bad sensor range');
 ok(maxCurrent>=current*protocol.design.headroom_required_multiplier,
  'insufficient current sensing range headroom at voltage');
 ok(protocol.design.utility_grid_connection===false&&
  protocol.design.battery.startsWith('NOT INSTALLED'),'not isolated initial bench');
 ok(capture.channels&&Object.keys(capture.channels).sort().join(',')==='load,pv',
  'exact PV and load streams required');
 const deviceIds=new Set(),loggerIds=new Set();
 const outcome={};
 const stepMs=protocol.budget.interval_minutes*60000;
 for(const channel of channels){
  const stream=capture.channels[channel];
  const primary=stream?.primary,reference=stream?.reference;
  ok(primary&&reference&&Array.isArray(stream.readings),'missing independent channel pair');
  ok(primary.method==='SHUNT_ADC'&&reference.method==='REFERENCE_DMM_SHUNT',
   'same principle cannot independently corroborate');
  for(const device of [primary,reference]){
   ok(typeof device.device_id==='string'&&device.device_id.startsWith('SIM_')&&
    !deviceIds.has(device.device_id),'duplicate or fake live device ID');
   ok(typeof device.logger_id==='string'&&device.logger_id.startsWith('SIM_')&&
    !loggerIds.has(device.logger_id),'shared or purported live acquisition logger');
   ok(device.serial==='SIM_NO_REAL_SERIAL'&&device.calibration_certificate===null,
    'synthetic fixture pretending to have calibration evidence');
   deviceIds.add(device.device_id);loggerIds.add(device.logger_id);
  }
  ok(stream.readings.length===plrs4Protocol.time_series.length,'gap in expected capture');
  let diffSum=0,maxDiff=0,prev=-Infinity;
  for(let i=0;i<stream.readings.length;i++){
   const r=stream.readings[i],source=plrs4Protocol.time_series[i];
   ok(preciseIso(r.start_utc)&&preciseIso(r.primary_clock_utc)&&
    preciseIso(r.reference_clock_utc),'explicit UTC timestamps invalid '+channel+' '+i);
   const st=Date.parse(r.start_utc),pt=Date.parse(r.primary_clock_utc),
    rt=Date.parse(r.reference_clock_utc);
   ok(st===Date.parse(source.start_utc)&& (i===0||st===prev+stepMs),
    'source observation windows noncontiguous '+channel+' '+i);
   prev=st;
   ok(Math.abs(pt-rt)<=protocol.budget.clock_delta_max_seconds*1000 &&
     Math.abs(pt-st)<=protocol.budget.clock_delta_max_seconds*1000 &&
     Math.abs(rt-st)<=protocol.budget.clock_delta_max_seconds*1000,
     'clock disagreement above synthetic budget '+channel+' '+i);
   const [power,secondary]=profiles[channel];
   const first=positive(r.primary_wh,'negative primary energy');
   const second=positive(r.reference_wh,'negative reference energy');
   ok(Math.abs(first-Number(source[power])*stepMs/3600000)<1e-7,
    'primary source channel mislabeled/changed '+channel+' '+i);
   ok(Math.abs(second-Number(source[secondary]))<1e-7,
    'second fixture observation misattributed '+channel+' '+i);
   const delta=second-first;
   ok(Math.abs(delta)<=protocol.budget.per_interval_max_wh+1e-9,
    'cross-instrument point mismatch '+channel+' '+i);
   diffSum+=delta;maxDiff=Math.max(maxDiff,Math.abs(delta));
  }
  ok(Math.abs(diffSum)<=protocol.budget.cumulative_signed_bias_max_wh+1e-9,
   'cross-instrument accumulated bias '+channel);
  outcome[channel]={rows:stream.readings.length,max_point_difference_wh:Number(maxDiff.toFixed(8)),
   signed_bias_wh:Number(diffSum.toFixed(8)),independent_instrument_metadata: true,
   physical_instrument_independence_verified:false};
 }
 return {schema:'policylab.plrs5_instrument_gate_result.v1',
  result:'SYNTHETIC_CAPTURE_STRUCTURE_ONLY',
  not_independent_physical_measurement:true,
  timebase_drift_verified_against_real_clock:false,
  calibration_certificates_verified:0,
  proposed_24v_120w_nominal_current_a:current,
  candidate_sensor_10a_current_range_headroom:maxCurrent/current,
  source_profile_sha256:hash(sourceRaw),
  per_channel:outcome,
  physical_ready:false,real_utility_export_meter:false,
  legal_export_issuance_ready:false,spk_real_issuance_allowed:false};
}
