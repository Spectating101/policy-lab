/** PLRS-6: offline RAW-data integrity and engineering triage.
 * This is NOT physical provenance, independent calibration, or SPK authorization.
 */
import {createHash} from 'node:crypto';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const ensure=(condition, message)=>{if(!condition) throw Error('PLRS6_INTAKE_REJECTED: '+message);};
const channels=['source_dc','load_dc'];
const roles=['primary','reference'];
const methods={primary:'SHUNT_ADC',reference:'BENCH_DMM_PRECISION_SHUNT'};
const iso = value => typeof value==='string' &&
 /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
 Number.isFinite(Date.parse(value)) &&
 new Date(Date.parse(value)).toISOString()===value.replace('Z','.000Z');
const number=(value,name)=>{ensure(typeof value==='number'&&Number.isFinite(value)&&value>=0,name);return value;};
const sortedSame=(actual,expected)=>JSON.stringify([...actual].sort())===JSON.stringify([...expected].sort());

export function relativeCapturePath(value){
 ensure(typeof value==='string'&&value.length>0&&value.length<=180,'invalid relative evidence path');
 ensure(/^[A-Za-z0-9_./-]+$/.test(value)&&!value.startsWith('/')&&
  !value.split('/').some(s=>s===''||s==='.'||s==='..')&&!value.includes('\\'),
  'unsafe relative evidence path');
 return value;
}

function decodeEvidence(files,relative,expectedSha){
 relativeCapturePath(relative);
 ensure(typeof expectedSha==='string'&&/^[0-9a-f]{64}$/.test(expectedSha),'invalid sha256 field');
 const raw=files[relative];
 ensure(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=1048576,'missing or oversized raw evidence '+relative);
 ensure(digest(raw)===expectedSha,'raw evidence SHA256 mismatch '+relative);
 let decoded;
 try{decoded=JSON.parse(raw.toString('utf8'));}catch{throw Error('PLRS6_INTAKE_REJECTED: non-JSON evidence '+relative);}
 return decoded;
}
function parseRows(document,expectedChannel,expectedRole,protocol){
 ensure(document&&document.schema==='policylab.plrs6_interval_capture.v1',
  'invalid raw capture schema');
 ensure(document.channel===expectedChannel&&document.role===expectedRole,
  'wrong raw capture channel/role');
 ensure(Array.isArray(document.readings)&&
  document.readings.length>=protocol.input_contract.minimum_intervals&&
  document.readings.length<=100000,'too few or many raw observations');
 const cadence=protocol.input_contract.duration_seconds*1000;
 let previousEnd=null;
 let sum=0,maxPower=0;
 const windows=[];
 for(let index=0;index<document.readings.length;index++){
  const r=document.readings[index];
  ensure(iso(r?.start_utc)&&iso(r?.end_utc),'non-canonical UTC at row '+index);
  const start=Date.parse(r.start_utc),end=Date.parse(r.end_utc);
  ensure(end-start===cadence,'incorrect interval duration at row '+index);
  ensure(previousEnd===null||start===previousEnd,'duplicate, overlapping or missing interval at row '+index);
  previousEnd=end;
  const voltage=number(r.voltage_v,'negative or invalid voltage');
  const current=number(r.current_a,'negative or invalid current');
  const energy=number(r.energy_wh,'negative or invalid energy');
  ensure(voltage<=36&&current<=10,'outside proposed DC monitor envelope');
  const equivalentPower=energy*3600000/cadence;
  ensure(equivalentPower<=protocol.diagnostic_only.maximum_nominal_power_w*
    protocol.diagnostic_only.engineering_sanity_margin_factor,'interval energy exceeds nominal bench envelope');
  sum+=energy;
  maxPower=Math.max(maxPower,equivalentPower);
  windows.push({start,end,energy});
 }
 return {windows,first:windows[0].start,last:windows.at(-1).end,
  count:windows.length,total_wh:sum,max_interval_equivalent_w:maxPower};
}
const overlap=(a,b)=>a.first<b.last&&b.first<a.last;

