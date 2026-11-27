/** E10: pre-admission integrity for unsigned local interval CSV.
 *
 * Shared by browser E7 and professional assessment CLI. We do not authenticate data,
 * reconstruct model output, or grant source assurance. Block contradictions that
 * would otherwise produce plausibly-looking OPEN simulation admissions.
 */
import {GENERIC_FIELD_ALIASES,normalizeHeader} from './csv.js';

const FIELD_ALIASES=Object.fromEntries(
 Object.entries(GENERIC_FIELD_ALIASES).map(([key,aliases])=>[
  key,new Set(aliases.map(normalizeHeader))
 ])
);
const ENERGY_FIELDS=['generation_kwh','site_load_kwh','export_kwh','curtailed_kwh'];
const PHYSICAL_MARGIN=1.10; // Unverified tolerance; not a PV performance validation claim.
const ensure=(condition,detail)=>{
 if(!condition)throw new Error('E10 CSV integrity: '+detail);
};
export const E10_PHYSICAL_MARGIN=PHYSICAL_MARGIN;

/** Checks file semantics only; row-to-row overlap and normalized energy arithmetic
 * still belong to the original constraint-core adapter and E7 input checks.
 */
export function validateE10CsvInput({headers,rows,mapping,capacityKw}){
 ensure(Array.isArray(headers)&&Array.isArray(rows)&&mapping,'missing parsed CSV');
 const normalized=headers.map(normalizeHeader);
 ensure(normalized.every(Boolean),'CSV has empty column header');
 ensure(new Set(normalized).size===normalized.length,'duplicate normalized CSV column headers');

 for(const [field,aliases] of Object.entries(FIELD_ALIASES)){
  const matches=normalized.filter(value=>aliases.has(value));
  ensure(matches.length<=1,'ambiguous '+field+' aliases in CSV columns');
 }
 const capacity=Number(capacityKw);
 ensure(Number.isFinite(capacity)&&capacity>0&&capacity<=1_000_000,
  'nameplate capacity must be positive and finite');
 const sourceIdentities=new Set();
 let recognizedEnergyRows=0;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],label='row '+(i+2);
  const identity=JSON.stringify([
   mapping.meter_id?String(row[mapping.meter_id]||'').trim():null,
   mapping.site_id?String(row[mapping.site_id]||'').trim():null
  ]);
  sourceIdentities.add(identity);
  for(const field of ENERGY_FIELDS){
   if(!mapping[field])continue;
   const value=String(row[mapping[field]]??'').trim();
   ensure(value!=='',label+' '+field+' is blank; incomplete readings cannot be silently accepted');
  }
  const start=Date.parse(String(row[mapping.timestamp]||''));
  const end=Date.parse(String(row[mapping.window_end]||''));
  ensure(Number.isFinite(start)&&Number.isFinite(end)&&end>start,
   label+' invalid explicit interval');
  const hours=(end-start)/3_600_000;
  const upperKwh=capacity*hours*PHYSICAL_MARGIN;
  const g=mapping.generation_kwh?Number(row[mapping.generation_kwh]):null;
  const exported=mapping.export_kwh?Number(row[mapping.export_kwh]):null;
  const curtailed=mapping.curtailed_kwh?Number(row[mapping.curtailed_kwh]):0;
  for(const [field,value] of [['generation_kwh',g],['export_kwh',exported]]){
   if(value===null)continue;
   ensure(Number.isFinite(value)&&value>=0,label+' '+field+' must be non-negative finite');
   ensure(value<=upperKwh+1e-9,
    label+' '+field+' exceeds declared '+capacity+' kW capacity over '+hours+' h (10% screening tolerance)');
  }
  if(g!==null&&exported!==null) {
   // Storage/import/fuel hybrids need separate evidence and an explicit model.
   ensure(exported<=g+1e-9,
    label+' export exceeds generation; storage/imports cannot be inferred from this PV-only schema');
  }
  ensure(Number.isFinite(curtailed)&&curtailed>=0,label+' invalid curtailed energy');
  if(exported!==null&&mapping.curtailed_kwh){
   ensure(exported+curtailed<=upperKwh+1e-9,
    label+' export plus curtailed potential exceeds declared nameplate bound');
  }
  if(g!==null&&mapping.curtailed_kwh){
   ensure(g+curtailed<=upperKwh+1e-9,
    label+' generation plus curtailed potential exceeds declared nameplate bound');
  }
  recognizedEnergyRows++;
 }
 ensure(sourceIdentities.size<=1,
  'multiple meter/site identities under one plant capacity; assess one channel at a time');
 return {schema:'policylab.e10_csv_integrity.v1',rows_checked:recognizedEnergyRows,
  source_channels:sourceIdentities.size,nominal_capacity_kw:capacity,
  physical_upper_bound_margin:PHYSICAL_MARGIN,
  source_assurance:'L0_NOT_AUTHENTICATED',
  note:'Screening plausibility, not a certified physical plant model or genuine instrument provenance.'};
}

/** Re-screen stored normalized envelope intervals. Source/header integrity is
 * checked at ingestion; this replay check covers the independently inspectable
 * physical values, channel identity and interval duration in a complete dossier.
 * A regenerated digest never establishes original meter custody.
 */
export function validateE10NormalizedEvidence({intervals,capacityKw}){
 ensure(Array.isArray(intervals)&&intervals.length>0,'missing stored evidence intervals');
 const always=['window_start','window_end','meter_id','site_id'];
 const possible=['generation_kwh','site_load_kwh','export_kwh','curtailed_kwh'];
 const included=possible.filter(k=>intervals.some(iv=>iv[k]!==null&&iv[k]!==undefined));
 ensure(included.includes('export_kwh')||
   (included.includes('generation_kwh')&&included.includes('site_load_kwh')),
  'stored evidence lacks export or generation/load readings');
 const headers=[...always,...included];
 const mapping=Object.fromEntries(headers.map(k=>[k==='window_start'?'timestamp':k,k]));
 const rows=intervals.map(iv=>Object.fromEntries(headers.map(k=>[k,iv[k]??''])));
 return validateE10CsvInput({headers,rows,mapping,capacityKw});
}
