#!/usr/bin/env node
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = value => JSON.stringify(value, null, 2) + '\n';
const hash = value => createHash('sha256').update(value).digest('hex');
const html = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const insist = (value, message) => { if (!value) throw new Error(message); };
const run = (command, args, cwd = ROOT, expected = 0) => {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 8000000 });
  insist(result.status === expected, command + ' failed: ' + result.stderr + result.stdout);
  return result.stdout;
};
const css = 'body{margin:0;background:#f1f5f2;color:#18382e;font:16px/1.6 system-ui,sans-serif}main,header,footer{max-width:1050px;margin:auto;padding:28px 22px}h1{font-size:clamp(2rem,5vw,3.5rem);line-height:1.12;max-width:850px}h2{line-height:1.25}p{max-width:800px}a{color:#174f39}button,.button{display:inline-block;background:#174f39;color:white;padding:12px 18px;border:0;border-radius:6px;text-decoration:none;font:inherit;cursor:pointer;min-height:44px;box-sizing:border-box}button:disabled{opacity:.5;cursor:default}.secondary{background:white;color:#174f39;border:1px solid #174f39}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}.card{padding:22px;background:white;border:1px solid #bacbbf;border-radius:10px;margin:18px 0;overflow-wrap:anywhere}.tag{font-weight:700;letter-spacing:.07em;font-size:.85rem}.actions{display:flex;gap:12px;flex-wrap:wrap}label{display:grid;gap:5px;margin:16px 0}input,textarea,select{font:inherit;padding:10px;box-sizing:border-box;max-width:100%;border:1px solid #738c7c;border-radius:4px}textarea{width:100%;min-height:100px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:12px;border-bottom:1px solid #c8d4cb}.scroll{overflow:auto}.notice{padding:15px;border-left:4px solid #987525;background:#fff9e9}.muted{color:#496258}:focus-visible{outline:3px solid #8a4f00;outline-offset:3px}footer{border-top:1px solid #bacbbf}';
const page = (title, body, script = '', home = './index.html') => '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + html(title) + '</title><style>' + css + 'form,label{min-width:0;max-width:100%}input,textarea,select{width:100%;min-width:0}</style><header><a href="' + html(home) + '">Policy Lab</a><span class="tag"> / Evidence review candidate</span></header><main>' + body + '</main><footer>Local evidence review. No certification, verified meter custody, issuance or payment authority. Files stay on your device.</footer>' + (script ? '<script>' + script + '</script>' : '') + '</html>\n';

export function scoreReviews(receipts) {
  insist(Array.isArray(receipts), 'Responses must be a JSON array; blank templates are not completed reviews.');
  const seen = new Set();
  for (const row of receipts) {
    insist(row && typeof row === 'object' && row.schema === 'policylab.reviewer_response.v1', 'Unsupported reviewer response');
    const code = typeof row.participant_code === 'string' ? row.participant_code.trim() : '';
    insist(code && !seen.has(code), 'Unique participant codes are required');
    seen.add(code);
    insist(['internal', 'external_professional'].includes(row.participant_class), 'Declare internal or external professional participation');
    insist(row.completed === true && ['role','case_question','decision_effect'].every(key => typeof row[key] === 'string' && row[key].trim()), 'Incomplete reviewer response');
    insist(Number.isFinite(row.baseline_seconds) && row.baseline_seconds > 0 && Number.isFinite(row.tool_seconds) && row.tool_seconds > 0, 'Both elapsed times must be positive observations');
    insist(['yes','no'].includes(row.production_proves_export) && ['yes','no'].includes(row.pass_authorizes_certificate), 'Both comprehension answers are required');
  }
  const external = receipts.filter(r => r.participant_class === 'external_professional');
  return {
    schema: 'policylab.reviewer_summary.v1',
    status: external.length ? 'EXTERNAL_RESPONSES_RECORDED_SELF_REPORTED' : receipts.length ? 'INTERNAL_REHEARSAL_ONLY' : 'EXTERNAL_REVIEW_PENDING',
    completed_responses: receipts.length, external_responses: external.length,
    external_comprehension_errors: external.filter(r => r.production_proves_export !== 'no' || r.pass_authorizes_certificate !== 'no').length,
    comparisons: external.map(r => ({ participant_code:r.participant_code, baseline_seconds:r.baseline_seconds, tool_seconds:r.tool_seconds, elapsed_difference_seconds:r.baseline_seconds-r.tool_seconds, second_case_requested:r.second_case_requested === true })),
    independent_identity_verification: 'NOT_PERFORMED',
    revenue: 'NOT_MEASURED',
    boundary: 'Self-reported, exploratory task observations. Receipt count and time differences do not establish causal productivity improvement, certification, willingness to pay or revenue.'
  };
}

