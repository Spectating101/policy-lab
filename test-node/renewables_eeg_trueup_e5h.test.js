import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {validateE5h} from '../scripts/lib/renewables_eeg_trueup_e5h.mjs';
const D='docs/research/data/';
const load=async()=>Promise.all([
 'europe_de_2025_2026_eeg_trueup_e5h_registry.json',
 'europe_de_2025_eeg_financing_bridge_e5e_registry.json',
 'europe_de_2025_eeg_adjustment_e5f_registry.json',
].map(async p=>JSON.parse(await readFile(D+p,'utf8'))));
const copy=v=>JSON.parse(JSON.stringify(v));
test('2025 and 2026 original TSO cash-statement fingerprints, time windows and §19 deadlines are explicit',async()=>{
 const [a,b,c]=await load(),v=validateE5h(a,b,c);
 assert.equal(v.reported_months,9);
 assert.equal(v.original_primary_sources.cash2025,b.source.sha256);
 assert.equal(v.original_primary_sources.cash2026,'e03caf908a70db67f4399a7d5e8f94c1a2093a0927c6c7abe54133b702ff00fd');
 assert.equal(v.legal_deadlines.year_end_2025_accounts,'2026-08-31');
 assert.equal(v.legal_deadlines.trueup_claim_payment,'2026-09-15');
});
test('September gross §18/§19/§20 receipts and two distinct §19/§20 expense categories remain separate',async()=>{
 const [a,b,c]=await load(),v=validateE5h(a,b,c),r=v.observed_2026;
 assert.equal(r.sept_mixed_18_19_20_cash_recoveries_eur_cents,125187678953);
 assert.equal(r.sept_20_correction_out_eur_cents,27313607585);
 assert.equal(r.sept_19_refunds_out_eur_cents,54393928000);
 assert.equal(r.sept_selected_channels_net_in_eur_cents,43480143368);
 assert.equal(v.entity_id_2025_to_2026_cash_journal_linked,false);
});
test('§6 repayment to government observed in May, but not exactly equal to year-end audited EEG balance',async()=>{
 const [a,b,c]=await load(),v=validateE5h(a,b,c);
 assert.equal(v.observed_2026.refund_to_federal_government_may_eur_cents,154026565447);
 assert.equal(v.prior_2025_account.audited_2025_year_end_balance_eur_cents,154000299172);
 assert.equal(v.observed_2026.may_refund_less_audited_2025_balance_eur_cents,26266275);
 assert.equal(a.entries.federal_repayment_enfg6_7_expense.monthly_eur_cents.filter(Boolean).length,1);
});
test('nine 2026 cash months reconcile independently to Sep bank stock; Oct-Dec omitted as unobserved',async()=>{
 const [a,b,c]=await load(),v=validateE5h(a,b,c);
 assert.equal(v.cash_months.length,9);
 for(const x of v.cash_months)
  assert.equal(x.total_income_eur_cents-x.total_expense_eur_cents,x.net_cash_movement_eur_cents);
 assert.equal(v.observed_2026.january_to_september_net_account_movement_eur_cents,76970050160);
 assert.equal(v.observed_2026.september_book_account_balance_eur_cents,230902254554);
 assert.equal(v.observed_2026.january_to_september_net_account_movement_eur_cents+v.prior_2025_account.unadjusted_2025_year_end_balance_eur_cents,230902254554);
 for(const x of Object.values(a.entries))assert.deepEqual(x.monthly_eur_cents.slice(9),[0,0,0]);
});
test('2025 annual cash account settlement category totals are independently checked against 2026 report source',async()=>{
 const [a,b,c]=await load(),v=validateE5h(a,b,c);
 assert.equal(a.prior_2025_account_selected_channels_eur_cents.recoveries_enfg_18_19_20_income,129337176293);
 assert.equal(a.prior_2025_account_selected_channels_eur_cents.correction_enfg20_expense,20163372376);
 assert.equal(a.prior_2025_account_selected_channels_eur_cents.repayment_enfg19_expense,35311378854);
 assert.equal(v.original_unmatched_2025_cash_vs_2026_entitlement_year_eur_cents,72369891839);
 assert.equal(v.cash_receiver_tax_incidence_derived,false);
 assert.equal(v.causal_policy_effect_derived,false);
});
test('tampered money, month, source, fiscal scope or invented cash-to-beneficiary match is rejected',async()=>{
 const [a,b,c]=await load();
 const mutate=[
  x=>x.source2026.sha256='not-real',
  x=>x.legal_timing.payment_claim_due_date='2026-08-01',
  x=>x.entries.recoveries_enfg_18_19_20_income.monthly_eur_cents[8]+=100,
  x=>x.entries.net_cash_movement.monthly_eur_cents[3]+=100,
  x=>x.entries.total_income.monthly_eur_cents[9]=1,
  x=>x.actual_may_2026_federal_remittance_eur_cents+=200,
  x=>x.may_remittance_minus_audited_2025_year_end_balance_eur_cents=0,
  x=>x.actual_september_2026_settlement_related_eur_cents.NO_CAUSAL_ASSIGNMENT_TO_2025=false,
  x=>x.underlying_transfer_reconciliation_completed=true,
  x=>x.remaining_e5f_cash_to_entitlement_gap_eur_cents=0,
 ];
 for(const change of mutate){
  const corrupted=copy(a);change(corrupted);
  assert.throws(()=>validateE5h(corrupted,b,c));
 }
});
test('offline report remains explicit about missing counterparty journal and tax incidence',async()=>{
 const output=await mkdtemp(join(tmpdir(),'policy-e5h-'));
 const run=spawnSync(process.execPath,['scripts/renewables_eeg_trueup_e5h.mjs','--out='+output],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const j=JSON.parse(await readFile(join(output,'eeg_trueup_cash_window.json'),'utf8'));
 const md=await readFile(join(output,'eeg_trueup_report.md'),'utf8');
 assert.equal(j.observed_2026.sept_selected_channels_net_in_eur_cents,43480143368);
 assert.match(md,/1,540,265,654\.47/);
 assert.match(md,/262,662\.75/);
 assert.match(md,/723,698,918\.39/);
 assert.match(md,/NOT a recipient-to-bank transaction reconciliation/i);
 assert.match(md,/E5h settlement evidence request specification/);
});