export function inspectOfflineEvidence({manifest,manifestBytes,files,protocol}){
 ensure(protocol?.schema==='policylab.plrs6_offline_dc_bench_intake_protocol.v1'&&
  protocol.stage==='FROZEN_BEFORE_IMPLEMENTATION','unknown protocol');
 ensure(manifest?.schema===protocol.input_contract.manifest_schema,'unknown manifest schema');
 ensure(protocol.input_contract.kinds.includes(manifest.capture_kind),'unknown capture kind');
 ensure(manifest.environment?.solar_panel_installed===false&&
  manifest.environment.battery_installed===false&&
  manifest.environment.utility_grid_connected===false,
  'only isolated no-solar/no-battery/no-grid bench is supported');
 for(const flag of ['physical_ready','spk_issuance_allowed','calibration_verified','grid_export_wh']){
  ensure(!Object.hasOwn(manifest,flag),'manifest attempts unauthorized physical claim '+flag);
 }
 ensure(manifest.captures&&typeof manifest.captures==='object'&&!Array.isArray(manifest.captures),
  'capture mapping required');
 const requested=Object.keys(manifest.captures);
 ensure(requested.length>=protocol.input_contract.minimum_distinct_channels&&
  requested.length<=protocol.input_contract.maximum_distinct_channels&&
  requested.every(c=>channels.includes(c)), 'invalid captured DC channel set');
 ensure(Buffer.isBuffer(manifestBytes)&&manifestBytes.length<=524288,
  'manifest bytes are missing or too large');
 const seenFiles=new Set(),pathHashes=new Set(),observed=[];
 const diagnostics={},warnings=[];
 for(const channel of requested.sort()){
  const pair=manifest.captures[channel];
  ensure(pair&&sortedSame(Object.keys(pair),roles),'each channel requires exactly two paths');
  const measurements={};
  for(const role of roles){
   const descriptor=pair[role];
   ensure(descriptor&&descriptor.method===methods[role],'wrong measurement principle '+channel+'/'+role);
   for(const field of ['device_id','logger_id']){
    ensure(typeof descriptor[field]==='string'&&
     /^[A-Za-z0-9_-]{3,80}$/.test(descriptor[field]),
      'unusable instrument identity '+field);
   }
   const path=relativeCapturePath(descriptor.file);
   ensure(!seenFiles.has(path),'raw path reused across instruments');
   seenFiles.add(path);
   const raw=files[path];
   const document=decodeEvidence(files,path,descriptor.sha256);
   ensure(!pathHashes.has(descriptor.sha256),'identical raw bytes reused as independent capture');
   pathHashes.add(descriptor.sha256);
   const parsed=parseRows(document,channel,role,protocol);
   measurements[role]=parsed;
   observed.push({channel,role,
    device_id:descriptor.device_id,logger_id:descriptor.logger_id,
    first:parsed.first,last:parsed.last,path,sha256:digest(raw)});
  }
  ensure(pair.primary.device_id!==pair.reference.device_id&&
   pair.primary.logger_id!==pair.reference.logger_id,
   'shared device/logger inside purported independent channel pair');
  const a=measurements.primary.windows,b=measurements.reference.windows;
  ensure(a.length===b.length,'primary/reference interval count mismatch');
  const absolute=[];
  let mismatchWh=0, warnCount=0;
  for(let i=0;i<a.length;i++){
   ensure(Math.abs(a[i].start-b[i].start)<=
     protocol.input_contract.comparison_clock_tolerance_seconds*1000 &&
    Math.abs(a[i].end-b[i].end)<=
     protocol.input_contract.comparison_clock_tolerance_seconds*1000,
     'cross-path timebase drift exceeds structural budget');
   const difference=Math.abs(a[i].energy-b[i].energy);
   const divisor=Math.max(a[i].energy,b[i].energy,protocol.diagnostic_only.floor_energy_wh);
   if(100*difference/divisor>protocol.diagnostic_only.cross_path_disagreement_warn_pct){
    warnCount++;
   }
   absolute.push(difference);mismatchWh+=b[i].energy-a[i].energy;
  }
  if(warnCount)warnings.push(channel+': '+warnCount+' windows exceed non-metrological 5% discrepancy flag');
  diagnostics[channel]={intervals:a.length,
   primary_total_wh:Number(measurements.primary.total_wh.toFixed(9)),
   reference_total_wh:Number(measurements.reference.total_wh.toFixed(9)),
   max_abs_window_difference_wh:Number(Math.max(...absolute).toFixed(9)),
   signed_difference_wh:Number(mismatchWh.toFixed(9)),
   diagnostic_disagreement_windows:warnCount,
   physical_channel_identity_verified:false};
 }
 for(let i=0;i<observed.length;i++)for(let j=i+1;j<observed.length;j++){
  const a=observed[i],b=observed[j];
  const sharing=a.device_id===b.device_id||a.logger_id===b.logger_id;
  ensure(!sharing||a.channel!==b.channel,
   'instrument/logger identity shared across independent pair');
  ensure(!sharing||!overlap(a,b),
   'reused meter/logger across channels has overlapping sessions');
 }
 const attached=[];
 const supporting=manifest.supporting_files??[];
 ensure(Array.isArray(supporting)&&supporting.length<=20,'invalid supporting files');
 for(const item of supporting){
  ensure(item&&['CALIBRATION_RECORD','WIRING_REVIEW','SESSION_LOG','OPERATOR_ATTESTATION'].includes(item.kind),
    'unsupported supporting evidence type');
  const path=relativeCapturePath(item.file);
  ensure(!seenFiles.has(path),'duplicate evidence path');
  seenFiles.add(path);
  decodeEvidenceFileOnly(files,path,item.sha256);
  attached.push({kind:item.kind,sha256:item.sha256});
 }
 const roots=[...observed.map(x=>x.sha256),...attached.map(x=>x.sha256)].sort();
 const root=digest('PLRS6_EVIDENCE_ROOT_V1\n'+digest(manifestBytes)+'\n'+roots.join('\n'));
 const fixture=manifest.capture_kind==='TEST_FIXTURE';
 return {schema:'policylab.plrs6_offline_intake_receipt.v1',
  decision:fixture?'TEST_FIXTURE_STRUCTURALLY_INGESTED_NO_PHYSICAL_CLAIMS':
   'DECLARED_CAPTURE_HASHED_PENDING_EXTERNAL_VERIFICATION',
  capture_kind:manifest.capture_kind,
  manifest_sha256:digest(manifestBytes),evidence_root_sha256:root,
  normalized_capture_hashes_verified:observed.length,original_vendor_exports_verified:false,
  supporting_file_hashes_verified:attached.length,
  channel_diagnostics:diagnostics,diagnostic_warnings:warnings,
  claimed_distinct_paths_only:true,calibration_documents_content_verified:false,
  independent_device_custody_verified:false,physical_channel_identity_verified:false,
  circuit_safety_review_verified:false,timebase_verified_against_external_clock:false,
  physical_ready:false,grid_export_eligible:false,spk_issuance_allowed:false,
  blockers:['Instrument serials and logger identities are self-declared, not independently attested',
   'Digest equality proves submitted file integrity, not authenticity or capture origin',
   'Calibration documents, metrological uncertainty and device installations require external review',
   'Electrical setup, circuit safety, custody and actual timestamps require independent inspection',
   'No utility export, renewable certification or SPK issuance is established']};
}
// Supporting evidence may be binary PDF/image/log material; never parse it or assume certification.
function decodeEvidenceFileOnly(files,relative,expectedSha){
 relativeCapturePath(relative);
 ensure(typeof expectedSha==='string'&&/^[0-9a-f]{64}$/.test(expectedSha),'invalid supporting sha256');
 const raw=files[relative];
 ensure(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=1048576,'missing/oversized supporting evidence');
 ensure(digest(raw)===expectedSha,'supporting file SHA256 mismatch');
}
