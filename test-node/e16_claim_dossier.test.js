import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,cp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const sha=b=>createHash('sha256').update(b).digest('hex');
const root=process.cwd();
const script='scripts/e16_claim_dossier.mjs';
let scratch,clean,manifestHash;
const run=(command,args=[])=>{
 const p=spawnSync(process.execPath,[script,command,...args],{cwd:root,encoding:'utf8',maxBuffer:4e6});
 return {status:p.status,out:p.stdout,err:p.stderr};
};
before(async()=>{
 scratch=await mkdtemp(path.join(os.tmpdir(),'policy-lab-dossier-e16-'));
 clean=path.join(scratch,'base');
 const out=run('build',['--out',clean]);
 assert.equal(out.status,0,out.err);
 manifestHash=sha(await readFile(path.join(clean,'manifest.json')));
});
after(async()=>{if(scratch)await rm(scratch,{recursive:true,force:true})});
async function copy(label){
 const dest=path.join(scratch,label);
 await cp(clean,dest,{recursive:true});
 return dest;
}
test('complete fixture packs 3 actual policy decisions, L0 provenance, fictional source and full inputs',async()=>{
 const manifest=JSON.parse(await readFile(path.join(clean,'manifest.json')));
 assert.equal(manifest.dossier_version,'policylab.professional_claim_dossier.v1');
 assert.equal(manifest.claim_id,'EXAMPLE-PV-CLAIM-001');
 assert.equal(manifest.source_assurance,'L0');
 assert.equal(manifest.independently_verified_source_custody,false);
 assert.equal(manifest.physical_issuance_authority,false);
 assert.equal(manifest.artifacts.length,34);
 assert.deepEqual(manifest.separate_policy_runs.map(r=>r.result),['ADMIT_WITH_LIMIT','BLOCKED','BLOCKED']);
 assert.equal(manifest.separate_policy_runs[0].admitted_maximum,4.5);
 assert.deepEqual(manifest.separate_policy_runs[1].blocking_rules,['SIGNED_EVIDENCE','MIN_PROVENANCE']);
 assert(manifest.separate_policy_runs[2].blocking_rules.includes('EXTERNAL_CORROBORATION'));
 assert.equal(new Set(manifest.separate_policy_runs.map(x=>x.evidence_hash)).size,1);
 const share=JSON.parse(await readFile(path.join(clean,'SHAREABLE_SUMMARY.json')));
 assert.equal(share.replay_profile,'SUMMARY_ONLY_REPLAY_UNAVAILABLE');
 assert.equal(share.raw_source_intervals_included,false);
 assert(!JSON.stringify(share).includes('2025-06-01T01:00:00Z'));
 const guidance=await readFile(path.join(clean,'REVIEWER_GUIDE.md'),'utf8');
 assert.match(guidance,/UNSIGNED/);
 assert.match(guidance,/no.*source truth|does not establish sensor truth/i);
});
test('a reviewer recomputes full dossier against an externally supplied exact manifest pin',()=>{
 const p=run('verify',['--dir',clean,'--expect-manifest-sha256',manifestHash]);
 assert.equal(p.status,0,p.err);
 const data=JSON.parse(p.out);
 assert.equal(data.verified,true);
 assert.equal(data.manifest_pinned_by_external_input,true);
 assert.equal(data.source_custody_authenticated,false);
 assert.equal(data.claim_issuance_authorized,false);
 assert.deepEqual(data.policy_replays.map(r=>r.checks_passed),[19,19,19]);
});
test('changing the manifest fingerprint or a single result fails',async()=>{
 const dir=await copy('tampered-decision');
 const file=path.join(dir,'cases/LAB-CASE-OPEN-004/decision.json');
 const obj=JSON.parse(await readFile(file,'utf8'));obj.decision_id='tampered';await writeFile(file,JSON.stringify(obj));
 const p=run('verify',['--dir',dir]);
 assert.equal(p.status,1);
 assert.match(p.err,/tampered artifact/);
 const wrong=run('verify',['--dir',clean,'--expect-manifest-sha256','0'.repeat(64)]);
 assert.equal(wrong.status,1);
 assert.match(wrong.err,/independently supplied SHA-256/);
});
test('deleting evidence envelope is a hard failure',async()=>{
 const dir=await copy('missing-evidence');
 await rm(path.join(dir,'cases/ENERGY-CASE-PILOT-005/evidence-envelope.json'));
 const p=run('verify',['--dir',dir]);
 assert.equal(p.status,1);
 assert.match(p.err,/inventory mismatches/);
});
test('source original CSV, unsigned attestation and policy manifest alteration are detected',async()=>{
 for(const [target,name] of [
  ['source/FICTIONAL-three-hour-PV.csv','source'],
  ['cases/ENERGY-CASE-STRICT-006/attestation.intoto.json','attestation'],
  ['cases/LAB-CASE-OPEN-004/policy.json','policy']
 ]){
  const dir=await copy('tamper-'+name);
  const file=path.join(dir,target);
  await writeFile(file,Buffer.concat([await readFile(file),Buffer.from('\n# unauthorized change\n')]));
  const p=run('verify',['--dir',dir]);
  assert.equal(p.status,1,JSON.stringify({name,output:p.out}));
  assert.match(p.err,/tampered artifact/);
 }
});
test('rehashed but rewritten cover report passes self-inventory, fails externally pinned manifest',async()=>{
 const dir=await copy('changed-all-local-hashes');
 const cover=path.join(dir,'DOSSIER.md');
 await writeFile(cover,(await readFile(cover,'utf8')).replace('Claim Dossier','Changed Cover Dossier'));
 const file=path.join(dir,'manifest.json');
 const manifest=JSON.parse(await readFile(file,'utf8'));
 const item=manifest.artifacts.find(x=>x.path==='DOSSIER.md');
 const data=await readFile(cover);
 item.sha256=sha(data);item.bytes=data.length;
 await writeFile(file,JSON.stringify(manifest,null,2)+'\n');
 assert.notEqual(sha(await readFile(file)),manifestHash);
 const self=run('verify',['--dir',dir]);
 assert.equal(self.status,0,self.err); // checksums without trusted pin cannot prove unchanged authorship
 const pinned=run('verify',['--dir',dir,'--expect-manifest-sha256',manifestHash]);
 assert.equal(pinned.status,1);
 assert.match(pinned.err,/independently supplied SHA-256/);
});
test('untrusted extra file, duplicate declaration and traversal path are rejected',async()=>{
 const dir=await copy('unlisted-file');
 await writeFile(path.join(dir,'new-hidden-reading.txt'),'should not exist');
 assert.equal(run('verify',['--dir',dir]).status,1);
 const p=path.join(dir,'manifest.json'),m=JSON.parse(await readFile(p,'utf8'));
 m.artifacts[0].path='../escape';
 await writeFile(p,JSON.stringify(m));
 const result=run('verify',['--dir',dir]);
 assert.equal(result.status,1);
 assert.match(result.err,/invalid\/duplicate inventory|inventory mismatches|unsafe/);
});
test('builder refuses to overwrite an existing dossier directory',async()=>{
 const p=run('build',['--out',clean]);
 assert.equal(p.status,1);
 assert.match(p.err,/new empty directory/);
});
