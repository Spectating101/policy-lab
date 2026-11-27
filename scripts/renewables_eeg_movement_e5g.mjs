import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validateE5g} from './lib/renewables_eeg_movement_e5g.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{const m=/^--([a-z-]+)=(.+)$/.exec(x);if(!m)throw Error('Use --key=value');return[m[1],m[2]];}));
const from='docs/research/data/';
const currency=x=>Number(x).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function report(r){
 const lines=[
 '# E5g — EEG 2025 original movement data: annual entitlements versus bank cash dates',
 '',
 '**Original 2025 four-region movement records verified against the official annual 2025 EEG support categories. The records do NOT supply bank-payment posting dates; this does NOT close E5f’s €723.70 million cash/entitlement reconciliation gap.**',
 '',
 'The four transmission-system operators published multi-file ZIP packages of per-installation/remuneration EEG support rows with market-form code, support category, qualifying energy, paid support amount, amount received, and month. Their publisher specifically defines the month as the reference month of the annual market-premium entitlement when available, with zero meaning annual/unassigned. The TransnetBW raw source also has genuinely blank months, which E5g retains as an *additional* unassigned category (not silently recoded to zero).',
 '',
 '## Four-TSO original source aggregate',
 '',
 '| TSO | Published movement records | Form 2 movement premiums (€) | Official annual premium (€) | Difference (€) | Publisher input QA |',
 '|---|---:|---:|---:|---:|---|',
 ];
 for(const ts of r.by_tso){
  let qa=[];
  if(ts.extra_source_fields_rows)qa.push(ts.extra_source_fields_rows.toLocaleString('en-US')+' rows have undeclared trailing values');
  if(ts.unknown_nonzero_source_extra_rows)qa.push(ts.unknown_nonzero_source_extra_rows.toLocaleString('en-US')+' include nonzero trailing values');
  lines.push('| '+ts.operator+' | '+ts.records.toLocaleString('en-US')+' | '+currency(ts.movement_2025_market_premium_eur)+' | '+currency(ts.annual_2025_reference_premium_eur)+' | '+currency(ts.difference_eur)+' | '+(qa.join('; ')||'No undeclared fields')+' |');
 }
 lines.push('',
 'Total source rows streamed: **'+r.total_original_annual_source_rows.toLocaleString('en-US')+'**. This aggregate verification does not distribute individual installation IDs or the underlying publisher CSVs.',
 '',
 'The published source categories have five marketing forms: (1) feed-in remuneration, (2) floating market premium, (3) tenant solar, (4) fallback remuneration, and (5) other. **Form 2 annual totals are compared against the original 2025 official XLSX operator summary column C**, not against December bank outgoing cash. Differences in source values must remain visible; form 1 cannot be naively equated with all annual feed-in remuneration without inspecting qualifying fallback/other categories.',
 '',
 '## Financial reconciliation status',
 '',
 '- **Confirmed:** original 2025 support/entitlement data are independently aggregated by operator and market form, including negative and fractional energy/receipt entries, and compared with the later 2025 annual operator source.',
 '- **Confirmed:** a month code of 0 means no month-specific market-premium assignment according to the publisher; a genuinely blank month is separately preserved as UNASSIGNED_BLANK.',
 '- **NOT confirmed:** transfer posting date, payer bank statement ID, date of annual true-up under EnFG, or same-payment identity with the original December 2025 account.',
 '- **NOT confirmed:** individual beneficiary receipt, German federal budget tax incidence, retail tariff pass-through, R4 project financial returns, policy additionality or causal social welfare.',
 '- **Unmatched across E5f cash versus recipient statements:** €'+currency(r.remaining_unmatched_actual_cash_transfer_eur)+'. This amount remains fully UNALLOCATED; it must not be reported as fraud, savings or unexplained subsidy beneficiaries.',
 '',
 '## Reproduction and original primary sources',
 '',
 'Official source listing: https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen/EEG-Bewegungsdaten',
 'The four original ZIPs and source XLSX are pinned by SHA-256 in the source registry; source raw records are **not** mirrored to this repository. Original files contain site/system identifiers, which are discarded from committed derived outputs. The four archives use nonidentical headers, some extra declared network-operator columns, optional blank/zero months, and euro payment precision beyond two decimals. The parser uses original numeric precision of 0.000001 EUR and 0.001 kWh.',
 '',
 '    python3 scripts/renewables_eeg_movement_e5g.py --dir=/path/to/four-original-zips --xlsx=/path/to/2025-original-eeg.xlsx --out=/tmp/reproduce_e5g.json',
 '',
 '    npm run research:europe:eeg-movement',
 '    npm run research:europe:eeg-movement-test',
 '',
 'The offline Node validator checks all source fingerprints, market-form codes, per-TSO per-month totals, official 2025 TSO premiums and E5f non-claims. Re-running does not imply access to the operators’ nonpublic bank transfer journals. There is no new production claim or policy efficiency inference.',
 '',
 'Next gate: obtain **payment-date/counterparty-linked true-up records** from operators or statutory account reconciliations that identify the difference between actual 2025 EEG cash outlays and subsequently established support entitlements, before moving toward final customer incidence.',
 '',
 );
 return lines.join('\n');
}
try{
 const [raw,e5d,e5f]=await Promise.all([
  args.registry||from+'europe_de_2025_eeg_movement_e5g_registry.json',
  args.e5d||from+'europe_de_2025_eeg_xlsx_source_audit.json',
  args.e5f||from+'europe_de_2025_eeg_adjustment_e5f_registry.json',
 ].map(async p=>JSON.parse(await readFile(p,'utf8'))));
 const r=validateE5g(raw,e5d,e5f);
 const out=args.out||from+'europe_de_2025_eeg_movement_e5g_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'eeg_movement_reconciliation.json'),JSON.stringify(r,null,2)+'\n');
 await writeFile(join(out,'eeg_movement_report.md'),report(r).trimEnd()+'\n');
 console.log(JSON.stringify({records:r.total_original_annual_source_rows,operators:r.by_tso.length,differences:r.by_tso.map(t=>({ts:t.operator,eur:t.difference_eur})),bank_cash_reconciled:r.exact_bank_cash_reconciliation_supported,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
