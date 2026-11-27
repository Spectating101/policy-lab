import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {verifyPublicDSO} from '../scripts/lib/renewables_eeg_public_dso_e5i.mjs';
const base='docs/research/data/';
const paths=['europe_de_2025_public_dso_e5i_registry.json','europe_de_2025_eeg_xlsx_source_audit.json','europe_de_2025_eeg_adjustment_e5f_registry.json'];
const load=async()=>Promise.all(paths.map(async p=>JSON.parse(await readFile(base+p,'utf8'))));
const copy=x=>JSON.parse(JSON.stringify(x));
test('all four real annual DSO row groups are present; no double counting the intermediary ÜNB subtotals',async()=>{
 const [a,b,c]=await load(),r=verifyPublicDSO(a,b,c);
 assert.equal(r.regional_dso_rows,850);
 assert.deepEqual(r.region_counts,{'50Hertz':158,Amprion:215,TenneT:350,TransnetBW:127});
 assert.equal(a.unique_dso_entities_claimed,false);
 assert.equal(a.no_double_count_ubnb_subtotal,true);
});
test('annual DSO parent support sums agree with official E5f and Amprion minor variances remain',async()=>{
 const [a,b,c]=await load(),r=verifyPublicDSO(a,b,c);
 assert.equal(r.original_annual_market_premium_eur_cents,813231794045);
 assert.equal(r.original_annual_feed_in_eur_cents,945942396775);
 assert.equal(a.published_regional_groups[1].support_categories.market_premium_eur.source_child_rows_minus_region_eur_cents,9);
 assert.equal(a.published_regional_groups[1].support_categories.feed_in_remuneration_eur.source_child_rows_minus_region_eur_cents,-3);
});
test('source accounting and privacy guards reject false bank-posting dates and duplicate group totals',async()=>{
 const [a,b,c]=await load();
 const cases=[
  x=>x.dso_rows=851,
  x=>x.original_xlsx_sha256='incorrect',
  x=>x.unique_dso_entities_claimed=true,
  x=>x.no_double_count_ubnb_subtotal=false,
  x=>x.published_regional_groups[0].intermediate_tso_subtotal_included_in_child_sum=true,
  x=>x.published_regional_groups[0].contains_bank_posting_dates=true,
  x=>x.published_regional_groups[1].support_categories.market_premium_eur.sum_published_dso_rows_eur_cents+=100,
  x=>x.published_regional_groups[1].support_categories.market_premium_eur.source_child_rows_minus_region_eur_cents=0,
 ];
 for(const mutate of cases){const x=copy(a);mutate(x);assert.throws(()=>verifyPublicDSO(x,b,c));}
});
test('review package is offline-replayable and external inquiry remains UNSENT',async()=>{
 const [a,b,c]=await load(),r=verifyPublicDSO(a,b,c);
 assert.equal(r.actual_bank_posting_dates_obtained,false);
 assert.equal(r.external_inquiry_sent,false);
 assert.equal(r.original_e5f_residual_eur_cents,72369891839);
 const dir=await mkdtemp(join(tmpdir(),'policy-e5i-'));
 const ret=spawnSync(process.execPath,['scripts/renewables_eeg_public_dso_e5i.mjs','--out='+dir],{encoding:'utf8'});
 assert.equal(ret.status,0,ret.stderr);
 const report=await readFile(join(dir,'eeg_public_dso_source_audit.md'),'utf8');
 assert.match(report,/850/);
 assert.match(report,/NOT 850 unique/i);
 assert.match(report,/€723,698,918\.39/);
 assert.match(report,/No inquiry has been sent/);
});
