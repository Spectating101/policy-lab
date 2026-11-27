import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,stat,rm,symlink,readdir} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync,spawn} from 'node:child_process';
const root=process.cwd(),e20='scripts/e20_evidence_lifecycle.py',e21='scripts/e21_deployment_governance.py';
const sample=path.join(root,'docs/product/e8_reviewer_packet/sample-unsigned.csv');
const run=(file,...args)=>spawnSync('python3',[file,...args],{cwd:root,encoding:'utf8',maxBuffer:3e6,timeout:180000});
const good=p=>{assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout)};
const setup=async()=>{const dir=await mkdtemp(path.join(tmpdir(),'policy-lab-e21-'));
 const w=path.join(dir,'workspace');good(run(e20,'init','--workspace',w));return {dir,w}};
async function caseCreate(w){return good(run(e20,'create','--workspace',w,'--csv',sample,'--capacity-kw','5','--retention-hours','24','--acknowledge-authorized'));}
const healthFile=w=>path.join(w,'.e21-cleanup-health.json');
const stateFile=(w,id)=>path.join(w,'state',id+'.json');
async function changedState(w,id,x){const file=stateFile(w,id),s=JSON.parse(await readFile(file,'utf8'));Object.assign(s,x);
 await writeFile(file,JSON.stringify(s,null,2)+'\n',{mode:0o600});}
const clean=async dir=>rm(dir,{recursive:true,force:true});
test('local preflight is explicit about unverified at-rest encryption and institutional no-go',async()=>{
 const f=await setup();
 try{
  const local=good(run(e21,'preflight','--workspace',f.w));
  assert.equal(local.private_workspace_checks_passed,true);
  assert.equal(local.checks.at_rest_encryption,'UNVERIFIED');
  assert.equal(local.institutional_ready,false);
  assert.equal(local.no_scheduled_service_installed_by_this_tool,true);
  assert.equal(local.cleanup_health.healthy,false);
  const institutional=run(e21,'preflight','--workspace',f.w,'--institutional');
  assert.equal(institutional.status,2,institutional.stderr);
  const record=JSON.parse(institutional.stdout);
  assert.equal(record.paid_service_approved,false);
  assert(record.blocking_requirements.length>=4);
  assert(record.blocking_requirements.join(' ').includes('Encryption'));
 }finally{await clean(f.dir)}
});
test('no sweep means health fails, successful sweep creates minimal private heartbeat and healthy window',async()=>{
 const f=await setup();
 try{
  const missing=run(e21,'health','--workspace',f.w);
  assert.equal(missing.status,2);
  assert.equal(JSON.parse(missing.stdout).reason,'NO_SUCCESSFUL_CLEANUP_RECORDED');
  const runNow=good(run(e21,'sweep','--workspace',f.w));
  assert.equal(runNow.cleanup_ok,true);
  assert.equal(runNow.purged_count,0);
  const h=good(run(e21,'health','--workspace',f.w,'--max-age-minutes','90'));
  assert.equal(h.healthy,true);
  assert.equal(h.scheduler_installation_verified,false);
  assert.equal((await stat(healthFile(f.w))).mode&0o777,0o600);
  const serialized=await readFile(healthFile(f.w),'utf8');
  for(const excluded of ['source_sha256','original_filename','generation_kwh','FICTIONAL-E8','input.csv']) {
   assert(!serialized.includes(excluded));
  }
 }finally{await clean(f.dir)}
});
test('expiry sweep deletes only expired case data and its exports while preserving neighboring case',async()=>{
 const f=await setup();
 try{
  const a=await caseCreate(f.w),b=await caseCreate(f.w);
  const published=good(run(e20,'export','--workspace',f.w,'--case-id',a.case_id));
  await changedState(f.w,a.case_id,{expires_at:'2001-01-01T00:00:00+00:00'});
  const swept=good(run(e21,'sweep','--workspace',f.w));
  assert.equal(swept.purged_count,1);
  assert.equal(good(run(e21,'health','--workspace',f.w)).last_purge_count,1);
  await assert.rejects(stat(published.out),/ENOENT/);
  assert.equal(good(run(e20,'status','--workspace',f.w,'--case-id',a.case_id)).status,'PURGED');
  assert.equal(good(run(e20,'status','--workspace',f.w,'--case-id',b.case_id)).status,'ACTIVE');
  assert.equal(good(run(e20,'verify','--workspace',f.w,'--case-id',b.case_id)).verified,true);
  assert((await readFile(sample,'utf8')).includes('FICTIONAL-E8'));
 }finally{await clean(f.dir)}
});
test('failed expiry sweep yields nonzero exit and failed health, without claiming automatic recovery',async()=>{
 const f=await setup();
 try{
  const d=await caseCreate(f.w);
  await changedState(f.w,d.case_id,{expires_at:'2001-01-01T00:00:00+00:00'});
  const link=path.join(f.w,'cases',d.case_id,'malicious-link');
  await symlink(sample,link);
  const p=run(e21,'sweep','--workspace',f.w);
  assert.equal(p.status,2,p.stderr);
  const r=JSON.parse(p.stdout);
  assert.equal(r.cleanup_ok,false);
  const h=run(e21,'health','--workspace',f.w);
  assert.equal(h.status,2);
  assert.equal(JSON.parse(h.stdout).reason,'LAST_CLEANUP_FAILED');
  assert((await readFile(sample,'utf8')).includes('FICTIONAL-E8'));
 }finally{await clean(f.dir)}
});
test('stale heartbeat and future clock records must fail health',async()=>{
 const f=await setup();
 try{
  good(run(e21,'sweep','--workspace',f.w));
  const file=healthFile(f.w),content=JSON.parse(await readFile(file,'utf8'));
  await writeFile(file,JSON.stringify({...content,last_attempt_at:'2001-01-01T00:00:00+00:00'})+'\n');
  let h=run(e21,'health','--workspace',f.w,'--max-age-minutes','90');
  assert.equal(h.status,2);assert.equal(JSON.parse(h.stdout).reason,'CLEANUP_OVERDUE');
  await writeFile(file,JSON.stringify({...content,last_attempt_at:'2999-01-01T00:00:00+00:00'})+'\n');
  h=run(e21,'health','--workspace',f.w);
  assert.equal(h.status,2);assert.equal(JSON.parse(h.stdout).reason,'CLOCK_OR_RECORD_IN_FUTURE');
 }finally{await clean(f.dir)}
});
test('generated unit files are private, scoped, hourly, opt-in, not installed or enabled',async()=>{
 const f=await setup();
 try{
  const out=path.join(f.w,'.e21-units');
  const result=good(run(e21,'render-timer','--workspace',f.w,'--out',out));
  assert.equal(result.enabled_or_installed,false);
  assert.equal(result.requires_manual_opt_in,true);
  assert.equal(result.units.length,2);
  assert.equal((await stat(out)).mode&0o777,0o700);
  const timer=await readFile(path.join(out,result.units.find(x=>x.endsWith('.timer'))),'utf8');
  const service=await readFile(path.join(out,result.units.find(x=>x.endsWith('.service'))),'utf8');
  assert(timer.includes('OnCalendar=hourly'));
  assert(timer.includes('Persistent=true'));
  assert(service.includes('NoNewPrivileges=true'));
  assert(service.includes('ProtectSystem=strict'));
  assert(service.includes('ReadWritePaths='+f.w));
  assert(service.includes('sweep --workspace '+f.w));
  for(const file of [...result.units,'INSTALL_REVIEW_ONLY.txt']){
   assert.equal((await stat(path.join(out,file))).mode&0o777,0o600);
  }
  const readme=await readFile(path.join(out,'INSTALL_REVIEW_ONLY.txt'),'utf8');
  assert.match(readme,/generator DOES NOT install or enable/);
  assert.equal(run(e21,'render-timer','--workspace',f.w,'--out',out).status,1);
  const other=await readdir(f.w);
  assert(!other.includes('.config'));
 }finally{await clean(f.dir)}
});
test('world-readable workspace and symlink aliases fail all governance commands',async()=>{
 const f=await setup();
 try{
  const alias=path.join(f.dir,'linked');
  await symlink(f.w,alias);
  assert.equal(run(e21,'sweep','--workspace',alias).status,1);
  assert.equal(run(e21,'preflight','--workspace',alias).status,1);
  const file=path.join(f.dir,'outside.txt');await writeFile(file,'external sentinel');
  assert.equal(run(e21,'render-timer','--workspace',f.w,'--out',path.join(f.dir,'out')).status,1);
  assert.equal(await readFile(file,'utf8'),'external sentinel');
 }finally{await clean(f.dir)}
});

