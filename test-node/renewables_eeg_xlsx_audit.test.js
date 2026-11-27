import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {validateEEGWorkbookAudit} from '../scripts/lib/renewables_eeg_xlsx_audit.mjs';

const auditPath='docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json';
const registryPath='docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json';
const load=async()=>[
 JSON.parse(await readFile(auditPath,'utf8')),
 JSON.parse(await readFile(registryPath,'utf8')),
];
const clone=x=>JSON.parse(JSON.stringify(x));
test('all five official 2025 EEG solar PDF/XLSX sections are recorded with 275 checks',async()=>{
 const [audit,e5c]=await load(),s=validateEEGWorkbookAudit(audit,e5c);
 assert.equal(s.confirmed_comparison_numeric_checks,275);
 assert.equal(s.categories,5);
 assert.equal(s.regional_solar_cells_reviewed,25);
 assert.equal(audit.workbook_sheet_count,10);
 assert.equal(audit.additional_cross_tab_checks.length,5);
 assert.ok(audit.maximum_unrounded_xlsx_vs_pdf_difference<0.01);
});
test('original official XLSX and PDF primary bytes match E5c source fingerprints',async()=>{
 const [audit,e5c]=await load();
 assert.equal(audit.workbook_sha256,e5c.sources.de_tso_annual_xlsx_cross_reference.sha256);
 assert.equal(audit.pdf_sha256,e5c.sources.de_tso_annual_pdf.sha256);
 assert.equal(audit.workbook_sha256,'3a2375c45c25544ec627f2d3df72316bf7ff09f42f1d7a60a2847eb47c7746ac');
 assert.equal(audit.pdf_sha256,'a582ff7d91fce66acdf135418e760557a7765ba5a54f51c02c3c8e9ab42ae0e9');
});
test('all official EEG solar categories reconcile with the correct reporting unit',async()=>{
 const [audit,e5c]=await load(),s=validateEEGWorkbookAudit(audit,e5c);
 assert.equal(s.feed_in_solar_payment_eur,8928349025.53);
 assert.equal(s.market_premium_only_solar_eur,1776316928.14);
 assert.equal(audit.tables.find(t=>t.section==='feed_in_eligible_kwh').solar_reported_total,39078150815);
 assert.equal(audit.tables.find(t=>t.section==='market_premium_eligible_kwh').solar_reported_total,23942099936);
 assert.equal(audit.tables.find(t=>t.section==='other_direct_marketing_kwh').solar_reported_total,5885544088);
});
test('other direct marketing has separate 5.885 TWh and must not be called market premium eligible energy',async()=>{
 const [audit,e5c]=await load(),s=validateEEGWorkbookAudit(audit,e5c);
 assert.equal(s.other_direct_marketing_solar_mwh,5885544.088);
 assert.notEqual(s.other_direct_marketing_solar_mwh,audit.tables.find(t=>t.section==='market_premium_eligible_kwh').solar_reported_total/1000);
 assert.equal(s.scope_gates.claims_all_physical_solar_grid_injection,false);
 assert.equal(s.scope_gates.claims_entire_german_solar_revenue,false);
 assert.equal(s.scope_gates.claims_net_eeg_federal_budget,false);
});
test('corrupted operator cells, source hashes, and false totals are rejected',async()=>{
 const [audit,e5c]=await load();
 const mutations=[
  x=>x.validation_cells=200,
  x=>x.workbook_sha256='bad',
  x=>x.tables[0].solar_reported_total+=500,
  x=>x.tables[1].units='kWh',
  x=>x.tables[2].per_transmission_operator_solar[0].pdf_reported_solar+=2,
  x=>x.tables[4].section='market_premium_payment_eur',
  x=>x.tables[4].solar_reported_total=0,
  x=>x.scope_limitations=[],
 ];
 for(const change of mutations) {
  const altered=clone(audit);change(altered);
  assert.throws(()=>validateEEGWorkbookAudit(altered,e5c));
 }
});
test('offline CLI verifies pinned results; never claims formulas were recalculated or public financing audited',async()=>{
 const path=await mkdtemp(join(tmpdir(),'eeg-primary-xlsx-test-'));
 const run=spawnSync(process.execPath,['scripts/renewables_eeg_xlsx_audit.mjs','--out='+path],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const data=JSON.parse(await readFile(join(path,'eeg_xlsx_verification.json'),'utf8'));
 const report=await readFile(join(path,'eeg_xlsx_review_report.md'),'utf8');
 assert.equal(data.confirmed_comparison_numeric_checks,275);
 assert.match(report,/external financial certification/i);
 assert.match(report,/formula caches/i);
 assert.match(report,/other direct.market/i);
 assert.match(report,/5,885,544,088/);
});
