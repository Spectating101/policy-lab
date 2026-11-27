#!/usr/bin/env node
/** Source-reconciled European directional-import/export benchmark v3.
 * The externally published raw household interval evidence stays PRIVATE and
 * outside Git. Only source-hash-bound aggregated findings go into docs.
 */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';import {createHash} from 'node:crypto';
import {assessDirectionalGridRegisterCsv} from '../frontend/src/lib/valueV3DirectionalAssessment.js';
import {makeEvidenceCheckBrief} from '../frontend/src/lib/e11ProductBrief.js';
const ROOT=process.cwd(),P=path.join(ROOT,'docs/product/value_benchmark_v3/FROZEN_PROTOCOL.json');
const sha=x=>createHash('sha256').update(x).digest('hex');
const ck=(x,m)=>{if(!x)throw Error('V3 benchmark: '+m)};
const enc=o=>JSON.stringify(o,null,2)+'\n';
const sum=x=>Math.round(x.reduce((a,b)=>a+Number(b),0)*1e6)/1e6;
const table=s=>{const lines=s.trimEnd().split(/\r?\n/),headers=lines[0].split(',');
 return {headers,rows:lines.slice(1).map(l=>Object.fromEntries(headers.map((k,i)=>[k,l.split(',')[i]])))}};
const csv=(head,rows)=>[head.join(','),...rows.map(x=>head.map(k=>x[k]).join(','))].join('\n')+'\n';
async function main(){
 const argv=process.argv.slice(2);
 ck(argv.length===4&&argv[0]==='--extracted'&&argv[2]==='--out','usage: --extracted DIR --out DIR');
 const input=path.resolve(argv[1]),out=path.resolve(argv[3]);
 ck(!(out.startsWith(ROOT+'/docs')||out.startsWith(ROOT+'/frontend/public')),'cannot write raw data to tracked/public paths');
 const pb=await readFile(P),p=JSON.parse(pb);
 const rec=JSON.parse(await readFile(path.join(input,'ORIGINAL_REGISTER_RECONCILIATION.json')));
 ck(rec.protocol_sha256===sha(pb)&&rec.original_registers_reconciled&&
  rec.original_register_mismatches===0&&rec.selected_interval_rows===192,
  'reconciliation not complete');
 ck(rec.raw_meter_sha256===p.source.raw_grid_meter_sha256&&
  rec.processed_sha256===p.source.processed_sha256,'raw original source SHA mismatch');
 const raw=await readFile(path.join(input,'selected_private_directional_15m.csv'));
 ck(sha(raw)===rec.derived_private_csv_sha256,'normalized private extract hash mismatch');
 const {headers,rows}=table(raw.toString('utf8'));
 ck(rows.length===192,'frozen window unavailable');
 const report=await assessDirectionalGridRegisterCsv({text:raw.toString('utf8')});
 const baseline={type:'CAREFUL_SPREADSHEET_SUM_OF_ACTUAL_SOURCE_REGISTERS',
  import_kwh:sum(rows.map(x=>x.grid_import_kwh)),
  export_kwh:sum(rows.map(x=>x.grid_export_kwh)),
  pv_generation_kwh:sum(rows.map(x=>x.solar_generation_kwh)),
  independently_authenticated_operator_signature:false,
  certificate_issuance_admitted:false};
 ck(JSON.stringify(report.support.map(x=>x.value))===
   JSON.stringify([baseline.export_kwh,baseline.import_kwh,baseline.pv_generation_kwh]),
   'source-reported directional amounts disagree with basic spreadsheet');
 ck(report.policies.length===3&&report.policies.every(x=>x.result==='BLOCKED'),
  'source-export cannot become source-right admission L0');
 ck(baseline.export_kwh>0&&baseline.import_kwh>0,'fixed selected period lacks positive flows');
 const mutations=[
  ['DROP_EXPORT_COLUMN',()=>csv(headers.filter(x=>x!=='grid_export_kwh'),rows)],
  ['NEGATIVE_EXPORT',()=>csv(headers,rows.map((x,i)=>i===30?{...x,grid_export_kwh:'-1'}:x))],
  ['DUPLICATE_INTERVAL',()=>csv(headers,[...rows.slice(0,20),rows[19],...rows.slice(20)])],
  ['SWAP_IMPORT_EXPORT',()=>csv(headers,rows.map(x=>({...x,
    grid_import_kwh:x.grid_export_kwh,grid_export_kwh:x.grid_import_kwh})))],
  ['DOUBLE_PV_UNITS',()=>csv(headers,rows.map(x=>({...x,solar_generation_kwh:String(Number(x.solar_generation_kwh)*2)})))],
  ['SHIFT_TO_30MIN_TIMESTAMP',()=>csv(headers,rows.map((x,i)=>i===28?
    {...x,window_end:'2025-07-15T08:00:00+00:00'}:x))]
 ];
 const mutationResults=[];
 for(const [name,change] of mutations){
  let rejected=false,reason=null;
  try{await assessDirectionalGridRegisterCsv({text:change()})}
  catch(e){rejected=true;reason=String(e.message||e).slice(0,230)}
  mutationResults.push({name,injected_corruption:true,rejected,
   reason:reason||'Plausible altered data cannot be authenticated without original-source signature/hash binding.'});
 }
 const r={schema:'policylab.source_reported_directional_export_benchmark.v3',
  frozen_protocol_sha256:sha(pb),
  protocol_committed_before_assessment:true,
  source_repo_sha:p.source.revision,
  raw_source_sha256:p.source.raw_grid_meter_sha256,
  processed_source_sha256:p.source.processed_sha256,
  derived_source_sha256:rec.derived_private_csv_sha256,
  original_register_reconciliation:{intervals:192,field_discrepancies:0,
   source_hash_verified:true,physical_meter_custody_authenticated:false},
  raw_meter_identifier_values_in_derived_csv:false,
  original_meter_identifier_is_in_upstream_filename_and_frozen_protocol:true,
  raw_meter_rows_committed:false,
  selected_window:p.selection.days_utc,
  careful_spreadsheet_baseline:baseline,
  policy_lab:{observable_export_measurement:{
   type:'SOURCE_REPORTED_GRID_EXPORT_FROM_SEPARATE_DIRECTIONAL_REGISTER',
   kwh:report.support[0].value,source_assurance:'L0',
   source_raw_register_reconciled:true,
   independent_custodian_signature_verified:false},
   observed_grid_import_kwh:report.support[1].value,
   observed_pv_generation_kwh:report.support[2].value,
   measured_export_is_not_certificate_eligibility:true,
   policy_outcomes:report.policies.map(x=>({policy:x.policy,result:x.result,
    decision_id:x.decision_id,blocking_rules:x.blocking_rules})),
   evidence_hash:report.source_record.evidence_hash,
   case_id:report.case_id},
  mutations:mutationResults,
  score:{positive_observed_grid_export_kwh:report.support[0].value,
   observed_export_record_supported:true,
   all_three_legal_surplus_policies_blocked:report.policies.every(x=>x.result==='BLOCKED'),
   raw_grid_registers_match_published_processing:true,
   scalar_arithmetic_matches_careful_spreadsheet:true,
   synthetic_mutations_rejected:mutationResults.filter(x=>x.rejected).length,
   synthetic_mutations_total:mutationResults.length,
   undetected:mutationResults.filter(x=>!x.rejected).map(x=>x.name),
   independent_legal_custody_verified:false,
   measured_commercial_value:false,measured_human_time_savings:false},
  limitations:['The original public project exposes household data; no raw files, site IDs, or private 15-minute rows are committed or published.',
   'A byte-identical public repository file is not a cryptographically signed utility statement.',
   'Open-source MIT software license does not establish redistribution rights for third-party meter records.',
   'The simple spreadsheet correctly sums observed import/export/PV and can independently reject certification.',
   'Plausible channel swaps and unit errors cannot necessarily be found by structural/numeric checks alone.',
   'The positive result is a source-reported directional import/export reading, not admission under one of the energy/REC policies.']
 };
 await mkdir(out,{recursive:true});
 await writeFile(path.join(out,'RESULTS.json'),enc(r));
 const memo=makeEvidenceCheckBrief(report);
 await writeFile(path.join(out,'PRIVATE_FULL_REPORT.md'),memo);
 const md=[
 '# V3 — positive measured export, not verified issuance','',
 'Source: S. Quoilin PVEnergyMonitor HAGIP A1, archived Fluvius import and injection meter registers.',
 'Frozen 2025-07-15/16 UTC selection; original SHA256 fingerprints and source revision in FROZEN_PROTOCOL.json.',
 'Both original registers matched the public processed 15-minute table on all 192 selected rows.',
 'No raw source rows, meter identity or original household records distributed here.','',
 '| Distinct observable quantity | 48-hour figure | Measurement interpretation |',
 '|---|---:|---|',
 '| Grid injection/export | '+baseline.export_kwh+' kWh | Source-reported directional meter export |',
 '| Grid import/withdrawal | '+baseline.import_kwh+' kWh | Source-reported directional meter import |',
 '| Separate PV output | '+baseline.pv_generation_kwh+' kWh | Inverter PV generation; not the same as grid export |',
 '','**Positive measurement finding:** export direction is explicitly recorded in the original meter registers and independently matches the derived dataset for this window.',
 '**Negative legal/financial finding:** three research policy decisions still BLOCK any surplus certification/issuance/entitlement because custody, operator signature, ownership and scheme applicability remain unverified.',
 '','Careful spreadsheets produce the SAME numerical results, and can make the same distinctions with accurate metadata. Our additional output is provenance-aware rule receipts and an explicit gate between measurements and rights.',
 '','Adversarial checks: '+r.score.synthetic_mutations_rejected+'/'+r.score.synthetic_mutations_total+
 ' rejected. Undetected: '+JSON.stringify(r.score.undetected)+'.',
 'An invalid but plausible source-channel swap or rescaling may remain undiscovered without trusted meter records.',
 '','**This is a research benchmark**, not a paid utility, a certified energy claim, an authenticated custody proof, an API-backed customer ingestion flow, or evidence of time saved by analysts.',
 'Reproduce with the source-pinned extractor and value_v3_benchmark.mjs using a separately cloned original at the exact commit; do not publish the extracted household interval file.',
 ''
 ].join('\n');
 await writeFile(path.join(out,'REPORT.md'),md);
 console.log(enc({score:r.score,source_comparison:r.original_register_reconciliation,baseline,mutations:mutationResults}));
}
main().catch(e=>{console.error(String(e.stack||e));process.exitCode=1});