test('two simultaneous cleanup runs cannot overwrite a completed-run heartbeat',async()=>{
 const f=await setup();let holder;
 try{
  good(run(e21,'sweep','--workspace',f.w));
  const h=healthFile(f.w),before=await readFile(h,'utf8');
  holder=spawn('python3',['-c',[
    'import os,sys,fcntl,time',
    'fd=os.open(sys.argv[1],os.O_RDWR|os.O_CREAT,0o600)',
    'fcntl.flock(fd,fcntl.LOCK_EX)',
    'print("LOCKED",flush=True)',
    'time.sleep(2.5)'
  ].join('\n'),path.join(f.w,'.e21-runner.lock')],{stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
   let collected='';const timer=setTimeout(()=>reject(Error('lock setup timed out')),2000);
   holder.stdout.on('data',b=>{collected+=b.toString();if(collected.includes('LOCKED')){
     clearTimeout(timer);resolve();}});
   holder.on('error',reject);
  });
  const second=run(e21,'sweep','--workspace',f.w);
  assert.equal(second.status,1);
  assert.match(second.stderr,/cleanup already running/);
  assert.equal(await readFile(h,'utf8'),before);
 }finally{
  if(holder){holder.kill('SIGTERM');if(holder.exitCode===null)await new Promise(resolve=>holder.once('exit',resolve));}
  await clean(f.dir);
 }
});
