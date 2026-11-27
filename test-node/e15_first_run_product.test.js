import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {identifyEnergyCsv} from '../frontend/src/lib/e15IdentifyCsv.js';

const sample=await readFile('docs/product/e8_reviewer_packet/sample-unsigned.csv','utf8');
const inverter=await readFile('docs/research/data/e12_inverter_site/site_a_2025_06_10_11.csv','utf8');
const utility=await readFile('docs/product/e11_starter_kit/utility-directional-sample.csv','utf8');

test('E15 identifies exact known schemas without guessing instrument origin or units',()=>{
 for(const [data,format] of [[sample,'csv'],[inverter,'inverter'],[utility,'utility']]){
  const r=identifyEnergyCsv(data);
  assert.equal(r.status,'detected');assert.equal(r.format,format);
  assert(r.columns.length>=4);
  assert.match(r.message,/Detected:/);
 }
});
test('E15 recognizes normal header aliases but refuses unexplained export/generation ambiguity',()=>{
 const a=identifyEnergyCsv('Interval Start,Interval End,Generation (kWh),Consumption (kWh)\n2025-01-01T00:00:00Z,2025-01-01T01:00:00Z,1,0');
 assert.equal(a.status,'detected');assert.equal(a.format,'csv');
 const b=identifyEnergyCsv('datetime_local,active_power_kw,daily_energy_kwh,cumulative_energy_kwh,window_start,window_end,export_kwh\n2025-01-01 00:00:00,1,1,1,a,b,1');
 assert.equal(b.status,'ambiguous');assert.equal(b.format,null);
 assert.match(b.message,/more than one/);
});
test('E15 rejects duplicate or unknown headers without silently choosing the generic CSV format',()=>{
 const blank=identifyEnergyCsv('');
 assert.equal(blank.status,'unknown');assert.equal(blank.format,null);
 const duplicate=identifyEnergyCsv('window_start,window_start,window_end,export_kwh\na,b,c,1');
 assert.equal(duplicate.status,'ambiguous');assert.equal(duplicate.format,null);
 const other=identifyEnergyCsv('timestamp,grid_import_mw\n2025-01-01T00:00:00Z,3');
 assert.equal(other.status,'unknown');assert.equal(other.format,null);
 const broken=identifyEnergyCsv('"unclosed,energy_kwh\n1,2');
 assert.equal(broken.status,'unknown');assert.equal(broken.format,null);
});
test('E15 returns the same intent for BOM and normalized header case/whitespace',()=>{
 const a=identifyEnergyCsv('\uFEFFWINDOW START, WINDOW END, EXPORT-KWH\n2025-01-01T00:00:00Z,2025-01-01T01:00:00Z,1\n');
 assert.equal(a.status,'detected');assert.equal(a.format,'csv');
});
