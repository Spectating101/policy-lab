#!/usr/bin/env node
/** Offline European renewable research consolidation, verification and package.
 * Node.js 22 + standard library and system GNU tar; no network and no original
 * PDF/ZIP acquisition. Full publisher records are not redistributed.
 *
 * modes: lock | verify | pack | inspect
 */
import {spawnSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';
import {readFile,writeFile,readdir,stat,mkdir,copyFile,mkdtemp,rm} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {
 RELEASE_ID,sha256,validateRelativePath,validateRelease,lockedFileList,
 loadRelease,verifyLockedFiles,validateCatalog
} from './lib/renewables_research_release.mjs';
const root=resolve(process.cwd());
const args=process.argv.slice(2),mode=args[0]||'inspect',flags=new Set(args.slice(1));
const host=flags.has('--host=true'),smoke=!flags.has('--smoke=false');
const need=(v,m)=>{if(!v)throw Error('Research release: '+m)};
function run(command,opts=[],cwd=root){
 const result=spawnSync(command,opts,{cwd,encoding:'utf8',maxBuffer:16e6,
  env:{...process.env,CI:'1'}});
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stderr.write(result.stderr);
 if(result.error||result.status!==0)throw Error('Command failed '+command+' '+opts.join(' ')+' ('+String(result.status)+'): '+(result.error?.message||''));
}
function pathsFromGit(){
 const p=spawnSync('git',['diff','--cached','--name-only','--diff-filter=AM'],{cwd:root,encoding:'utf8'});
 need(p.status===0,'Run initial lock from a staged, isolated research working tree');
 const paths=p.stdout.trim().split('\n').filter(x=>x&&
  (/^docs\/research\/(?:EU_|data\/)/.test(x)
   ||/^scripts\/(?:lib\/)?renewables_/.test(x)
   ||/^test-node\/renewables_/.test(x)));
 const plus=[
  'LICENSE','research/renewables/RELEASE.json','research/renewables/RELEASE_README.md',
  'docs/research/RENEWABLES_CONSOLIDATED_RELEASE.md',
  'scripts/renewables_research_release.mjs','scripts/lib/renewables_research_release.mjs',
  'test-node/renewables_consolidated_release.test.js'
 ];
 return [...new Set([...paths,...plus])].sort();
}
async function lock(){
 const release=JSON.parse(await readFile(join(root,'research/renewables/RELEASE.json'),'utf8'));
 validateRelease(release);
 let paths;
 try {
  const existing=JSON.parse(await readFile(join(root,'research/renewables/SOURCE_FILES.json'),'utf8'));
  paths=existing.files.map(x=>x.path);
  if(flags.has('--discover=true'))
   paths=[...new Set([...paths,...pathsFromGit()])].sort();
 }catch{paths=pathsFromGit();}
 const files=[];
 for(const path of paths){
  validateRelativePath(path);
  const bytes=await readFile(join(root,path));
  const info=await stat(join(root,path));
  need(info.isFile(),'Not a regular source file '+path);
  files.push({path,bytes:bytes.length,sha256:sha256(bytes)});
 }
 const catalog=lockedFileList(files,release.version);
 validateCatalog(catalog,release);
 await writeFile(join(root,'research/renewables/SOURCE_FILES.json'),JSON.stringify(catalog,null,2)+'\n');
 console.log(JSON.stringify({action:'source-lock',count:files.length,bytes:files.reduce((n,x)=>n+x.bytes,0),version:release.version},null,2));
}
async function verify(at=root,verifyHost=host){
 const {release,catalog}=await loadRelease(at);
 const stats=await verifyLockedFiles(at,catalog,release);
 console.log('RELEASE SOURCE LOCK VERIFIED',JSON.stringify(stats));
 const tests=(await readdir(join(at,'test-node')))
  .filter(x=>/^renewables_.*\.test\.js$/.test(x)).sort().map(x=>'test-node/'+x);
 need(tests.length===17,'Expected 17 consolidated research test suites, found '+tests.length);
 run('node',['--test',...tests],at);
 // Cross-case release replay regenerates all eight E1–E5c outputs separately
 // and verifies byte identity; write summary outside frozen source tree.
 const out=await mkdtemp(join(tmpdir(),'policylab-research-gate-'));
 try {run('node',['scripts/renewables_release_audit.mjs','--out='+join(out,'release-audit')],at);}
 finally {await rm(out,{recursive:true,force:true});}
 if(verifyHost){
  need(await exists(join(at,'packages/constraint-core/test')),'Host-only core validation unavailable in standalone package');
  run('node',['--test',...(await readdir(join(at,'packages/constraint-core/test'))).filter(x=>x.endsWith('.test.mjs')).map(x=>'packages/constraint-core/test/'+x)],at);
  run('node',['scripts/check_current_surface.mjs'],at);
  run('node',['scripts/policy_lab_preflight.mjs'],at);
  run('node',['scripts/check_public_governance.mjs'],at);
 }
 console.log('RESEARCH RELEASE VERIFIED',release.stages.length,'stages',tests.length,'test suites',
  'host checks',verifyHost?'PASS':'not requested');
}
async function exists(path){try{await stat(path);return true;}catch{return false;}}
function sums(entries){
 return entries.map(x=>sha256(x.bytes)+'  '+x.path).join('\n')+'\n';
}
async function pack(){
 const {release,catalog}=await loadRelease(root);
 const stats=await verifyLockedFiles(root,catalog,release);
 const temporary=await mkdtemp(join(tmpdir(),'policylab-research-pack-'));
 const packageRoot=join(temporary,RELEASE_ID);
 const target=join(root,'dist/research',RELEASE_ID+'.tar.gz');
 const companion=join(root,'dist/research',RELEASE_ID+'.sha256');
 try{
  for(const file of catalog.files){
   const dest=join(packageRoot,file.path);
   await mkdir(dirname(dest),{recursive:true});
   await copyFile(join(root,file.path),dest);
  }
  const lockedText=await readFile(join(root,'research/renewables/SOURCE_FILES.json'));
  await writeFile(join(packageRoot,'research/renewables/SOURCE_FILES.json'),lockedText);
  const readme=await readFile(join(root,'research/renewables/RELEASE_README.md'));
  await writeFile(join(packageRoot,'README.md'),readme);
  const pkg={
   name:'policy-lab-europe-renewables-evidence-pack',version:'2026.10.20',private:true,
   description:'Frozen source-verified E1–E6a research package, not a financial product',
   scripts:{
    test:'node --test test-node/renewables*.test.js',
    verify:'node scripts/renewables_research_release.mjs verify',
    'replay-e1-e5c':'node scripts/renewables_release_audit.mjs',
    'replay-e6a':'node scripts/renewables_solar_capture_e6a.mjs'
   }};
  await writeFile(join(packageRoot,'package.json'),JSON.stringify(pkg,null,2)+'\n');
  const toAudit=[
   ...catalog.files.map(x=>x.path),
   'research/renewables/SOURCE_FILES.json','README.md','package.json'
  ].sort();
  const checksumRows=[];
  for(const path of toAudit){
   const content=await readFile(join(packageRoot,path));
   checksumRows.push({path,bytes:content});
  }
  await writeFile(join(packageRoot,'SHA256SUMS'),sums(checksumRows));
  await mkdir(dirname(target),{recursive:true});
  const archive=spawnSync('tar',['--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner',
   '--format=ustar','-cf','-','-C',temporary,RELEASE_ID],{encoding:'buffer',maxBuffer:64e6});
  need(archive.status===0,'GNU tar failed '+String(archive.stderr));
  const zipped=gzipSync(archive.stdout,{level:9,mtime:0});
  await writeFile(target,zipped);
  await writeFile(companion,sha256(zipped)+'  '+RELEASE_ID+'.tar.gz\n');
  if(smoke){
   // Deliberately exercise the actual extracted bundle, not the repository.
   const verifydir=await mkdtemp(join(tmpdir(),'policylab-pack-verify-'));
   try{
    run('tar',['-xzf',target,'-C',verifydir],root);
    const unpack=join(verifydir,RELEASE_ID);
    run('sha256sum',['-c','SHA256SUMS'],unpack);
    const info=await verifyLockedFiles(unpack,catalog,release);
    need(info.files===stats.files,'Packaged file population differs');
    // Running all node tests from the package proves source/code portability.
    if(!flags.has('--tests=false')){
      const tests=(await readdir(join(unpack,'test-node'))).filter(x=>x.startsWith('renewables_')&&x.endsWith('.test.js')).sort();
      run('node',['--test',...tests.map(x=>'test-node/'+x)],unpack);
    }
   }finally{await rm(verifydir,{recursive:true,force:true});}
  }
  console.log(JSON.stringify({
   action:'package',archive:target,sha256:sha256(zipped),bytes:zipped.length,
   included_files:checksumRows.length,source_bytes:stats.source_bytes,
   first_party_secret_files:0,original_publisher_pdf_zip:0,
   stage_count:release.stages.length,standalone_tested:smoke&&!flags.has('--tests=false')
  },null,2));
 }finally{await rm(temporary,{recursive:true,force:true});}
}
async function inspect(){
 const {release,catalog}=await loadRelease(root);
 const v=await verifyLockedFiles(root,catalog,release);
 console.log(JSON.stringify({release:release.version,stages:release.stages.map(s=>s.id),
  research_only:true,files:v.files,bytes:v.source_bytes,unresolved_eeg_eur:release.fixed_research_boundaries.german_eeg_unallocated_2025_cash_vs_entitlement_eur,
  sent_external_requests:false},null,2));
}
try{
 if(mode==='lock')await lock();
 else if(mode==='verify')await verify();
 else if(mode==='pack')await pack();
 else if(mode==='inspect')await inspect();
 else throw Error('Usage: node scripts/renewables_research_release.mjs lock|verify|pack|inspect');
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
