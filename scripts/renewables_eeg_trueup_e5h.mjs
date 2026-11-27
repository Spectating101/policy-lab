import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validateE5h} from './lib/renewables_eeg_trueup_e5h.mjs';

const args=Object.fromEntries(process.argv.slice(2).map(a=>{
 const match=/^--([a-z-]+)=(.+)$/.exec(a);if(!match)throw Error('Expected --key=value');
 return[match[1],match[2]];
}));
const N=amount=>Number(amount/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function report(v){
 const x=v.observed_2026,p=v.prior_2025_account;
 const lines=[
 '# E5h — Actual September 2026 EEG statutory settlement cash-window analysis',
 '',
 '**PRIMARY-SOURCE VERIFIED CASH ACCOUNTING. NOT a recipient-to-bank transaction reconciliation.**',
 '',
 'Two original official TSO EEG-account statements (December 2025, September 2026) were extracted directly, their PDF SHA-256 fingerprints checked, and their month-level entries validated as exact integer euro-cents. Published 9 October 2026, the later account provides **January–September 2026 only**, not a full-year 2026 result.',
 '',
 '## Legally timed settlement cash window',
 '',
 'According to [EnFG §19](https://www.gesetze-im-internet.de/enfg/__19.html), preceding-year TSO/DSO and TSO/TSO annual settlements occur by **31 August 2026** and the related settlement payment claims are due by **15 September 2026** for calendar-year 2025. EnFG §20 governs subsequent corrections and EnFG Annex 1 classifies separate account receipts and disbursements.',
 '',
 '| September 2026 observed public EEG-account category | EUR | Account-side direction |',
 '|---|---:|---|',
 '| Combined §18 clawbacks, §19 claims and §20 correction receipts | '+N(x.sept_mixed_18_19_20_cash_recoveries_eur_cents)+' | Inflow |',
 '| Payments due to corrections under §20 EnFG | '+N(x.sept_20_correction_out_eur_cents)+' | Outflow |',
 '| TSO repayments under §19 EnFG | '+N(x.sept_19_refunds_out_eur_cents)+' | Outflow |',
 '| **Net of only these three mixed categories** | **+'+N(x.sept_selected_channels_net_in_eur_cents)+'** | Derived arithmetic, NOT net 2025 settlements |',
 '',
 '**No identification:** The receipts line explicitly combines several different statutory bases, potentially encompassing different settlement or correction years. The matching payments are national four-TSO totals with no payer/payee, original year, bank posting ID or true-up invoice. The near-15-September cash surge is consistent with the statutory settlement window, but the source does **not** allocate it to the €723.70m difference between E5e/E5f accounting reports.',
 '',
 '## Actual repayment to the federal government',
 '',
 '| Observed cash/balance fact | EUR |',
 '|---|---:|',
 '| 2025 EEG account balance, original December report | '+N(p.unadjusted_2025_year_end_balance_eur_cents)+' |',
 '| 2025 audited original-balance correction | +'+N(p.original_2025_audit_correction_eur_cents)+' |',
 '| **2025 year-end audited EEG balance** | **'+N(p.audited_2025_year_end_balance_eur_cents)+'** |',
 '| **May 2026 payment by TSOs back to federal government under §§6/7** | **'+N(x.refund_to_federal_government_may_eur_cents)+'** |',
 '| May refund minus audited prior-year balance (unexplained) | +'+N(x.may_refund_less_audited_2025_balance_eur_cents)+' |',
 '',
 'Under [EnFG §6](https://www.gesetze-im-internet.de/enfg/__6.html), when the EEG account ends a year in surplus, the federal government may receive a legally defined settlement payment. The May 2026 reported payment closely resembles the prior-year audited balance, but **differs by €262,662.75**. We do not label that difference interest, a reconciliation fee or an error without an original settlement calculation or transfer note.',
 '',
 'The January–September 2026 general EEG account records **+'+N(x.january_to_september_net_account_movement_eur_cents)+' net cash movement**. Adding that to the original end-2025 account book balance yields the **reported September 2026 book balance of €'+N(x.september_book_account_balance_eur_cents)+'**, verified against the source. The audited prior-year adjustment is reported separately; do not double-count it as new 2026 income.',
 '',
 '## All-nine-month cash-account selection',
 '',
 '| Month | §18/19/20 mixed receipts € | §20 correction out € | §19 EnFG repayment out € | §6/7 federal refund out € | Total EEG account net movement € |',
 '|---|---:|---:|---:|---:|---:|',
 ...v.cash_months.map(a=>'| '+a.month+' | '+N(a.recoveries_enfg_18_19_20_income_eur_cents)+' | '+N(a.correction_enfg20_expense_eur_cents)+' | '+N(a.repayment_enfg19_expense_eur_cents)+' | '+N(a.federal_repayment_enfg6_7_expense_eur_cents)+' | '+N(a.net_cash_movement_eur_cents)+' |'),
 '',
 '## What is and is not identified',
 '',
 '- **Observed:** 2026 month-aggregated signed receipts and outgoings by statutory account category; May return to federal government; original 2025 year-end audited balance; September account cash stock.',
 '- **Derived:** selected September inflows net of outflows and May refund less audited year-end balance (neither is a true-up transaction ID).',
 '- **Not established:** countrywide operator/DSO counterparty mapping, eligibility-year matches, journal posting references, which 2026 §19/20 entries relate to **2025** or earlier, individual beneficiary payouts, final taxpayers, consumer bills, causal welfare or solar investment returns.',
 '- **Original E5f €723,698,918.39 difference:** unchanged and **unallocated**. It cannot be resolved by subtracting unrelated published aggregates.',
 '',
 '## Evidence provenance',
 '',
 'Original official sources: [Netztransparenz EEG account overview](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/Transparenzanforderungen/EEG-Konten%C3%BCbersicht) and the underlying original 2025 and Sep-2026 operator PDFs. Both original source SHA-256s are verified and their raw PDF files are not duplicated in the repository.',
 '',
 'Re-extract from original downloaded source documents:',
 '',
 '    python3 scripts/renewables_eeg_trueup_e5h.py --pdf2025=/path/dec_2025.pdf --pdf2026=/path/sep_2026.pdf --out=/tmp/e5h_reextract.json',
 '',
 'Validate original frozen source accounting and regenerate this report under Node 22:',
 '',
 '    npm run research:europe:eeg-trueup',
 '    npm run research:europe:eeg-trueup-test',
 '',
 'The [E5h settlement evidence request specification](../../EU_EEG_TRUEUP_SOURCE_REQUEST_E5H.md) lists the redacted operator/counterparty/payment metadata needed for a genuine date-and-vintage bridge. **Do not assert that such underlying records have been obtained or that any external request has been sent.**',
 '',
 'No live Power Lab/Public Lab on-chain claims, product code, investment decisions, production rollouts, license checks, or tax-beneficiary conclusions are altered or authorized.',
 ];
 return lines.join('\n');
}
try{
 const names=[
  args.registry||'docs/research/data/europe_de_2025_2026_eeg_trueup_e5h_registry.json',
  args.e5e||'docs/research/data/europe_de_2025_eeg_financing_bridge_e5e_registry.json',
  args.e5f||'docs/research/data/europe_de_2025_eeg_adjustment_e5f_registry.json',
 ];
 const [v,e5e,e5f]=await Promise.all(names.map(async p=>JSON.parse(await readFile(p,'utf8'))));
 const result=validateE5h(v,e5e,e5f);
 const out=args.out||'docs/research/data/europe_de_2025_2026_eeg_trueup_e5h_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'eeg_trueup_cash_window.json'),JSON.stringify(result,null,2)+'\n');
 await writeFile(join(out,'eeg_trueup_report.md'),report(result).trimEnd()+'\n');
 console.log(JSON.stringify({source_period:result.period,settlement_september_net_eur:result.observed_2026.sept_selected_channels_net_in_eur_cents/100,
  may_government_refund_eur:result.observed_2026.refund_to_federal_government_may_eur_cents/100,
  precise_bank_journal_match:result.entity_id_2025_to_2026_cash_journal_linked,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
