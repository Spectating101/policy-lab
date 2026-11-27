/** E12 utility flow-direction CSV adapter (research L0).
 * Grid export and grid import are DIFFERENT directional channels.
 * Import is not site load, and native utility Wh is not already kWh.
 */
import {parseCsv,normalizeHeader} from '../../../packages/constraint-core/src/csv.js';
import {sha256Hex,canonicalTimestamp} from '../../../packages/constraint-core/src/workbench.js';
import {assessLocalCsv} from './e7ExternalAssessment.js';
const requireIt=(v,msg)=>{if(!v)throw Error('E12 utility flow: '+msg);};
const FIELDS=['window_start','window_end','flow_direction','energy_wh'];
const csvCell=s=>String(s).replace(/"/g,'""').includes(',')?'"'+String(s).replace(/"/g,'""')+'"':String(s);
export async function assessUtilityDirectionalCsv({text,capacityKw,filename='utility_directional.csv',evaluatedAt}={}){
 requireIt(typeof text==='string'&&text.length,'CSV required');
 requireIt(new TextEncoder().encode(text).length<=2_000_000,'2 MB browser limit');
 const {headers,rows}=parseCsv(text);
 requireIt(rows.length>=2&&rows.length<=10000,'2–10000 reading rows required');
 const ns=headers.map(normalizeHeader);
 requireIt(new Set(ns).size===ns.length,'duplicate normalized columns');
 for(const f of FIELDS)requireIt(ns.includes(f),'required native Wh flow field missing: '+f);
 requireIt(!ns.includes('energy_kwh')&&!ns.includes('export_kwh'),'mixed units/derived fields not accepted in native utility input');
 const h=Object.fromEntries(FIELDS.map(f=>[f,headers[ns.indexOf(f)]]));
 const idHeader=ns.includes('meter_id')?headers[ns.indexOf('meter_id')]:null;
 const buckets=new Map(),ids=new Set();
 for(let i=0;i<rows.length;i++){
  const row=rows[i],label='row '+(i+2);
  const start=canonicalTimestamp(row[h.window_start],label+' start');
  const end=canonicalTimestamp(row[h.window_end],label+' end');
  requireIt(Date.parse(end)>Date.parse(start),label+' zero or negative duration');
  const direction=String(row[h.flow_direction]??'').trim().toLowerCase();
  requireIt(direction==='export'||direction==='import',label+' direction must be exactly import or export; no guessing');
  const raw=String(row[h.energy_wh]??'').trim();
  requireIt(raw!==''&&Number.isFinite(Number(raw))&&Number(raw)>=0,label+' energy_wh must be non-negative Wh');
  const meter=idHeader?String(row[idHeader]??'').trim():null;ids.add(meter);
  const key=JSON.stringify([start,end]);const b=buckets.get(key)||{start,end,meter,export:null,import:null};
  requireIt(b.meter===meter,label+' meter identity cannot vary within a timestamp');
  requireIt(b[direction]===null,label+' duplicate '+direction+' for same interval; aggregation prohibited');
  b[direction]=Number(raw)/1000;buckets.set(key,b);
 }
 requireIt(ids.size===1,'multiple utility meters cannot be combined under one site capacity');
 const records=[...buckets.values()].sort((a,b)=>a.start.localeCompare(b.start));
 requireIt(records.length>=2,'at least two distinct intervals required');
 requireIt(records.every(x=>x.export!==null),
  'every assessed interval needs an explicit export direction; import readings cannot substitute for export');
 for(let i=1;i<records.length;i++)requireIt(Date.parse(records[i].start)>=Date.parse(records[i-1].end),
  'overlapping import/export time windows are not one comparable set');
 const canonical=[
  'window_start,window_end,export_kwh,meter_id',
  ...records.map(r=>[r.start,r.end,r.export,r.meter||'UNVERIFIED-UTILITY-CHANNEL'].map(csvCell).join(',')),
  ''
 ].join('\n');
 const derived=await assessLocalCsv({text:canonical,capacityKw,
  filename:'normalized-'+filename,evaluatedAt});
 const rawSha=await sha256Hex(text);
 // Do not claim that the local user-chosen direction comes from a verified utility operator.
 return {
  ...derived,source_type:'BROWSER_LOCAL_UTILITY_DIRECTIONAL_WH',
  title:'Utility interval directional readings (unsigned Wh → kWh)',
  question:'What can stated exported Wh (not imported Wh) support under research policies without authenticated utility custody?',
  source_record:{...derived.source_record,filename:filename.split(/[/\\]/).pop(),
   raw_native_file_sha256:rawSha,normalized_file_sha256:derived.source_record.original_file_sha256,
   source_type:'SELF_DECLARED_UTILITY_DIRECTIONAL_WH_NOT_OPERATOR_SIGNED',
   observation:'Native source has explicitly labeled grid export/import Wh by interval; import does not establish site load.',
   independently_authenticated_utility_origin:false},
  support:[{label:'Declared utility export (Wh converted to kWh; unverified)',value:records.reduce((s,r)=>s+r.export,0),unit:'kWh',kind:'DIRECTIONAL_EXPORT_UNATTESTED'}],
  not_established:['Utility-account ownership, meter signing and custody are not authenticated by a downloaded CSV.',
   'Grid-import readings are not total site load; export may include non-PV sources or storage.'],
  next_evidence:['Original utility custodian identity, register direction definition and authorized export','Site-level electricity generation source and grid topology','Signed readings or independent comparison to a utility settlement statement'],
  model_validation:'DECLARED_UTILITY_FLOW_DIRECTION_WITHOUT_CUSTODY',
  native_format_screen:{schema:'policylab.e12_utility_flow.v1',
   raw_native_file_sha256:rawSha,
   normalized_file_sha256:derived.source_record.original_file_sha256,
   exported_interval_count:records.length,import_channels_present:records.some(r=>r.import!==null),
   source_assurance:'L0_NOT_AUTHENTICATED',
   note:'Explicit export-only quantification; importer rejects any missing export interval or ambiguous flow direction.'},
  boundary:'Unsigned, user-declared utility flow direction; OPEN simulated research-policy admission is not verified utility export, actual PV generation, legal energy issuance or real financial settlement.'
 };
}
