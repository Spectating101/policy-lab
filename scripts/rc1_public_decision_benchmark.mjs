#!/usr/bin/env node
/**
 * RC1 locked public-source value benchmark.
 * Accepts only source/date combinations frozen in BENCHMARK_PROTOCOL_FROZEN.json.
 * Records failed assessments, never imputes grid exports, site consumption,
 * independent custody, price, or actual economic outcomes.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessInverterHourlyCsv} from '../frontend/src/lib/e12InverterAssessment.js';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PROTOCOL=path.join(ROOT,'docs/product/rc1/BENCHMARK_PROTOCOL_FROZEN.json');
const hash=x=>createHash('sha256').update(x).digest('hex');
const json=o=>JSON.stringify(o,null,2)+'\n';
function check(x,msg){if(!x)throw Error('RC1 benchmark: '+msg)}
function csvRead(text){
 const lines=text.trimEnd().split(/\r?\n/);
 const headers=lines[0].split(',');
 const records=lines.slice(1).map(line=>{
  const values=line.split(',');
  check(values.length===headers.length,'original file CSV columns changed');
  return Object.fromEntries(headers.map((h,i)=>[h,values[i]]));
 });
 return {headers,records};
}
function csvWrite(headers,rows){
 return [headers.join(','),...rows.map(r=>headers.map(k=>String(r[k]??'')).join(','))].join('\n')+'\n';
}
const verdictStatus=p=>p.policies.map(x=>({policy:x.policy,result:x.result,blocked:x.result==='BLOCKED',
  admitted_maximum_kwh:x.admitted_maximum_kwh}));
async function main(){
 const args=process.argv.slice(2);
 check(args.length===2&&args[0]==='--out','usage: node scripts/rc1_public_decision_benchmark.mjs --out DIRECTORY');
 const protocolBytes=await readFile(PROTOCOL),proto=JSON.parse(protocolBytes);
 check(proto.schema==='policylab.rc1_benchmark_protocol.v1'&&proto.sources.length===3,'frozen protocol changed unexpectedly');
 check(proto.sources[0].dates.join()===proto.sources[1].dates.join(),'source windows differ');
 const out=path.resolve(args[1]);
 check(!out.startsWith(path.resolve(ROOT,'frontend/public')+'/'),'benchmark cannot write into public frontend assets');
 await mkdir(out,{recursive:true});
 const reports=[],sourceManifest=[];
 for(const src of proto.sources.filter(x=>x.kind==='INVERTER_AC_ONLY')){
  const original=path.join(ROOT,'docs/research/data/external_engines/real_pv',
    'site_'+(src.id==='site_a'?'a':'b')+'_hourly_weather.csv');
  const raw=await readFile(original);
  check(hash(raw)===src.sha256,'original source SHA mismatch '+src.id);
  const {headers,records}=csvRead(raw.toString('utf8'));
  const selected=records.filter(r=>src.dates.includes(r.datetime_local?.slice(0,10)));
  check(selected.length===48,'frozen 48-hour window unavailable '+src.id);
  const times=selected.map(x=>Date.parse(x.datetime_local.replace(' ','T')+src.offset));
  check(times.every(Number.isFinite)&&times.every((x,i)=>i===0||x-times[i-1]===3600000),
    'new-window timestamps not contiguous hourly '+src.id);
  const extractedHeaders=['datetime_local','active_power_kw','daily_energy_kwh',
    'cumulative_energy_kwh','inverter_status'];
  check(extractedHeaders.every(x=>headers.includes(x)),'inverter source schema mismatch');
  const extract=csvWrite(extractedHeaders,selected);
  const extractHash=hash(Buffer.from(extract));
  // Excerpt remains traceable and reusable; attribution/license in protocol.
  await writeFile(path.join(out,src.id+'_frozen_48h.csv'),extract);
  const power=selected.map(r=>Number(r.active_power_kw));
  check(power.every(x=>Number.isFinite(x)&&x>=0),'gross AC source invalid');
  const baseline={tool:'SPREADSHEET_EQUIVALENT_DECLARED_RULES',
   approximate_gross_ac_kwh:Math.round(power.reduce((a,b)=>a+b,0)*1e6)/1e6,
   rows:selected.length,detected_nonhourly_intervals:times.filter((t,i)=>i>0&&t-times[i-1]!==3600000).length,
   nameplate_exceeding_rows:power.filter(x=>x>src.capacity_kw*1.1).length,
   inferred_grid_export:null,inferred_site_load:null,proves_meter_custody:false,
   policy_decisions_not_implemented:true};
  let report,fail=null;
  try{report=await assessInverterHourlyCsv({text:extract,capacityKw:src.capacity_kw,
      utcOffset:src.offset,filename:src.id+'_public_48h.csv'});
  }catch(e){fail=String(e.message||e).slice(0,440)}
  const mutations=[];
  for(const [label,text] of [
   ['unphysical_500kw_in_50kw',extract.replace(selected[9].active_power_kw,
       String(500))],
   ['missing_hour',csvWrite(extractedHeaders,selected.filter((_,i)=>i!==9))]]){
   let rejected=false,reason=null;
   try{await assessInverterHourlyCsv({text,capacityKw:src.capacity_kw,utcOffset:src.offset})}
   catch(e){rejected=true;reason=String(e.message||e).slice(0,300)}
   mutations.push({id:label,rejected,reason,synthetic_mutation:true});
  }
  if(report){
   const productGross=report.support.find(x=>x.kind==='INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT');
   check(productGross&&Math.abs(productGross.value-baseline.approximate_gross_ac_kwh)<0.00001,
    'gross measurement diverges from spreadsheet baseline');
   const policies=verdictStatus(report);
   check(policies.length===3&&policies.every(x=>x.blocked),
    'inverter-only real source improperly admitted energy surplus');
   reports.push({site:src.id,original_sha256:src.sha256,extract_sha256:extractHash,
    actual_source_status:'PUBLISHED_INVERTER_HOURLY_SITE_DATA_NOT_AUTHENTICATED_METER',
    selected_window:src.dates,rows:48,selected_offsets:src.offset,
    baseline,product:{status:'ASSESSED',gross_ac_kwh:productGross.value,policy_outcomes:policies,
      same_source_counter_discrepancy_kwh:report.support[1]?.value,
      missing_counter_rows:report.input_integrity_screen.rows_missing_hourly_counters,
      source_assurance:report.provenance_level,not_established:report.not_established,
      additional_decision_outputs:['3 versioned actual research-rule outcomes',
        'source file/evidence fingerprints and decision receipts',
        'explicit missing independent export and source-custody requirements']},
    mutations,
    independent_grid_export_established:false,actual_revenue_established:false});
  }else reports.push({site:src.id,original_sha256:src.sha256,extract_sha256:extractHash,
    baseline,product:{status:'REJECTED_SOURCE_FORMAT',reason:fail},mutations});
  sourceManifest.push({site:src.id,provider:src.provider,revision:src.revision,
    original_bytes:raw.length,original_sha256:src.sha256,excerpt_sha256:extractHash,
    source_file:src.original_file,days:src.dates,license:src.rights,
    third_party_origin_not_operator_authenticated:true});
 }
 // Negative-type control: a NATIONAL GENERATION AGGREGATE has no owner,
 // interval single-site export, meter ID, load, or legal right.
 const context=path.join(ROOT,proto.sources[2].source_path);
 const ctx=await readFile(context,'utf8');
 check(ctx.startsWith('utc_timestamp,DE_solar_generation_actual_MW,DE_solar_capacity_MW'),
  'OPSD national context source schema changed');
 const scratch=path.join(out,'aggregate-not-a-site-input.csv');
 await writeFile(scratch,ctx);
 const attempt=spawnSync(process.execPath,['scripts/e19_authorized_dossier.mjs','build',
   '--csv',scratch,'--capacity-kw','50000','--out',path.join(out,'must-not-exist'),
   '--acknowledge-authorized'],{cwd:ROOT,encoding:'utf8'});
 const grid={source:'OPSD_GERMAN_NATIONAL_AGGREGATE_2018',source_sha256:hash(Buffer.from(ctx)),
  source_kind:'NATIONAL_AGGREGATE_CONTEXT_NOT_SITE_EXPORT',e19_rejected:attempt.status!==0,
  rejection_reason:attempt.stderr.slice(0,280),refuses_fake_installation_mapping:true};
 check(grid.e19_rejected,'national aggregate incorrectly accepted as site export');
 const report={
  schema:'policylab.rc1_public_source_decision_benchmark.v1',
  frozen_protocol_sha256:hash(protocolBytes),
  selected_source_window_not_pristine_scientific_holdout:true,
  sources_preselected_before_this_scoring_run:true,
  external_human_decision_value_measured:false,
  measured_commercial_conversion:false,
  measured_customer_time_saved:false,
  claims_evaluated_inverter_per_site:5,
  source_manifests:sourceManifest,
  site_results:reports,negative_source_type_control:grid,
  key_scoring:{
   matched_baseline_arithmetic:reports.filter(r=>r.product.status==='ASSESSED'&&r.baseline.approximate_gross_ac_kwh===r.product.gross_ac_kwh).length,
   both_sources_evaluated:reports.every(r=>r.product.status==='ASSESSED'),
   both_sources_refused_grid_export:reports.every(r=>r.product.status==='ASSESSED'&&r.product.policy_outcomes.every(x=>x.blocked)),
   mutations_rejected:reports.flatMap(r=>r.mutations).filter(m=>m.rejected).length,
   total_mutations:reports.flatMap(r=>r.mutations).length,
   national_aggregate_rejected:grid.e19_rejected,
   differentiated_spreadsheet_arithmetic:false,
   demonstrable_additional_product_output:'Explicit source-scoped versioned research-rule decisions and provenance/receipt/missing-evidence dossier—not better arithmetic or monetized outcomes.'
  },
  limits:['The original full-year source has been studied in previous E6d; dates are a newly selected downstream product check, not an independent site/hidden pretraining holdout.',
  'Approximate gross AC is not signed grid export. Power x 1h is not a certified revenue-grade meter.',
  'No separately signed utility export, site load, contract, tariff, receipt of cash or green certificate identity.',
  'The E19 generic interval kWh dossier cannot accept native inverter input; current genuine source remains E12 browser assessment, not full E19 private dossier.',
  'Naive baseline can integrate hourly power and detect gaps/capacity; added quality is procedural and traceability, not superior numeric accuracy.',
  'New-source benefit and willingness to pay still require authorized separate reviewer benchmarking; E9 human cohort remains paused.']
 };
 const resultFile=path.join(out,'results.json');
 await writeFile(resultFile,json(report));
 const md=['# RC1 public-data decision benchmark','',
   'Research-only; protocol committed before these chosen windows were evaluated. Original annual site data had previously appeared in E6d. This is not a pristine scientific holdout.','',
   '| Site | Source rows | Baseline gross AC kWh | Policy Lab gross AC kWh | Research policy decisions |',
   '|---|---:|---:|---:|---|',
   ...reports.map(r=>'| '+r.site+' | '+(r.rows||'not evaluated')+' | '+r.baseline.approximate_gross_ac_kwh+
    ' | '+(r.product.gross_ac_kwh??'FAILED: '+r.product.reason)+' | '+
    (r.product.policy_outcomes?.map(p=>p.policy+': '+p.result).join('; ')||'FAIL')+' |'),
   '','## What really differs from the spreadsheet baseline','',
   'The basic gross generation calculation matches the simple arithmetic baseline; no claim of numeric performance improvement is justified.',
   'The Policy Lab value in this trial is an auditable, versioned **negative claim decision** (all policies block inverter-only surplus/export claims), bound to a file hash/evidence context, with explicit missing requirements and receipts.',
   'This is an engineered artifact comparison, **not observed reduction in human review time or buyer value**.',
   '','## Real limitations','',
   'No inverter-only source proves utility export or site-load; any fabricated site load would invalidate the test.',
   'The Germany OPSD national MW time series is context only, and E19 correctly refuses it as single-site kWh.',
   'E19 does not currently make a full independent local dossier for the native Huawei/inverter schema; E12 returns a browser report. That is a product coverage gap.',
   'Even if this source is public, it is not an authenticated custodian signature, scheme certification, or project financial return.',
   '','## Reproduction','',
   '`node scripts/rc1_public_decision_benchmark.mjs --out dist/research/rc1/public-data`',
   'No live payment, rollout or human user trial. Preserve failures and frozen protocol.',''].join('\n');
 await writeFile(path.join(out,'report.md'),md);
 console.log(json({result:resultFile,score:report.key_scoring,source_sites:reports.map(x=>({site:x.site,status:x.product.status,
  gross:x.product.gross_ac_kwh,mutations:x.mutations}))}));
}
main().catch(e=>{console.error(String(e.stack||e));process.exitCode=1});
