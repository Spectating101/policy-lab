import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const sha=data=>createHash('sha256').update(data).digest('hex');
const root=process.cwd();
const full='docs/product/positioning_v1/examples/EXAMPLE_PV_CLAIM_001_FULL.zip';
const summary='docs/product/positioning_v1/examples/EXAMPLE_PV_CLAIM_001_SUMMARY.zip';
const pins={
 full:'4e38b9462056971703abc18310fcbbb1fb2af15209013fffd16a16d5bd2348b3',
 summary:'759b02f785c860c8731de513f1c6ebd954e719f91c28d4716b8717965fdebf4f',
 manifest:'4309fde32bbd7e8a76dfcc60c7f465012495f01a8458f73fa55c6aea356baeb9'
};
test('published example archives match the documented frozen content hashes',async()=>{
 assert.equal(sha(await readFile(full)),pins.full);
 assert.equal(sha(await readFile(summary)),pins.summary);
 const guide=await readFile('docs/product/positioning_v1/examples/README.md','utf8');
 for(const hash of Object.values(pins))assert(guide.includes(hash));
});
test('standalone extraction of full published ZIP replays 3 decisions with pinned manifest',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'e16-published-zip-'));
 try{
  const p=spawnSync('python3',['-c',
   'import zipfile,sys\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert len(z.namelist())==35\n assert all(x.startswith("EXAMPLE-PV-CLAIM-001/") for x in z.namelist())\n z.extractall(sys.argv[2])',
   path.join(root,full),dir],{encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  const dossier=path.join(dir,'EXAMPLE-PV-CLAIM-001');
  assert.equal(sha(await readFile(path.join(dossier,'manifest.json'))),pins.manifest);
  const checked=spawnSync(process.execPath,['scripts/e16_claim_dossier.mjs','verify',
   '--dir',dossier,'--expect-manifest-sha256',pins.manifest],{cwd:root,encoding:'utf8',maxBuffer:4e6});
  assert.equal(checked.status,0,checked.stderr);
  const outcome=JSON.parse(checked.stdout);
  assert.equal(outcome.manifest_pinned_by_external_input,true);
  assert.equal(outcome.policy_replays.length,3);
  assert.equal(outcome.source_custody_authenticated,false);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('published summary ZIP has no source evidence or independent-replay capability',()=>{
 const p=spawnSync('python3',['-c',[
  'import zipfile,json,sys',
  'with zipfile.ZipFile(sys.argv[1]) as z:',
  ' assert len(z.namelist())==2',
  ' assert not any("source/" in x or "cases/" in x or "evidence-envelope" in x for x in z.namelist())',
  ' data=json.loads(z.read("EXAMPLE-PV-CLAIM-001/SHAREABLE_SUMMARY.json"))',
  ' assert data["replay_profile"]=="SUMMARY_ONLY_REPLAY_UNAVAILABLE"',
  ' assert data["raw_source_intervals_included"] is False'
 ].join('\n'),path.join(root,summary)],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
});
