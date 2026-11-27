import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {validateE5g} from '../scripts/lib/renewables_eeg_movement_e5g.mjs';
const root='docs/research/data/';
const sources=[
 'europe_de_2025_eeg_movement_e5g_registry.json',
 'europe_de_2025_eeg_xlsx_source_audit.json',
 'europe_de_2025_eeg_adjustment_e5f_registry.json'
];
const load=async()=>Promise.all(sources.map(async name=>JSON.parse(await readFile(root+name,'utf8'))));
const clone=v=>JSON.parse(JSON.stringify(v));
test('four original primary archive SHA fingerprints, full row coverage and no published site identifiers',async()=>{
 const [a,b,c]=await load(),v=validateE5g(a,b,c);
 assert.equal(v.downloaded_official_zip_archives,4);
 assert.equal(v.total_original_annual_source_rows,9318523);
 assert.equal(v.individual_installation_identifiers_published,false);
 const expected={
  '50Hertz':'9fa4da2375e1eb2581708ca9e88f0ecfe840fb8edc965560fc695f53f935abdd',
  'Amprion':'124ddd279f69430b9fd10360caab7a65187bb01fe2ac6b8db92f27b6b853ff44',
  'TenneT':'00f8324c5f44c1a45b890329fdc062d1aa7e4483895df6b8047342a56fa8724f',
  'TransnetBW':'82540f1a3fc0cea75ca806824163d538048f4e383a63ed92e28b01b3779c49f6'
 };
 for(const [ts,sha] of Object.entries(expected))assert.equal(a.all_four_tso[ts].zip_sha256,sha);
 for(const blob of Object.values(a.all_four_tso))
  assert.ok(!JSON.stringify(blob).includes('EEG_Mastr_Nr'));
});
test('reported 2025 annual market premium claims match in 3 regions, fourth differs €13.99',async()=>{
 const [a,b,c]=await load(),v=validateE5g(a,b,c);
 const d=Object.fromEntries(v.by_tso.map(x=>[x.operator,x.difference_eur]));
 assert.equal(d['50Hertz'],0);
 assert.equal(d['Amprion'],13.99);
 assert.equal(d['TenneT'],0);
 assert.equal(d['TransnetBW'],0);
 assert.ok(Math.abs(v.by_tso.reduce((s,x)=>s+x.annual_2025_reference_premium_eur,0)-8132317940.45)<0.00001);
});
test('publisher reference month 0 stays distinct from TransnetBW UNASSIGNED_BLANK',async()=>{
 const [a,b,c]=await load();
 validateE5g(a,b,c);
 let blank=0,explicit0=0;
 for(const f of Object.values(a.all_four_tso.TransnetBW.by_marketing_form)){
  assert.equal(f.reference_months.length,14);
  assert.equal(f.reference_months[13].reference_month,'UNASSIGNED_BLANK');
  blank+=f.reference_months[13].records;
  explicit0+=f.reference_months[0].records;
 }
 assert.equal(blank,1016002);
 assert.equal(explicit0,0); // TransnetBW source blanks are not implicit code 0
 assert.equal(a.blank_month_treatment.startsWith('PRESERVED_AS_SEPARATE'),true);
});
test('source technical precision and form-accounting limits retained rather than invented bank transactions',async()=>{
 const [a,b,c]=await load(),v=validateE5g(a,b,c);
 assert.equal(v.exact_bank_cash_reconciliation_supported,false);
 assert.equal(v.payment_posting_date_available,false);
 assert.equal(v.remaining_unmatched_actual_cash_transfer_eur,723698918.39);
 assert.match(a.monatsfeld_interpretation,/NOT_CASH_TRANSFER_DATE/);
 assert.equal(a.all_four_tso.Amprion.csv_member_count,14);
 assert.equal(a.all_four_tso.TenneT.csv_member_count,5);
 assert.ok(a.all_four_tso.TransnetBW.by_marketing_form['1'].reference_months.some(x=>x.reference_month==='UNASSIGNED_BLANK'&&x.records>0));
});
test('tampered source, month sums, money or false causal claim is rejected',async()=>{
 const [a,b,c]=await load();
 const patches=[
  x=>delete x.all_four_tso.TenneT,
  x=>x.original_xlsx_sha256='wrong',
  x=>x.monatsfeld_interpretation='ACTUAL_CASH_TRANSFER_DATE',
  x=>x.blank_month_treatment='BLANK_EQUALS_JANUARY',
  x=>x.all_four_tso.Amprion.by_marketing_form['2'].eeg_payments_microeur+=123000,
  x=>x.all_four_tso.TransnetBW.by_marketing_form['1'].reference_months[13].records+=10,
  x=>x.all_four_tso.TenneT.remuneration_month_is_cash_transfer_date=true,
  x=>x.all_four_tso.TransnetBW.source_url='https://example.com/bad.csv'
 ];
 for(const patch of patches){const bad=clone(a);patch(bad);assert.throws(()=>validateE5g(bad,b,c))}
});
test('offline CLI writes a reproducible research report and blocks cash/welfare inference',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'e5g-'));
 const p=spawnSync(process.execPath,['scripts/renewables_eeg_movement_e5g.mjs','--out='+dir],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
 const data=JSON.parse(await readFile(join(dir,'eeg_movement_reconciliation.json'),'utf8'));
 const md=await readFile(join(dir,'eeg_movement_report.md'),'utf8');
 assert.equal(data.total_original_annual_source_rows,9318523);
 assert.match(md,/13\.99/);
 assert.match(md,/bank.payment posting dates/i);
 assert.match(md,/UNASSIGNED_BLANK/);
 assert.match(md,/723,698,918\.39/);
});
