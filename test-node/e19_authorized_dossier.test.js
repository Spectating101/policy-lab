import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,stat,lstat,symlink,rm,cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=process.cwd(),sha=x=>createHash('sha256').update(x).digest('hex');
const original=await readFile('docs/product/e8_reviewer_packet/sample-unsigned.csv','utf8');
const cmd=(args)=>spawnSync(process.execPath,['scripts/e19_authorized_dossier.mjs',...args],
 {cwd:root,encoding:'utf8',maxBuffer:4e6,timeout:90000});
const zip=(args)=>spawnSync('python3',['scripts/e19_package_dossier.py',...args],
 {cwd:root,encoding:'utf8',maxBuffer:4e6,timeout:90000});
const python=(code,...params)=>spawnSync('python3',['-c',code,...params],
 {cwd:root,encoding:'utf8',maxBuffer:3e6});
const temporary=()=>mkdtemp(join(tmpdir(),'e19-authorized-test-'));
async function setup(csv,filename='input-source.csv'){
 const base=await temporary(),input=join(base,filename),out=join(base,'PRIVATE');
 await writeFile(input,csv);
 return {base,input,out};
}
const args=(src,dest,more=[])=>['build','--csv',src,'--capacity-kw','5',
 '--out',dest,'--acknowledge-authorized',...more];
const verdict=out=>cmd(['verify','--dir',out]);
const close=async d=>rm(d,{recursive:true,force:true});

test('authorization acknowledgment is mandatory and cannot be supplied by self-declared CSV metadata',async()=>{
 const {base,input,out}=await setup(original.replace('quality_score','operator_signed'));
 try{
  const p=cmd(['build','--csv',input,'--capacity-kw','5','--out',out]);
  assert.equal(p.status,1);assert.match(p.stderr,/acknowledge-authorized/);
  await assert.rejects(stat(out),/ENOENT/);
 }finally{await close(base)}
});

test('full locally created generic dataset is screened and can be independently replayed with original manifest hash pin',async()=>{
 const {base,input,out}=await setup(original);
 try{
  const p=cmd(args(input,out));assert.equal(p.status,0,p.stderr);
  const x=JSON.parse(p.stdout);
  assert.equal(x.created,true);assert.equal(x.source_assurance,'L0');
  assert.deepEqual(x.policies.map(p=>p.result),['ADMIT_WITH_LIMIT','BLOCKED','BLOCKED']);
  assert.equal((await stat(out)).mode&0o777,0o700);
  assert.equal((await stat(join(out,'source/input.csv'))).mode&0o777,0o600);
  assert.equal((await stat(join(out,'manifest.json'))).mode&0o777,0o600);
  const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
  assert.equal(manifest.dossier_version,'policylab.local_authorized_dossier.v1');
  assert.equal(manifest.authorization.externally_verified,false);
  assert.equal(manifest.source_authentication,'NOT_PERFORMED');
  assert.equal(manifest.source_assurance,'L0');
  assert.equal(manifest.policies.length,3);
  assert.equal(manifest.policies[0].admitted_maximum,4.5);
  assert.equal(manifest.policies[1].admitted_maximum,null);
  assert.equal(manifest.policies[2].admitted_maximum,null);
  assert.equal(new Set(manifest.policies.map(x=>x.evidence_hash)).size,1);
  const shaManifest=sha(await readFile(join(out,'manifest.json')));
  const verify=cmd(['verify','--dir',out,'--expect-manifest-sha256',shaManifest]);
  assert.equal(verify.status,0,verify.stderr);
  assert.deepEqual(JSON.parse(verify.stdout).policy_replays.map(r=>r.independent_replay_checks),[19,19,19]);
  const repeat=cmd(args(input,out));assert.equal(repeat.status,1);
  assert.match(repeat.stderr,/EEXIST|exists/i);
  const index=(await readdir(out)).sort();
  assert(index.includes('source')&&index.includes('cases')&&index.includes('manifest.json'));
 }finally{await close(base)}
});

