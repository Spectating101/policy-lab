#!/usr/bin/env node
/** PLRS-6 offline intake. Does not connect to instruments or authorize energization. */
import {readFile,writeFile,realpath,mkdir} from 'node:fs/promises';
import {resolve,dirname,join,sep} from 'node:path';
import {inspectOfflineEvidence,relativeCapturePath,digest} from './intake_core.mjs';
const requireArg=key=>{
 const p=process.argv.indexOf(key);
 if(p<0||!process.argv[p+1]||process.argv[p+1].startsWith('--'))
  throw Error('Missing required '+key+' (expected --manifest FILE --out FILE)');
 return process.argv[p+1];
};
async function main(){
 const input=resolve(requireArg('--manifest')),output=resolve(requireArg('--out'));
 if(input===output)throw Error('Output must not overwrite the submitted manifest');
 const bytes=await readFile(input);
 if(bytes.length>524288)throw Error('Manifest too large');
 const manifest=JSON.parse(bytes.toString('utf8'));
 const protocolBytes=await readFile('docs/product/energy_reference_v3/FROZEN_PROTOCOL.json');
 const protocol=JSON.parse(protocolBytes.toString('utf8'));
 const root=await realpath(dirname(input));
 const refs=[];
 for(const channel of Object.values(manifest.captures??{})){
  for(const role of ['primary','reference'])if(channel?.[role]?.file)
   refs.push(channel[role].file);
 }
 for(const file of manifest.supporting_files??[])refs.push(file.file);
 const files={};
 for(const relative of refs){
  relativeCapturePath(relative);
  const target=await realpath(join(root,relative));
  if(!target.startsWith(root+sep))throw Error('Evidence path leaves manifest directory');
  if(output===target)throw Error('Output must not replace an original capture file');
  files[relative]=await readFile(target);
 }
 const result=inspectOfflineEvidence({manifest,manifestBytes:bytes,files,protocol});
 const receipt={...result,frozen_protocol_sha256:digest(protocolBytes),
  frozen_protocol_commit:'a7aab92661c1520ff208ed3fdfc4d2c5ea24f0c8'};
 await mkdir(dirname(output),{recursive:true});
 await writeFile(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
 process.stdout.write(JSON.stringify({decision:receipt.decision,
  evidence_root_sha256:receipt.evidence_root_sha256,physical_ready:false,
  spk_issuance_allowed:false,out:output})+'\n');
}
main().catch(e=>{process.stderr.write('PLRS-6 fail-closed: '+e.message+'\n');process.exitCode=1;});
