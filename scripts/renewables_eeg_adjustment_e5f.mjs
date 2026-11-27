import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validateE5f} from './lib/renewables_eeg_adjustment_e5f.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(arg=>{const m=/^--([a-z-]+)=(.+)$/.exec(arg);if(!m)throw Error('Use --key=value');return[m[1],m[2]];}));
const D=n=>Number(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const SRC='https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen';
function report(v,r){
 const a=r.recipient_annual,c=r.cash_account_difference;
 return [
 '# E5f — Germany EEG 2025: §20 recipient adjustments versus earlier bank-account cash outlays',
 '',
 '**Official reported amounts. NOT a transaction-level cash reconciliation.** Two different reporting vintages summarize 2025 cash outlays and recipient-year support entitlements.',
 '',
 '## Complete annual recipient-side adjustment arithmetic',
 '',
 '| Annual statement category | Observed EUR |',
 '|---|---:|',
 '| Feed-in remuneration plus floating market premium | '+D(a.feed_in_plus_premium_eur_cents)+' |',
 '| Net additional support categories less deductions | '+D(a.other_categories_net_eur_cents)+' |',
 '| **Recipient-year support before retrospective corrections** | **'+D(a.pre_correction_recipient_total_eur_cents)+'** |',
 '| §20 EnFG retrospective support adjustments | +'+D(a.prior_year_adjustment_eur_cents)+' |',
 '| **Final adjusted recipient-year support** | **'+D(a.final_adjusted_recipient_total_eur_cents)+'** |',
 '',
 'Original 2025 four-TSO annual EEG PDF page 20, Excel Anlage 1h rows 864 and 1727, independently parsed and verified to the cent. Original source: '+SRC+'.',
 '',
 'The additional categories include tenant solar, flexibility, municipal participation, project-security support, penalties and avoided network fees. The corresponding retrospective corrections have their own sign convention, which is preserved.',
 '',
 '## Early account versus later corrected annual statement',
 '',
 '| Cross-publication comparison | EUR |',
 '|---|---:|',
 '| Earlier 2025 EEG bank-account principal support cash expenses | '+D(c.earlier_2025_main_cash_outlay_eur_cents)+' |',
 '| Minus simple two-category recipient annual total | −'+D(a.feed_in_plus_premium_eur_cents)+' |',
 '| **Original gap in E5e** | **'+D(c.previous_naive_comparison_gap_eur_cents)+'** |',
 '| Extra amount visible with full adjusted annual recipient statement | −'+D(c.additional_amount_visible_using_adjusted_annual_report_eur_cents)+' |',
 '| **Unmatched amount between the two published account totals** | **'+D(c.remaining_unmatched_accounting_difference_eur_cents)+'** |',
 '',
 'The apparent difference narrows by '+(c.fraction_of_naive_gap_narrowed*100).toFixed(2)+'% after replacing the incomplete two-category denominator with the actual adjusted annual total. This comparison is **arithmetic only**: the amount narrowing the difference has not been traced to the identical earlier-year bank transfers.',
 '',
 'The original 2025 EEG account was published January 2026; the recipient-year EEG report was compiled from 30 July 2026 audit notes and published September 2026. German EnFG [§19](https://www.gesetze-im-internet.de/enfg/__19.html) and [§20](https://www.gesetze-im-internet.de/enfg/__20.html) establish distinct annual reconciliation and later adjustment procedures. Different publication cutoff, cash/entitlement timing and recipients prevent asserting an exact transaction bridge.',
 '',
 '**STOP:** The EUR '+D(c.remaining_unmatched_accounting_difference_eur_cents)+' remaining difference is NOT proven fraud, spending on a named generator, public cash savings or an amount specifically attributable to PV support. It is an accounting-scope/period gap until individual remittances and adjustment schedules are reconciled.',
 '',
 '## Reproduction',
 '',
 'Original annual PDF/XLSX and E5e cash-source hashes are verified against frozen publisher digests. The full source PDFs and workbook are not copied into Git. Run:',
 '',
 '    python3 scripts/renewables_eeg_adjustment_e5f.py --annual-pdf=/path/annual_2025.pdf --annual-xlsx=/path/annual_2025.xlsx --out=/tmp/reextracted_e5f.json',
 '',
 '    npm run research:europe:eeg-adjustment',
 '    npm run research:europe:eeg-adjustment-test',
 '',
 'This report does not establish taxpayer or income-group tax incidence, final electricity-bill pass-through, actual solar project ROI, social welfare, a missing-beneficiary identity or eligibility of any Policy Lab R4 claim. Continue only with source-backed individual payment references, correction timing and federal budget titles.',
 '',
 ].join('\n');
}
try{
 const files=[args.registry||'docs/research/data/europe_de_2025_eeg_adjustment_e5f_registry.json',
 args.e5e||'docs/research/data/europe_de_2025_eeg_financing_bridge_e5e_registry.json',
 args.e5d||'docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json'];
 const [a,b,c]=await Promise.all(files.map(p=>readFile(p,'utf8').then(JSON.parse)));
 const r=validateE5f(a,b,c),out=args.out||'docs/research/data/europe_de_2025_eeg_adjustment_e5f_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'eeg_adjustment_crosswalk.json'),JSON.stringify(r,null,2)+'\n');
 await writeFile(join(out,'eeg_adjustment_crosswalk.md'),report(a,r).trimEnd()+'\n');
 console.log(JSON.stringify({adjusted_eur:r.recipient_annual.final_adjusted_recipient_total_eur_cents/100,
  original_gap_eur:r.cash_account_difference.previous_naive_comparison_gap_eur_cents/100,
  still_unmatched_eur:r.cash_account_difference.remaining_unmatched_accounting_difference_eur_cents/100,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
