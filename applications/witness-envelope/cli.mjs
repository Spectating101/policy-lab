#!/usr/bin/env node
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {evaluate,verify} from './review.mjs';
const args=['feasibility','experiment','station','native','sha256','load','out','review'];
export async function main(argv=process.argv.slice(2)){
 const {values,positionals}=parseArgs({args:argv,allowPositionals:true,
   options:Object.fromEntries(args.map(x=>[x,{type:'string'}]))});
 if(positionals.length!==1||!['review','verify'].includes(positionals[0]))throw Error('Expected review or verify');
 for(const k of ['feasibility','experiment','station','native'])
   if(!values[k])throw Error('Missing '+k);
 const [feasibilityBytes,experimentBytes,stationBytes,nativeBytes]=await Promise.all(
   ['feasibility','experiment','station','native'].map(k=>readFile(values[k])));
 if(positionals[0]==='verify'){
   if(!values.review)throw Error('Missing --review');
   const review=JSON.parse((await readFile(values.review)).toString('utf8'));
   console.log(JSON.stringify(await verify({review,feasibilityBytes,experimentBytes,stationBytes,nativeBytes}),null,2));
   return 0;
 }
 if(!values.sha256||!values.load||!values.out)throw Error('Need --sha256, --load, --out');
 const review=await evaluate({feasibilityBytes,experimentBytes,stationBytes,nativeBytes,expectedSha256:values.sha256,
    selectedLoadOhm:Number(values.load)});
 const out=resolve(values.out);
 await mkdir(out,{recursive:false});
 await writeFile(join(out,'review.json'),JSON.stringify(review,null,2)+'\n');
 await writeFile(join(out,'summary.md'),[
  '# Bounded witness envelope review','',
  'Candidate external load: '+review.selected_load_ohm+' ohm.',
  'Digital policy decision: '+review.decision+'.',
  'Worst modeled load power: '+review.comparison.worst_power_w.toFixed(6)+' W.',
  'Worst modeled current: '+review.comparison.minimum_current_a.toFixed(6)+' A.',
  'Physical authority: **NOT GRANTED**.','',
  ...review.limitations.map(x=>'- '+x),''
 ].join('\n'));
 console.log(JSON.stringify({decision:review.decision,selected_load_ohm:review.selected_load_ohm,
  worst_load_power_w:review.comparison.worst_power_w,physical_authority_granted:false,output:out}));
 return review.decision==='BLOCKED'?2:0;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{process.exitCode=await main()}catch(e){console.error(e.message);process.exitCode=1}
}