test('different supported export-only input is not hard-coded to E16 fixture',async()=>{
 const inputCsv=['window_start,window_end,export_kwh,meter_id',
  '2025-08-10T00:00:00Z,2025-08-10T01:00:00Z,1.7,SITE-SENSITIVE-XYZ',
  '2025-08-10T01:00:00Z,2025-08-10T02:00:00Z,2.1,SITE-SENSITIVE-XYZ',''].join('\n');
 const {base,input,out}=await setup(inputCsv,'PRIVATE-OWNER-JONES-metric.csv');
 try{
  const run=cmd(args(input,out));assert.equal(run.status,0,run.stderr);
  const m=JSON.parse(await readFile(join(out,'manifest.json')));
  assert.equal(m.source_sha256,sha(Buffer.from(inputCsv)));
  assert.equal(m.observation_window.intervals,2);
  assert.equal(m.observation_window.start,'2025-08-10T00:00:00.000Z');
  assert.equal(m.policies[0].admitted_maximum,3.8);
  assert.equal(verdict(out).status,0);
  const summary=await readFile(join(out,'SHAREABLE_SUMMARY.json'),'utf8');
  const md=await readFile(join(out,'SUMMARY_README.md'),'utf8');
  for(const forbidden of ['PRIVATE-OWNER-JONES','SITE-SENSITIVE-XYZ','2025-08-10',
    '1.7','2.1',m.source_sha256,'3.8']){
   assert(!summary.includes(forbidden),'sensitive field leaked '+forbidden);
   assert(!md.includes(forbidden),'sensitive field leaked via README '+forbidden);
  }
  const x=JSON.parse(summary);
  assert.equal(x.raw_readings_included,false);
  assert.equal(x.replay_profile,'SUMMARY_ONLY_REPLAY_UNAVAILABLE');
  assert.deepEqual(x.policies.map(r=>r.result),['ADMIT_WITH_LIMIT','BLOCKED','BLOCKED']);
 }finally{await close(base)}
});

test('invalid UTF-8 input fails rather than replacing invalid energy values',async()=>{
 const {base,input,out}=await setup(original);
 try{
  const raw=Buffer.from(original,'utf8');
  await writeFile(input,Buffer.concat([raw,Buffer.from([0xc3,0x28])]));
  const response=cmd(args(input,out));
  assert.equal(response.status,1);
  assert.match(response.stderr,/encoded|UTF-8|utf-8/i);
  await assert.rejects(stat(out),/ENOENT/);
 }finally{await close(base)}
});

test('adversarial 300 kWh 5 kW source rejects without leaving a partial private dossier',async()=>{
 const csv=original.replace('2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5',
   '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,300,1.5');
 const {base,input,out}=await setup(csv);
 try{
  const r=cmd(args(input,out));assert.equal(r.status,1);
  assert.match(r.stderr,/exceeds declared 5 kW/);
  await assert.rejects(stat(out),/ENOENT/);
 }finally{await close(base)}
});

test('ambiguous, mixed-meter, blank or unsupported vendor inputs reject and create no private folder',async()=>{
 const bad=[
  original.replace('generation_kwh','generation_kwh,generation').replaceAll('3,1.5,','3,1.5,3,'),
  original.replace('2025-06-01T01:00:00Z,2025-06-01T02:00:00Z,4,2,FICTIONAL-E8',
    '2025-06-01T01:00:00Z,2025-06-01T02:00:00Z,4,2,OTHER-METER'),
  original.replace('2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5',
    '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,,1.5'),
  'datetime_local,active_power_kw,daily_energy_kwh,cumulative_energy_kwh\n2025-06-01 00:00:00,2,2,2\n2025-06-01 01:00:00,3,3,3\n'
 ];
 for(let i=0;i<bad.length;i++){
  const {base,input,out}=await setup(bad[i]);
  try{
   const r=cmd(args(input,out));
   assert.equal(r.status,1,'invalid source '+i+' accepted: '+r.stdout);
   await assert.rejects(stat(out),/ENOENT/);
  }finally{await close(base)}
 }
});

test('symlinked input and forbidden public output are rejected',async()=>{
 const {base,input,out}=await setup(original);
 try{
  await symlink(input,join(base,'indirect.csv'));
  let p=cmd(args(join(base,'indirect.csv'),out));assert.equal(p.status,1);
  assert.match(p.stderr,/non-symlink/);
  p=cmd(args(input,join(root,'frontend/public/E19_PRIVATE_SHOULD_NOT_EXIST')));
  assert.equal(p.status,1);assert.match(p.stderr,/private dossier may not/);
  await assert.rejects(stat(join(root,'frontend/public/E19_PRIVATE_SHOULD_NOT_EXIST')),/ENOENT/);
 }finally{await close(base)}
});

