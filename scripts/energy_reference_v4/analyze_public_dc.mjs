/** PLRS-7 externally published observations: reproducible numerical diagnostics only.
 * NEVER treat this output as audited physical custody, calibrated metrology or SPK energy.
 */
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root='docs/product/energy_reference_v4/';
const sha256=x=>createHash('sha256').update(x).digest('hex');
const gitBlob=x=>createHash('sha1').update('blob '+x.length+'\0').update(x).digest('hex');
function requireTrue(v,m){if(!v)throw Error('PLRS7_EXTERNAL_EVIDENCE_REJECTED: '+m);}
function parseCsv(raw,headers) {
 const str=raw.toString('utf8');
 requireTrue(str.endsWith('\n')&&!str.includes('\0'),'bad CSV formatting');
 const lines=str.trim().split(/\r?\n/).map(x=>x.split(','));
 requireTrue(lines[0].join(',')===headers.join(','),'CSV header mismatch');
 const rows=lines.slice(1).map((cells,index)=>{
  requireTrue(cells.length===headers.length,'CSV column count at '+index);
  return Object.fromEntries(headers.map((head,i)=>{
   requireTrue(cells[i].trim()===cells[i]&&cells[i].length>0,'CSV blank/whitespace');
   const n=Number(cells[i]);
   requireTrue(Number.isFinite(n),'CSV value nonfinite');
   return [head,n];
  }));
 });
 return rows;
}
const mean=arr=>arr.reduce((x,y)=>x+y,0)/arr.length;
function compare(rows,observed,ref,uncertainty){
 const differences=rows.map(x=>x[observed]-x[ref]);
 return {points:rows.length,mean_signed_difference:Number(mean(differences).toFixed(9)),
  mean_absolute_difference:Number(mean(differences.map(Math.abs)).toFixed(9)),
  largest_absolute_difference:Number(Math.max(...differences.map(Math.abs)).toFixed(9)),
  outside_reported_reference_uncertainty:rows.filter(x=>Math.abs(x[observed]-x[ref])>x[uncertainty]+1e-10).length,
  reported_reference_uncertainty_unverified:true};
}
export async function analyzeExternalDc({base=root}={}){
 const protocol=JSON.parse(await readFile(base+'FROZEN_PROTOCOL.json','utf8'));
 requireTrue(protocol.schema==='policylab.plrs7_external_dc_observations_protocol.v1'
 &&protocol.status==='FROZEN_BEFORE_ANALYZER_IMPLEMENTATION','protocol identity');
 const buckSrc=protocol.sources.find(x=>x.id==='buck-2026');
 const loadSrc=protocol.sources.find(x=>x.id==='load-2025');
 const buckRaw=await readFile(base+'external/buck_data_new.csv');
 const currentRaw=await readFile(base+'external/dominik_author_reported_current.csv');
 const voltageRaw=await readFile(base+'external/dominik_author_reported_voltage.csv');
 requireTrue(buckSrc.sha256===sha256(buckRaw)&&buckSrc.git_blob_sha1===gitBlob(buckRaw),'buck original source bytes fingerprint mismatch');
 requireTrue(loadSrc.transcription_current_git_blob_sha1===gitBlob(currentRaw),'current transcription fingerprint mismatch');
 requireTrue(loadSrc.transcription_voltage_git_blob_sha1===gitBlob(voltageRaw),'voltage transcription fingerprint mismatch');
 const buck=parseCsv(buckRaw,['time_s','buck_output_V','load_voltage_V','current_A','load_power_W','shunt_voltage_mV','temp_C']);
 const current=parseCsv(currentRaw,['set_A','load_display_A','dmm_reading_A','dmm_reported_uncertainty_A']);
 const voltage=parseCsv(voltageRaw,['load_display_V','dmm_reading_V','dmm_reported_uncertainty_V']);
 requireTrue(buck.length===buckSrc.expected_rows,'buck row count');
 requireTrue(current.length===loadSrc.expected_current_points&&voltage.length===loadSrc.expected_voltage_points,'static point counts');
 for(let i=0;i<buck.length;i++){
  const r=buck[i];
  requireTrue(r.time_s===i*buckSrc.expected_cadence_seconds,'buck timestamps not regular');
  requireTrue(r.buck_output_V>0&&r.load_voltage_V>0&&r.current_A>0
   &&r.load_power_W>0&&r.shunt_voltage_mV>0,'buck invalid measurement');
  requireTrue(Math.abs(r.load_voltage_V*r.current_A-r.load_power_W)<=0.005+1e-10,
   'buck V times I mismatch');
  requireTrue(Math.abs((r.buck_output_V-r.load_voltage_V)*1000-r.shunt_voltage_mV)<=1+1e-8,
   'buck source/load channel inconsistent');
 }
 for(const x of current)requireTrue(x.set_A>0&&x.load_display_A>0&&x.dmm_reading_A>0&&x.dmm_reported_uncertainty_A>0,'invalid current comparison');
 for(const x of voltage)requireTrue(x.load_display_V>0&&x.dmm_reading_V>0&&x.dmm_reported_uncertainty_V>0,'invalid voltage comparison');
 const deltaHours=buckSrc.expected_cadence_seconds/3600;
 const energyWh=buck.slice(1).reduce((acc,r,i)=>acc+(r.load_power_W+buck[i].load_power_W)/2*deltaHours,0);
 const cp=compare(current,'load_display_A','dmm_reading_A','dmm_reported_uncertainty_A');
 const vp=compare(voltage,'load_display_V','dmm_reading_V','dmm_reported_uncertainty_V');
 const result={
  schema:'policylab.plrs7_collected_external_dc_result.v1',source_count:2,
  input_sha256:{buck_original:sha256(buckRaw),current_transcription:sha256(currentRaw),voltage_transcription:sha256(voltageRaw)},
  collected_sources:[
   {id:buckSrc.id,repository:buckSrc.repo,revision:buckSrc.revision,
    source_class:buckSrc.reporting_class,original_pub_file_git_blob_verified:true,
    rows:buck.length,cadence_seconds:buckSrc.expected_cadence_seconds,
    reported_original_calibration_certificate:false,independent_witness_available:false,
    mean_load_power_w:Number(mean(buck.map(x=>x.load_power_W)).toFixed(6)),
    derived_load_energy_wh:Number(energyWh.toFixed(6)),
    recorded_temperature_rise_C:Number((buck.at(-1).temp_C-buck[0].temp_C).toFixed(3)),
    time_axis_kind:'ELAPSED_SECONDS_NOT_ABSOLUTE_UTC',
    current_and_power_not_separate_meter_paths:true},
   {id:loadSrc.id,repository:loadSrc.repo,revision:loadSrc.revision,
    source_class:loadSrc.reporting_class,reported_meter:loadSrc.comparison_meter,
    author_publication_only:true,original_meter_exports_available:false,
    current_comparison:cp,voltage_comparison:vp}
  ],
  status:'PUBLIC_EXTERNAL_AUTHOR_REPORTED_OBSERVATIONS_ONLY',
  data_integrity_hashes_matched:true,independent_site_or_instrument_custody_verified:false,
  original_user_owned_hardware_capture:false,calibration_documents_verified:false,
  physical_ready:false,grid_export_eligible:false,spk_issuance_allowed:false,
  blockers:[
   'Published third-party records cannot establish our own hardware measurement',
   'Buck logged electrical channels are correlated/derived from one acquisition path',
   'Electronic-load comparison is transcribed from publication, not native signed meter exports',
   'No verified real-world calibration, timebase, custody, setup approval or uncertainty budget for PLRS-6',
   'External DC equipment is not measurement of eligible solar generation or grid export'
  ]
 };
 return result;
}
if(import.meta.url===new URL('file://'+process.cwd()+'/scripts/energy_reference_v4/analyze_public_dc.mjs').href){
 const report=await analyzeExternalDc();
 const target=root+'RESULTS.json';
 if(process.argv.includes('--write')){
  await writeFile(target,JSON.stringify(report,null,2)+'\n');
 }
 console.log(JSON.stringify(report,null,2));
}
