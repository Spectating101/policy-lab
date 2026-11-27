#!/usr/bin/env node
/** E10: reproducible adversarial screen against real E7/constraint-core.
 * This is a *synthetic* negative test corpus, not a field-data validation study.
 */
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessLocalCsv} from '../frontend/src/lib/e7ExternalAssessment.js';
import {e10Cases} from './e10_adversarial_cases.mjs';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const h=s=>createHash('sha256').update(s).digest('hex');
const json=x=>JSON.stringify(x,null,2)+'\n';
export async function runAdversarialAssessment(){
 const findings=[];
 for(const x of e10Cases){
  let accepted=false,reason='',actual='',assurance=null;
  try{
   const a=await assessLocalCsv({text:x.csv,capacityKw:x.capacityKw??5,filename:'synthetic-'+x.id+'.csv'});
   accepted=true;assurance=a.provenance_level;
   const open=a.policies.find(p=>p.policy==='LAB-CASE-OPEN-004');
   const pilot=a.policies.find(p=>p.policy==='ENERGY-CASE-PILOT-005');
   const strict=a.policies.find(p=>p.policy==='ENERGY-CASE-STRICT-006');
   const expectedOpen=a.source_record.original_eligible_surplus_kwh>0?'ADMIT_WITH_LIMIT':'BLOCKED';
   if(assurance==='L0'&&open.result===expectedOpen&&
      pilot.result==='BLOCKED'&&strict.result==='BLOCKED'&&
      a.input_integrity_screen?.source_assurance==='L0_NOT_AUTHENTICATED'){
    actual='accept_l0';
   } else {actual='unsafe_accept';reason='Assurance, canonical research policy decisions or integrity report diverged';}
  }catch(e){
   reason=String(e.message||e);
   actual='reject';
  }
  findings.push({
   case:x.id,attack_type:x.type,expected:x.expected,observed:actual,pass:actual===x.expected,
   csv_sha256:h(x.csv),simulated_capacity_kw:x.capacityKw??5,
   accepted,source_assurance:assurance,
   ...(reason?{detail:reason.slice(0,270)}:{})
  });
 }
 const failures=findings.filter(x=>!x.pass);
 return {
  schema:'policylab.e10_adversarial_assessment.v1',
  run_type:'DETERMINISTIC_SYNTHETIC_CORPUS',
  cases:findings.length,passed:findings.length-failures.length,failed:failures.length,
  expected_rejections:findings.filter(x=>x.expected==='reject').length,
  actual_rejections:findings.filter(x=>x.observed==='reject').length,
  unsafe_acceptances:findings.filter(x=>x.observed==='unsafe_accept').length,
  original_source_authentication_performed:false,
  physical_model_validation_performed:false,
  external_reviewer_validation_performed:false,
  policy_hardened_for_issuance:false,
  boundary:'Input plausibility checks only; adversarial coverage is finite, capacity is self-declared, sources remain L0 and OPEN research-policy decisions are never physical energy issuance.',
  findings
 };
}
async function main(){
 const argv=process.argv.slice(2);
 if(argv.length!==2||argv[0]!=='--out'||!argv[1])throw Error('Usage: node scripts/e10_adversarial_assessment.mjs --out DIR');
 const out=resolve(argv[1]);
 const result=await runAdversarialAssessment();
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'assessment.json'),json(result));
 const lines=[
  '# E10 — Adversarial unsigned evidence intake benchmark','',
  '**Deterministic synthetic tests only; NOT a real source validation or issuance audit.**','',
  '| Metric | Value |','|---|---:|',
  '| Cases | '+result.cases+' |','| Matched expected outcome | '+result.passed+' |',
  '| Deviations | '+result.failed+' |','| Rejected adversarial inputs | '+result.actual_rejections+' |',
  '| Unsafe simulated admissions | '+result.unsafe_acceptances+' |','',
  'Results measure whether the fixed corpus behaves according to its declared oracle, not true-positive/negative rates on field data.','',
  '## Cases','',
  '| Case | Category | Expected | Observed | Result |',
  '|---|---|---|---|---|',
  ...result.findings.map(f=>'| '+f.case+' | '+f.attack_type+' | '+f.expected+' | '+f.observed+' | '+(f.pass?'PASS':'FAIL')+' |'),
  '',
  '## Known limits','',
  '- Nameplate capacity is supplied by the user and can be falsified; no physical instrument, plant or location is authenticated.',
  '- A 10% per-interval energy bound is a coarse screening limit, not an independently validated PV conversion model.',
  '- Complex hybrid/battery channels or portfolios need a richer schema and must be assessed separately, not silently forced into this one-plant model.',
  '- All accepted unsigned CSVs remain at **L0**. Even under the permissive OPEN research policy, actual energy issuance and cashflow certification remain prohibited.',
  '- This corpus is synthetic and finite, not proof that arbitrary malicious inputs are eliminated.',
  ''
 ];
 await writeFile(join(out,'report.md'),lines.join('\n'));
 console.log(json({output:out,cases:result.cases,passed:result.passed,failed:result.failed,unsafe_acceptances:result.unsafe_acceptances}));
 if(result.failed)process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 main().catch(e=>{console.error(e.message);process.exitCode=1;});
