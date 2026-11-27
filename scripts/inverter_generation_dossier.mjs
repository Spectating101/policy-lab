#!/usr/bin/env node
/**
 * Native inverter generation-only research dossier (L0).
 * Separate from E19: an inverter cannot establish utility-meter export, load
 * or eligible surplus. Building is local/private and requires acknowledged
 * authorization, never implied by this flag.
 *
 * build --csv FILE --capacity-kw N --utc-offset +03:00 --out NEW_DIR --acknowledge-authorized
 * verify --dir DIR [--expect-manifest-sha256 HEX]
 */
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,copyFile,readdir,lstat,realpath,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessInverterHourlyCsv} from '../frontend/src/lib/e12InverterAssessment.js';
import {makeEvidenceCheckBrief} from '../frontend/src/lib/e11ProductBrief.js';
process.umask(0o077);
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const SCHEMA='policylab.inverter_generation_only_local_dossier.v1';
const SOURCE='source/input.csv';
const IDS=['LAB-CASE-OPEN-004','ENERGY-CASE-PILOT-005','ENERGY-CASE-STRICT-006'];
const EVALUATED_AT='2026-10-20T00:00:00.000Z'; // stable, NOT real clock attestation
const sha=b=>createHash('sha256').update(b).digest('hex');
const encode=o=>JSON.stringify(o,null,2)+'\n';
const check=(v,m)=>{if(!v)throw Error('Inverter dossier: '+m)};
const relok=s=>typeof s==='string'&&s.length<230&&/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(s)
  &&!s.split('/').includes('..');
