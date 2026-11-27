import {createHash} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';

export const RELEASE_ID='policy-lab-europe-renewables-e1-e6a-2026-10-20';
const sha=x=>createHash('sha256').update(x).digest('hex');
const require_=(ok,msg)=>{if(!ok)throw Error('Renewables release: '+msg)};
export function validateRelativePath(value){
 require_(typeof value==='string'&&value.length>0&&!value.includes('\\')&&!value.includes('\0'),'Invalid source path');
 require_(!value.startsWith('/')&&!value.startsWith('.')&&!value.split('/').includes('..')&&!value.split('/').includes('.'),'Unsafe relative file path '+value);
 require_(!/(^|\/)(node_modules|\.git|\.env|dist|secrets|private)(\/|$)/i.test(value),'Nonrelease directory '+value);
 require_(/^(?:docs\/research\/(?:EU_|RENEWABLES_|data\/)|scripts\/(?:lib\/)?renewables_|test-node\/renewables_|research\/renewables\/RELEASE\.json|research\/renewables\/RELEASE_README\.md|LICENSE)/.test(value),
  'Path outside isolated research release '+value);
 return value;
}
export function validateRelease(release){
 require_(release?.schema==='policylab.renewables.consolidated_release.v1'&&release.source_stages===15,'Expected 15 source stages');
 require_(release.status==='RESEARCH_ONLY_NO_DEPLOYMENT_OR_R4_MONETARY_CERTIFICATION','Research certification barrier absent');
 require_(release.fixed_research_boundaries.german_eeg_unallocated_2025_cash_vs_entitlement_eur===723698918.39,'Unallocated EEG residual altered');
 require_(release.fixed_research_boundaries.settlement_messages_sent===false,'Do not claim correspondence sent');
 require_(release.fixed_research_boundaries.claim_admission_core_modified===false,'Product separation not preserved');
 const expected=['E1','E2','E3','E4a','E4b','E5a','E5b','E5c','E5d','E5e','E5f','E5g','E5h','E5i','E6a'];
 require_(release.stages.map(x=>x.id).join()===expected.join(),'Stage order or identities wrong');
 for(const s of release.stages){
  validateRelativePath(s.entrypoint);validateRelativePath(s.documentation);
  require_(s.title&&s.evidence,'Missing evidence classification for '+s.id);
 }
 return true;
}
export function validateCatalog(catalog,release){
 validateRelease(release);
 require_(catalog?.schema==='policylab.renewables.file_lock.v1'&&catalog.release_version===release.version,'Catalog not tied to source release');
 require_(Array.isArray(catalog.files)&&catalog.files.length>=110,'Missing consolidated source files');
 let prev='';
 const paths=new Set();
 for(const f of catalog.files){
  validateRelativePath(f.path);
  require_(f.path>prev,'Source file catalog must have stable sorted unique paths');prev=f.path;
  require_(/^[a-f0-9]{64}$/.test(f.sha256),'Missing SHA-256 '+f.path);
  require_(Number.isSafeInteger(f.bytes)&&f.bytes>=0,'Invalid source byte length '+f.path);
  paths.add(f.path);
 }
 for(const s of release.stages)for(const f of [s.entrypoint,s.documentation])
  require_(paths.has(f),'Missing source stage entrypoint/document: '+f);
 for(const f of ['LICENSE','research/renewables/RELEASE.json','research/renewables/RELEASE_README.md',
  'docs/research/RENEWABLES_CONSOLIDATED_RELEASE.md','scripts/renewables_research_release.mjs',
  'scripts/lib/renewables_research_release.mjs','test-node/renewables_consolidated_release.test.js'])
  require_(paths.has(f),'Missing release infrastructure: '+f);
 require_(!catalog.files.some(x=>x.path.endsWith('.zip')||x.path.endsWith('.pdf')||x.path.endsWith('.tar.gz')),
  'Publisher binaries must not be mirrored in the isolated package');
 require_(!catalog.files.some(x=>x.path.includes('SOURCE_FILES.json')),'No self-referential source lock');
 return true;
}
export async function verifyLockedFiles(root,catalog,release){
 validateCatalog(catalog,release);
 const home=resolve(root);
 let totalBytes=0;
 for(const file of catalog.files){
  const path=join(home,file.path),info=await lstat(path);
  require_(info.isFile()&&info.size===file.bytes,'Missing/changed source file size: '+file.path);
  const digest=sha(await readFile(path));
  require_(digest===file.sha256,'Changed source data/code SHA-256: '+file.path);
  totalBytes+=file.bytes;
 }
 return {files:catalog.files.length,source_bytes:totalBytes};
}
export async function loadRelease(root){
 const home=resolve(root);
 const release=JSON.parse(await readFile(join(home,'research/renewables/RELEASE.json'),'utf8'));
 const catalog=JSON.parse(await readFile(join(home,'research/renewables/SOURCE_FILES.json'),'utf8'));
 return {release,catalog};
}
export function lockedFileList(files,version){
 const sorted=[...files].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return {schema:'policylab.renewables.file_lock.v1',release_version:version,
  note:'SHA-256 and byte size of every approved public-data/code/doc item; original third-party PDFs/ZIPs excluded.',
  files:sorted};
}
export const sha256=sha;
