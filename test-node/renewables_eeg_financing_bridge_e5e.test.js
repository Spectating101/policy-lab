import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {validateAccount} from '../scripts/lib/renewables_eeg_financing_bridge_e5e.mjs';
const j=async p=>JSON.parse(await readFile('docs/research/data/'+p,'utf8'));
const load=async()=>Promise.all([
 j('europe_de_2025_eeg_financing_bridge_e5e_registry.json'),
 j('europe_policy_actual_settlement_2025_e5c_registry.json'),
 j('europe_de_2025_eeg_xlsx_source_audit.json'),
]);
const clone=x=>JSON.parse(JSON.stringify(x));
test('source snapshot is the actual December 2025 four-TSO EEG account, independent of annual E5c PDF',async()=>{
 const [a,b,c]=await load();
 const out=validateAccount(a,b,c);
 assert.equal(out.period,'2025');
 assert.equal(a.source.sha256,'2430842aab15715fb3378ea0b1cf55fac2df10e6c9a404c009ec007e06662016');
 assert.notEqual(a.source.sha256,c.pdf_sha256);
 assert.equal(out.source_classification,'OFFICIAL_2025_EEG_ACCOUNT_CASHFLOW_PRIMARY_SOURCE_INDEPENDENT_OF_LATER_TECH_RECIPIENT_REPORT');
});
test('2025 full EEG account federal, marketing and OTHER actual receipt/cost residuals reconcile in exact cents',async()=>{
 const [a,b,c]=await load();
 const g=validateAccount(a,b,c).all_technology_eeg_2025;
 assert.equal(g.federal_cash_in_eur_cents,1648783945695);
 assert.equal(g.eeg_electricity_market_sales_eur_cents,225089155160);
 assert.equal(g.other_recorded_income_eur_cents,165355183225);
 assert.equal(g.cash_receipts_eur_cents,2039228284080);
 assert.equal(g.principal_support_cash_expenses_eur_cents,1851261395602);
 assert.equal(g.other_recorded_expense_eur_cents,105183871990);
 assert.equal(g.cash_expenses_eur_cents,1956445267592);
 assert.equal(g.cash_receipts_eur_cents-g.cash_expenses_eur_cents,82783016488);
});
test('every monthly signed net money flow equals monthly revenues less costs and sums to the annual',async()=>{
 const [a,b,c]=await load(), out=validateAccount(a,b,c);
 assert.equal(out.monthly.length,12);
 assert.equal(out.monthly[0].month,'2025-01');
 assert.equal(out.monthly.at(-1).month,'2025-12');
 for(const m of out.monthly) {
  assert.equal(m.total_eeg_cash_income_eur_cents-m.total_eeg_cash_expense_eur_cents,m.net_cashflow_eur_cents);
 }
 assert.equal(out.monthly.reduce((x,y)=>x+y.net_cashflow_eur_cents,0),82783016488);
});
test('opening + annual net movement = actual closing; audited previous-year corrections are separate',async()=>{
 const [a,b,c]=await load(),o=validateAccount(a,b,c).all_technology_eeg_2025;
 assert.equal(o.opening_balance_before_audit_adjustments_eur_cents,71149187906);
 assert.equal(o.closing_balance_before_audit_adjustments_eur_cents,153932204394);
 assert.equal(o.prior_year_adjustments_eur_cents,68094778);
 assert.equal(o.closing_balance_after_audit_adjustments_eur_cents,154000299172);
 assert.equal(o.opening_balance_before_audit_adjustments_eur_cents+o.net_account_movement_eur_cents,o.closing_balance_before_audit_adjustments_eur_cents);
});
test('2025 federal budget rounds to BMF 16.5bn without claiming any group taxpayer incidence',async()=>{
 const [a,b,c]=await load(),o=validateAccount(a,b,c);
 assert.match(o.bmf_rounded_cross_source_agreement,/16.5bn/);
 assert.equal(o.final_tax_incidence_measured,false);
 assert.equal(o.retail_tariff_pass_through_measured,false);
 assert.equal(o.causal_welfare_impacts_measured,false);
 assert.equal(o.cross_report_scope_gap.reconciliation_is_complete,false);
});
test('unallocated early cash-account versus later technology report residual is NOT assigned to PV or any recipient',async()=>{
 const [a,b,c]=await load(),o=validateAccount(a,b,c);
 assert.equal(o.cross_report_scope_gap.later_four_TSO_2025_all_technology_feed_in_plus_market_premium_eur_cents,1759174190820);
 assert.equal(o.cross_report_scope_gap.early_cash_outlays_minus_later_category_reports_eur_cents,92087204782);
 assert.match(o.cross_report_scope_gap.status,/UNALLOCATED/);
});
test('source, account and sign tampering is rejected instead of invented reconciliation',async()=>{
 const [a,b,c]=await load();
 const cases=[
  x=>x.source.sha256='bad',
  x=>x.monthly_keys[1]='2026-02',
  x=>x.lines.federal_government_contribution.annual_eur_cents+=100,
  x=>x.lines.all_income_total.monthly_eur_cents[0]+=100,
  x=>x.lines.monthly_net_account_movement.monthly_eur_cents[0]+=100,
  x=>x.account_opening_2024_year_end_eur_cents+=1,
  x=>x.prior_year_account_corrections_eur_cents.net_adjustment+=100,
  x=>x.e5c_annual_2025_technology_payment_context.account_primary_eeg_outlays_minus_annual_two_categories_eur_cents-=50,
  x=>x.warnings=[],
 ];
 for(const mutate of cases) {
  const corrupt=clone(a);mutate(corrupt);
  assert.throws(()=>validateAccount(corrupt,b,c));
 }
});
test('offline CLI generates documented comparative account bridge and clear welfare blockers',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'policy-e5e-offline-'));
 const r=spawnSync(process.execPath,['scripts/renewables_eeg_financing_bridge_e5e.mjs','--out='+temp],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 const j=JSON.parse(await readFile(join(temp,'eeg_financing_bridge.json'),'utf8'));
 const t=await readFile(join(temp,'eeg_financing_report.md'),'utf8');
 assert.equal(j.all_technology_eeg_2025.net_account_movement_eur_cents,82783016488);
 assert.match(t,/€?16,487,839,456.95/);
 assert.match(t,/920,872,047.82/);
 assert.match(t,/NOT an identified|NOT traced|not.*identified/i);
 assert.match(t,/not.*social.welfare|NOT.*ECONOMIC WELFARE/i);
});
