#!/usr/bin/env node
/**
 * E16: one portable three-policy research Claim Dossier, using EXISTING assessment
 * and verifier CLI rather than manufacturing a new evidence/assurance mechanism.
 *
 * build --out PATH           Produce full fictional sample dossier.
 * verify --dir PATH          Independent recomputation + artifact inventory.
 * verify --dir PATH --expect-manifest-sha256 HEX   Require separately pinned index.
 *                                Always local, no network, Node 22.
 */
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdir,rm,readFile,writeFile,readdir,copyFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const FIXTURE=path.join(ROOT,'docs/product/e8_reviewer_packet/sample-unsigned.csv');
const POLICIES=['LAB-CASE-OPEN-004','ENERGY-CASE-PILOT-005','ENERGY-CASE-STRICT-006'];
const SCHEMA='policylab.professional_claim_dossier.v1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=o=>JSON.stringify(o,null,2)+'\n';
const ok=(v,m)=>{if(!v)throw Error('E16 dossier: '+m)};
const relativeSafe=p=>typeof p==='string'&&/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(p)&&!p.split('/').includes('..')&&p.length<=220;

function parse(argv){
 const [verb,...rest]=argv,args={};
 ok(['build','verify'].includes(verb),'run build --out DIR or verify --dir DIR [--expect-manifest-sha256 HEX]');
 for(let i=0;i<rest.length;i+=2){
  ok(['--out','--dir','--expect-manifest-sha256'].includes(rest[i]),'unrecognized argument: '+rest[i]);
  ok(rest[i+1]&&!rest[i+1].startsWith('--'),'expected value for '+rest[i]);
  ok(!Object.hasOwn(args,rest[i]),'duplicate '+rest[i]);args[rest[i]]=rest[i+1];
 }
 if(verb==='build')ok(args['--out']&&!args['--dir']&&!args['--expect-manifest-sha256'],'build accepts only --out');
 if(verb==='verify')ok(args['--dir']&&!args['--out'],'verify requires --dir');
 return {verb,args};
}
async function filesUnder(dir,relative=''){
 const entries=(await readdir(path.join(dir,relative),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name));
 const out=[];
 for(const entry of entries){
  ok(entry.isDirectory()||entry.isFile(),'symlink or special file in dossier: '+entry.name);
  const rel=relative?relative+'/'+entry.name:entry.name;
  ok(relativeSafe(rel),'unsafe dossier path: '+rel);
  if(entry.isDirectory())out.push(...await filesUnder(dir,rel));else out.push(rel);
 }
 return out;
}
function execVerifier(dir,id,expectedEvidence,expectedPolicy){
 const argv=['scripts/policy_lab_verify_assessment.mjs','--dir',path.join(dir,'cases',id),
  '--expect-evidence-hash',expectedEvidence,'--expect-policy-hash',expectedPolicy,'--json'];
 const p=spawnSync(process.execPath,argv,{cwd:ROOT,encoding:'utf8',maxBuffer:3e6});
 let result;
 try{result=JSON.parse(p.stdout)}catch{throw Error('CLI verifier unreadable for '+id+': '+p.stderr.slice(0,400))}
 ok(p.status===0&&result.pass===true,
  'underlying constraint-core verifier failed '+id+': '+JSON.stringify(result.checks.filter(x=>!x.pass)).slice(0,900));
 return {pass:result.pass,checks:result.checks.length};
}
async function build(out){
 const dir=path.resolve(out);
 ok(![ROOT,path.resolve(ROOT,'docs'),path.resolve(ROOT,'frontend')].includes(dir),'unsafe output directory');
 await mkdir(dir,{recursive:true});
 // Refuse to silently overwrite an unrelated customer's dossier.
 const existing=await readdir(dir);
 ok(existing.length===0,'target must be a new empty directory (no silent overwrites): '+dir);
 await mkdir(path.join(dir,'cases'),{recursive:true});
 await mkdir(path.join(dir,'source'),{recursive:true});
 const raw=await readFile(FIXTURE);
 const sourceFile='source/FICTIONAL-three-hour-PV.csv';
 await copyFile(FIXTURE,path.join(dir,sourceFile));
 const sourceSha=sha(raw);
 const rows=[];
 for(const policyId of POLICIES){
  const outDir=path.join(dir,'cases',policyId);
  const args=['scripts/policy_lab_assess.mjs',
   '--csv',path.join(dir,sourceFile),'--out',outDir,
   '--capacity-kw','5','--case-id','EXAMPLE-PV-CLAIM-001',
   '--label','FICTIONAL research PV surplus (not a source-authenticated meter)',
   '--policy',policyId];
  const child=spawnSync(process.execPath,args,{cwd:ROOT,encoding:'utf8',maxBuffer:3e6});
  ok(child.status===0,'assessment '+policyId+' failed: '+child.stderr.slice(0,500));
  const assessment=JSON.parse(await readFile(path.join(outDir,'assessment.json')));
  const decision=JSON.parse(await readFile(path.join(outDir,'decision.json')));
  const receipt=JSON.parse(await readFile(path.join(outDir,'receipt.json')));
  ok(assessment.assurance.actual_level==='L0','input was promoted from L0');
  ok(assessment.source.sha256===sourceSha,'source hash does not match bundled fictional CSV');
  ok(assessment.decision.decision_id===decision.decision_id,'decision identity disagreement');
  ok(assessment.policy.id===policyId,'policy id disagreement');
  ok(assessment.evidence.rows_rejected===0,'unexpected rejected sample rows');
  ok(Array.isArray(receipt.evidence)&&receipt.evidence.every(x=>x.raw_included===false),'receipt unexpectedly contains original readings');
  if(policyId===POLICIES[0]){
   ok(decision.decision==='ADMIT_WITH_LIMIT'&&decision.capacity.admitted_maximum===4.5,
    'OPEN must only simulate bounded claim of 4.5 units');
  }else ok(decision.decision==='BLOCKED'&&decision.capacity.admitted_maximum===0,
    policyId+' must block unsigned evidence');
  const verified=execVerifier(dir,policyId,assessment.evidence.evidence_hash,assessment.policy.manifest_hash);
  rows.push({policy_id:policyId,policy_hash:assessment.policy.manifest_hash,
   decision_id:decision.decision_id,result:decision.decision,
   admitted_maximum:decision.decision==='BLOCKED'?null:decision.capacity.admitted_maximum,
   unit:decision.capacity.unit,
   blocking_rules:decision.admission.blocking_rules,
   evidence_hash:assessment.evidence.evidence_hash,
   replay_checks_passed:verified.checks});
 }
 ok(new Set(rows.map(r=>r.evidence_hash)).size===1,'all three decisions must use same evidence');
 const manifest={
  dossier_version:SCHEMA,claim_id:'EXAMPLE-PV-CLAIM-001',
  claim_question:'Do these invented three-hour PV generation/load readings justify an energy-claim quantity under three stated research policies?',
  preparation:'DECLARED_FICTIONAL_PUBLIC_SAMPLE',
  input_source_type:'UNSIGNED_FICTIONAL_CSV',
  source_file:sourceFile,source_fingerprint_sha256:sourceSha,
  observation_window:{start:'2025-06-01T00:00:00.000Z',end:'2025-06-01T03:00:00.000Z',intervals:3,
   units:'kWh per interval',timezone_semantics:'explicit UTC (Z)'},
  context:{capacity_kw:5,capacity_status:'USER_DECLARED_UNVERIFIED',site_relation_status:'UNKNOWN',
   inverter_vs_grid_meter_status:'NOT_INDEPENDENTLY_ESTABLISHED'},
  source_assurance:'L0',
  replay_profile:'FULL_LOCAL_REPLAY_WITH_AUTHORIZED_PUBLIC_FICTIONAL_EVIDENCE',
  privacy_profile:'PUBLIC_FICTIONAL_NO_PERSONAL_METER_DATA',
  separate_policy_runs:rows,
  source_authentication:'NOT_PERFORMED',
  physical_issuance_authority:false,
  independently_verified_source_custody:false,
  not_established:[
   'Existence or ownership of an installation, equipment or actual meter.',
   'Actual PV generation, consumption, utility export or revenue-grade measurement.',
   'Certification, authorized issuance, cash settlement, financial rights or legal eligibility.'
  ],
  replay_requirement:'Node 22 and matching repository source, plus all bundled cases/evidence files; run scripts/e16_claim_dossier.mjs verify --dir DIR',
  manifest_anchor_warning:'Inventory SHA-256 is self-contained: pin the manifest hash through a trusted independent channel before relying on integrity across handoff.'
 };
 const overview=['# EXAMPLE-PV-CLAIM-001 — Claim Dossier',
  '','**Fictional PV research example. All readings are invented and unverified.**',
  '',
  '## Question','',
  manifest.claim_question,'','## Evidence',
  '', '- Source: `'+sourceFile+'` (fictional) ',
  '- File SHA-256: `'+sourceSha+'`',
  '- Same three-hour interval dataset for all decisions, explicit UTC, capacity declared as 5 kW.',
  '- Provenance: **L0**, independently signed meter or operator custody: **none**.',
  '','## Separate policy decisions','',
  '| Policy | Result | Hypothetical bounded amount | Actual blockers |',
  '|---|---|---:|---|',
  ...rows.map(r=>'| `'+r.policy_id+'` | **'+r.result+'** | '+(r.admitted_maximum===null?'—':r.admitted_maximum+' '+r.unit)+' | '+(r.blocking_rules.join(', ')||'none under permissive simulation')+' |'),
  '',
  'OPEN simulated admission is **not an issuance decision or measurement of physical energy**. PILOT/STRICT correctly block L0.',
  '','## Handoff','',
  '1. Start in this folder: `REVIEWER_GUIDE.md` explains how to verify the complete calculation and its file inventory.',
  '2. `manifest.json` records the claim, per-policy hashes/identities and replay limitations.',
  '3. `source/` contains the explicitly fictional data; `cases/<POLICY>/` contains complete local CLI bundles, including original-derived intervals.',
  '4. `SHAREABLE_SUMMARY.json` is a **summary only**. It cannot reproduce full decisions without the case evidence.',
  '','## What is NOT established','',
  ...manifest.not_established.map(v=>'- '+v),
  '',
  'A passed verifier means calculation consistency, **not source truth**. No outside operator, buyer, accredited verifier or researcher was consulted.',''
 ].join('\n');
 await writeFile(path.join(dir,'DOSSIER.md'),overview);
 const shareable={schema:'policylab.claim_dossier_summary.v1',claim_id:manifest.claim_id,
  claim_question:manifest.claim_question,source_fingerprint_sha256:sourceSha,source_assurance:'L0',
  replay_profile:'SUMMARY_ONLY_REPLAY_UNAVAILABLE',
  policy_results:rows.map(r=>({policy_id:r.policy_id,result:r.result,
   admitted_maximum:r.admitted_maximum,blocking_rules:r.blocking_rules,decision_id:r.decision_id})),
  raw_source_intervals_included:false,not_established:manifest.not_established,
  boundary:'Metadata summary only. Does NOT contain evidence-envelope.json and cannot independently rerun a decision.'};
 await writeFile(path.join(dir,'SHAREABLE_SUMMARY.json'),json(shareable));
 await writeFile(path.join(dir,'REVIEWER_GUIDE.md'),[
  '# Reviewer instructions — EXAMPLE-PV-CLAIM-001','',
  '**Research example only.** This dossier contains the invented source CSV and full normalized evidence, never a real operator meter.',
  '',
  'From repository root, using Node 22:',
  '',
  '```sh',
  'node scripts/e16_claim_dossier.mjs verify --dir /path/to/this/dossier',
  'node scripts/e16_claim_dossier.mjs verify --dir /path/to/this/dossier --expect-manifest-sha256 <manifest-hash-received-separately>',
  '```',
  '',
  'Or recheck individual policies with:',
  '',
  '```sh',
  ...rows.map(r=>'node scripts/policy_lab_verify_assessment.mjs --dir /path/to/this/dossier/cases/'+r.policy_id+
   ' --expect-evidence-hash '+r.evidence_hash+' --expect-policy-hash '+r.policy_hash),
  '```',
  '',
  'The verifier first checks the dossier file inventory and hashes and the native source CSV hash, then invokes the *existing* core verifier on each full policy bundle, pins policy and evidence hashes and confirms the manifest outcome and decision identities.',
  '',
  'Do not mistake the self-contained inventory for an independent notarization. A dishonest builder can regenerate it. Ask for `manifest.json` SHA-256 over a separate trusted channel, or pin it to a signed release.',
  '',
  'The `attestation.intoto.json` in each folder is UNSIGNED. A “PASS” establishes internal calculation replay only. It does not establish sensor truth, meter ownership, a legally valid claim, or a certifier.',
  '',
  'The Shareable Summary excludes individual rows. Full cases include raw/normalized readings. This example is invented; for private data do not redistribute the complete folder or its envelope without owner authorization.',
  ''
 ].join('\n'));
 const artifactFiles=await filesUnder(dir);
 const artifacts=[];
 for(const file of artifactFiles){
  const buf=await readFile(path.join(dir,file));
  artifacts.push({path:file,sha256:sha(buf),bytes:buf.length});
 }
 manifest.artifacts=artifacts;
 await writeFile(path.join(dir,'manifest.json'),json(manifest));
 const manifestHash=sha(await readFile(path.join(dir,'manifest.json')));
 process.stdout.write(json({folder:dir,manifest_sha256:manifestHash,replay_profile:manifest.replay_profile,
  rows:rows.map(({policy_id,result,admitted_maximum,blocking_rules})=>({policy_id,result,admitted_maximum,blocking_rules}))}));
}
async function verify(dir,expectedManifest){
 const d=path.resolve(dir),mf=await readFile(path.join(d,'manifest.json'));
 if(expectedManifest){
  ok(/^[a-f0-9]{64}$/i.test(expectedManifest),'expected manifest digest must be SHA-256 hex');
  ok(sha(mf)===expectedManifest.toLowerCase(),'manifest does not match independently supplied SHA-256');
 }
 const m=JSON.parse(mf);
 ok(m.dossier_version===SCHEMA,'unknown dossier schema');
 ok(m.claim_id==='EXAMPLE-PV-CLAIM-001','unexpected claim id');
 ok(m.source_assurance==='L0'&&m.source_authentication==='NOT_PERFORMED','assurance misrepresented');
 ok(m.physical_issuance_authority===false&&m.independently_verified_source_custody===false,
  'source verification and issuance authority must be false');
 ok(m.replay_profile==='FULL_LOCAL_REPLAY_WITH_AUTHORIZED_PUBLIC_FICTIONAL_EVIDENCE',
  'full replay inputs not present as declared');
 ok(relativeSafe(m.source_file),'invalid source file path');
 ok(Array.isArray(m.artifacts)&&m.artifacts.length>10,'artifact manifest incomplete');
 const actual=await filesUnder(d);
 ok(actual.includes('manifest.json'),'manifest not present');
 const declared=m.artifacts.map(x=>x.path);
 ok(declared.every(relativeSafe)&&new Set(declared).size===declared.length,'invalid/duplicate inventory file names');
 ok(JSON.stringify(actual.filter(x=>x!=='manifest.json').sort())===JSON.stringify(declared.slice().sort()),
  'dossier inventory mismatches; absent or added files');
 for(const file of m.artifacts){
  const b=await readFile(path.join(d,file.path));
  ok(b.length===file.bytes&&sha(b)===file.sha256,'tampered artifact: '+file.path);
 }
 const raw=await readFile(path.join(d,m.source_file));
 ok(sha(raw)===m.source_fingerprint_sha256,'raw input does not match the manifest');
 const summary=JSON.parse(await readFile(path.join(d,'SHAREABLE_SUMMARY.json')));
 ok(summary.replay_profile==='SUMMARY_ONLY_REPLAY_UNAVAILABLE'&&
  summary.raw_source_intervals_included===false,'shareable summary misrepresents replay privacy');
 ok(summary.source_fingerprint_sha256===m.source_fingerprint_sha256&&summary.claim_id===m.claim_id,
  'shared summary does not refer to dossier');
 ok(Array.isArray(m.separate_policy_runs)&&m.separate_policy_runs.length===3,'require exactly 3 policy outcomes');
 const seen=new Set(),replayResults=[];
 for(const row of m.separate_policy_runs){
  ok(POLICIES.includes(row.policy_id)&&!seen.has(row.policy_id),'unknown or repeated policy');
  seen.add(row.policy_id);
  const caseDir=path.join(d,'cases',row.policy_id);
  const assessment=JSON.parse(await readFile(path.join(caseDir,'assessment.json')));
  const decision=JSON.parse(await readFile(path.join(caseDir,'decision.json')));
  ok(assessment.source.sha256===m.source_fingerprint_sha256,'case raw source differs from dossier source');
  ok(assessment.evidence.evidence_hash===row.evidence_hash,'case evidence identity drift');
  ok(assessment.policy.manifest_hash===row.policy_hash,'policy identity drift');
  ok(assessment.assurance.actual_level==='L0','source assurance improperly raised');
  ok(assessment.decision.decision_id===row.decision_id&&decision.decision_id===row.decision_id,
   'per-policy decision id mismatch');
  ok(assessment.decision.result===row.result&&
   JSON.stringify(assessment.decision.blocking_rules)===JSON.stringify(row.blocking_rules),
   'per-policy decision classification disagrees');
  ok((row.admitted_maximum===null&&row.result==='BLOCKED')||
    (row.admitted_maximum===assessment.decision.admitted_maximum&&row.result==='ADMIT_WITH_LIMIT'),
    'improper bounded quantity');
  const small=summary.policy_results.find(x=>x.policy_id===row.policy_id);
  ok(small&&small.decision_id===row.decision_id&&small.result===row.result,'shareable result drift');
  const verified=execVerifier(d,row.policy_id,row.evidence_hash,row.policy_hash);
  replayResults.push({policy_id:row.policy_id,checks_passed:verified.checks,verified:true,
   result:row.result});
 }
 ok(seen.size===POLICIES.length,'incomplete policy set');
 ok(new Set(m.separate_policy_runs.map(r=>r.evidence_hash)).size===1,
  'all three policies must concern same evidence envelope');
 process.stdout.write(json({verified:true,scope:'internal calculation and stored-input consistency only',
  source_custody_authenticated:false,claim_issuance_authorized:false,
  manifest_sha256:sha(mf),manifest_pinned_by_external_input:Boolean(expectedManifest),
  artifact_count:m.artifacts.length,policy_replays:replayResults}));
}
const {verb,args}=parse(process.argv.slice(2));
try{if(verb==='build')await build(args['--out']);else await verify(args['--dir'],args['--expect-manifest-sha256']);}
catch(e){process.stderr.write(e.message+'\n');process.exitCode=1;}