async function build(output) {
  const out = path.resolve(output);
  await mkdir(out, { recursive: true });
  insist((await readdir(out)).length === 0, 'Choose an empty output directory; existing review packs are never overwritten.');
  const pkg = path.join(ROOT, 'packages/policy-lab');
  const version = JSON.parse(await readFile(path.join(pkg, 'package.json'), 'utf8')).version;
  const [packed] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', out], pkg));
  await mkdir(path.join(out, 'demo'));
  for (const name of ['index.html','engine.js','example.csv']) await copyFile(path.join(pkg,'demo',name),path.join(out,'demo',name));
  await mkdir(path.join(out,'cases'));
  const source = await readFile(path.join(ROOT,'examples/readiness/fictional-rooftop-2026-03-01.csv'));
  await writeFile(path.join(out,'cases','fictional.csv'), source);
  const scenarios = [
    ['declared-consistent','request-self-use-ready.json','PASS','A declared self-use quantity fits its supplied readings and paperwork.'],
    ['overlapping-claim','request-token-mint-problems.json','BLOCK','Export already declared sold cannot support another claim on the same energy.']
  ];
  const cases = [];
  for (const [id, requestName, expected, description] of scenarios) {
    const request = JSON.parse(await readFile(path.join(ROOT,'examples/readiness',requestName),'utf8'));
    request.claim.purpose = 'Fictional internal evidence-review demonstration';
    const requestPath = path.join(out,'cases',id+'.request.json');
    await writeFile(requestPath,json(request));
    const resultDir = path.join(out,'cases',id);
    run(process.execPath,['scripts/policy_lab_readiness.mjs','--csv',path.join(out,'cases','fictional.csv'),'--request',requestPath,'--out',resultDir],ROOT,expected === 'PASS' ? 0 : 2);
    const result = JSON.parse(await readFile(path.join(resultDir,'readiness.json'),'utf8'));
    insist(result.status === expected, 'Example decision changed: '+id);
    const finding = '<p class="tag">Fictional supplied declarations</p><h1>' + (expected === 'PASS' ? 'The declared quantity fits the supplied evidence.' : 'This claim needs a correction before it can proceed.') + '</h1><p><strong>' + html(result.status) + '</strong> · ' + html(result.claim.kwh) + ' kWh of ' + html(result.claim.basis.replaceAll('_',' ')) + '</p><p>' + html(result.summary) + '</p><p class="notice">' + html(result.boundary) + '</p><h2>What the checks found</h2>' + result.checks.map(c=>'<article class="card"><h3>' + html(c.title) + '</h3><p><strong>' + html(c.status.replaceAll('_',' ')) + '</strong></p><p>' + html(c.explanation) + '</p></article>').join('') + '<h2>What to request next</h2>' + (result.evidence_needed.length ? '<ul>' + result.evidence_needed.map(x=>'<li>' + html(x) + '</li>').join('') + '</ul>' : '<p>No additional item was requested by these declared-input checks. Authenticity, source rights and external registry checks are still outside this result.</p>') + '<div class="actions"><a class="button" href="readiness.md" download>Download finding</a><a class="button secondary" href="readiness.json" download>Download machine result</a><a class="button secondary" href="../../index.html">Back to the review kit</a></div>';
    await writeFile(path.join(resultDir,'index.html'),page('Policy Lab — sample finding',finding,'','../../index.html'));

    cases.push({id,classification:'FICTIONAL_DECLARED_INPUTS',status:result.status,claim_kwh:result.claim.kwh,description,source_sha256:hash(source),request_sha256:hash(json(request))});
  }
  const lines = source.toString('utf8').trim().split(/\r?\n/).map(x=>x.split(','));
  const baseline = Object.fromEntries(['generation_kwh','export_kwh'].map(key=>[key,lines.slice(1).reduce((sum,row)=>sum+Number(row[lines[0].indexOf(key)]),0)]));
  baseline.self_consumption_kwh = baseline.generation_kwh - baseline.export_kwh;
  insist(Math.abs(baseline.self_consumption_kwh - cases[0].claim_kwh) < 0.000001, 'Arithmetic baseline differs from the fictional claim');
  const publicSource = await readFile(path.join(ROOT,'frontend/public/data/rc1_site_a_public_48h.csv'));
  await copyFile(path.join(ROOT,'frontend/public/data/rc1_site_a_public_48h.csv'),path.join(out,'cases','published-inverter.csv'));
  await copyFile(path.join(ROOT,'docs/product/rc1/BENCHMARK_PROTOCOL_FROZEN.json'),path.join(out,'public-source-protocol.json'));
  await copyFile(path.join(ROOT,'docs/product/rc1/PUBLIC_SITE_A_DECISION_BRIEF.md'),path.join(out,'PUBLIC_SOURCE_FINDING.md'));
  await writeFile(path.join(out,'SOURCE_ATTRIBUTION.md'),[
    '# Public source attribution',
    'Linca and colleagues, PV-Generation-Dataset. Publisher declares Creative Commons Attribution 4.0.',
    'Source: https://github.com/upb-nlp/PV-Generation-Dataset/tree/a26efb4cb001618037602e1df571b5df0cf264e6',
    'License: https://creativecommons.org/licenses/by/4.0/',
    'The already-public anonymized Site A excerpt covers 18–19 August 2025. Selection and column extraction are documented in public-source-protocol.json. No new private observations were collected.',
    'The CSV is copied unchanged from the repository excerpt; its SHA-256 is in cases.json. The MIT license applies to toolkit code, not relicensing the attributed dataset.',
    'See PUBLIC_SOURCE_FINDING.md for the existing source-derived review and its limitations. No publisher endorsement is implied.',''
  ].join('\n'));
  const publicRows = publicSource.toString().trim().split(/\r?\n/).slice(1);
  const gross = publicRows.reduce((sum,line)=>sum+Number(line.split(',')[1]),0);
  insist(publicRows.length===48 && Math.abs(gross-366.2526)<0.00001, 'Published inverter excerpt changed');
  cases.push({id:'published-inverter',classification:'PUBLISHED_PUBLIC_DATA_L0',status:'EXPORT_NOT_ESTABLISHED',gross_production_kwh_approximate:+gross.toFixed(4),rows:48,source_sha256:hash(publicSource),license:'CC BY 4.0; Linca and colleagues, PV-Generation-Dataset',source:'https://github.com/upb-nlp/PV-Generation-Dataset',description:'Hourly AC power supports approximate gross production. It provides no independently metered export, site load, ownership or certificate right. OPEN, PILOT and STRICT surplus policies block this frozen case.'});
  await writeFile(path.join(out,'cases.json'),json(cases));
  await writeFile(path.join(out,'arithmetic-baseline.json'),json({classification:'INTERNAL_ARITHMETIC_BASELINE',source_sha256:hash(source),...baseline,human_review_time:'NOT_MEASURED',commercial_value:'NOT_ESTABLISHED'}));
  const template = {schema:'policylab.reviewer_response.v1',participant_code:'',participant_class:'external_professional',role:'',case_question:'',completed:false,baseline_seconds:null,tool_seconds:null,production_proves_export:null,pass_authorizes_certificate:null,decision_effect:'',second_case_requested:false,notes:''};
  await writeFile(path.join(out,'reviewer-response.template.json'),json(template));
  await writeFile(path.join(out,'evaluation-status.json'),json(scoreReviews([])));
  for (const file of ['PILOT_OFFER.md','REVIEW_PROTOCOL.md','OUTREACH_DRAFTS.md','METHODS.md','INTAKE.md']) await copyFile(path.join(ROOT,'docs/pilot',file),path.join(out,file));
  const replay = [
    "import {spawnSync} from 'node:child_process';",
    "import {readFile,mkdir} from 'node:fs/promises';",
    "import path from 'node:path';",
    "const root=process.cwd();await mkdir('replay-output');",
    "const cli=path.join(root,'node_modules/policy-lab-verification/dist/bin/policy-lab.mjs');",
    "for(const [id,expected] of [['declared-consistent',0],['overlapping-claim',2]]){",
    " const run=spawnSync(process.execPath,[cli,'readiness','--csv','cases/fictional.csv','--request','cases/'+id+'.request.json','--out','replay-output/'+id],{stdio:'inherit'});",
    " if(run.status!==expected)throw Error('Unexpected example exit code: '+id);",
    " const actual=JSON.parse(await readFile('replay-output/'+id+'/readiness.json'));",
    " const expectedReport=JSON.parse(await readFile('cases/'+id+'/readiness.json'));",
    " if(JSON.stringify(actual)!==JSON.stringify(expectedReport))throw Error('Reproduced report differs: '+id);",
    "}",
    "console.log('Both installed-package decisions reproduced exactly. Fictional inputs; no external source verification.');",''
  ].join('\n');
  await writeFile(path.join(out,'RUN_EXAMPLES.mjs'),replay);
  await writeFile(path.join(out,'README.txt'),[
    'POLICY LAB — REVIEWER KIT '+version,
    'Open index.html for the examples, local CSV demo and pilot scope.',
    'This kit contains fictional cases and an already public, anonymized, CC BY 4.0 inverter excerpt.',
    '',
    'INDEPENDENT REPLAY (Node 22, run from this extracted directory):',
    'npm install --offline --ignore-scripts ./'+packed.filename,
    'node RUN_EXAMPLES.mjs',
    'Use a fresh directory; replay-output is deliberately not overwritten.',
    '',
    'Read REVIEW_PROTOCOL.md before reviewing a case. Record baseline observations before using the tool.',
    'No outside reviewer results or sales are included. evaluation-status.json starts pending.',
    'Actual client data stays on the client-controlled machine; see INTAKE.md.',''
  ].join('\n'));
  const titles = {'declared-consistent':'A supported declared quantity','overlapping-claim':'The same export is claimed twice','published-inverter':'Generation is visible; export is unknown'};
  const cards = cases.map(c=>'<article class="card"><span class="tag">'+html(c.classification.replaceAll('_',' '))+'</span><h2>'+html(titles[c.id])+'</h2><p><strong>'+html(c.status.replaceAll('_',' '))+'</strong></p><p>'+html(c.description)+'</p>'+(c.gross_production_kwh_approximate?'<p>'+c.gross_production_kwh_approximate+' kWh approximate production; export remains unknown.</p><p><a href="PUBLIC_SOURCE_FINDING.md">Read the existing finding</a> · <a href="SOURCE_ATTRIBUTION.md">Source and attribution</a></p>':'<p><a href="cases/'+c.id+'/index.html">Read the finding</a> · <a href="cases/'+c.id+'/readiness.json">Machine result</a></p>')+'</article>').join('');
  const body = '<p class="tag">For solar-data reviewers</p><h1>A clear finding. The evidence behind it. What to request next.</h1><p>Use Policy Lab to review a declared energy quantity, identify contradictions or missing proof, and hand the calculation to a second reviewer.</p><div class="actions"><a class="button" href="demo/index.html">Try the local CSV screen</a><a class="button secondary" href="#examples">Inspect a sample review</a><a class="button secondary" href="#request">Prepare a pilot request</a></div><p class="notice">Research candidate. PASS checks consistency with supplied inputs. Meter authenticity and claim rights remain unverified. External reviewer utility and willingness to pay have not been established.</p><h2 id="examples">Three bounded examples</h2><div class="cards">'+cards+'</div><h2 id="pilot">One site. One question. A review someone else can follow.</h2><p>The proposed pilot covers supported interval-kWh data for one site and period, a source and assumptions inventory, findings, a missing-proof checklist, a replayable private output and one review revision. Your appointed domain reviewer owns professional and entitlement conclusions.</p><p><strong>Draft pilot fee: US$750</strong>, subject to scope and format agreement. This is a price experiment, not an established market price or an accepted order. No payment is collected here.</p><div class="actions"><a class="button" href="PILOT_OFFER.md">Read the scoped offer</a><a class="button secondary" href="review.html">Record a review session</a><a class="button secondary" href="INTAKE.md">How private intake works</a></div><h2 id="request">Prepare a pilot request</h2><p>Describe the format and review question first. Keep customer identifiers, meter readings and credentials out of this request. Download the brief and reply to the person who shared this kit.</p><form id="request-form"><label>Organization or team<input name="organization" required maxlength="160"></label><label>Review question<textarea name="question" required maxlength="1500"></textarea></label><label>File format and number of sites<input name="format" required maxlength="300"></label><label>Desired turnaround and budget band<input name="budget" maxlength="200"></label><button>Download pilot request</button><p id="request-status" role="status"></p></form><details><summary>Research, reproducibility and current limits</summary><p><a href="METHODS.md">Methods and limitations</a> · <a href="REVIEW_PROTOCOL.md">Reviewer protocol</a> · <a href="arithmetic-baseline.json">Arithmetic baseline</a> · <a href="manifest.json">File inventory</a></p><p>The synthetic calculations match simple arithmetic; time saved and willingness to pay remain unmeasured. This kit is a technical review aid, not an accredited audit, certificate, or issuance system.</p></details>';
  const downloadFunction = "function download(name,value){const u=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\\n'],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}";
  await writeFile(path.join(out,'index.html'),page('Policy Lab — evidence review pilot',body,downloadFunction+"document.getElementById('request-form').addEventListener('submit',e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));download('policy-lab-pilot-request.json',{schema:'policylab.pilot_request.v1',...data,raw_data_requested:false,status:'REQUEST_ONLY_NO_ORDER_OR_PAYMENT'});document.getElementById('request-status').textContent='Request downloaded. Nothing was transmitted. Send it through your agreed contact channel.';});"));
  const reviewBody = '<h1>Record an independent review</h1><p>Use the same review question and permitted input in your usual workflow and Policy Lab. Record what changed, including a useful unchanged conclusion. Complete this yourself; do not substitute an automated or coached run for an independent review.</p><p><a href="REVIEW_PROTOCOL.md">Read the protocol</a></p><form id="review"><label>Participant code (no personal name)<input name="participant_code" required></label><label>Participation<select name="participant_class"><option value="internal">Internal rehearsal</option><option value="external_professional">External domain professional, self-reported</option></select></label><label>Your role<input name="role" required></label><label>Question recorded before opening the tool<textarea name="case_question" required></textarea></label><label>Baseline elapsed seconds<input type="number" name="baseline_seconds" min="1" required></label><label>Policy Lab elapsed seconds<input type="number" name="tool_seconds" min="1" required></label><label>Do inverter production readings alone prove grid export?<select name="production_proves_export" required><option value="">Choose</option><option>yes</option><option>no</option></select></label><label>Does a Policy Lab PASS authorize a certificate?<select name="pass_authorizes_certificate" required><option value="">Choose</option><option>yes</option><option>no</option></select></label><label>Effect on your decision, missing proof or handoff<textarea name="decision_effect" required></textarea></label><label>Do you have a distinct second case you want to review?<select name="second_case_requested"><option value="false">No</option><option value="true">Yes</option></select></label><label>Problems, false holds or other notes<textarea name="notes"></textarea></label><button>Download my response</button><p id="review-status" role="status"></p></form>';
  const reviewScript=downloadFunction+"document.getElementById('review').addEventListener('submit',e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));download('policy-lab-reviewer-response.json',{schema:'policylab.reviewer_response.v1',...d,baseline_seconds:Number(d.baseline_seconds),tool_seconds:Number(d.tool_seconds),completed:true,second_case_requested:d.second_case_requested==='true'});document.getElementById('review-status').textContent='Response downloaded locally. No identity, independence or result was verified by this form.';});";
  await writeFile(path.join(out,'review.html'),page('Policy Lab — reviewer response',reviewBody,reviewScript));
  const entries = [];
  async function inventory(dir, prefix='') { for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) { const rel=prefix+entry.name; if(entry.isDirectory())await inventory(path.join(dir,entry.name),rel+'/');else{insist(entry.isFile(),'No symlinks or special files in reviewer kit');const data=await readFile(path.join(dir,entry.name));entries.push({path:rel,bytes:data.length,sha256:hash(data)});} } }
  await inventory(out);
  const revision = run('git',['rev-parse','HEAD']).trim();
  const dirty = spawnSync('git',['diff','--quiet','HEAD'],{cwd:ROOT}).status !== 0;
  await writeFile(path.join(out,'manifest.json'),json({schema:'policylab.reviewer_kit.v1',version,source_revision:revision,source_dirty:dirty,classification:'SYNTHETIC_AND_PINNED_PUBLIC_EXAMPLES_ONLY',outside_reviewers:0,revenue:'NOT_MEASURED',files:entries}));
  console.log(json({output:out,version,examples:cases.map(c=>({id:c.id,status:c.status})),external_review_status:'PENDING',package:packed.filename}));
}
const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const [command,...args]=process.argv.slice(2);
    if(command==='build'){ insist(args.length===2&&args[0]==='--out','Use build --out EMPTY_DIRECTORY');await build(args[1]); }
    else if(command==='score'){
      insist(args.length===4&&args[0]==='--responses'&&args[2]==='--out','Use score --responses ARRAY.json --out NEW_SUMMARY.json');
      const original=await readFile(args[1],'utf8');
      const summary={...scoreReviews(JSON.parse(original)),response_file_sha256:hash(original)};
      await writeFile(args[3],json(summary),{flag:'wx',mode:0o600});
      console.log('Review observations scored; no verification or revenue inferred. Existing files were not overwritten.');
    }
    else throw new Error('Use build --out EMPTY_DIRECTORY or score --responses ARRAY.json --out SUMMARY.json');
  } catch(error){console.error(error.message);process.exitCode=1;}
}

