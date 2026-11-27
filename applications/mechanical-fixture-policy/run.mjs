#!/usr/bin/env node
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {evaluateMechanical,verifyMechanical,parseBytes} from './review.mjs';

export async function main(argv=process.argv.slice(2)){
  const {values,positionals}=parseArgs({args:argv,allowPositionals:true,
    options:Object.fromEntries(['evidence','policy','sha256','out','review'].map(x=>[x,{type:'string'}]))});
  if(positionals.length!==1)throw new Error('Use review or verify');
  if(positionals[0]==='review'){
    if(!values.evidence||!values.policy||!values.sha256||!values.out)throw new Error('review requires --evidence --policy --sha256 --out');
    const original=await readFile(values.evidence);
    const policy=parseBytes(await readFile(values.policy));
    const review=await evaluateMechanical({evidenceBytes:original,policy,expectedSha256:values.sha256});
    const dir=resolve(values.out);
    await mkdir(dir,{recursive:false,mode:0o700});
    await writeFile(join(dir,'review.json'),JSON.stringify(review,null,2)+'\n');
    const lines=['# Policy Lab mechanical review','',
      'Decision: '+review.decision+' for '+review.source_binding.project_id+' revision '+review.source_binding.revision,
      'Original evidence SHA-256: '+review.source_binding.evidence_sha256,'',
      ...review.target_results.map(t=>t.id+': actual '+t.actual+' '+t.unit+', required '+t.operator+' '+t.value+' '+t.unit+' => '+t.reason),
      '',review.boundary,''];
    await writeFile(join(dir,'report.md'),lines.join('\n'));
    console.log(JSON.stringify({decision:review.decision,review:join(dir,'review.json'),unmet_constraints:review.unmet_constraints},null,2));
    return review.decision==='BLOCKED'?2:0;
  }
  if(positionals[0]==='verify'){
    if(!values.evidence||!values.review)throw new Error('verify requires --evidence --review');
    const review=parseBytes(await readFile(values.review));
    console.log(JSON.stringify(await verifyMechanical(review,await readFile(values.evidence)),null,2));return 0;
  }
  throw new Error('Use review or verify');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{process.exitCode=await main()}catch(e){console.error(e.message);process.exitCode=1}
}
