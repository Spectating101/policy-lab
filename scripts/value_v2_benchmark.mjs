#!/usr/bin/env node
/** Frozen, two-household Ausgrid source-channel audit. No original rows committed. */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {assessAusgridGrossMeterCsv} from '../frontend/src/lib/valueV2AusgridAssessment.js';
const ROOT=process.cwd(),PROTO=path.join(ROOT,'docs/product/value_benchmark_v2/FROZEN_PROTOCOL.json');
const sha=b=>createHash('sha256').update(b).digest('hex');
const encode=o=>JSON.stringify(o,null,2)+'\n';
const check=(v,m)=>{if(!v)throw Error('Ausgrid value v2: '+m)};
function parse(s){
 const lines=s.trimEnd().split(/\r?\n/),headers=lines[0].split(',');
 const rows=lines.slice(1).map(l=>{const v=l.split(',');
  check(v.length===headers.length,'wrong CSV field count');
  return Object.fromEntries(headers.map((k,i)=>[k,v[i]]))});
 return {headers,rows};
}
const stringify=(h,rows)=>[h.join(','),...rows.map(r=>h.map(k=>r[k]).join(','))].join('\n')+'\n';
const sum=a=>Math.round(a.reduce((p,c)=>p+Number(c),0)*1e6)/1e6;
async function main(){
 const a=process.argv.slice(2);
 check(a.length===4&&a[0]==='--extracted'&&a[2]==='--out','usage: --extracted DIR --out DIR');
 const dir=path.resolve(a[1]),out=path.resolve(a[3]);
 check(!(out.startsWith(ROOT+'/docs')||out.startsWith(ROOT+'/frontend/public')),'no tracked/public output');
 const bytes=await readFile(PROTO),p=JSON.parse(bytes);
 const meta=JSON.parse(await readFile(path.join(dir,'source_provenance.json')));
 check(meta.protocol_sha256===sha(bytes),'protocol mismatch');
 check(meta.archive_sha256===p.source.archive_sha256&&
   meta.annual_csv_sha256===p.source.annual_inner_sha256,'original source hash mismatch');
 const cases=[];
 for(const id of p.selection.customer_ids){
  const m=meta.outputs.find(x=>x.customer_id===id);
  check(m?.rows===96,'missing selected case');
  const raw=await readFile(path.join(dir,m.filename));
  check(sha(raw)===m.derived_csv_sha256,'extracted case SHA mismatch');
  const {headers,rows}=parse(raw.toString('utf8'));
  check(rows.length===96,'expected 96 readings');
  const gg=rows.map(r=>Number(r.gross_generation_kwh));
  const gc=rows.map(r=>Number(r.general_consumption_kwh));
  const cl=rows.map(r=>Number(r.controlled_load_kwh));
  const baseline={type:'CAUTIOUS_SPREADSHEET',gross_gg_kwh:sum(gg),
   general_gc_kwh:sum(gc),controlled_cl_kwh:sum(cl),
   measured_grid_export_kwh:null,measured_surplus_kwh:null,
   notes:'GG gross generation, GC and CL consumption separate; not net grid export'};
  const naive={type:'INVALID_MAX_GG_MINUS_GC',not_a_meter_reading:true,
   naive_proxy_kwh:sum(rows.map(r=>Math.max(Number(r.gross_generation_kwh)-
      Number(r.general_consumption_kwh),0)))};
  const report=await assessAusgridGrossMeterCsv({text:raw.toString('utf8'),
   capacityKw:m.declared_generator_capacity_kw});
  check(report.policies.length===3&&report.policies.every(x=>x.result==='BLOCKED'),
    'unsupported gross meter claim admitted');
  check(JSON.stringify(report.support.map(x=>x.value))===JSON.stringify([
   baseline.gross_gg_kwh,baseline.general_gc_kwh,baseline.controlled_cl_kwh]),
   'numeric baseline disagree');
  const positive=rows.findIndex(r=>Number(r.gross_generation_kwh)>0);
  const mutations=[
   ['REMOVE_GG_COLUMN',()=>stringify(headers.filter(x=>x!=='gross_generation_kwh'),rows)],
   ['DUPLICATE_HALF_HOUR',()=>stringify(headers,[...rows.slice(0,10),rows[9],...rows.slice(10)])],
   ['SWAP_GG_GC_SEMANTICS',()=>stringify(headers,rows.map(r=>({...r,
     gross_generation_kwh:r.general_consumption_kwh,general_consumption_kwh:r.gross_generation_kwh})))],
   ['UNPHYSICAL_GG',()=>stringify(headers,rows.map((r,i)=>i===positive?
     {...r,gross_generation_kwh:100}:r))],
   ['CROSS_CUSTOMER_MIX',()=>stringify(headers,rows.map((r,i)=>i===9?
     {...r,customer_id:id==='1'?'2':'1'}:r))]
  ];
  const mutationResults=[];
  for(const [mutation,transform] of mutations){
   let rejected=false,reason=null;
   try{await assessAusgridGrossMeterCsv({text:transform(),capacityKw:m.declared_generator_capacity_kw})}
   catch(e){rejected=true;reason=String(e.message||e).slice(0,245)}
   mutationResults.push({mutation,synthetic_mutation:true,rejected,
    reason:reason||'UNDETECTED. Numeric plausibility cannot verify original channel identity.'});
  }
  cases.push({customer_id_deidentified:id,source_extract_sha256:m.derived_csv_sha256,
   selected_rows:rows.length,declared_capacity_kw:m.declared_generator_capacity_kw,
   baseline,naive_counterexample:notNaive(naive),
   policy_lab:{status:'ASSESSED',source_assurance:report.provenance_level,
    source_type:report.source_type,case_id:report.case_id,
    evidence_hash:report.source_record.evidence_hash,
    gross_generation_kwh:report.support[0].value,
    general_consumption_kwh:report.support[1].value,
    controlled_consumption_kwh:report.support[2].value,
    independently_authenticated_export:false,
    decisions:report.policies.map(x=>({policy:x.policy,result:x.result,
      decision_id:x.decision_id,blocking_rules:x.blocking_rules}))},
   mutations:mutationResults});
 }
 const injected=cases.flatMap(c=>c.mutations);
 const report={schema:'policylab.ausgrid_independent_source_value_benchmark.v2',
  protocol_sha256:sha(bytes),protocol_frozen_before_scoring:true,
  annual_source_sha256:p.source.annual_inner_sha256,archive_sha256:p.source.archive_sha256,
  source_custody_independently_authenticated:false,raw_household_intervals_committed:false,
  original_rights_require_owner_review_before_raw_distribution:true,
  independent_source_family_from_rc1_inverter:true,
  human_review_time_measured:false,buyer_willingness_to_pay_measured:false,
  cases,score:{two_households_assessed:cases.length,
   policy_blocks:cases.flatMap(c=>c.policy_lab.decisions).filter(x=>x.result==='BLOCKED').length,
   total_policy_checks:cases.length*3,
   spreadsheet_arithmetic_matches:cases.every(c=>c.baseline.gross_gg_kwh===c.policy_lab.gross_generation_kwh&&
     c.baseline.general_gc_kwh===c.policy_lab.general_consumption_kwh&&
     c.baseline.controlled_cl_kwh===c.policy_lab.controlled_consumption_kwh),
   injected_anomalies_detected:injected.filter(x=>x.rejected).length,
   injected_anomalies_total:injected.length,
   undetected_mutations:cases.flatMap(c=>c.mutations.filter(m=>!m.rejected)
     .map(m=>({customer:c.customer_id_deidentified,mutation:m.mutation}))),
   unique_accuracy_advantage_vs_careful_spreadsheet:false,
   measured_workflow_improvement:false}};
 await mkdir(out,{recursive:true});
 await writeFile(path.join(out,'RESULTS.json'),encode(report));
 const table=cases.map(c=>'| '+c.customer_id_deidentified+' | '+c.baseline.gross_gg_kwh+
   ' | '+c.baseline.general_gc_kwh+' | '+c.baseline.controlled_cl_kwh+' | '+
   c.naive_counterexample.naive_proxy_kwh+' | 3/3 | '+
   c.mutations.filter(m=>m.rejected).length+'/5 |');
 const md=[
  '# Policy Lab cross-provider benchmark: Ausgrid gross-meter channel semantics','',
  'FROZEN_PROTOCOL.json was committed before outcomes were scored.',
  'Original publisher Ausgrid, mirrored by Pierre Haessig. Archive README states',
  'original data CC BY 3.0 Australia; its analysis-code license CC BY 4.0 does not cover data.',
  'Original 2010 data is historical and deidentified; no current meter custody authenticated.',
  'Archive SHA-256: '+p.source.archive_sha256,
  'Annual original CSV SHA-256: '+p.source.annual_inner_sha256,'',
  '| Customer | GG kWh | GC kWh | CL kWh | INVALID GG-GC proxy kWh | Policies blocked | Mutations rejected |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...table,'','The naive proxy is NOT a measured net grid export or eligible surplus.',
  'A cautious spreadsheet computes identical GG/GC/CL totals and can refuse export equally.',
  'Policy Lab supplies typed source interpretation, three research policy receipts,',
  'evidence hashes and a missing independent-export checklist; economic value remains unmeasured.',
  '', 'Synthetic corruption findings: '+report.score.injected_anomalies_detected+'/'+injected.length,
  'Undetected swaps: '+JSON.stringify(report.score.undetected_mutations)+'.',
  'Some mislabeled numeric channels remain plausible without authenticated channel identities.',
  '', 'No original Ausgrid interval readings are committed.',
  'To reproduce: acquire archive URL in FROZEN_PROTOCOL.json and verify its pinned SHA.',
  'Run value_v2_extract_ausgrid.py with --archive and --out; then',
  'run value_v2_benchmark.mjs with --extracted and --out.',
  'No time-savings, customer error reduction, certificate issuance or paid value established.',''
 ].join('\n');
 await writeFile(path.join(out,'REPORT.md'),md);
 console.log(encode({score:report.score,cases:cases.map(c=>({
  id:c.customer_id_deidentified,baseline:c.baseline,naive:c.naive_counterexample,
  mutations:c.mutations}))}));
}
const notNaive=x=>x;
main().catch(e=>{console.error(String(e.stack||e));process.exitCode=1});
