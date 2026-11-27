import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {assessInverterHourlyCsv} from '../frontend/src/lib/e12InverterAssessment.js';
import {assessUtilityDirectionalCsv} from '../frontend/src/lib/e12UtilityFlowAssessment.js';
import {portableE7Report} from '../frontend/src/lib/e7ExternalAssessment.js';
import embeddedInverterSample from '../frontend/src/lib/e12PublishedSample.js';
const fixture=await readFile('docs/research/data/e12_inverter_site/site_a_2025_06_10_11.csv','utf8');
const manifest=JSON.parse(await readFile('docs/research/data/e12_inverter_site/manifest.json','utf8'));
const sha=s=>createHash('sha256').update(s).digest('hex');
const utility='window_start,window_end,flow_direction,energy_wh,meter_id\n'
 +'2025-06-10T07:00:00Z,2025-06-10T08:00:00Z,export,3100,U1\n'
 +'2025-06-10T07:00:00Z,2025-06-10T08:00:00Z,import,500,U1\n'
 +'2025-06-10T08:00:00Z,2025-06-10T09:00:00Z,export,4000,U1\n'
 +'2025-06-10T08:00:00Z,2025-06-10T09:00:00Z,import,100,U1\n';
test('E12 pinned published site data remains correct and separate from certified grid export',async()=>{
 assert.equal(sha(fixture),manifest.excerpt_sha256);
 assert.equal(embeddedInverterSample,fixture,'browser-bundled sample cannot drift from pinned original');
 assert.equal(manifest.source_sha256,'4999bf6c38c679528eaf014c6ba8c8dba76e375d6313f255e8fc49d34f31a749');
 assert.equal(manifest.source_revision,'a26efb4cb001618037602e1df571b5df0cf264e6');
 assert.equal(manifest.verified_source_owner_or_meter_signature,false);
 assert.equal(manifest.measured_grid_export,false);
 assert.equal(manifest.site_load_available,false);
 const a=await assessInverterHourlyCsv({text:fixture,capacityKw:50,utcOffset:'+03:00'});
 assert.equal(a.source_record.evidence_intervals,48);
 assert.equal(a.support[0].value,462.8043);
 assert.equal(a.input_integrity_screen.same_source_counter_pair_count,32);
 assert.equal(a.source_type,'BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT');
 assert.equal(a.provenance_level,'L0');
 assert.deepEqual(a.policies.map(x=>x.result),['BLOCKED','BLOCKED','BLOCKED']);
 assert.equal(a.policies[0].blocking_rules.includes('POSITIVE_SURPLUS'),true);
 assert.equal(a.source_record.original_eligible_surplus_kwh,0);
 assert.equal(a.original_objects.evidence.intervals.every(x=>x.site_load_kwh===null&&x.export_kwh===null&&x.eligible_surplus_kwh===0),true);
 assert.equal(portableE7Report(a).original_objects.raw_intervals_withheld_for_privacy,true);
 const a2=await assessInverterHourlyCsv({text:fixture,capacityKw:50,utcOffset:'+03:00'});
 assert.deepEqual(a2.policies.map(x=>x.decision_id),a.policies.map(x=>x.decision_id));
 const served=await readFile('frontend/public/data/site_a_2025_06_10_11.csv','utf8');
 assert.equal(served,fixture);
});
test('E12 inverter rejects capacity anomalies, missing time interpretation, counter rollback and time gaps',async()=>{
 const run=(text,cap=50,offset='+03:00')=>assessInverterHourlyCsv({text,capacityKw:cap,utcOffset:offset});
 await assert.rejects(run(fixture,1),/exceeds declared nameplate/);
 await assert.rejects(run(fixture,50,''),/explicit fixed UTC offset/);
 await assert.rejects(run(fixture.replace('2025-06-10 08:00:00','2025-06-10 08:30:00')),/consecutive unique hourly/);
 await assert.rejects(run(fixture.replace('2025-06-10 09:00:00','2025-06-10 08:00:00')),/consecutive unique hourly/);
 await assert.rejects(run(fixture.replace('238617.0400','1.0000')),/lifetime energy counter moved backwards/);
 await assert.rejects(run(fixture.replace('2025-06-10 10:00:00,11.9213','2025-06-10 10:00:00,1000')),/exceeds declared nameplate/);
 await assert.rejects(run(fixture.replace('2025-06-10 10:00:00,11.9213','2025-06-10 10:00:00,')),/must not be blank/);
});
test('E12 utility signed-direction conceptual boundary: Wh to kWh, import ignored as export, source L0',async()=>{
 const a=await assessUtilityDirectionalCsv({text:utility,capacityKw:5});
 assert.equal(a.provenance_level,'L0');
 assert.equal(a.source_type,'BROWSER_LOCAL_UTILITY_DIRECTIONAL_WH');
 assert.equal(a.support[0].value,7.1);
 assert.deepEqual(a.policies.map(x=>x.result),['ADMIT_WITH_LIMIT','BLOCKED','BLOCKED']);
 assert.equal(a.native_format_screen.import_channels_present,true);
 assert.equal(a.native_format_screen.exported_interval_count,2);
 assert.equal(a.source_record.raw_native_file_sha256,sha(utility));
 assert.notEqual(a.source_record.raw_native_file_sha256,a.source_record.normalized_file_sha256);
 assert.equal(portableE7Report(a).original_objects.raw_intervals_withheld_for_privacy,true);
});
test('E12 utility direction must be explicit; import-only and duplicate export fail closed',async()=>{
 const run=text=>assessUtilityDirectionalCsv({text,capacityKw:5});
 await assert.rejects(run(utility.replace('export,3100','import,3100')),/duplicate import/);
 await assert.rejects(run(utility.replaceAll('export,','import,')),/duplicate import/);
 await assert.rejects(run(utility.replace('export,4000','generation,4000')),/exactly import or export/);
 await assert.rejects(run(utility.replace('export,4000','export,-4000')),/non-negative Wh/);
 await assert.rejects(run(utility.replace('export,4000','export,60000')),/exceeds declared/);
 await assert.rejects(run(utility.replace('export,4000,U1','export,4000,U2')),/meter identity cannot vary|multiple utility meters/);
 await assert.rejects(run(utility.replaceAll('2025-06-10T08:00:00Z,2025-06-10T09:00:00Z','2025-06-10T07:30:00Z,2025-06-10T09:00:00Z')),/overlapping/);
 await assert.rejects(run(utility.replaceAll('energy_wh','energy_kwh')),/required native Wh flow field missing/);
});
test('E12 utility import-only windows are not silently converted to zero observed export',async()=>{
 const lines=utility.trim().split('\n');
 const v=[lines[0],lines[1],lines[2],lines[4],''].join('\n');
 await assert.rejects(()=>assessUtilityDirectionalCsv({text:v,capacityKw:5}),/explicit export direction/);
});
