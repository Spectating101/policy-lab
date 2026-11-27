import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,stat,symlink,rm,chmod,readdir} from 'node:fs/promises';
import {spawnSync,spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
const root=process.cwd();
const source=path.join(root,'docs/product/e8_reviewer_packet/sample-unsigned.csv');
const script='scripts/e20_evidence_lifecycle.py';
const exec=(...args)=>spawnSync('python3',[script,...args],
 {cwd:root,encoding:'utf8',maxBuffer:3e6,timeout:120000});
function ok(p){assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);}
const base=()=>mkdtemp(path.join(tmpdir(),'e20-private-lifecycle-'));
async function fixture(){
 const top=await base(),workspace=path.join(top,'workspace');
 ok(exec('init','--workspace',workspace));
 return {top,workspace};
}
function create(f,additional=[]){
 return exec('create','--workspace',f.workspace,'--csv',source,
  '--capacity-kw','5','--retention-hours','24','--acknowledge-authorized',...additional);
}
function status(f,id){return exec('status','--workspace',f.workspace,'--case-id',id)}
function statePath(f,id){return path.join(f.workspace,'state',id+'.json')}
async function readState(f,id){return JSON.parse(await readFile(statePath(f,id),'utf8'))}
async function setState(f,id,fields){const s=await readState(f,id);Object.assign(s,fields);
 await writeFile(statePath(f,id),JSON.stringify(s,null,2)+'\n',{mode:0o600});}
