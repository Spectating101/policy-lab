import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validateEEGWorkbookAudit} from './lib/renewables_eeg_xlsx_audit.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{
 const m=/^--([a-z-]+)=(.+)$/.exec(x);if(!m)throw Error('Expected --argument=value');
 return [m[1],m[2]];
}));
const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:3});
const text=(s)=>[
 '# 2025 German EEG workbook ↔ PDF: independent source reconciliation',
 '',
 '**Primary-document numerical verification, not legal or external financial certification.** Original German four-TSO annual EEG workbook (ten tabs) and its companion official PDF are separately parsed and SHA-256-verified against the same published original files frozen in E5c.',
 '',
 '- **275 numeric checks:** 200 matching XML-cached XLSX cells versus separately PDF-extracted values, 25 per-row seven-technology-to-total additions, 40 four-TSO-to-total additions, and 10 additional Annex 1h cross-tab summary references.',
 '- **5 reporting categories checked:** solar feed-in energy, solar feed-in euros, solar market premium-only euros, solar market-premium energy, and solar "other direct marketing" energy.',
 '- **5 rows per category:** 50Hertz, Amprion, TenneT, TransnetBW, and published total; seven power sources plus total for each row.',
 '- **Results:** official PDF and Excel workbook agree within published cent/kWh precision throughout.',
 '',
 '| Official 2025 category | Solar reported value | Correct unit | Original XLSX sum cell |',
 '|---|---:|---|---|',
 '| Feed-in remuneration energy | 39,078,150,815 | kWh | Anlage 1a!H11 |',
 '| Feed-in remuneration payment | €8,928,349,025.53 | EUR | Anlage 1a!H22 |',
 '| Floating market-premium payment ONLY | €1,776,316,928.14 | EUR | Anlage 1b!H12 |',
 '| Market-premium eligible energy | 23,942,099,936 | kWh | Anlage 1b!H23 |',
 '| **Other direct-marketed solar energy** (separate) | **5,885,544,088** | **kWh** | Anlage 1b!H35 |',
 '',
 '**Important new qualification:** E5c included the first two solar support-payment classes, not ALL physically generated or traded solar energy. The workbook separately identifies '+fmt(s.other_direct_marketing_solar_mwh)+' MWh in solar "other direct marketing" in 2025; that is **not another market-premium payment**. Naively adding reported volume groups also does not prove total national solar grid injection: the feed-in category can include legacy self-consumed solar remuneration, and other account systems exist.',
 '',
 'The source workbook also includes other payment schedules, previous-year corrections and an all-technology account summary. Two gross solar support categories do not therefore mechanically reconcile with federal EEG net funding, customer bills, individual site cash flows or marginal investment costs.',
 '',
 '## Reproduce with both original primary documents',
 '',
 'Use Python 3 built-in zipfile + xml.etree to read Office Open XML original cached cells without modifying or recalculating the workbook; system Poppler pdftotext to independently parse source PDF pages 1–2.',
 '',
 '    python3 scripts/renewables_eeg_xlsx_audit.py --xlsx=/path/to/eeg-jahresabrechnung_2025.xlsx --pdf=/path/to/eeg-jahresabrechnung_2025.pdf --out=/tmp/eeg_xlsx_recheck.json',
 '',
 'The source file SHA-256 is checked against the E5c registry, so it fails if either download is altered. The committed JSON audit result captures per-transmission-operator solar data, original worksheet cell IDs, numeric checks, legal/cost interpretation limits and SHA-256 hashes. It does not mirror the original publisher XLSX/PDF.',
 '',
 'The offline validation step uses the committed source fingerprint registry and audit result:',
 '',
 '    npm run research:europe:eeg-xlsx-audit',
 '    npm run research:europe:eeg-xlsx-audit-test',
 '',
 '**Evidence limits:** The XLSX contains formula caches; comparison checks published cached numerical results and direct arithmetic, but does not recalculate every XLSX formula or audit all worksheet schedules. This is a source-numerics QA, not an external forensic audit, legal licensing review, project-finance validation or proof of retail taxpayer incidence.',
 '',
 'Source: https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen',
 '',
].join('\n');
try{
 const prefix='docs/research/data';
 const [audit,e5c]=await Promise.all([
  readFile(args.audit||prefix+'/europe_de_2025_eeg_xlsx_source_audit.json','utf8'),
  readFile(args.registry||prefix+'/europe_policy_actual_settlement_2025_e5c_registry.json','utf8'),
 ]);
 const r=validateEEGWorkbookAudit(JSON.parse(audit),JSON.parse(e5c));
 const out=args.out||prefix+'/europe_eeg_xlsx_audit_outputs';
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'eeg_xlsx_verification.json'),JSON.stringify(r,null,2)+'\n');
 await writeFile(join(out,'eeg_xlsx_review_report.md'),text(r).trimEnd()+'\n');
 console.log(JSON.stringify({numeric_checks:r.confirmed_comparison_numeric_checks,solar_other_marketing_mwh:r.other_direct_marketing_solar_mwh,scope:r.source_certification,out},null,2));
}catch(err){console.error(err.stack||err.message);process.exitCode=1;}
