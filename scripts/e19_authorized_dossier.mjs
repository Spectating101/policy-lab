#!/usr/bin/env node
/**
 * E19: explicitly authorized, local-only interval-CSV to 3-policy claim dossier.
 * Build never publishes or uploads data. Summary is redacted by construction.
 * Full dossier contains original rows and MUST be handled as private evidence.
 *
 * build --csv FILE --capacity-kw KW --out NEW_PRIVATE_DIR --acknowledge-authorized
 * verify --dir DIR [--expect-manifest-sha256 HEX]
 */
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdir,lstat,realpath,readFile,writeFile,copyFile,chmod,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseCsv,autoMapColumns} from '../packages/constraint-core/src/csv.js';
import {validateE10CsvInput} from '../packages/constraint-core/src/evidence-integrity.js';

process.umask(0o077);
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const SCHEMA='policylab.local_authorized_dossier.v1';
const IDS=['LAB-CASE-OPEN-004','ENERGY-CASE-PILOT-005','ENERGY-CASE-STRICT-006'];
const sourcePath='source/input.csv';
const digest=x=>createHash('sha256').update(x).digest('hex');
const encode=x=>JSON.stringify(x,null,2)+'\n';
const insist=(ok,msg)=>{if(!ok)throw Error('E19: '+msg)};
const safeName=x=>typeof x==='string'&&x.length<=220&&
 /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(x)&&!x.split('/').includes('..');
