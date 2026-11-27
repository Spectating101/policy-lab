#!/usr/bin/env node
/**
 * Real Chromium smoke against the built, static Vite artifact.
 * Starts an isolated loopback preview; never changes docs/demo or main.
 * No real customer CSV. Uses published/fictional evidence only.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import axe from 'axe-core';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=4197;
const base='http://127.0.0.1:'+port+'/';
const failures=[];
let requests=[];
const timeout=20000;
const sleep=t=>new Promise(r=>setTimeout(r,t));
async function startPreview() {
 const binary=path.join(root,'frontend/node_modules/.bin/vite');
 const child=spawn(binary,['preview','--host','127.0.0.1','--port',String(port),'--strictPort'],
  {cwd:path.join(root,'frontend'),stdio:['ignore','pipe','pipe']});
 let terminal='';
 child.stdout.on('data',b=>terminal+=b);
 child.stderr.on('data',b=>terminal+=b);
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)throw Error('Preview failed '+terminal);
  try{const r=await fetch(base);if(r.ok)return child;}catch{}
  await sleep(100);
 }
 child.kill('SIGTERM');
 throw Error('Preview never became available '+terminal);
}
function safeUrl(href){
 const u=new URL(href,base);
 assert.equal(u.origin,new URL(base).origin,'not a local artifact URL: '+href);
 return u.href;
}
async function downloadText(page,label){
 const [download]=await Promise.all([
  page.waitForEvent('download',{timeout}),
  page.getByRole('button',{name:label}).click()
 ]);
 const stream=await download.createReadStream();
 let value='';
 for await (const bytes of stream)value+=bytes.toString('utf8');
 assert.ok(value.length>200,'download unexpectedly empty: '+download.suggestedFilename());
 return {name:download.suggestedFilename(),content:value};
}
async function main(){
 await readFile(path.join(root,'frontend/dist/index.html'));
 const server=await startPreview();
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:'/usr/bin/google-chrome-stable',args:['--no-sandbox']});
  const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:1360,height:900}});
  const page=await ctx.newPage();
  page.on('pageerror',e=>failures.push('JS error: '+e.message));
  page.on('request',req=>requests.push({method:req.method(),url:req.url()}));
  const response=await page.goto(base+'#check',{waitUntil:'networkidle',timeout:45000});
  assert.equal(response?.status(),200);
  await page.getByRole('heading',{name:/Know whether your energy evidence/i}).waitFor({timeout});
  async function auditA11y(tag){
   await page.addScriptTag({content:axe.source});
   const violations=await page.evaluate(async()=>(
    (await window.axe.run(document,{runOnly:{type:'tag',
      values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}))
      .violations.map(v=>({id:v.id,impact:v.impact,
       nodes:v.nodes.slice(0,2).map(n=>n.target.join(' '))}))
   ));
   assert.deepEqual(violations,[],'WCAG automated violations in '+tag);
  }
  await auditA11y('public_entry_desktop');
  const anchors=await page.locator('a[href^="./kits/"],a[href^="./data/"]').evaluateAll(
   els=>els.map(e=>e.getAttribute('href')));
  const broken=[];
  for(const link of [...new Set(anchors)]){
   const r=await ctx.request.get(safeUrl(link));
   if(!r.ok())broken.push(link+': HTTP '+r.status());
  }
  assert.deepEqual(broken,[], 'public entry has broken downloadable research links');

  // Real published case, positive limited observation and legal claim blocked.
  await page.getByRole('button',{name:/Inspect a published case/}).click();
  await page.getByLabel('Assessment outcome').waitFor({timeout});
  assert.match(await page.getByLabel('Assessment outcome').innerText(),/3 block/);
  assert.match(await page.getByLabel('Assessment outcome').innerText(),/366\.2526/);
  await auditA11y('published_result_desktop');
  const technical=await downloadText(page,'Download technical JSON');
  const parsed=JSON.parse(technical.content);
  assert.equal(parsed.exported_research_only,true);
  assert.equal(parsed.provenance_level,'L0');
  assert.equal(parsed.policies.length,3);
  assert.ok(parsed.policies.every(p=>p.result==='BLOCKED'));
  assert.equal(parsed.claim_readiness.observation_claims[0].value_kwh,366.2526);
  assert.equal(parsed.claim_readiness.energy_rights.classification,
   'BLOCKED_BY_ALL_THREE_RESEARCH_POLICIES');
  assert.equal(parsed.original_objects.raw_intervals_withheld_for_privacy,true);
  assert.equal(technical.content.includes('"intervals":['),false,'private raw intervals leaked in default JSON');
  const brief=await downloadText(page,'Download plain-language report');
  assert.match(brief.content,/366\.2526 kWh/);
  assert.match(brief.content,/NOT independently authenticated/);
  assert.ok(brief.content.includes(parsed.case_id));
  assert.ok(brief.content.includes(parsed.source_record.original_file_sha256));

  // Fictional example must not conflate simulated OPEN with certificate issuance.
  await page.getByRole('button',{name:/Choose a different starting path/}).click();
  await page.getByRole('button',{name:/Try a worked example/}).click();
  await page.getByLabel('Assessment outcome').waitFor({timeout});
  assert.match(await page.getByLabel('Assessment outcome').innerText(),/Simulation permitted/);
  assert.match(await page.getByLabel('Assessment outcome').innerText(),/not permission to issue or sell energy/);
  const fictional=JSON.parse((await downloadText(page,'Download technical JSON')).content);
  assert.ok(fictional.policies.some(p=>p.result==='ADMIT_WITH_LIMIT'));
  assert.equal(fictional.provenance_level,'L0');

  // Local authorized, synthetic CSV on real browser must get a bounded decision.
  await page.getByRole('button',{name:/Choose a different starting path/}).click();
  await page.getByRole('button',{name:/Check my data/}).click();
  const csv=[
   'window_start,window_end,generation_kwh,site_load_kwh,meter_id,quality_score',
   '2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3,1.5,FICTIONAL-TEST,0.9',
   '2025-06-01T01:00:00Z,2025-06-01T02:00:00Z,4,2,FICTIONAL-TEST,0.9',
   '2025-06-01T02:00:00Z,2025-06-01T03:00:00Z,2,1,FICTIONAL-TEST,0.9',
   ''
  ].join('\n');
  await page.locator('#e7-file').setInputFiles({name:'internal-demo.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await page.locator('#e7-capacity').fill('5');
  await page.getByRole('button',{name:/Check this evidence/}).click();
  await page.getByLabel('Assessment outcome').waitFor({timeout});
  const local=JSON.parse((await downloadText(page,'Download technical JSON')).content);
  assert.equal(local.source_record.filename,'internal-demo.csv');
  assert.equal(local.provenance_level,'L0');
  assert.equal(local.exported_research_only,true);
  assert.ok(local.policies.some(p=>p.result==='BLOCKED'));
  await auditA11y('local_result_desktop');
  await page.setViewportSize({width:390,height:844});
  await auditA11y('local_result_mobile');

  // Don't claim privacy in a hosted service if any posted data escaped loopback.
  assert.equal(requests.filter(r=>r.method==='POST').length,0,'browser sent a POST request');
  assert.deepEqual(failures,[],'browser errors');
  console.log(JSON.stringify({
   schema:'policylab.evidence_readiness_release_smoke.v1',
   status:'PASS',
   paths:['public_entry','linked_public_kit_assets','published_source_and_downloads',
    'fictional_simulation_and_download','local_synthetic_csv_and_download'],
   linked_static_artifacts_checked:[...new Set(anchors)].length,
   source_assurance:'L0',
   automated_wcag_check_passed:['public_entry_desktop','published_result_desktop','local_result_desktop','local_result_mobile'],
   no_browser_javascript_errors:true,
   no_post_requests:true,
   tested_host:'LOOPBACK_PREVIEW_NOT_PUBLIC_DEPLOYMENT'
  },null,2));
 }finally{
  await browser?.close();
  server.kill('SIGTERM');
 }
}
main().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
