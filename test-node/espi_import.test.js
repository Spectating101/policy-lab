import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMPORTER = path.join(ROOT, 'scripts/policy_lab_espi_import.py');
const READINESS = path.join(ROOT, 'scripts/policy_lab_readiness.mjs');
const START = 1762000000; // 2025 UTC, synthetic
const NS = 'http://naesb.org/espi';
const HOST = 'https://fictional-meter.invalid/registry';
const A = HOST + '/ReadingType/';
const M = HOST + '/MeterReading/';

function entry({name, body, self, up, related}) {
  return `<entry>
    ${self ? `<link rel="self" href="${self}"/>` : ''}
    ${up ? `<link rel="up" href="${up}"/>` : ''}
    ${related ? `<link rel="related" href="${related}"/>` : ''}
    <content><espi:${name}>${body}</espi:${name}></content>
  </entry>`;
}

function channel({id=1, direction='1', uom='72', multiplier='0',
  durations=[900,900], values=[300,200], base=START}) {
  const t=entry({name:'ReadingType',self:A+id,body:`
    <espi:commodity>1</espi:commodity>
    <espi:accumulationBehaviour>4</espi:accumulationBehaviour>
    <espi:flowDirection>${direction}</espi:flowDirection>
    <espi:kind>12</espi:kind>
    <espi:dataQualifier>12</espi:dataQualifier>
    <espi:uom>${uom}</espi:uom>
    <espi:powerOfTenMultiplier>${multiplier}</espi:powerOfTenMultiplier>
    <espi:intervalLength>900</espi:intervalLength>`});
  const m=entry({name:'MeterReading',self:M+id,related:A+id,body:''});
  let at=base;
  const readings=values.map((val,i)=>{
    const period=`<espi:timePeriod><espi:start>${at}</espi:start>
      <espi:duration>${durations[i]}</espi:duration></espi:timePeriod>`;
    at+=durations[i];
    return `<espi:IntervalReading>${period}<espi:value>${val}</espi:value></espi:IntervalReading>`;
  }).join('');
  const b=entry({name:'IntervalBlock',up:M+id+'/IntervalBlock',body:readings});
  return t+m+b;
}
function feed(...parts) {
  return `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="${NS}">
  ${parts.join('')} </feed>`;
}
function execute(cmd,args) {
  return spawnSync(cmd,args,{cwd:ROOT,encoding:'utf8',timeout:25000,maxBuffer:2e6});
}
const runImporter=(file,out)=>execute('python3',[IMPORTER,'--xml',file,'--out',out]);
const load=(f)=>readFile(f,'utf8').then(JSON.parse);
const validRequest=(kwh,first,last)=>({
  claim:{basis:'export',kwh,period_start:first,period_end:last,
    purpose:'SYNTHETIC_RESEARCH_NO_CERTIFICATE'},
  site:{capacity_kw:5,commissioning_date:'2020-01-01T00:00:00Z',
    grid_connection_date:'2020-01-01T00:00:00Z',permit_reference:'fictional',
    capacity_evidence_reference:'fictional'},
  other_claims:[],
  independent_records:[{kind:'claimant_declared_not_independent',
    period_start:first,period_end:last,export_kwh:kwh}],
});

test('realistic two-channel ESPI XML keeps import and export separate, with source authority missing', async()=>{
  const t=await mkdtemp(path.join(os.tmpdir(),'policy-espi-two-channel-'));
  try {
    const source=path.join(t,'source.xml');
    await writeFile(source,feed(channel({id:1,direction:'1',values:[300,200]}),
      channel({id:2,direction:'19',values:[150,220]})));
    const out=path.join(t,'parsed');
    const run=runImporter(source,out);
    assert.equal(run.status,0,run.stderr);
    const r=await load(path.join(out,'IMPORT_REPORT.json'));
    assert.equal(r.channels.length,2);
    assert.equal(r.channels[0].direction,'grid_import');
    assert.equal(r.channels[0].total_kwh,'0.5');
    assert.equal(r.channels[1].direction,'grid_export');
    assert.equal(r.channels[1].total_kwh,'0.37');
    assert.equal(r.source_authenticated_by_original_utility,false);
    assert.equal(r.certificate_or_grid_export_right_verified,false);

    const importCSV=path.join(out,r.channels[0].relative_csv);
    const importClaim=execute(process.execPath,[READINESS,
      '--csv',importCSV,'--request',path.join(ROOT,'examples/readiness/request-self-use-ready.json'),
      '--source-report',path.join(out,'IMPORT_REPORT.json')]);
    assert.notEqual(importClaim.status,0);
    assert.match(importClaim.stderr,/grid import\/consumption must not be used as solar export/i);

    const exportCSV=path.join(out,r.channels[1].relative_csv);
    const claimed=validRequest(.37,r.channels[1].start,r.channels[1].end);
    const req=path.join(t,'request.json');
    await writeFile(req,JSON.stringify(claimed));
    const assessed=execute(process.execPath,[READINESS,'--csv',exportCSV,'--request',req,
      '--source-report',path.join(out,'IMPORT_REPORT.json'),'--out',path.join(t,'decision')]);
    assert.equal(assessed.status,3,assessed.stderr); // exit 3: missing evidence
    const result=await load(path.join(t,'decision/readiness.json'));
    assert.equal(result.status,'MISSING_EVIDENCE');
    assert.equal(result.checks.find(x=>x.id==='ESPI_SOURCE_AUTHORITY')?.status,'MISSING_EVIDENCE');
    assert.equal(result.checks.find(x=>x.id==='CLAIM_WITHIN_FILE')?.status,'PASS');
    assert.match(result.checks.find(x=>x.id==='ESPI_SOURCE_AUTHORITY').explanation,/not been independently authenticated/);

    // A claimant-edited manifest cannot promote a local import to a trusted utility.
    const forgedReport = path.join(out, 'FORGED_IMPORT_REPORT.json');
    await writeFile(forgedReport, JSON.stringify({...r,
      source_authenticated_by_original_utility:true}));
    const forged = execute(process.execPath,[READINESS,'--csv',exportCSV,'--request',req,
      '--source-report',forgedReport]);
    assert.notEqual(forged.status,0);
    assert.match(forged.stderr,/invalid or unsupported ESPI source report/);

    await writeFile(exportCSV,(await readFile(exportCSV,'utf8')).replace('0.15','0.99'));
    const altered=execute(process.execPath,[READINESS,'--csv',exportCSV,'--request',req,
      '--source-report',path.join(out,'IMPORT_REPORT.json')]);
    assert.notEqual(altered.status,0);
    assert.match(altered.stderr,/does not match the supplied CSV bytes/);
  } finally {await rm(t,{recursive:true,force:true});}
});

