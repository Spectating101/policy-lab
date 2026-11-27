import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {validateE5f} from '../scripts/lib/renewables_eeg_adjustment_e5f.mjs';
const root='docs/research/data/';
const load=async()=>Promise.all([
 'europe_de_2025_eeg_adjustment_e5f_registry.json',
 'europe_de_2025_eeg_financing_bridge_e5e_registry.json',
 'europe_de_2025_eeg_xlsx_source_audit.json',
].map(p=>readFile(root+p,'utf8').then(JSON.parse)));
const copy=x=>JSON.parse(JSON.stringify(x));
test('E5f source records use independently pinned official original annual PDF XLSX and earlier account',async()=>{
 const [a,b,c]=await load();
 const d=validateE5f(a,b,c);
 assert.equal(d.report_sources.early_cash,b.source.sha256);
 assert.equal(d.report_sources.annual_pdf,c.pdf_sha256);
 assert.equal(d.report_sources.annual_xlsx,c.workbook_sha256);
 assert.equal(a.annual_report_source_locator.includes('row 1727'),true);
});
test('original PDF/XLSX source 2025 support categories form exact balanced subtotal with signed sanctions',async()=>{
 const [a,b,c]=await load(),x=validateE5f(a,b,c);
 assert.equal(x.recipient_annual.feed_in_plus_premium_eur_cents,1759174190820);
 assert.equal(x.recipient_annual.other_categories_net_eur_cents,-5350322028);
 assert.equal(x.recipient_annual.pre_correction_recipient_total_eur_cents,1753823868792);
 assert.equal(x.recipient_annual.prior_year_adjustment_eur_cents,25067634971);
 assert.equal(x.recipient_annual.final_adjusted_recipient_total_eur_cents,1778891503763);
 assert.equal(a.annual_initial.category_signs.penalty_claims,-1);
 assert.equal(a.prior_year_corrections.categories_eur_cents.penalty_claims,-76717575);
});
test('cash account comparison narrows old €920.87m gap but leaves €723.70m UNMATCHED',async()=>{
 const [a,b,c]=await load(),x=validateE5f(a,b,c).cash_account_difference;
 assert.equal(x.earlier_2025_main_cash_outlay_eur_cents,1851261395602);
 assert.equal(x.previous_naive_comparison_gap_eur_cents,92087204782);
 assert.equal(x.additional_amount_visible_using_adjusted_annual_report_eur_cents,19717312943);
 assert.equal(x.remaining_unmatched_accounting_difference_eur_cents,72369891839);
 assert.equal(x.transaction_level_bridge_completed,false);
 assert.equal(x.classification.startsWith('UNMATCHED_'),true);
});
test('published retrospective adjustments are not misidentified as same-year bank transfers',async()=>{
 const [a,b,c]=await load(),x=validateE5f(a,b,c);
 assert.equal(a.classification.proven_same_transaction_level_reconciliation,false);
 assert.equal(a.classification.remaining_difference_identified_recipient,'NOT_IDENTIFIED');
 assert.equal(x.recipient_of_remaining_gap_identified,false);
 assert.equal(x.final_taxpayer_incidence_measured,false);
 assert.equal(x.policy_welfare_established,false);
});
test('no hidden correction of original cash account or unit conventions',async()=>{
 const [a,b,c]=await load(),x=validateE5f(a,b,c);
 assert.equal(a.e5e_cash_account_main_outlays_eur_cents,b.lines.primary_eeg_support_outlays.annual_eur_cents);
 assert.equal(a.annual_report_data_dated,'2026-07-30');
 assert.equal(a.early_account_snapshot_as_of,'2025-12-31');
 assert.equal(x.cash_account_difference.fraction_of_naive_gap_narrowed,0.21411566);
});
test('source tampering, a category sign error or invented recipient reconciliation are rejected',async()=>{
 const [a,b,c]=await load();
 const cases=[
  x=>x.source_annual_pdf_sha256='tampered',
  x=>x.source_early_account_sha256='tampered',
  x=>x.annual_initial.categories_eur_cents.flexibility+=100,
  x=>x.prior_year_corrections.categories_eur_cents.penalty_claims=76717575,
  x=>x.prior_year_corrections.category_signs.penalty_claims=1,
  x=>x.annual_adjusted_support_total_eur_cents+=200,
  x=>x.reconciliation_arithmetic.cash_minus_adjusted_annual_eur_cents=0,
  x=>x.classification.proven_same_transaction_level_reconciliation=true,
  x=>x.classification.remaining_difference_identified_recipient='SOLAR',
  x=>x.classification.taxpayer_or_customer_welfare='OBSERVED',
 ];
 for(const mutate of cases){
  const d=copy(a);mutate(d);
  assert.throws(()=>validateE5f(d,b,c));
 }
});
test('offline replay writes a supported annual summary with remaining financial non-claims',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'policy-e5f-'));
 const run=spawnSync(process.execPath,['scripts/renewables_eeg_adjustment_e5f.mjs','--out='+tmp],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const data=JSON.parse(await readFile(join(tmp,'eeg_adjustment_crosswalk.json'),'utf8'));
 const report=await readFile(join(tmp,'eeg_adjustment_crosswalk.md'),'utf8');
 assert.equal(data.cash_account_difference.remaining_unmatched_accounting_difference_eur_cents,72369891839);
 assert.match(report,/723,698,918\.39/);
 assert.match(report,/250,676,349\.71/);
 assert.match(report,/NOT a transaction-level cash reconciliation/i);
 assert.match(report,/taxpayer/i);
});