const fixedLimits=[
 'Uploaded evidence, actual installation capacity, original meter custody and operator authority remain unverified (L0).',
 'A permissive OPEN research simulation is not physical energy issuance, a revenue claim or certification.',
 'Inverter output alone cannot establish independently measured grid export.'
];
function parseArgs(argv){
 const [command,...tail]=argv;
 insist(['build','verify'].includes(command),
  'use build --csv FILE --capacity-kw KW --out PRIVATE_DIR --acknowledge-authorized or verify --dir DIR');
 const args={};
 for(let i=0;i<tail.length;i++){
  const flag=tail[i];
  insist(['--csv','--capacity-kw','--out','--acknowledge-authorized','--dir','--expect-manifest-sha256'].includes(flag),'unknown option '+flag);
  insist(!Object.hasOwn(args,flag),'duplicate option '+flag);
  if(flag==='--acknowledge-authorized'){args[flag]=true;continue}
  insist(i+1<tail.length&&tail[i+1]&&!tail[i+1].startsWith('--'),'missing '+flag+' value');
  args[flag]=tail[++i];
 }
 if(command==='build'){
  insist(args['--csv']&&args['--out']&&args['--capacity-kw']&&args['--acknowledge-authorized']===true,
   'build requires --csv, --capacity-kw, --out and explicit --acknowledge-authorized (self-declared permission; not externally verified)');
  insist(!args['--dir']&&!args['--expect-manifest-sha256'],'unknown build fields');
 }else insist(args['--dir']&&!args['--csv']&&!args['--out']&&!args['--capacity-kw']&&!args['--acknowledge-authorized'],
  'verify accepts only --dir and optional manifest hash');
 return {command,args};
}
async function listFiles(root,rel=''){
 const entries=await readdir(path.join(root,rel),{withFileTypes:true});
 const names=[];
 for(const entry of entries){
  insist(entry.isDirectory()||entry.isFile(),'symlink/special file in dossier');
  const next=rel?rel+'/'+entry.name:entry.name;
  insist(safeName(next),'unsafe relative path in dossier');
  if(entry.isDirectory())names.push(...await listFiles(root,next));else names.push(next);
 }
 return names.sort();
}
async function execCheck(dir,row){
 const x=spawnSync(process.execPath,['scripts/policy_lab_verify_assessment.mjs',
  '--dir',path.join(dir,'cases',row.policy_id),'--expect-evidence-hash',row.evidence_hash,
  '--expect-policy-hash',row.policy_hash,'--json'],{cwd:ROOT,encoding:'utf8',maxBuffer:4e6,timeout:90000});
 let body;
 try{body=JSON.parse(x.stdout)}catch{throw Error('E19: verifier did not return machine-readable result for '+row.policy_id)}
 insist(x.status===0&&body.pass===true,'policy verifier rejects '+row.policy_id+' ('+
   (body.checks||[]).filter(y=>!y.pass).map(y=>y.name).join(', ')+')');
 insist(body.checks.some(y=>y.name.includes('shared E10 physical integrity')&&y.pass),
  'stored physical integrity was not checked');
 return body.checks.length;
}
async function build(args){
 const original=path.resolve(args['--csv']);
 const capacity=Number(args['--capacity-kw']);
 insist(Number.isFinite(capacity)&&capacity>0&&capacity<=1_000_000,'positive finite nameplate kW required');
 insist(original!==path.resolve(args['--out']),'input and output must differ');
 const stat=await lstat(original);
 insist(stat.isFile()&&!stat.isSymbolicLink(),'CSV must be a regular non-symlink local file');
 insist((await realpath(original))===original,'CSV path must not traverse symlink directories');
 insist(stat.size>0&&stat.size<=2_000_000,'source must be within the browser-equivalent 2 MB limit');
 const bytes=await readFile(original);
 // Reject invalid UTF-8 instead of silently replacing malformed evidence bytes.
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 const parsed=parseCsv(text);
 insist(parsed.rows.length>=2&&parsed.rows.length<=10000,'supported intake is 2 to 10000 rows');
 const mapping=autoMapColumns(parsed.headers);
 insist(mapping.timestamp&&mapping.window_end,'E19 requires explicit zone-qualified interval start and end columns');
 insist(mapping.export_kwh||(mapping.generation_kwh&&mapping.site_load_kwh),
  'E19 supports only interval export kWh or generation+site-load kWh');
 const inspected=validateE10CsvInput({...parsed,mapping,capacityKw:capacity});
 // CLI independently repeats the exact same screen and normalized physical recheck.
 const dir=path.resolve(args['--out']),parent=path.dirname(dir);
 insist(dir!==ROOT&&!dir.startsWith(ROOT+'/frontend/public/')&&!dir.startsWith(ROOT+'/docs/'),
  'full private dossier may not be written into public frontend or tracked docs');
 insist((await realpath(parent))===parent,'output parent must be an existing, non-symlink path');
 let created=false;
 try{
  await mkdir(dir,{mode:0o700});created=true;
  await mkdir(path.join(dir,'source'),{mode:0o700});
  await mkdir(path.join(dir,'cases'),{mode:0o700});
  await copyFile(original,path.join(dir,sourcePath));
  await chmod(path.join(dir,sourcePath),0o600); // copyFile keeps the source's (often world-readable) mode
  const storedSha=digest(await readFile(path.join(dir,sourcePath)));
  insist(storedSha===digest(bytes),'private copied source differs');
  const caseId='LOCAL-'+randomBytes(12).toString('hex');
  const rows=[];
  for(const id of IDS){
   const p=spawnSync(process.execPath,[
    'scripts/policy_lab_assess.mjs','--csv',path.join(dir,sourcePath),
    '--out',path.join(dir,'cases',id),'--policy',id,'--capacity-kw',String(capacity),
    '--case-id',caseId,'--label','Local research assessment; instrument not authenticated'
   ],{cwd:ROOT,encoding:'utf8',maxBuffer:4e6,timeout:90000});
   insist(p.status===0,'policy assessment failed for '+id+': '+p.stderr.slice(0,330));
   const a=JSON.parse(await readFile(path.join(dir,'cases',id,'assessment.json')));
   const d=JSON.parse(await readFile(path.join(dir,'cases',id,'decision.json')));
   insist(a.source.sha256===storedSha,'source changed during processing');
   insist(a.assurance.actual_level==='L0'&&a.evidence.rows_rejected===0,'policy promoted or dropped data');
   insist(a.input_integrity_screen?.rows_checked===inspected.rows_checked,'physical screen missing');
   insist(a.decision.decision_id===d.decision_id,'different decision identity');
   if(id!==IDS[0])insist(d.decision==='BLOCKED','unsigned source unexpectedly permitted under pilot/strict');
   const row={policy_id:id,policy_hash:a.policy.manifest_hash,
    evidence_hash:a.evidence.evidence_hash,decision_id:d.decision_id,
    result:d.decision,admitted_maximum:d.decision==='BLOCKED'?null:d.capacity.admitted_maximum,
    blocking_rules:d.admission.blocking_rules};
   row.core_verification_checks=await execCheck(dir,row);
   rows.push(row);
  }
  insist(new Set(rows.map(x=>x.evidence_hash)).size===1,'policy cases must use exactly one evidence hash');
  const sample=JSON.parse(await readFile(path.join(dir,'cases',IDS[0],'assessment.json')));
  const manifest={
   dossier_version:SCHEMA,case_id:caseId,
   question:'Do these locally supplied interval energy records support an energy-claim quantity under three stated research policies?',
   input_type:'LOCAL_UNSIGNED_GENERIC_INTERVAL_CSV_KWH',
   authorization:{self_declaration_only:true,externally_verified:false,
     operator_custody_authenticated:false},
   source_file:sourcePath,source_sha256:storedSha,source_bytes:bytes.length,
   observation_window:{start:sample.window.start,end:sample.window.end,intervals:sample.window.intervals,
    timezone_semantics:'explicit source timestamp offsets; browser-format zone-qualified intervals required',
    units:'kWh per interval'},
   declared_capacity_kw:capacity,source_assurance:'L0',
   physical_screen:{schema:inspected.schema,margin:inspected.physical_upper_bound_margin,
    rows_checked:inspected.rows_checked,not_source_authentication:true},
   replay_profile:'PRIVATE_LOCAL_FULL_EVIDENCE_REPLAY',
   sharing_policy:'PRIVATE_FULL_DO_NOT_DISTRIBUTE_WITHOUT_SOURCE_OWNER_PERMISSION',
   policies:rows,not_established:fixedLimits,
   source_authentication:'NOT_PERFORMED',independently_verified_source_custody:false,
   physical_issuance_authority:false,
   inventory_trust_warning:'SHA256 inventory is self-declared; obtain manifest digest through a separate trusted channel.',
   implementation:'Node 22 repository checkout; E18 common constraint-core; run scripts/e19_authorized_dossier.mjs verify --dir PATH'
  };
  // Shareable report intentionally has NO source hash, time window, quantities,
  // actual case labels, filenames, user supplied text, raw values or site identifiers.
  // Even these coarse decision statuses can be sensitive: review before sharing.
  const share={
   schema:'policylab.e19_redacted_policy_summary.v1',
   case_id:caseId,source_assurance:'L0',
   replay_profile:'SUMMARY_ONLY_REPLAY_UNAVAILABLE',
   policies:rows.map(r=>({policy_id:r.policy_id,result:r.result,blocking_rules:r.blocking_rules,
    simulation_only:r.policy_id===IDS[0]})),
   raw_readings_included:false,source_fingerprint_included:false,
   original_filename_included:false,observation_times_included:false,
   numerical_energy_amounts_included:false,externally_verified_custody:false,
   notice:'Contains coarse research decisions only. An unverified OPEN simulation never grants certification, energy issuance, revenue or financial rights. Reviewer must consider whether even these statuses may be sensitive.',
   limitations:fixedLimits
  };
  await writeFile(path.join(dir,'SHAREABLE_SUMMARY.json'),encode(share),{mode:0o600});
  await writeFile(path.join(dir,'SUMMARY_README.md'),[
   '# Shareable outcome — private research evidence NOT included','',
   'This report only gives coarse policy decisions and blockers. No original interval readings, filename, source hash, timestamps or energy quantities are included.','',
   'A separate source-authorized *private* dossier is necessary for independent calculation replay. A status of OPEN is a hypothetical research simulation, not certification or entitlement.','',
   'Do not share even this coarse summary without checking confidentiality restrictions. No meter/source custody was independently authenticated.',''
  ].join('\n'),{mode:0o600});
  await writeFile(path.join(dir,'REVIEWER_GUIDE.md'),[
   '# Private E19 reviewer package','',
   '**Contains the original CSV and derived intervals. Restrict to authorized reviewers.**',
   'This contains only self-declared input authorization, not actual source custody attestation.',
   'Node 22 from the matching repository checkout:','',
   '```sh',
   'node scripts/e19_authorized_dossier.mjs verify --dir /path/to/dossier --expect-manifest-sha256 <digest-received-out-of-band>',
   '```','',
   'A verifier pass checks stored computation, file inventory, policy identity, source hash and physical plausibility. It does NOT verify actual meter data, signatory, ownership, legal claims or issuance.',
   'A self-contained manifest can be rehashed by the author; only an independently pinned digest detects changed release bytes.',
   'Export summary separately with scripts/e19_package_dossier.py --mode summary. The private FULL archive is off by default and requires an explicit override.',''
  ].join('\n'),{mode:0o600});
  const all=await listFiles(dir);
  manifest.artifacts=await Promise.all(all.map(async name=>{
   const b=await readFile(path.join(dir,name));
   return {path:name,sha256:digest(b),bytes:b.length};
  }));
  await writeFile(path.join(dir,'manifest.json'),encode(manifest),{mode:0o600});
  const mh=digest(await readFile(path.join(dir,'manifest.json')));
  process.stdout.write(encode({created:true,manifest_sha256:mh,
   source_assurance:'L0',private_directory:dir,policies:rows.map(r=>({id:r.policy_id,result:r.result})),
   full_contains_private_intervals:true,summary_only_contains_no_intervals:true}));
 }catch(error){
  if(created)await rm(dir,{recursive:true,force:true});
  throw error;
 }
}
async function verify(args){
 const dir=path.resolve(args['--dir']);
 const bytes=await readFile(path.join(dir,'manifest.json'));
 const sha=digest(bytes);
 if(args['--expect-manifest-sha256']){
  insist(/^[0-9a-f]{64}$/i.test(args['--expect-manifest-sha256']),'expected SHA256 must be 64 hex chars');
  insist(sha===args['--expect-manifest-sha256'].toLowerCase(),'independently supplied manifest fingerprint mismatch');
 }
 const m=JSON.parse(bytes);
 insist(m.dossier_version===SCHEMA,'unsupported dossier schema');
 insist(/^LOCAL-[0-9a-f]{24}$/.test(m.case_id),'invalid pseudonymous case id');
 insist(m.source_file===sourcePath&&m.source_assurance==='L0'&&
   m.source_authentication==='NOT_PERFORMED'&&m.physical_issuance_authority===false,
   'source or legal authority misrepresented');
 insist(m.independently_verified_source_custody===false&&
  m.authorization?.externally_verified===false&&m.authorization?.self_declaration_only===true,
  'authorization was not independently authenticated');
 insist(m.replay_profile==='PRIVATE_LOCAL_FULL_EVIDENCE_REPLAY','not a full replay profile');
 insist(Array.isArray(m.artifacts)&&m.artifacts.length>=30,'incomplete full dossier');
 const listed=await listFiles(dir);
 const declared=m.artifacts.map(x=>x.path);
 insist(declared.every(safeName)&&new Set(declared).size===declared.length,'unsafe/duplicate manifest paths');
 insist(JSON.stringify(listed.filter(x=>x!=='manifest.json'))===JSON.stringify(declared.slice().sort()),
  'missing, unexpected or symlinked contents');
 for(const item of m.artifacts){
  const b=await readFile(path.join(dir,item.path));
  insist(b.length===item.bytes&&digest(b)===item.sha256,'modified artifact '+item.path);
 }
 insist(digest(await readFile(path.join(dir,sourcePath)))===m.source_sha256,'source fingerprint mismatch');
 const summary=JSON.parse(await readFile(path.join(dir,'SHAREABLE_SUMMARY.json')));
 insist(summary.schema==='policylab.e19_redacted_policy_summary.v1'&&summary.case_id===m.case_id,
  'wrong summary case/schema');
 for(const flag of ['raw_readings_included','source_fingerprint_included',
   'original_filename_included','observation_times_included','numerical_energy_amounts_included',
   'externally_verified_custody'])insist(summary[flag]===false,'summary disclosure flag '+flag);
 insist(summary.replay_profile==='SUMMARY_ONLY_REPLAY_UNAVAILABLE','summary cannot be full replay');
 insist(m.policies?.length===3&&summary.policies?.length===3,'missing policy decisions');
 const results=[];
 for(let i=0;i<IDS.length;i++){
  const row=m.policies[i],publicRow=summary.policies[i];
  insist(row.policy_id===IDS[i]&&publicRow.policy_id===IDS[i],'policy ordering mismatch');
  const dirCase=path.join(dir,'cases',row.policy_id);
  const a=JSON.parse(await readFile(path.join(dirCase,'assessment.json')));
  const d=JSON.parse(await readFile(path.join(dirCase,'decision.json')));
  insist(a.source.sha256===m.source_sha256,'case source mismatches original');
  insist(a.assurance.actual_level==='L0','case assurance was promoted');
  insist(a.evidence.evidence_hash===row.evidence_hash&&a.policy.manifest_hash===row.policy_hash,
   'policy or evidence hash mismatch');
  insist(a.decision.decision_id===row.decision_id&&d.decision_id===row.decision_id,
   'decision identity mismatch');
  insist(d.decision===row.result&&d.decision===publicRow.result&&
   JSON.stringify(d.admission.blocking_rules)===JSON.stringify(row.blocking_rules)&&
   JSON.stringify(row.blocking_rules)===JSON.stringify(publicRow.blocking_rules),
   'result/blockers mismatch');
  insist(row.admitted_maximum===(d.decision==='BLOCKED'?null:d.capacity.admitted_maximum),
   'quantity mismatch');
  results.push({policy_id:row.policy_id,result:row.result,
   independent_replay_checks:await execCheck(dir,row)});
 }
 insist(new Set(m.policies.map(x=>x.evidence_hash)).size===1,'separate policy cases have different evidence');
 insist(results[1].result==='BLOCKED'&&results[2].result==='BLOCKED','unsigned source strict gating missing');
 process.stdout.write(encode({verified:true,manifest_sha256:sha,
  manifest_independently_pinned:Boolean(args['--expect-manifest-sha256']),
  source_custody_authenticated:false,energy_issuance_authorized:false,
  full_contains_private_readings:true,policy_replays:results}));
}
try{
 const {command,args}=parseArgs(process.argv.slice(2));
 if(command==='build')await build(args);else await verify(args);
}catch(error){process.stderr.write(String(error.message||error)+'\n');process.exitCode=1;}