function args(argv){
 const [verb,...rest]=argv;check(['build','verify'].includes(verb),'expected build or verify');
 const opts={};
 for(let i=0;i<rest.length;i++){
  const k=rest[i];
  check(['--csv','--capacity-kw','--utc-offset','--out','--acknowledge-authorized',
   '--dir','--expect-manifest-sha256'].includes(k),'unknown argument '+k);
  check(!Object.hasOwn(opts,k),'duplicate '+k);
  if(k==='--acknowledge-authorized'){opts[k]=true;continue}
  check(rest[i+1]&&!rest[i+1].startsWith('--'),'missing value '+k);opts[k]=rest[++i];
 }
 if(verb==='build')check(opts['--csv']&&opts['--capacity-kw']&&opts['--utc-offset']&&opts['--out']
    &&opts['--acknowledge-authorized']===true&&!opts['--dir']&&!opts['--expect-manifest-sha256'],
   'build needs --csv, --capacity-kw, --utc-offset, --out, --acknowledge-authorized');
 else check(opts['--dir']&&!opts['--csv']&&!opts['--capacity-kw']&&!opts['--utc-offset']
    &&!opts['--out']&&!opts['--acknowledge-authorized'],
    'verify takes --dir and optional --expect-manifest-sha256 only');
 return {verb,opts};
}
function noPublicPath(p){
 const d=path.resolve(p);
 check(d!==ROOT&&!d.startsWith(ROOT+'/frontend/public/')&&!d.startsWith(ROOT+'/docs/')&&
  !(d.startsWith(ROOT+'/')&&!d.startsWith(ROOT+'/dist/research/')),
  'full dossier must be outside tracked repository or within ignored dist/research');
}
async function files(root,part=''){
 const out=[];
 for(const e of await readdir(path.join(root,part),{withFileTypes:true})){
  check(e.isFile()||e.isDirectory(),'no symlinks or specials allowed');
  const r=part?part+'/'+e.name:e.name;check(relok(r),'invalid relative path '+r);
  if(e.isDirectory())out.push(...await files(root,r));else out.push(r);
 }
 return out.sort();
}
async function assess(raw,kw,offset){
 const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
 const r=await assessInverterHourlyCsv({text,capacityKw:kw,utcOffset:offset,
  filename:'input.csv',evaluatedAt:EVALUATED_AT});
 check(r.source_type==='BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT'&&r.provenance_level==='L0',
   'source type or provenance upgraded');
 check(r.model_validation==='PRODUCTION_ONLY_NO_SURPLUS_BASIS','source cannot be reclassified as export');
 check(r.policies.length===3,'missing research policies');
 check(r.policies.every((p,i)=>p.policy===IDS[i]&&p.result==='BLOCKED'&&
   p.admitted_maximum_kwh===0),'inverter-only data MUST block all research surplus claims');
 check(r.original_objects?.evidence&&r.original_objects?.policy_decisions?.length===3,
   'missing complete core evidence and decisions');
 check(r.support.some(x=>x.kind==='INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT'),
   'gross AC is not explicitly bounded');
 return r;
}
async function save(p,data){await writeFile(p,data,{mode:0o600})}
async function build(o){
 const source=path.resolve(o['--csv']),out=path.resolve(o['--out']);
 const capacity=Number(o['--capacity-kw']),offset=o['--utc-offset'];
 check(Number.isFinite(capacity)&&capacity>0&&capacity<=1e6,'capacity must be positive <=1e6 kW');
 check(/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(offset),'use explicit UTC offset; no timezone guessing');
 noPublicPath(out);
 const ss=await lstat(source);
 check(ss.isFile()&&!ss.isSymbolicLink()&&ss.size>0&&ss.size<=2_000_000,
  'source must be regular <=2 MB file');
 check(await realpath(source)===source,'source may not traverse symlink');
 const parent=path.dirname(out);check(await realpath(parent)===parent,'output parent must exist and have no symlink');
 const raw=await readFile(source);
 // Evaluate *before* creating any private output; rejects malformed/mixed source.
 const report=await assess(raw,capacity,offset);
 const sourceSha=sha(raw);
 check(report.source_record.original_file_sha256===sourceSha,'original source SHA mismatch');
 const baseline=report.original_objects.evidence.normalized_evidence?.intervals||
  report.original_objects.evidence.evidence?.intervals||null;
 // Independently re-parse the simple hourly original in a separate pass.
 // This is arithmetic QA, not a meter/rights verification.
 const lines=raw.toString('utf8').trimEnd().split(/\r?\n/);
 const headers=lines[0].split(',');
 const idx=headers.indexOf('active_power_kw');
 check(idx>=0,'missing baseline power column');
 const values=lines.slice(1).map(x=>Number(x.split(',')[idx]));
 check(values.every(Number.isFinite),'cannot independently sum original power data');
 const kwh=Math.round(values.reduce((n,v)=>n+v,0)*1e6)/1e6;
 const gross=report.support.find(x=>x.kind==='INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT');
 check(kwh===gross.value,'gross kWh diverges from direct source-row sum');
 let created=false;
 try{
  await mkdir(out,{mode:0o700});created=true;
  await mkdir(path.join(out,'source'),{mode:0o700});
  await copyFile(source,path.join(out,SOURCE));
  const copied=path.join(out,SOURCE);await (await import('node:fs/promises')).chmod(copied,0o600);
  check(sha(await readFile(copied))===sourceSha,'copied source differs');
  await save(path.join(out,'ASSESSMENT_REPORT.json'),encode(report));
  await save(path.join(out,'ANALYST_DECISION_BRIEF.md'),makeEvidenceCheckBrief(report));
  const summary={schema:'policylab.inverter_generation_only_redacted_summary.v1',
   replay_profile:'SUMMARY_ONLY_REPLAY_UNAVAILABLE',source_assurance:'L0',
   metadata_redaction_scope:'NO_ORIGINAL_READINGS_TIMES_HASHES_CAPACITY_QUANTITIES_OR_FILENAMES',
   policies:report.policies.map(p=>({policy_id:p.policy,result:p.result,
    blocking_rules:p.blocking_rules})),
   raw_readings_included:false,source_hash_included:false,numeric_values_included:false,
   source_custody_authenticated:false,
   notice:'Inverter-only production is not independently measured grid export, site surplus, certificate rights or revenue. Coarse outcomes may themselves require confidentiality review.'};
  await save(path.join(out,'SHAREABLE_SUMMARY.json'),encode(summary));
  await save(path.join(out,'REVIEWER_GUIDE.md'),[
   '# Private inverter-only evidence dossier','',
   'Input is unsigned inverter AC generation (kW), NOT independent utility export or site load.',
   'This folder contains the original source CSV and normalized interval evidence; keep private.',
   'Self-declared input authorization is NOT verified ownership or custody.',
   '',
   'From matching Node 22 repository checkout:',
   '',
   '```sh',
   'node scripts/inverter_generation_dossier.mjs verify --dir PATH --expect-manifest-sha256 SHA256_FROM_SEPARATE_TRUSTED_CHANNEL',
   '```','',
   'Verification hashes every artifact, independently re-runs the real E12 constraint-core policies',
   'from source/input.csv, compares the entire stored assessment report byte-for-byte, and',
   'checks blocked policy outcomes and the original gross kWh arithmetic.',
   'A separately pinned manifest SHA is required for protection against wholesale rehashing.',
   'There is NO independent custody proof, encrypted storage guarantee or externally signed time.',
   'For public citation, refer to the publisher original and its source license; for customer data,',
   'comply with the separately approved E20/E21 governance workflow (not integrated here).',''
  ].join('\n'));
  const manifest={dossier_version:SCHEMA,
   source_file:SOURCE,source_sha256:sourceSha,source_bytes:raw.length,
   source_type:'NATIVE_HOURLY_INVERTER_AC_PRODUCTION_ONLY',
   declared_capacity_kw:capacity,declared_fixed_utc_offset:offset,
   observed_intervals:report.source_record.evidence_intervals,
   approximate_gross_ac_kwh:gross.value,gross_energy_baseline_kwh:kwh,
   source_assurance:'L0',source_custody_verified:false,
   authorization:{self_declared:true,independently_verified:false},
   verified_grid_export:false,verified_site_load:false,verified_eligible_surplus:false,
   issuance_authorized:false,replay_profile:'PRIVATE_LOCAL_INVERTER_POLICY_REEXECUTION',
   source_evidence_hash:report.source_record.evidence_hash,case_id:report.case_id,
   policies:report.policies.map(x=>({id:x.policy,decision_id:x.decision_id,result:x.result,
    blocking_rules:x.blocking_rules,admitted_maximum_kwh:x.admitted_maximum_kwh})),
   limitations:['Native inverter kW only; cannot establish utility export, site load, certified surplus, payments or ownership.',
    'Original authorization and source custody are not independently authenticated.',
    'Exact replay depends on Node 22 + matching repository code; no independent source truth.',
    'A self-rehashed manifest cannot authenticate the sender; pin manifest SHA via independent channel.',
    'The fixed evaluated_at is reproducibility metadata, not trusted observation or signing time.',
    'E20/E21 operator-managed retention is separate; this tool alone does not schedule deletion.']};
  const artifactNames=await files(out);
  manifest.artifacts=await Promise.all(artifactNames.map(async name=>{
   const b=await readFile(path.join(out,name));
   return {path:name,sha256:sha(b),bytes:b.length};
  }));
  await save(path.join(out,'manifest.json'),encode(manifest));
  process.stdout.write(encode({created:true,directory:out,manifest_sha256:sha(await readFile(path.join(out,'manifest.json'))),
   source_sha256:sourceSha,source_assurance:'L0',policies:manifest.policies.map(p=>({id:p.id,result:p.result})),
   gross_ac_kwh:kwh,independent_source_custody_verified:false,full_contains_original_readings:true}));
 }catch(e){if(created)await rm(out,{recursive:true,force:true});throw e}
}
async function verify(o){
 const dir=path.resolve(o['--dir']);noPublicPath(dir);
 const entry=await lstat(dir);check(entry.isDirectory()&&!entry.isSymbolicLink(),'invalid directory');
 check(await realpath(dir)===dir,'dossier cannot traverse symlink path');
 const rawManifest=await readFile(path.join(dir,'manifest.json'));
 const manifestSha=sha(rawManifest);
 if(o['--expect-manifest-sha256']){
  check(/^[0-9a-f]{64}$/i.test(o['--expect-manifest-sha256']),'manifest pin must be 64 hex');
  check(manifestSha===o['--expect-manifest-sha256'].toLowerCase(),'separately pinned manifest hash mismatch');
 }
 const m=JSON.parse(rawManifest);
 check(m.dossier_version===SCHEMA,'unexpected dossier schema');
 check(m.source_file===SOURCE&&m.source_assurance==='L0'&&
   m.source_custody_verified===false&&m.issuance_authorized===false&&
   m.verified_grid_export===false&&m.verified_site_load===false&&
   m.verified_eligible_surplus===false,'unsafe claim assurance/provenance in dossier');
 check(m.authorization?.independently_verified===false&&m.authorization?.self_declared===true,
  'authorization incorrectly promoted');
 check(m.replay_profile==='PRIVATE_LOCAL_INVERTER_POLICY_REEXECUTION','inconsistent replay profile');
 check(Array.isArray(m.artifacts)&&m.artifacts.length===5,'wrong artifact count');
 const names=await files(dir);
 const declared=m.artifacts.map(x=>x.path);
 check(new Set(declared).size===declared.length&&declared.every(relok),'invalid inventory filenames');
 check(JSON.stringify(declared.slice().sort())===JSON.stringify(names.filter(x=>x!=='manifest.json').sort()),
  'unexpected, missing or symlinked file');
 for(const a of m.artifacts){
  const b=await readFile(path.join(dir,a.path));
  check(Number.isInteger(a.bytes)&&a.bytes===b.length&&a.sha256===sha(b),
   'artifact changed '+a.path);
 }
 const source=await readFile(path.join(dir,SOURCE));
 check(sha(source)===m.source_sha256&&source.length===m.source_bytes,'original source mismatch');
 const fresh=await assess(source,m.declared_capacity_kw,m.declared_fixed_utc_offset);
 const declaredReport=await readFile(path.join(dir,'ASSESSMENT_REPORT.json'));
 check(sha(Buffer.from(encode(fresh)))===sha(declaredReport),
  'stored report does not match freshly re-executed E12 rules/receipts');
 check(m.source_evidence_hash===fresh.source_record.evidence_hash&&m.case_id===fresh.case_id,
  'case identity mismatch');
 check(m.approximate_gross_ac_kwh===fresh.support.find(x=>x.kind==='INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT').value,
  'gross kWh differs');
 const sourceSum=source.toString('utf8').trimEnd().split(/\r?\n/);
 const idx=sourceSum[0].split(',').indexOf('active_power_kw');
 check(idx>=0,'source schema power mismatch');
 const gross=Math.round(sourceSum.slice(1).reduce((n,r)=>n+Number(r.split(',')[idx]),0)*1e6)/1e6;
 check(Number.isFinite(gross)&&gross===m.gross_energy_baseline_kwh&&gross===m.approximate_gross_ac_kwh,
  'independent gross sum disagrees');
 check(JSON.stringify(m.policies)===JSON.stringify(fresh.policies.map(x=>({id:x.policy,
   decision_id:x.decision_id,result:x.result,blocking_rules:x.blocking_rules,
   admitted_maximum_kwh:x.admitted_maximum_kwh}))), 'decision IDs/outcomes are inconsistent');
 check((await readFile(path.join(dir,'ANALYST_DECISION_BRIEF.md'),'utf8'))===makeEvidenceCheckBrief(fresh),
  'memo changed or does not match E12 decision');
 const s=JSON.parse(await readFile(path.join(dir,'SHAREABLE_SUMMARY.json')));
 check(s.schema==='policylab.inverter_generation_only_redacted_summary.v1'&&
  s.replay_profile==='SUMMARY_ONLY_REPLAY_UNAVAILABLE'&&s.source_assurance==='L0'&&
  s.source_custody_authenticated===false&&s.raw_readings_included===false&&
  s.source_hash_included===false&&s.numeric_values_included===false,
  'redacted summary disclosure/assurance violation');
 check(JSON.stringify(s.policies)===JSON.stringify(fresh.policies.map(p=>({policy_id:p.policy,
  result:p.result,blocking_rules:p.blocking_rules}))),'summary outcomes inconsistent');
 process.stdout.write(encode({verified:true,manifest_sha256:manifestSha,
  manifest_independently_pinned:Boolean(o['--expect-manifest-sha256']),
  source_assurance:'L0',source_custody_authenticated:false,grid_export_verified:false,
  policies:fresh.policies.map(p=>({id:p.policy,result:p.result})),
  gross_ac_kwh:gross,original_readings_required_for_replay:true}));
}
try{
 const {verb,opts}=args(process.argv.slice(2));
 if(verb==='build')await build(opts);else await verify(opts);
}catch(e){process.stderr.write(String(e?.message||e)+'\n');process.exitCode=1}
