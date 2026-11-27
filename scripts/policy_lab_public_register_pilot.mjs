#!/usr/bin/env node
/**
 * Opt-in, local real-source research pilot. Uses a separately pinned original
 * Belgian directional grid register, NOT an authenticated utility API.
 *
 * Raw homeowner readings and temporary signed records never enter Git.
 * Reporter only writes aggregates/results under a private scratch directory.
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseCsv } from '../packages/constraint-core/src/csv.js';
import { fingerprintExportIntervals } from '../packages/constraint-core/src/claimReadiness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (reason) => { throw new Error('reviewer source pilot: ' + reason); };
const sha = (data) => createHash('sha256').update(data).digest('hex');
const round = (number) => Number(number.toFixed(6));
const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--source-root' || args[2] !== '--out') {
  fail('usage: --source-root PINNED_PUBLIC_CHECKOUT --out NEW_PRIVATE_SCRATCH_DIR');
}
const sourceRoot = path.resolve(args[1]);
const out = path.resolve(args[3]);
if (out === ROOT || out.startsWith(ROOT + path.sep)
  || out === sourceRoot || out.startsWith(sourceRoot + path.sep)) {
  fail('private scratch must be outside both the source checkout and the tracked repository');
}
try { await lstat(out); fail('output directory must not already exist'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(out, { recursive: false, mode: 0o700 });
const privateRoot = path.join(out, 'private-source');
const python = process.env.POLICY_LAB_PYTHON || 'python3';
const extractor = path.join(ROOT, 'scripts/value_v3_extract_directional.py');
const extract = spawnSync(python, [extractor, '--source-root', sourceRoot, '--out', privateRoot], {
  cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024,
});
if (extract.status !== 0) fail('pinned original-register extraction failed: ' + extract.stderr.trim().slice(0, 600));
const rec = JSON.parse(await readFile(path.join(privateRoot, 'ORIGINAL_REGISTER_RECONCILIATION.json')));
if (!rec.original_registers_reconciled || rec.original_register_mismatches !== 0 || rec.selected_interval_rows !== 192
    || rec.physical_custody_independently_authenticated !== false) {
  fail('original-register source audit preconditions are not satisfied');
}
const sourceCsv = await readFile(path.join(privateRoot, 'selected_private_directional_15m.csv'));
if (rec.derived_private_csv_sha256 !== sha(sourceCsv)) fail('derived private source hash mismatch');
const {rows} = parseCsv(sourceCsv.toString('utf8'));
if (rows.length !== 192) fail('source row count drift');
const total = (field) => round(rows.reduce((sum, item) => sum + Number(item[field]), 0));
const originalExport = total('grid_export_kwh'), originalImport = total('grid_import_kwh');
if (originalExport <= 0 || originalImport <= 0) fail('frozen case lacks positive directional readings');
const serial = 'PUBLIC-SOURCE-RESEARCH-CASE-1'; // synthetic, not the original household identifier
const start = rows[0].window_start, end = rows.at(-1).window_end;
const reviewer = {
  schema: 'policylab.signed_reviewer_records.v1',
  issuer_id: 'researcher-replay-of-public-author-record-NOT-FLUVIUS',
  site_id: serial,
  records: [{
    kind: 'SOURCE_REPORTED_ORIGINAL_DIRECTIONAL_REGISTER_NOT_AUTHENTICATED_UTILITY',
    period_start: start, period_end: end, export_kwh: originalExport,
    import_kwh: originalImport, reference: 'SHA-256-pinned public original register, not utility-issued signature',
  }],
};
const originalIntervals = rows.map(x => ({
  window_start:x.window_start, window_end:x.window_end,
  export_kwh:Number(x.grid_export_kwh),
}));
const intervalHash = await fingerprintExportIntervals(originalIntervals);
const reviewerInterval = structuredClone(reviewer);
reviewerInterval.records[0].interval_export_sha256 = intervalHash;
const {privateKey,publicKey} = generateKeyPairSync('ed25519'); // ephemeral; never written
for(const [name,doc] of [['total',reviewer],['interval',reviewerInterval]]) {
  const bytes = Buffer.from(JSON.stringify(doc,null,2)+'\n');
  await writeFile(path.join(out, `reviewer-${name}.json`), bytes, {mode:0o600});
  await writeFile(path.join(out, `reviewer-${name}.sig`),
    sign(null,bytes,privateKey).toString('base64')+'\n',{mode:0o600});
}
await writeFile(path.join(out, 'reviewer-public.pem'),
  publicKey.export({type:'spki',format:'pem'}), {mode:0o600});
const claimantDir = path.join(out, 'private-claimants');
await mkdir(claimantDir, {mode:0o700});
const cases = ['original', 'inflated_10_percent', 'swapped_grid_directions', 'permuted_same_aggregate'];
const results=[];
for (const name of cases) {
  const modeled = rows.map(x => ({
    window_start:x.window_start,window_end:x.window_end,
    export_kwh:Number(x.grid_export_kwh),site_id:serial,
  }));
  if (name === 'inflated_10_percent') {
    modeled.forEach(x => { x.export_kwh = Number((x.export_kwh * 1.10).toFixed(9)); });
  }
  if (name === 'swapped_grid_directions') {
    modeled.forEach((x,i) => {x.export_kwh = Number(rows[i].grid_import_kwh);});
  }
  if (name === 'permuted_same_aggregate') {
    const candidates = modeled.map((x,i) => ({i,v:x.export_kwh}))
      .filter(x => x.v>0.05 && x.v<0.6);
    const a=candidates[0]?.i, b=candidates.find(x=>Math.abs(x.i-a)>1 && Math.abs(x.v-modeled[a].export_kwh)>0.04)?.i;
    if (a==null||b==null) fail('could not construct meaningful equal-total perturbation');
    [modeled[a].export_kwh,modeled[b].export_kwh]=[modeled[b].export_kwh,modeled[a].export_kwh];
  }
  const claimed = round(modeled.reduce((sum,x)=>sum+x.export_kwh,0));
  const csv = ['window_start,window_end,export_kwh,site_id',...modeled.map(x=>
    [x.window_start,x.window_end,x.export_kwh,serial].join(','))].join('\n')+'\n';
  const request={
    claim:{basis:'export',kwh:claimed,purpose:'RESEARCH_ONLY_NOT_CERTIFICATE',
      period_start:start,period_end:end},
    site:{}, other_claims:null, // absence of permits/registry proof is intentional
    independent_records:[{kind:'claimant_self_declared_not_independent',period_start:start,
      period_end:end,export_kwh:claimed}],
    record_tolerance:0.05,
  };
  const file=path.join(claimantDir,name+'.csv');
  const req=path.join(claimantDir,name+'.json');
  await writeFile(file,csv,{mode:0o600});
  await writeFile(req,JSON.stringify(request,null,2)+'\n',{mode:0o600});
  const outcome={case:name,source_reported_export_kwh:originalExport,
    submitted_export_kwh:claimed,attacker_declares_matching_second_record:true};
  for(const mode of ['unsigned','reviewer_signed_total','reviewer_signed_interval']) {
    const caseOut=path.join(out,name+'-'+mode);
    const cli=['scripts/policy_lab_readiness.mjs','--csv',file,'--request',req,'--out',caseOut];
    if(mode!=='unsigned') {
      const variant=mode==='reviewer_signed_total'?'total':'interval';
      cli.push('--signed-record',path.join(out,`reviewer-${variant}.json`),
        '--signature',path.join(out,`reviewer-${variant}.sig`),
        '--trusted-key',path.join(out,'reviewer-public.pem'));
    }
    const run=spawnSync(process.execPath,cli,{cwd:ROOT,encoding:'utf8',timeout:40_000,
      maxBuffer:2*1024*1024});
    // Exit 0 pass, 2 blocked, 3 missing evidence: all three are results; anything else is a failed run.
    if(![0,2,3].includes(run.status)) fail(name+' '+mode+' command failed: '+run.stderr.slice(0,400));
    const result=JSON.parse(await readFile(path.join(caseOut,'readiness.json')));
    const record=result.checks.find(x=>x.id==='MATCHES_INDEPENDENT_RECORD');
    const scope=result.checks.find(x=>x.id==='SIGNED_RECORD_SCOPE');
    const interval=result.checks.find(x=>x.id==='SIGNED_EXPORT_INTERVALS');
    outcome[mode]={overall:result.status,matching_record_check:record?.status,
      scope_check:scope?.status??null,interval_check:interval?.status??null,
      source_authentication:result.source_authentication?.status??'NO_SIGNATURE',
      readiness_id:result.readiness_id,
      admitted_certification:false};
  }
  const sameTotal=name==='original'||name==='permuted_same_aggregate';
  const exactSource=name==='original';
  if(outcome.unsigned.matching_record_check!=='PASS'
      ||outcome.reviewer_signed_total.matching_record_check!==(sameTotal?'PASS':'BLOCK')
      ||outcome.reviewer_signed_interval.matching_record_check!==(sameTotal?'PASS':'BLOCK')
      ||outcome.reviewer_signed_interval.interval_check!==(exactSource?'PASS':'BLOCK')
      ||outcome.reviewer_signed_total.interval_check!==null
      ||outcome.reviewer_signed_total.overall==='PASS'
      ||outcome.reviewer_signed_interval.overall==='PASS'
      ||outcome.reviewer_signed_total.scope_check!=='PASS'
      ||outcome.reviewer_signed_interval.scope_check!=='PASS') {
    fail(name+' no longer conforms to the predeclared research expectations');
  }
  results.push(outcome);
}
// Tampering with *signed* reviewer statements fails before any claim assessment.
const invalidPath=path.join(out,'altered-reviewer.json');
const reviewerBytes=await readFile(path.join(out,'reviewer-interval.json'));
const invalid=Buffer.from(reviewerBytes.toString('utf8').replace(
  String(originalExport),String(round(originalExport+1))));
await writeFile(invalidPath,invalid,{mode:0o600});
const tampered=spawnSync(process.execPath,['scripts/policy_lab_readiness.mjs',
  '--csv',path.join(claimantDir,'original.csv'),
  '--request',path.join(claimantDir,'original.json'),
  '--signed-record',invalidPath,'--signature',path.join(out,'reviewer-interval.sig'),
  '--trusted-key',path.join(out,'reviewer-public.pem')],{
  cwd:ROOT,encoding:'utf8',timeout:40_000,maxBuffer:512*1024});
if(tampered.status===0 || !tampered.stderr.includes('signature verification failed')) {
  fail('reviewer signature tampering not rejected');
}
const report={
  schema:'policylab.real_source_reviewer_corroboration_pilot.v1',
  dataset:'Pinned public Belgian household original directional grid meter register',
  private_homeowner_rows_written_to_git:false,
  selected_rows:rows.length,
  original_register_mismatches:rec.original_register_mismatches,
  source_author_is_a_real_independent_utility:false,
  independently_authenticated_physical_meter:false,
  review_signature_is_ephemeral_researcher_not_utility:true,
  reviewer_private_key_written:false,
  certificate_or_financial_issuance_authority:false,
  overall_pass_claims:results.filter(r=>r.reviewer_signed_interval.overall==='PASS').length,
  expected_attack_catches:['inflated_10_percent','swapped_grid_directions'],
  expected_total_only_miss:['permuted_same_aggregate'],
  interval_bound_fingerprint_sha256:intervalHash,
  actual_conditions:results,
  altered_reviewer_document_rejected:true,
  source_revision_pinned:rec.source_commit_pinned,
  limitations:[
    'The public original register is source pinned but NOT independently signed by Fluvius.',
    'The review signature proves only that this research program signed its derived total.',
    'The original and processed data originate from one homeowner project; this is not independent physical custody.',
    'Same-aggregate interval permutation is invisible to an aggregate-only reviewer statement.',
    'The claimant provided no registry certificate ownership or installation papers, so no claim is authorized.',
    'No original meter rows or identifying site numbers should be published or committed.'
  ],
};
await writeFile(path.join(out,'RESULTS.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({schema:report.schema,cases:results.map(x=>({
  name:x.case,source_reported_export_kwh:x.source_reported_export_kwh,
  submitted_export_kwh:x.submitted_export_kwh,
  unsigned_record:x.unsigned.matching_record_check,
  signed_total:x.reviewer_signed_total.matching_record_check,
  signed_interval:x.reviewer_signed_interval.interval_check,
  overall:x.reviewer_signed_interval.overall,
})),tampering_rejected:true,independent_utility_custody:false},null,2));
