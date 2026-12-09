/** E15 first-run file format hint. Never attest or transform source readings here.
 * Detection selects a parser; the underlying E7/E12 strict validators remain authoritative.
 */
import {parseCsvLine,normalizeHeader,GENERIC_FIELD_ALIASES} from '../../../packages/constraint-core/src/csv.js';

const ALL=[
 {id:'utility',label:'Utility import/export',keys:['window_start','window_end','flow_direction','energy_wh']},
 {id:'inverter',label:'Hourly solar inverter',keys:['datetime_local','active_power_kw','daily_energy_kwh','cumulative_energy_kwh']}
];
const genericPresent=(head,alias)=>alias.some(v=>head.has(normalizeHeader(v)));
const genericKeys=h=>{
 const a=GENERIC_FIELD_ALIASES;
 return genericPresent(h,a.timestamp)&&genericPresent(h,a.window_end)&&(
  genericPresent(h,a.export_kwh)||(genericPresent(h,a.generation_kwh)&&genericPresent(h,a.site_load_kwh)));
};
export const FORMAT_OPTIONS=[
 {value:'csv',label:'Energy interval readings (kWh)'},
 {value:'inverter',label:'Solar inverter output (hourly kW)'},
 {value:'utility',label:'Utility import/export directions (Wh)'},
 {value:'mapped',label:'Other generation CSV (pick timestamp & output columns)'}
];
export function identifyEnergyCsv(text){
 try{
  const line=String(text??'').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\r/g,'\n')
   .split('\n').find(line=>line.trim()&&!line.trim().startsWith('#'));
  if(!line)return {status:'unknown',format:null,message:'The file is empty. Choose a CSV with a header row.',columns:[]};
  const raw=parseCsvLine(line),normalized=raw.map(normalizeHeader);
  if(new Set(normalized).size!==normalized.length)
   return {status:'ambiguous',format:null,message:'Duplicate column headings found. Rename the duplicates before proceeding.',columns:raw};
  const heads=new Set(normalized);
  const matching=ALL.filter(x=>x.keys.every(key=>heads.has(key))).map(x=>x.id);
  if(genericKeys(heads))matching.push('csv');
  if(matching.length!==1){
   return {status:matching.length?'ambiguous':'unknown',format:null,columns:raw,message:matching.length
    ?'These columns match more than one incompatible format. Split the file or choose the correct source manually.'
    :'Format not recognized. Choose the correct format below; no units or source identity will be guessed.'};
  }
  const format=matching[0],label=FORMAT_OPTIONS.find(x=>x.value===format)?.label;
  return {status:'detected',format,columns:raw,message:'Detected: '+label+'. Suggested from column names only; verify the units and source before checking.'};
 }catch(e){return {status:'unknown',format:null,columns:[],message:'Cannot read the header: '+String(e?.message||e)};}
}