async function gone(p){await assert.rejects(stat(p),/ENOENT/)}
test('init uses 0700 directories, disallows tracked/public directories and symlink roots',async()=>{
 const top=await base();
 try{
  const w=path.join(top,'private');
  ok(exec('init','--workspace',w));
  for(const sub of ['', 'state','cases','exports'])
   assert.equal((await stat(path.join(w,sub))).mode&0o777,0o700);
  for(const file of ['audit.jsonl','.lifecycle.lock'])
   assert.equal((await stat(path.join(w,file))).mode&0o777,0o600);
  const repeat=exec('init','--workspace',w);
  assert.equal(repeat.status,1);
  const alias=path.join(top,'link');await symlink(w,alias);
  assert.equal(exec('expire','--workspace',alias).status,1);
  const unsafe=exec('init','--workspace',path.join(root,'docs','E20_NEVER_CREATE'));
  assert.equal(unsafe.status,1);await gone(path.join(root,'docs','E20_NEVER_CREATE'));
 }finally{await rm(top,{recursive:true,force:true})}
});
test('create records TTL, self-declared authority, stored manifest pin, audit without source identities',async()=>{
 const f=await fixture();
 try{
  const denied=exec('create','--workspace',f.workspace,'--csv',source,'--capacity-kw','5','--retention-hours','24');
  assert.equal(denied.status,1);
  const invalid=exec('create','--workspace',f.workspace,'--csv',source,'--capacity-kw','5',
   '--retention-hours','0','--acknowledge-authorized');
  assert.equal(invalid.status,1);
  const d=ok(create(f));
  assert.match(d.case_id,/^case-[0-9a-f]{24}$/);
  assert.equal(d.state,'ACTIVE');assert.equal(d.authorization_externally_verified,false);
  const x=await readState(f,d.case_id);
  assert.equal(x.status,'ACTIVE');assert.match(x.expires_at,/Z|\+00:00/);
  const checked=ok(exec('verify','--workspace',f.workspace,'--case-id',d.case_id));
  assert.equal(checked.verified,true);assert.equal(checked.custody_authenticated,false);
  assert.equal(checked.manifest_sha256,x.manifest_sha256);
  const log=await readFile(path.join(f.workspace,'audit.jsonl'),'utf8');
  assert.match(log,/ACTIVE/);assert.doesNotMatch(log,/FICTIONAL-E8|generation_kwh|sample-unsigned/);
  assert.equal((await stat(path.join(f.workspace,'cases',d.case_id,'source','input.csv'))).mode&0o777,0o600);
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('redacted export is the default; full requires separate acknowledgment and stays in private workspace',async()=>{
 const f=await fixture();
 try{
  const d=ok(create(f)),id=d.case_id;
  const sum=ok(exec('export','--workspace',f.workspace,'--case-id',id));
  assert.equal(sum.mode,'summary');assert.equal(sum.contains_source_readings,false);
  assert.equal((await stat(sum.out)).mode&0o777,0o600);
  assert(sum.out.startsWith(path.join(f.workspace,'exports',id)));
  const probe=spawnSync('python3',['-c',[
   'import json,zipfile,sys',
   'with zipfile.ZipFile(sys.argv[1]) as z:',
   ' assert len(z.namelist())==2',
   ' text="".join(z.read(n).decode() for n in z.namelist())',
   ' assert "FICTIONAL-E8" not in text',
   ' assert "generation_kwh" not in text',
   ' assert "2025-06-01T" not in text',
   ' assert not any("source/" in x or "cases/" in x for x in z.namelist())'
  ].join('\n'),sum.out],{encoding:'utf8'});
  assert.equal(probe.status,0,probe.stderr);
  let block=exec('export','--workspace',f.workspace,'--case-id',id,'--mode','full');
  assert.equal(block.status,1);
  const full=ok(exec('export','--workspace',f.workspace,'--case-id',id,
    '--mode','full','--confirm-private-source-disclosure'));
  assert.equal(full.contains_source_readings,true);
  assert.equal((await stat(full.out)).mode&0o777,0o600);
  const archive=spawnSync('python3',['-c',[
   'import sys,zipfile',
   'with zipfile.ZipFile(sys.argv[1]) as z:',
   ' assert len(z.namelist())>=35',
   ' assert "POLICY-LAB-CASE/source/input.csv" in z.namelist()'
  ].join('\n'),full.out],{encoding:'utf8'});
  assert.equal(archive.status,0,archive.stderr);
  assert.equal(ok(status(f,id)).status,'ACTIVE');
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('manual retention expiry blocks verification and export; expire removes only one case and exports',async()=>{
 const f=await fixture();
 try{
  const first=ok(create(f)),second=ok(create(f));
  const sum=ok(exec('export','--workspace',f.workspace,'--case-id',first.case_id));
  await setState(f,first.case_id,{expires_at:'2001-01-01T00:00:00+00:00'});
  const denied=exec('export','--workspace',f.workspace,'--case-id',first.case_id);
  assert.equal(denied.status,1);assert.match(denied.stderr,/retention expired/);
  assert.equal(exec('verify','--workspace',f.workspace,'--case-id',first.case_id).status,1);
  assert.equal(ok(status(f,first.case_id)).expired,true);
  const done=ok(exec('expire','--workspace',f.workspace));
  assert.deepEqual(done.purged_expired,[first.case_id]);
  assert.equal(done.scheduler_automatic,false);
  assert.equal(done.secure_erasure_guaranteed,false);
  await gone(sum.out);
  await gone(path.join(f.workspace,'cases',first.case_id));
  assert.equal(ok(status(f,first.case_id)).status,'PURGED');
  assert.equal(ok(status(f,second.case_id)).status,'ACTIVE');
  assert.equal(ok(exec('verify','--workspace',f.workspace,'--case-id',second.case_id)).verified,true);
  const raw=await readFile(source,'utf8');assert(raw.includes('FICTIONAL-E8'));
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('explicit purge requires confirmation; cleans only case + exports, retains non-sensitive tombstone',async()=>{
 const f=await fixture();
 try{
  const one=ok(create(f)),two=ok(create(f));
  const archive=ok(exec('export','--workspace',f.workspace,'--case-id',one.case_id));
  assert.equal(exec('purge','--workspace',f.workspace,'--case-id',one.case_id).status,1);
  await stat(archive.out);
  const done=ok(exec('purge','--workspace',f.workspace,'--case-id',one.case_id,'--confirm-purge'));
  assert.equal(done.original_input_file_removed,false);
  assert.equal(done.backups_and_snapshots_not_scrubbed,true);
  await gone(archive.out);await gone(path.join(f.workspace,'cases',one.case_id));
  const tombstone=await readState(f,one.case_id);
  assert.equal(tombstone.status,'PURGED');
  assert.equal(tombstone.manifest_sha256,null);
  assert.equal(ok(status(f,two.case_id)).status,'ACTIVE');
  const events=await readFile(path.join(f.workspace,'audit.jsonl'),'utf8');
  assert.match(events,/PURGED/);assert(!events.includes(source));
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('failed builder leaves a recovery marker but does not create a public or persistent data product',async()=>{
 const f=await fixture(),bad=path.join(f.top,'bad.csv');
 try{
  const orig=await readFile(source,'utf8');
  await writeFile(bad,orig.replace('Z,3,1.5','Z,300,1.5'));
  const p=exec('create','--workspace',f.workspace,'--csv',bad,'--capacity-kw','5',
   '--retention-hours','24','--acknowledge-authorized');
  assert.equal(p.status,1);
  const files=(await readdir(path.join(f.workspace,'state'))).filter(x=>x.endsWith('.json'));
  assert.equal(files.length,1);
  const id=files[0].replace('.json','');
  assert.equal((await readState(f,id)).status,'FAILED');
  assert.equal(exec('export','--workspace',f.workspace,'--case-id',id).status,1);
  const r=ok(exec('recover','--workspace',f.workspace,'--case-id',id));
  assert.equal(r.state,'PURGED');await gone(path.join(f.workspace,'cases',id));
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('interrupted export recovery deletes only known partial artifact and preserves valid case',async()=>{
 const f=await fixture();
 try{
  const d=ok(create(f)),id=d.case_id;
  const exportDir=path.join(f.workspace,'exports',id);
  await rm(exportDir,{force:true,recursive:true});
  const py=spawnSync('python3',['-c',
   'import os,sys;os.mkdir(sys.argv[1],0o700)',exportDir],{encoding:'utf8'});
  assert.equal(py.status,0,py.stderr);
  const pending='.part-'+'a'.repeat(32)+'.zip';
  const temporary=path.join(exportDir,pending);
  await writeFile(temporary,'incomplete-but-private');
  await chmod(temporary,0o600);
  const orphanRenamed=path.join(exportDir,'a'.repeat(32)+'-full.zip');
  await writeFile(orphanRenamed,'uncommitted-sensitive-output');
  await chmod(orphanRenamed,0o600);
  const orphanState=path.join(f.workspace,'state','.write-'+'b'.repeat(32));
  await writeFile(orphanState,'orphaned state metadata',{mode:0o600});
  await setState(f,id,{status:'EXPORTING',pending_export:pending,worker_pid:null});
  assert.equal(exec('export','--workspace',f.workspace,'--case-id',id).status,1);
  const recovered=ok(exec('recover','--workspace',f.workspace,'--case-id',id));
  assert.equal(recovered.state,'ACTIVE');
  await gone(temporary);
  await gone(orphanRenamed);
  await gone(orphanState);
  assert.equal(ok(exec('verify','--workspace',f.workspace,'--case-id',id)).verified,true);
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('interrupted build state cannot be recovered while its worker PID is alive',async()=>{
 const f=await fixture();
 try{
  const x=ok(create(f)),id=x.case_id;
  await setState(f,id,{status:'BUILDING',worker_pid:process.pid});
  const denied=exec('recover','--workspace',f.workspace,'--case-id',id);
  assert.equal(denied.status,1);assert.match(denied.stderr,/worker process may still/);
  await stat(path.join(f.workspace,'cases',id));
  await setState(f,id,{worker_pid:null});
  const allowed=ok(exec('recover','--workspace',f.workspace,'--case-id',id));
  assert.equal(allowed.state,'PURGED');
  await gone(path.join(f.workspace,'cases',id));
 }finally{await rm(f.top,{recursive:true,force:true})}
});
test('metadata tampering, world-readable evidence, symlinked exports and invalid IDs fail closed',async()=>{
 const f=await fixture();
 try{
  const d=ok(create(f)),id=d.case_id;
  assert.equal(exec('status','--workspace',f.workspace,'--case-id','../etc/passwd').status,1);
  const original=await readState(f,id);
  await setState(f,id,{manifest_sha256:'f'.repeat(64)});
  assert.equal(exec('verify','--workspace',f.workspace,'--case-id',id).status,1);
  await setState(f,id,{manifest_sha256:original.manifest_sha256});
  const evidence=path.join(f.workspace,'cases',id,'source','input.csv');
  await chmod(evidence,0o644);
  const denied=exec('export','--workspace',f.workspace,'--case-id',id);
  assert.equal(denied.status,1);
  assert.match(denied.stderr,/permissions/);
  await chmod(evidence,0o600);
  assert.equal(ok(exec('verify','--workspace',f.workspace,'--case-id',id)).verified,true);
  await symlink(path.join(f.workspace,'cases',id),path.join(f.workspace,'exports',id));
  assert.equal(exec('export','--workspace',f.workspace,'--case-id',id).status,1);
  // A symlink in the exports tree must not be followed by a destructive cleanup.
  assert.equal(exec('purge','--workspace',f.workspace,'--case-id',id,'--confirm-purge').status,1);
 }finally{await rm(f.top,{recursive:true,force:true})}
});

test('operation lock prevents concurrent mutation of the same workspace',async()=>{
 const f=await fixture();
 let blocker;
 try{
  const d=ok(create(f));
  blocker=spawn('python3',['-c',[
   'import fcntl,os,sys,time',
   'fd=os.open(sys.argv[1],os.O_RDWR)',
   'fcntl.flock(fd,fcntl.LOCK_EX)',
   'print("LOCKED",flush=True)',
   'time.sleep(2.5)'
  ].join('\n'),path.join(f.workspace,'.lifecycle.lock')],{stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
   let buffer='';const timeout=setTimeout(()=>reject(Error('lock test timeout')),1500);
   blocker.stdout.on('data',part=>{buffer+=part.toString();if(buffer.includes('LOCKED')){
    clearTimeout(timeout);resolve();}});
   blocker.on('error',reject);
  });
  const denied=exec('export','--workspace',f.workspace,'--case-id',d.case_id);
  assert.equal(denied.status,1);
  assert.match(denied.stderr,/another lifecycle operation/);
  assert.equal((await readState(f,d.case_id)).status,'ACTIVE');
 }finally{
  if(blocker){blocker.kill('SIGTERM');await new Promise(resolve=>blocker.once('exit',resolve));}
  await rm(f.top,{recursive:true,force:true});
 }
});
