#!/usr/bin/env node
/** Deterministic E13 demo: a REAL published inverter paired with a FICTIONAL utility. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {reconcileInverterAndUtility,portableE13Report,makeE13Brief} from '../frontend/src/lib/e13Reconciliation.js';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const fixture=join(ROOT,'docs/research/data/e12_inverter_site/site_a_2025_06_10_11.csv');
const synthetic=join(ROOT,'docs/product/e11_starter_kit/e13_synthetic_matched_utility.csv');
async function main(){
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--out'||!args[1])throw Error('Use --out DIR');
 const [inverterText,utilityText]=await Promise.all([readFile(fixture,'utf8'),readFile(synthetic,'utf8')]);
 const r=await reconcileInverterAndUtility({inverterText,utilityText,capacityKw:50,utcOffset:'+03:00',
  inverterFilename:'site_a_2025_06_10_11.csv',utilityFilename:'e13_synthetic_matched_utility.csv',
  assumedSameInstallation:true});
 if(r.summary.status!=='CONSISTENT_WITH_SCREEN_ONLY'||r.provenance_level!=='L0'||r.joint_issuance_authority)
  throw Error('E13 synthetic-demo boundary changed');
 const out=resolve(args[1]);await mkdir(out,{recursive:true});
 await writeFile(join(out,'reconciliation.json'),JSON.stringify(portableE13Report(r),null,2)+'\n');
 await writeFile(join(out,'reconciliation.md'),makeE13Brief(r));
 await writeFile(join(out,'DEMO_SOURCE_CLASSIFICATION.txt'),
  'Published inverter extract: THIRD_PARTY_RESEARCH_SOURCE_UNAUTHENTICATED\n'+
  'Utility flow rows: ENTIRELY_FICTIONAL_CALCULATED_AS_70_PERCENT_OF_INVERTER\n'+
  'Matching or reproducing these two files is not independent corroboration.\n');
 console.log(JSON.stringify({status:r.summary.status,matched:r.summary.compared_intervals,
  source_independence_proven:false,assurance:r.provenance_level,out,hash:r.reconciliation_sha256}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