test('malformed/unsupported ESPI sources fail closed before producing an output', async()=>{
  const t=await mkdtemp(path.join(os.tmpdir(),'policy-espi-errors-'));
  try {
    const good=feed(channel({}));
    const variants=[
      ['netDirection',good.replace('<espi:flowDirection>1</espi:flowDirection>',
        '<espi:flowDirection>4</espi:flowDirection>'),/net\/unknown flow direction/],
      ['wrongUnit',good.replace('<espi:uom>72</espi:uom>','<espi:uom>38</espi:uom>'),/only Wh unit/],
      ['unhandledQuality',good.replace('</espi:ReadingType>', '<espi:defaultQuality>17</espi:defaultQuality></espi:ReadingType>'),/defaultQuality/],
      ['wrongOrigin',good.replace('https://fictional-meter.invalid/registry/MeterReading/1/IntervalBlock', 'https://unrelated-custodian.invalid/registry/MeterReading/1/IntervalBlock'),/absent MeterReading/],
      ['accumulation',good.replace('<espi:accumulationBehaviour>4</espi:accumulationBehaviour>',
        '<espi:accumulationBehaviour>1</espi:accumulationBehaviour>'),/delta-energy/],
      ['missingPeriod',good.replace('<espi:duration>900</espi:duration>',''),/timePeriod.duration/],
      ['overlap',feed(channel({durations:[900,0]})),/timePeriod.duration/],
      ['unsafeDoctype','<!DOCTYPE feed [<!ENTITY attack "abc">]>'+good,/DOCTYPE\/ENTITY/],
      ['badXml',good.replace('</feed>','</not-feed>'),/malformed XML/],
    ];
    for(const [label,xml,pattern] of variants){
      const source=path.join(t,label+'.xml');const out=path.join(t,label+'-out');
      await writeFile(source,xml);
      const run=runImporter(source,out);
      assert.notEqual(run.status,0,label+': '+run.stdout);
      assert.match(run.stderr,pattern,label);
    }
  } finally {await rm(t,{recursive:true,force:true});}
});

test('unverified XML metadata direction can be changed: importer never upgrades it to authenticated truth',async()=>{
  const t=await mkdtemp(path.join(os.tmpdir(),'policy-espi-metadata-'));
  try {
    for(const direction of ['1','19']){
      const source=path.join(t,'sample-'+direction+'.xml');
      const out=path.join(t,'converted-'+direction);
      await writeFile(source,feed(channel({direction})));
      const p=runImporter(source,out);
      assert.equal(p.status,0,p.stderr);
      const report=await load(path.join(out,'IMPORT_REPORT.json'));
      assert.equal(report.channels[0].direction,direction==='1'?'grid_import':'grid_export');
      assert.equal(report.source_authenticated_by_original_utility,false);
      assert.equal(report.customer_consent_or_api_authorization_verified,false);
    }
  } finally {await rm(t,{recursive:true,force:true});}
});

test('official Green Button Alliance sample remains import-only at 216 hourly intervals', {
  skip:!process.env.POLICY_LAB_ESPI_OFFICIAL_SAMPLE
},async()=>{
  const t=await mkdtemp(path.join(os.tmpdir(),'policy-espi-official-'));
  try{
    const run=runImporter(process.env.POLICY_LAB_ESPI_OFFICIAL_SAMPLE,path.join(t,'out'));
    assert.equal(run.status,0,run.stderr);
    const r=await load(path.join(t,'out/IMPORT_REPORT.json'));
    assert.equal(r.channels.length,1);
    assert.equal(r.channels[0].direction,'grid_import');
    assert.equal(r.channels[0].reading_count,216);
    assert.equal(r.channels[0].total_kwh,'199.563');
    assert.equal(r.source_file_sha256,
      '18e54b8b1ebdfa2f249a97ee602362ca95ba8dd0d030cba236c39e945259c7fb');
  }finally {await rm(t,{recursive:true,force:true});}
});
