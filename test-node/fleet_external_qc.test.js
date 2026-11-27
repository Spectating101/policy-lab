import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile, mkdir, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'docs/examples/fleet_screen');
const CLI = path.join(ROOT, 'scripts/policy_lab_fleet_screen.mjs');
const envPython = process.env.POLICY_LAB_QC_PYTHON;

function call(sites, out, interpreter) {
  return spawnSync(process.execPath, [CLI, '--sites', sites, '--out', out, '--qc-python', interpreter],
    { cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 2e6 });
}

async function fakeBridge(tmp, { tamperHash = false, holdSite = 'SITE-01' } = {}) {
  const py = path.join(tmp, 'fake-python-executable');
  // A fake adapter verifies the CLI binding/shape checks; it is not an
  // implementation of PVAnalytics and cannot substitute for genuine integration tests.
  const src = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const siteFile = process.argv[4];
const fields = fs.readFileSync(siteFile,'utf8').trim().split(/\\r?\\n/);
const header = fields.shift().split(',');
const records = fields.map(row => Object.fromEntries(row.split(',').map((v,i)=>[header[i],v])));
const checks = status => ['PVA_TIMESTAMP_SPACING','PVA_PHYSICAL_LIMIT','PVA_DAYLIGHT_STALE'].map((id,i)=>({
 id, status: i===0 && status==='HOLD' ? 'HOLD':'PASS',
 metric: i===0 && status==='HOLD' ? 1 : 0, threshold:0,
 explanation:'Synthetic test-only external finding'
}));
const sites = records.map(row => {
 const input=fs.readFileSync(path.resolve(path.dirname(siteFile),row.file));
 const status=row.site_id===${JSON.stringify(holdSite)}?'HOLD':'PASS';
 return {site_id:row.site_id,source_sha256:crypto.createHash('sha256').update(input).digest('hex'),
         status,checks:checks(status)};
});
if(${tamperHash ? 'true' : 'false'}) sites[0].source_sha256='0'.repeat(64);
process.stdout.write(JSON.stringify({schema:'policylab.external_solar_quality.v1',
 adapter:'pvanalytics+pvlib', versions:{pvanalytics:'test-double',pvlib:'test-double'},
 configuration:{test_only:true},trust_boundary:'test only',sites}));
`;
  await writeFile(py, src, {mode:0o755});
  await chmod(py,0o755);
  return py;
}

test('missing external adapter fails rather than silently passing', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-qc-no-python-'));
  try {
    const run=call(path.join(FIX,'sites.csv'),path.join(tmp,'out'),path.join(tmp,'not-installed'));
    assert.notEqual(run.status,0);
  } finally {await rm(tmp,{recursive:true,force:true});}
});

test('valid three-check findings merge with native decisions and preserve both statuses', async () => {
  const tmp=await mkdtemp(path.join(os.tmpdir(),'policy-qc-merge-'));
  try {
    const fake=await fakeBridge(tmp);
    const out=path.join(tmp,'out');
    const run=call(path.join(FIX,'sites.csv'),out,fake);
    assert.equal(run.status,2,run.stderr); // exit 2: a site is held
    const report=JSON.parse(await readFile(path.join(out,'screen.json'),'utf8'));
    const site=report.results.find(x=>x.site_id==='SITE-01');
    assert.equal(site.native_status,'PASS');
    assert.equal(site.external_quality_status,'HOLD');
    assert.equal(site.status,'HOLD');
    assert.equal(site.data_checks.status,'findings');
    assert.equal(site.data_checks.finding_count,1);
    assert.equal(site.data_checks.run,9);
    assert.equal(site.data_checks.passed,8);
    assert.equal(site.peer_comparison.status,'passed');
    assert.equal(site.evidence.status,'sufficient');
    assert(site.checks.some(x=>x.id==='PVA_TIMESTAMP_SPACING'&&x.status==='HOLD'));
    assert.match((await readFile(path.join(out,'SCREEN_REPORT.md'),'utf8')),/External quality cross-check/);
    assert.equal(JSON.parse(await readFile(path.join(out,'qc.json'),'utf8')).sites.length,14);
  } finally {await rm(tmp,{recursive:true,force:true});}
});

test('adapter cannot supply findings bound to changed or substituted source bytes', async () => {
  const tmp=await mkdtemp(path.join(os.tmpdir(),'policy-qc-hash-'));
  try {
    const fake=await fakeBridge(tmp,{tamperHash:true});
    const out=path.join(tmp,'out');
    const run=call(path.join(FIX,'sites.csv'),out,fake);
    assert.notEqual(run.status,0);
    assert.match(run.stderr,/source mismatch/);
  } finally {await rm(tmp,{recursive:true,force:true});}
});

async function challenge(tmp, kind) {
  const files=path.join(tmp,'files');
  await mkdir(files);
  const manifest=await readFile(path.join(FIX,'sites.csv'),'utf8');
  for (let i=1;i<=14;i++) {
    const file=`SITE-${String(i).padStart(2,'0')}.csv`;
    await copyFile(path.join(FIX,'files',file),path.join(files,file));
  }
  const f=path.join(files,'SITE-01.csv');
  const lines=(await readFile(f,'utf8')).trimEnd().split('\n');
  if (kind==='missing') {
    const target=lines.findIndex(x=>x.startsWith('2012-01-08T23:30:00.000Z'));
    assert(target>=0);
    lines.splice(target,1);
  } else {
    let altered=0;
    for(let i=0;i<lines.length;i++) {
      if (/^2012-01-08T(22:|22:30|23:)|^2012-01-09T(00:|00:30|01:)/.test(lines[i])) {
        const fields=lines[i].split(',');
        if(fields[0]>='2012-01-08T22:00:00.000Z' && fields[0]<='2012-01-09T01:00:00.000Z') {
          fields[2]='0.412';
          lines[i]=fields.join(',');
          altered++;
        }
      }
    }
    assert.equal(altered,7);
  }
  await writeFile(f,lines.join('\n')+'\n');
  const manifestPath=path.join(tmp,'sites.csv');
  await writeFile(manifestPath,manifest);
  return manifestPath;
}

test('real PVAnalytics adapter holds the gap and sustained daylight flatline', {skip:!envPython}, async () => {
  for(const kind of ['missing','stale']) {
    const tmp=await mkdtemp(path.join(os.tmpdir(),`policy-qc-real-${kind}-`));
    try {
      const sites=await challenge(tmp,kind);
      const out=path.join(tmp,'out');
      const run=call(sites,out,envPython);
      assert.equal(run.status,2,run.stderr); // exit 2: a site is held
      const data=JSON.parse(await readFile(path.join(out,'screen.json'),'utf8'));
      const site=data.results.find(x=>x.site_id==='SITE-01');
      assert.equal(site.status,'HOLD');
      assert.equal(site.native_status,'HOLD');
      assert.equal(site.external_quality_status,'HOLD');
      assert(site.checks.some(x=>x.id===(kind==='missing'?'PVA_TIMESTAMP_SPACING':'PVA_DAYLIGHT_STALE')
        &&x.status==='HOLD'),`${kind}: ${JSON.stringify(site.checks)}`);
    } finally {await rm(tmp,{recursive:true,force:true});}
  }
});
