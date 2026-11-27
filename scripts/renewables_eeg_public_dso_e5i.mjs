import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {verifyPublicDSO} from './lib/renewables_eeg_public_dso_e5i.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(s=>{
 const m=/^--([a-z-]+)=(.+)$/.exec(s);if(!m)throw Error('Use --key=value');return[m[1],m[2]];
}));
const root='docs/research/data/';
try{
 const [v,e5d,e5f]=await Promise.all([
  args.registry||root+'europe_de_2025_public_dso_e5i_registry.json',
  root+'europe_de_2025_eeg_xlsx_source_audit.json',
  root+'europe_de_2025_eeg_adjustment_e5f_registry.json',
 ].map(async p=>JSON.parse(await readFile(p,'utf8'))));
 const audited=verifyPublicDSO(v,e5d,e5f);
 const out=args.out||root+'europe_de_2025_public_dso_e5i_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'eeg_public_dso_source_audit.json'),JSON.stringify(audited,null,2)+'\n');
 const lines=[
  '# E5i — Public 2025 EEG annual DSO settlement rows and source-access gate',
  '',
  '**Source-verified 2025 annual DSO-level support claims; no posting-date cash ledger.**',
  '',
  '| German TSO | Public DSO rows | Published cash-date evidence |',
  '|---|---:|---|',
  ...Object.entries(audited.region_counts).map(([ts,count])=>'| '+ts+' | '+count+' | None in Anlage 1h |'),
  '| **Total regional source rows** | **850** | **Not 850 unique firms** |',
  '',
  'Original 2025 EEG annual PDF/XLSX verified independently in E5d. The source sheet Anlage 1h includes each DSO/SNB line and a duplicative (ÜNB) subtotal. The regional source summaries equal Germany-wide **€9,459,423,967.75 feed-in remuneration** and **€8,132,317,940.45 market-premium payments**. Amprion has +€0.09 market-premium and −€0.03 feed-in between summing DSO rows and the published parent; do not erase these original minor differences.',
  '',
  '**Acquisition finding:** German EnFG §51(1)(2)(c) requires TSO publication of annual DSO-level settlements; EnFG §59(4) places additional source verification data with Bundesnetzagentur. The official regulator contact is Referat 618, eeg-kwkg@bnetza.de; the official four-TSO research inquiry is via https://www.netztransparenz.de/de-de/Impressum/Kontakt. This verifies contact/dataset rights but NOT that any original payment-level cash journal can be disclosed.',
  '',
  'No dated TSO/DSO 2025→2026 transfer IDs, eligibility-year mapping or counterparty bank confirmations were published in the original annual XLSX. **E5f\'s €723,698,918.39 difference remains UNALLOCATED.** The German-language TSO/regulator request drafts and legal source citations are in docs/research/EU_EEG_E5I_SOURCE_ACCESS_AND_INQUIRY.md.',
  '',
  '**No inquiry has been sent; no personal data or original DSO IDs exported; no investment or welfare claims admitted.**',
 ];
 await writeFile(join(out,'eeg_public_dso_source_audit.md'),lines.join('\n')+'\n');
 console.log(JSON.stringify({annual_dso_region_rows:audited.regional_dso_rows,bank_dates_obtained:false,request_sent:false,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
