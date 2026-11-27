import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {summarizeE5C} from './lib/renewables_policy_real_settlement_e5c.mjs';
const opts=Object.fromEntries(process.argv.slice(2).map(a=>{
 const m=/^--([a-z-]+)=(.+)$/.exec(a);if(!m)throw Error('Use --key=value');
 return [m[1],m[2]];
}));
const money=(x,d=2)=>Number(x).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:d});
function report(x) {
 const g=x.germany_solar_2025,s=x.spain_reer_2025;
 const lines=[
 '# E5c — Actual 2025 renewable-support settlement accounting in Germany and Spain',
 '',
 '**Accounting evidence, not a normalized policy efficiency ranking.** Both sets of published inputs are for 2025, but the two renewable support stocks, underlying generators, legal contracts and first-paying counterparties differ radically. Spain REER began settling its first operating participants in March 2025; Germany EEG includes legacy cohorts spanning many years. No project/country-level causal social-welfare ranking can be constructed from these programme totals.',
 '',
 '## Germany: verified four-transmission-operator solar EEG 2025 annual accounts',
 '',
 '| Germany reported 2025 category | Solar eligible reported MWh | Annual payments EUR | Derived payment divided by eligible MWh (EUR/MWh) |',
 '|---|---:|---:|---:|',
 '| Feed-in remuneration / Einspeisevergütung | '+money(g.feed_in_eligible_energy_mwh,3)+' | '+money(g.feed_in_payment_eur)+' | '+money(g.feed_in_average_remuneration_eur_per_eligible_mwh)+' |',
 '| Floating market premium / Marktprämie | '+money(g.market_premium_eligible_energy_mwh,3)+' | '+money(g.market_premium_payment_eur)+' | '+money(g.market_premium_average_only_eur_per_eligible_mwh)+' |',
 '| Sum of these **two gross category totals** | '+money(g.two_reported_categories_energy_mwh,3)+' | '+money(g.two_reported_categories_solar_total_eur)+' | **Not a homogeneous scheme average** |',
 '',
 'Primary source: four German transmission-system operators, [EEG-Jahresabrechnung 2025, released 4 September 2026](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen). Report original PDF Anlage 1.1, pages **1–2**. All four reporting regions add to each **Summe**. The feed-in category includes historical subsidy vintages and even qualifying pre-2012 own-consumption remuneration. **€228.47/MWh is not a new solar plant LCOE, market capture price or marginal government financing cost**; it divides one legacy-mixed payment category by the electricity attributed to that category. Likewise the €74.19/MWh market premium is **only the premium**, not generator gross sale proceeds or project all-in price.',
 '',
 'Separate federal-budget financing evidence: the German Federal Finance Ministry [preliminary 2025 federal accounts](https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2026/01/Inhalte/Kapitel-2-Analysen/2-1-abschluss-bundeshaushalt-ktf-svik-2025.html) describes **approximately €16.5 billion in EEG support financing through the federal core budget** in 2025. This is **all EEG**, not the above solar-only categorization; it is a rounded, preliminary fiscal cash figure, not a verified reconciliation of each support category. Federal core-budget financing was adopted from January 2025, following the abolition of the EEG consumer levy starting in 2023. No arithmetic subtraction between the two categories and federal allocation is warranted.',
 '',
 '## Spain: real OMIE 2025 REER monthly settlements',
 '',
 '| Month | REER auction-energy MWh | Price-exempt energy MWh | Total settled energy MWh | Producer REER receipts EUR | Domestic acquiring-unit net allocation EUR | OMIE unit burden €/MWh of acquiring demand |',
 '|---|---:|---:|---:|---:|---:|---:|',
 ];
 for(const m of x.monthly_spain)
  lines.push('| '+m.month+' | '+money(m.auction_eligible_energy_mwh,0)+' | '+money(m.market_exempt_energy_mwh,0)+
   ' | '+money(m.settled_total_energy_mwh,0)+' | '+money(m.generator_receipt_eur,0)+
   ' | '+money(m.acquisition_allocation_eur,0)+' | '+money(m.quoted_demand_burden_eur_mwh,6)+' |');
 lines.push('| **2025 reported annual** | **'+money(s.auction_energy_mwh,0)+'** | **'+money(s.price_exempt_energy_mwh,0)+
  '** | **'+money(s.total_settled_energy_mwh,0)+'** | **'+money(s.producer_reer_income_eur,0)+
  '** | **-'+money(s.acquisition_unit_allocated_deficit_eur,0)+'** | **'+money(s.reported_burden_eur_per_acquisition_mwh,6)+'** |',
 '',
 'Primary source: [OMIE 2025 Annual Electricity Market Report](https://www.omie.es/sites/default/files/2026-03/informe-anual-2025_2.pdf), section **4.5**, PDF **page 37** (printed page 35). REER was first settled for registered operating plants **15 March 2025**. The relevant producer receipt in the report is a **market-operator REER settlement income**, not those plants’ total physical electricity-sale proceeds. Negative acquisition allocation means a **deficit allocated to domestic electricity purchasing units**; December is a positive acquisition-unit allocation rather than a deficit.',
 '',
 'Important number-label distinction: **'+money(s.reported_burden_eur_per_acquisition_mwh,6)+
  ' EUR/MWh** is allocated over **'+money(s.acquiring_unit_apportionment_energy_mwh,0)+' MWh of domestic acquiring-unit demand**, NOT just '+money(s.total_settled_energy_mwh,0)+
  ' MWh of REER scheme producer energy. It is not a directly observed household surcharge, and dividing producer income by acquisition volume or 2021 awarded MW would mix distinct numerators/denominators.',
 '',
 'The source table prints monthly EUR/MWh, MWh and EUR as rounded values. Therefore the monthly producer receipts add up **EUR 1 higher** than annual published receipts, and monthly total settled energy adds up **1 MWh higher** than annual published MWh. The annual report values are authoritative; there is no inferred correction to any individual month.',
 '',
 '## Comparison: the 2025 financial incidence we actually know',
 '',
 '| Accounting / institutional dimension | Germany EEG (2025) | Spain REER (2025) |',
 '|---|---|---|',
 '| Who qualifies | Broad accumulated EEG eligible fleet, including older solar cohorts | New REER registered operating participant subset starting March |',
 '| Observed euro flow | Solar feed-in remuneration and market premiums in four TSO annual accounts | Operator REER participant settlement income and acquiring-unit allocation |',
 '| Financing channel documented | Federal core budget supports *all* EEG, approximately €16.5bn provisional 2025 | OMIE deficit initially allocated to Spanish domestic electricity acquisition units |',
 '| Direct-to-household or vulnerable-customer effect | **Not observed** | **Not observed** |',
 '| Same-energy-year analysis | Both use 2025 annual reporting | Both use 2025 annual reporting |',
 '| Safe efficiency ranking | **No**: mixed legacy cohorts, mixed energy categories and fiscal/payment timing | **No**: narrow just-starting REER cohort and distinct tariff pass-through |',
 '',
 '## What cannot yet be inferred',
 '',
 '- It is **incorrect** to state that German solar costs society €228/MWh or that Spain has a superior renewable incentive at €0.001771/MWh. Those values have fundamentally different denominators and financial scopes.',
 '- It is **incorrect** to interpret Spain REER €335,490 acquiring-unit allocation as direct state tax financing. It is also incorrect to treat German 2025 €16.5bn federal EEG financing as the same accounting category as the solar-only gross payment sum €10.70bn.',
 '- Observed receipts do not reveal full generator investment returns, plant-level PPA settlement, system cost, the counterfactual without support, induced extra renewable capacity, avoided emissions, balancing costs, congestion, final electricity bills or tax burden by income group.',
 '- Germany 2025 PV auctions from E5b are **capacity awards**; do not treat the MW awarded during 2025 as the same assets receiving all the historical 2025 solar EEG payments. Spain’s 2021 REER auctions likewise do not cover all the 2025 operating cohort without a verified commissioning ledger.',
 '',
 '## Reproduce, provenance and next independent research gate',
 '',
 'The original four-TSO 2025 annual PDF, accompanying XLSX and OMIE 2025 annual PDF are downloaded separately from official sources. We commit the derived 2025 primary-source data, source URLs and SHA-256 digests—not the full copyrighted PDFs/XLSX. The [E5c frozen registry](../europe_policy_actual_settlement_2025_e5c_registry.json) records source file digests, exact figures and a verbatim month-by-month table transcription. [Reproducibility script](../../../../scripts/renewables_policy_real_settlement_e5c.py) extracts the German **Summe** categories from the PDF and validates the Spanish PDF table numeric anchors, monthly sum checks, unit-cost denominator and rounding exceptions. Some columns in OMIE\'s PDF suffer glyph extraction interleaving, so **manual table transcription is disclosed; full automatic PDF row extraction is not asserted**.',
 '',
 'With Node.js 22: npm run research:europe:real-settlement and npm run research:europe:real-settlement-test. Python extraction command is in docs/research/EU_REAL_SETTLEMENT_E5C.md.',
 '',
 'The next gate is the actual retail/pass-through layer: matched final customers and tax incidence, German EEG core-budget account-to-category audit reconciliation, Spanish supplier acquisition-unit remittance / retail pass-through, matched operating installations and asset yield, and actual month-by-month eligibility references. No impact/causal model is claimed.',
 '',
 );
 return lines.join('\n');
}
try {
 const p=opts.registry||'docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json';
 const v=JSON.parse(await readFile(p,'utf8'));
 const out=opts.out||'docs/research/data/europe_policy_actual_settlement_2025_e5c_outputs';
 const summary=summarizeE5C(v);
 await mkdir(out,{recursive:true});
 await writeFile(join(out,'e5c_account_reconciliation.json'),JSON.stringify(summary,null,2)+'\n');
 await writeFile(join(out,'e5c_actual_settlement_report.md'),report(summary));
 console.log(JSON.stringify({
  DE_solar_2025_2025_categories_eur:summary.germany_solar_2025.two_reported_categories_solar_total_eur,
  ES_reer_2025_settled_energy_mwh:summary.spain_reer_2025.total_settled_energy_mwh,
  ES_reer_2025_acquiring_unit_deficit_eur:summary.spain_reer_2025.acquisition_unit_allocated_deficit_eur,
  Spain_2025_months:summary.monthly_spain.length,out},null,2));
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
