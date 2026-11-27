import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validateAccount} from './lib/renewables_eeg_financing_bridge_e5e.mjs';
const options=Object.fromEntries(process.argv.slice(2).map(x=>{
 const m=/^--([a-z-]+)=(.+)$/.exec(x);
 if(!m)throw Error('Use --key=value');
 return [m[1],m[2]];
}));
const F=(v)=>Number(v/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function makeReport(x) {
 const a=x.all_technology_eeg_2025;
 const y=x.cross_report_scope_gap;
 return [
 '# E5e — Germany EEG 2025: federal financing and cash-account bridge',
 '',
 '**OFFICIAL ACCOUNTING EVIDENCE, NOT A RECONCILIATION OF INDIVIDUAL TAXPAYERS OR ECONOMIC WELFARE.**',
 '',
 'The German 4-TSO statement for the **EEG EnFG account as of 31 December 2025** was published on 12 January 2026. The underlying account statement records each 2025 monthly entry and one calendar-year total. This is a **cash-timing account for all EEG technologies**, not E5c\'s later feed-in/market-premium category report, new PV plant ROI or Germany\'s national physical solar generation.',
 '',
 '## Actual full EEG account movements in 2025',
 '',
 '| Account line | Observed 2025 amount EUR | Source / accounting interpretation |',
 '|---|---:|---|',
 '| Federal payments to four TSOs under EnFG | '+F(a.federal_cash_in_eur_cents)+' | Income, financing from federal budget (all EEG technologies) |',
 '| Proceeds from EEG electricity marketing | '+F(a.eeg_electricity_market_sales_eur_cents)+' | Electricity sales via TSO balancing/market arrangement |',
 '| All other account income categories (residual) | '+F(a.other_recorded_income_eur_cents)+' | Derived difference; no constituent category allocation claimed |',
 '| **Total EEG income** | **'+F(a.cash_receipts_eur_cents)+'** | Operator source published monthly/annual receipts |',
 '| Main EEG support outlays | '+F(a.principal_support_cash_expenses_eur_cents)+' | Main cash outgoings under EEG §19/§50 and transitional provisions |',
 '| All other EEG account expense categories (residual) | '+F(a.other_recorded_expense_eur_cents)+' | Derived difference, includes other operating/settlement cost lines |',
 '| **Total EEG expense** | **'+F(a.cash_expenses_eur_cents)+'** | Operator source published monthly/annual expense |',
 '| **2025 net account movement** | **+'+F(a.net_account_movement_eur_cents)+'** | Total income minus total expense, not fiscal profit |',
 '',
 'Every 2025 month individually satisfies **reported revenue minus expense = net account movement**, and every monthly column is summed and checked against the separately printed annual total at one-cent tolerance. All EUR arithmetic uses integer cents throughout.',
 '',
 '## Bank balance and corrections: do not call these annual taxpayer savings',
 '',
 '| Balance | EUR |',
 '|---|---:|',
 '| Account opening, as originally recorded at 31 Dec 2024 | '+F(a.opening_balance_before_audit_adjustments_eur_cents)+' |',
 '| Add 2025 net cash-account movement | +'+F(a.net_account_movement_eur_cents)+' |',
 '| **Closing 31 Dec 2025 before prior-year review correction** | **'+F(a.closing_balance_before_audit_adjustments_eur_cents)+'** |',
 '| Prior-year account-review net adjustment (not 2025 operations) | +'+F(a.prior_year_adjustments_eur_cents)+' |',
 '| **Published closing after adjustments** | **'+F(a.closing_balance_after_audit_adjustments_eur_cents)+'** |',
 '',
 'The additional EUR '+F(a.prior_year_adjustments_eur_cents)+' prior-year adjustment is computed from the two separately published correction-column entries, and must NOT be silently added to or subtracted from generator funding in 2025. The larger end balance is a **bank account stock**, not profit, unspent tax relief or a social-welfare calculation.',
 '',
 '## Cross-source: what reconciles and what is NOT yet an allocation',
 '',
 'The German Federal Finance Ministry\'s preliminary 2025 budget result described **EUR 16.5 billion of all-technology EEG payments** from the core federal budget. The operator source reports a much more precise **EUR '+F(a.federal_cash_in_eur_cents)+'** federal cash transfer to the EEG account, which rounds to EUR 16.5 billion. This is a genuine **independent source-alignment on the same fiscal channel and year**, though it does not by itself independently audit federal budget title-level disbursements. Finance Ministry: https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2026/01/Inhalte/Kapitel-2-Analysen/2-1-abschluss-bundeshaushalt-ktf-svik-2025.html',
 '',
 'Separately, the operator 2025 calendar-year EEG financing account shows **EUR '+F(y.early_2025_EEG_account_principal_support_outlays_eur_cents)+' in principal §19/§50-related support cash expenses**. The later published official 2025 generation/payments annual statement, verified independently as PDF and XLSX in E5d, reports **EUR '+F(y.later_four_TSO_2025_all_technology_feed_in_plus_market_premium_eur_cents)+' in all-technology feed-in remuneration plus market-premium categories**. Difference: **EUR '+F(y.early_cash_outlays_minus_later_category_reports_eur_cents)+'**, marked as **UNALLOCATED DIFFERENT ACCOUNTING BASIS / REPORTING VINTAGE / CATEGORY COVERAGE**. We have NOT traced individual recipient receipts or historical corrections for that difference. Do NOT assign it to PV, bureaucracy, financing losses, non-EEG recipients or errors.',
 '',
 'Germany E5c\'s **solar-only** payments (€8.928bn feed-in and €1.776bn premium) cover a narrower category than either all-technology line. Their sum €10.705bn does not equal annual net German EEG federal budget costs and cannot be compared directly to Spain\'s small 2025 REER operator allocations as a cross-country efficiency measure.',
 '',
 '## Month-by-month audited EEG account movements',
 '',
 '| Month | Federal inflow EUR | EEG electricity marketing EUR | Total receipts EUR | Principal support EUR | Total expense EUR | Net account movement EUR |',
 '|---|---:|---:|---:|---:|---:|---:|',
 ...x.monthly.map(m=>'| '+m.month+' | '+F(m.federal_receipts_eur_cents)+' | '+F(m.electricity_market_sales_eur_cents)+' | '+F(m.total_eeg_cash_income_eur_cents)+' | '+F(m.direct_eeg_support_outflow_eur_cents)+' | '+F(m.total_eeg_cash_expense_eur_cents)+' | '+F(m.net_cashflow_eur_cents)+' |'),
 '',
 '## Evidence contract and replication',
 '',
 'Official account: https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/Transparenzanforderungen/EEG-Konten%C3%BCbersicht',
 'Official original 2025 PDF: https://www.netztransparenz.de/cdn/files/a8bfef12-df90-47bd-d485-08dea9a89783/aktuelle_daten_zu_den_einnahmen-_und_ausgabenpositionen_nach_enfg_ivm_%20eeg_dezember_2025.pdf',
 '',
 'The source page itself cautions that figures reflect information recorded through the respective month-end and does not guarantee absolute accuracy. It is a January-2026 published account snapshot, not the same publication date as September-2026 E5c final annual operator report. Source PDF SHA-256: '+x.primary_source_sha256,
 '',
 'The original PDF is **not redistributed**. Its frozen PDF digest, 12-month account entries and signed corrections are in the derived research registry; Python script verifies the exact publisher document digest and the financial accounts. Node scripts test all monthly and annual arithmetic offline without internet access. Original source extraction:',
 '',
 '    python3 scripts/renewables_eeg_financing_bridge_e5e.py --pdf=/path/to/2025-eeg-account.pdf --out=/tmp/e5e_check.json',
 '',
 'Offline replay:',
 '',
 '    npm run research:europe:eeg-financing',
 '    npm run research:europe:eeg-financing-test',
 '',
 '**Not claimed:** final income-tax incidence, federal borrowing incidence, electricity retail pass-through, solar-only federal budget expenditure, policy efficiency, consumer welfare, CO2 additionality, or financing-project bankability. A further official budget-title and account transaction reconciliation may reduce the unallocated residual, but inventing it from two totals would be invalid.',
 '',
 ].join('\n');
}
try {
 const sourcePath=options.registry||'docs/research/data/europe_de_2025_eeg_financing_bridge_e5e_registry.json';
 const e5cPath=options.e5c||'docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json';
 const e5dPath=options.e5d||'docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json';
 const [raw,pdf,xlsx]=await Promise.all([sourcePath,e5cPath,e5dPath].map(p=>readFile(p,'utf8')));
 const result=validateAccount(JSON.parse(raw),JSON.parse(pdf),JSON.parse(xlsx));
 const out=options.out||'docs/research/data/europe_de_2025_eeg_financing_bridge_e5e_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'eeg_financing_bridge.json'),JSON.stringify(result,null,2)+'\n');
 await writeFile(join(out,'eeg_financing_report.md'),makeReport(result).trimEnd()+'\n');
 console.log(JSON.stringify({year:result.period,federal_eur:result.all_technology_eeg_2025.federal_cash_in_eur_cents/100,annual_account_net_movement_eur:result.all_technology_eeg_2025.net_account_movement_eur_cents/100,account_scope_difference_eur:result.cross_report_scope_gap.early_cash_outlays_minus_later_category_reports_eur_cents/100,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
