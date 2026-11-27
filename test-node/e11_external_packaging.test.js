import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {assessLocalCsv} from '../frontend/src/lib/e7ExternalAssessment.js';
const root=process.cwd();
const ctx='docs/research/data/e11_opsd_context/';
const manifest=JSON.parse(await readFile(ctx+'manifest.json','utf8'));
const excerpt=await readFile(ctx+manifest.excerpt_file);
const sha=b=>createHash('sha256').update(b).digest('hex');
test('source-pinned real 48-hour Germany grid context is not mislabeled as PV site evidence',()=>{
 assert.equal(manifest.source_sha256,'6a7f2bc571314cbf9c321cc03437691cd4be95c3a6f075e60ff99e8035c704c8');
 assert.equal(manifest.source_file_bytes,130339665);
 assert.equal(manifest.excerpt_sha256,sha(excerpt));
 assert.equal(manifest.hours,48);
 assert.equal(manifest.capacity_is_country_aggregate,true);
 assert.equal(manifest.site_nameplate_known,false);
 assert.equal(manifest.allow_e7_single_site_csv,false);
 assert.equal(manifest.legal_energy_issuance,false);
 assert.equal(manifest.source_sha_pinned,true);
 assert.equal(manifest.source_url,'https://data.open-power-system-data.org/time_series/2020-10-06/time_series_60min_singleindex.csv');
 assert.match(manifest.attribution,/Open Power System Data/);
});
test('real excerpt has 48 unique ordered UTC hours, national MW capacity and correct energy aggregation',()=>{
 const [header,...lines]=excerpt.toString('utf8').trim().split('\n');
 assert.equal(header,'utc_timestamp,DE_solar_generation_actual_MW,DE_solar_capacity_MW');
 assert.equal(lines.length,48);
 const seen=new Set();let energy=0,peak=0;
 for(let i=0;i<lines.length;i++){
  const [stamp,generation,capacity]=lines[i].split(',');
  assert.equal(stamp,new Date(Date.parse('2018-07-01T00:00:00Z')+i*3600000).toISOString().replace('.000Z','Z'));
  assert(!seen.has(stamp));seen.add(stamp);
  assert(Number(capacity)>0&&Number(generation)>=0&&Number(generation)<=Number(capacity));
  energy+=Number(generation);peak=Math.max(peak,Number(generation));
 }
 assert.equal(energy,manifest.derived_energy_mwh);
 assert.equal(peak,manifest.peak_generation_mw);
 assert.equal(Number(lines[0].split(',')[2]),manifest.capacity_at_start_mw);
});
test('aggregated MW data cannot be silently reclassified as an unsigned single site meter',async()=>{
 await assert.rejects(()=>assessLocalCsv({text:excerpt.toString('utf8'),capacityKw:5}),/window_end|generation|timestamp/i);
 const front=await readFile('frontend/public/data/opsd_de_solar_2018_07_01_02.csv');
 assert.deepEqual(front,excerpt);
});
test('portable starter includes exactly documented samples, verified attribution and reproducible example',async()=>{
 const zip='frontend/public/kits/policy-lab-evidence-check-starter.zip';
 const previous=sha(await readFile(zip));
 assert((await stat(zip)).size>3000);
 const py=['-c',[
  'import zipfile,sys',
  'p="frontend/public/kits/policy-lab-evidence-check-starter.zip"',
  'with zipfile.ZipFile(p) as z:',
  ' names=z.namelist()',
  ' assert len(names)==14 and len(set(names))==14',
  ' assert "START_HERE.md" in names and "sample-unsigned.csv" in names',
  ' assert "CROSS_SOURCE_RECONCILIATION.md" in names and "FICTIONAL-matched-utility-70pct.csv" in names and "example-assessment.json" in names and "example-brief.md" in names and "real-grid-manifest.json" in names and "real-site-inverter-hourly.csv" in names and "utility-directional-sample.csv" in names',
  ' assert b"national" in z.read("LIMITS_AND_USE.md").lower()',
  ' print(names)'
 ].join('\n')];
 let c=spawnSync('python3',py,{cwd:root,encoding:'utf8'});
 assert.equal(c.status,0,c.stderr);
 c=spawnSync('python3',['scripts/e11_package_product.py'],{cwd:root,encoding:'utf8'});
 assert.equal(c.status,0,c.stderr);
 assert.equal(sha(await readFile(zip)),previous,'starter archive must be byte-identical');
 const quickPath='frontend/public/kits/policy-lab-quickstart.zip';
 const quickSha=sha(await readFile(quickPath));
 const checked=spawnSync('python3',['-c',[
  'import zipfile',
  'with zipfile.ZipFile("frontend/public/kits/policy-lab-quickstart.zip") as z:',
  ' assert set(z.namelist()) == {"START_HERE.md","EXAMPLE_RESULT.md","FICTIONAL-sample.csv"}',
  ' assert b"FICTIONAL" in z.read("START_HERE.md")',
  ' assert b"Blocked" in z.read("EXAMPLE_RESULT.md")',
  ' assert z.read("FICTIONAL-sample.csv")==open("docs/product/e8_reviewer_packet/sample-unsigned.csv","rb").read()'
 ].join('\n')],{cwd:root,encoding:'utf8'});
 assert.equal(checked.status,0,checked.stderr);
 assert.equal(sha(await readFile(quickPath)),quickSha);
 const example=JSON.parse(await readFile('docs/product/e11_starter_kit/example-assessment.json','utf8'));
 assert.equal(example.provenance_level,'L0');
 assert.equal(example.policies[0].result,'ADMIT_WITH_LIMIT');
 assert.equal(example.policies[1].result,'BLOCKED');
 assert.equal(example.policies[2].result,'BLOCKED');
 assert.equal(example.original_objects.raw_intervals_withheld_for_privacy,true);
 const brief=await readFile('docs/product/e11_starter_kit/example-brief.md','utf8');
 assert.match(brief,/ADMIT_WITH_LIMIT/);
 assert.match(brief,/not a signed certificate|Research-only|RESEARCH SIMULATION ONLY/i);
 assert.match(brief,/not independently verified|not independently authenticated/i);
});