test('default ZIP includes only two privacy-minimized files; private ZIP requires a second consent',async()=>{
 const {base,input,out}=await setup(original);
 try{
  assert.equal(cmd(args(input,out)).status,0);
  const sum=join(base,'redacted.zip');
  const p=zip(['--dir',out,'--out',sum]);
  assert.equal(p.status,0,p.stderr);
  const summaryZip=JSON.parse(p.stdout);
  assert.equal(summaryZip.files,2);
  assert.equal(summaryZip.contains_private_readings,false);
  assert.equal((await stat(sum)).mode&0o777,0o600);
  const inspection=python([
   'import zipfile,sys',
   'with zipfile.ZipFile(sys.argv[1]) as z:',
   ' assert len(z.namelist())==2',
   ' assert not any(x.endswith(".csv") or "cases/" in x or "source/" in x for x in z.namelist())',
   ' assert all(x.startswith("POLICY-LAB-CASE/") for x in z.namelist())'
  ].join('\n'),sum);
  assert.equal(inspection.status,0,inspection.stderr);
  const full=join(base,'full.zip');
  let denied=zip(['--dir',out,'--out',full,'--mode','full']);
  assert.equal(denied.status,1);assert.match(denied.stderr,/confirm-private-source-disclosure/);
  await assert.rejects(stat(full),/ENOENT/);
  const accepted=zip(['--dir',out,'--out',full,'--mode','full','--confirm-private-source-disclosure']);
  assert.equal(accepted.status,0,accepted.stderr);
  const release=JSON.parse(accepted.stdout);
  assert.equal(release.contains_private_readings,true);
  assert(release.files>=35);
  const extracted=join(base,'extract');
  const unzip=python([
   'import zipfile,sys',
   'with zipfile.ZipFile(sys.argv[1]) as z:',
   ' z.extractall(sys.argv[2])'
  ].join('\n'),full,extracted);
  assert.equal(unzip.status,0,unzip.stderr);
  const m=await readFile(join(out,'manifest.json'));
  const verified=cmd(['verify','--dir',join(extracted,'POLICY-LAB-CASE'),'--expect-manifest-sha256',sha(m)]);
  assert.equal(verified.status,0,verified.stderr);
  assert.equal(JSON.parse(verified.stdout).manifest_independently_pinned,true);
  const overwrite=zip(['--dir',out,'--out',sum]);
  assert.equal(overwrite.status,1);
  assert.match(overwrite.stderr,/File exists|EEXIST|exists/i);
 }finally{await close(base)}
});

test('tampered private source or summary and external manifest pin mismatches fail',async()=>{
 const {base,input,out}=await setup(original);
 try{
  assert.equal(cmd(args(input,out)).status,0);
  const manifestHash=sha(await readFile(join(out,'manifest.json')));
  const wrong=cmd(['verify','--dir',out,'--expect-manifest-sha256','0'.repeat(64)]);
  assert.equal(wrong.status,1);assert.match(wrong.stderr,/fingerprint mismatch/);
  const sum=join(out,'SHAREABLE_SUMMARY.json');
  const originalSummary=await readFile(sum);
  await writeFile(sum,originalSummary.toString().replace('SUMMARY_ONLY_REPLAY_UNAVAILABLE','PRIVATE_LOCAL_FULL_EVIDENCE_REPLAY'));
  const tampered=verdict(out);
  assert.equal(tampered.status,1);assert.match(tampered.stderr,/modified artifact/);
  assert.equal(cmd(['verify','--dir',out,'--expect-manifest-sha256',manifestHash]).status,1);
 }finally{await close(base)}
});

test('unlisted file and symlink added to private dossier fail verification',async()=>{
 const {base,input,out}=await setup(original);
 try{
  assert.equal(cmd(args(input,out)).status,0);
  await writeFile(join(out,'EXTRA.csv'),'not part of the approved inventory');
  assert.equal(verdict(out).status,1);
  await rm(join(out,'EXTRA.csv'));
  await symlink(input,join(out,'LEAK.csv'));
  const result=verdict(out);
  assert.equal(result.status,1);assert.match(result.stderr,/symlink|special/i);
 }finally{await close(base)}
});
