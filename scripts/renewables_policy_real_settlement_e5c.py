#!/usr/bin/env python3
"""E5c: independently extract DE 2025 solar EEG support categories from original
TSO PDF, and verify hand-transcribed OMIE 2025 REER monthly PDF table against
source PDF numbers and published annual aggregates. Original PDFs not mirrored.

Do not convert German gross incentive-category payments into federal EEG account
outlay, or Spanish acquisition-unit allocations into tax expenditure.
"""
import argparse
import hashlib
import json
import re
import subprocess
from decimal import Decimal
from pathlib import Path

DE_PDF_URL="https://www.netztransparenz.de/cdn/files/9abb3231-4e50-4b9f-29c9-08defc51206b/eeg-jahresabrechnung%202025.pdf"
DE_XLSX_URL="https://www.netztransparenz.de/cdn/files/d55eae5e-0666-4d99-3224-08df0cdbcfe1/eeg-jahresabrechnung%202025.xlsx"
OMIE_URL="https://www.omie.es/sites/default/files/2026-03/informe-anual-2025_2.pdf"
BMF_URL="https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2026/01/Inhalte/Kapitel-2-Analysen/2-1-abschluss-bundeshaushalt-ktf-svik-2025.html"
MONTHS=["Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
# Original OMIE PDF p37 (0-based page36), Section 4.5. Integers are printed
# rounded to nearest MWh/EUR; row sums can differ from annual totals by 1.
# Key order: receipts EUR, auction-energy MWh, price-exempt MWh,
# total eligible+exempt energy MWh, exempt-price market periods,
# domestic acquisition unit surplus/deficit (positive/negative sign as printed),
# total demand apportionment MWh, quoted EUR/MWh burden.
OMIE_MONTHLY=[
("Mar",35922,715,308,1024,72,-23343,11188908,0.002086),
("Apr",62521,1239,568,1806,170,-42072,17158517,0.002452),
("May",44663,941,991,1932,269,-34224,18365853,0.001863),
("Jun",231758,4409,575,4984,86,-13922,20133074,0.000692),
("Jul",288216,5223,298,5522,30,-43468,22279709,0.001951),
("Aug",230576,4441,461,4902,57,-62554,20818276,0.003005),
("Sep",162012,3116,425,3541,66,-71315,19474713,0.003662),
("Oct",159298,3023,155,3178,107,-20656,19166190,0.001078),
("Nov",93018,1761,124,1886,72,-37409,19577240,0.001911),
("Dec",83898,1565,12,1576,0,13473,21280994,-0.000633),
]
OMIE_PUBLISHED_TOTAL={
 "producer_receipts_eur":1391881,
 "auction_energy_mwh":26433,
 "price_exempt_energy_mwh":3917,
 "total_settled_energy_mwh":30350,
 "price_exempt_market_periods":929,
 "domestic_acquisition_allocation_eur":-335490,
 "domestic_acquisition_eligible_demand_mwh":189443474,
 "reported_unit_burden_eur_mwh":0.001771,
}
def sha(path):
 h=hashlib.sha256()
 with path.open("rb") as f:
  for block in iter(lambda:f.read(1<<20),b""):h.update(block)
 return h.hexdigest()
def pdftotext(path,first,last):
 return subprocess.run(["pdftotext","-f",str(first),"-l",str(last),"-layout",str(path),"-"],
    capture_output=True,text=True,check=True).stdout
def parse_german_money(x):
 return float(Decimal(x.replace(".","").replace(",",".")))
def parse_german_int(x):
 return int(x.replace(".",""))
def germany(pdf):
 txt=pdftotext(pdf,1,2)
 rows=re.findall(r"^Summe\s+([^\n]+)$",txt,flags=re.M)
 if len(rows)!=5:raise ValueError("Expected five 2025 TSO Summe rows: two feed-in and three direct marketing tables")
 rows=rows[:4]
 parsed=[re.findall(r"\d[\d.,]*",r) for r in rows]
 if any(len(r)!=8 for r in parsed):raise ValueError("Unexpected German 2025 TSO PDF totals schema")
 if "Solare" not in txt or "Marktprämie in Euro" not in txt or "Einspeisevergütungen in Euro" not in txt:
  raise ValueError("German operator source headings absent")
 feed_vol=parse_german_int(parsed[0][-2])
 feed_eur=parse_german_money(parsed[1][-2])
 prem_eur=parse_german_money(parsed[2][-2])
 prem_vol=parse_german_int(parsed[3][-2])
 all_feed_eur=parse_german_money(parsed[1][-1])
 all_prem_eur=parse_german_money(parsed[2][-1])
 # Freeze these as source anchors to avoid a changed file being silently treated
 # as an identical fiscal/asset-report reference.
 if (feed_vol,round(feed_eur,2),round(prem_eur,2),prem_vol)!=(
    39078150815,8928349025.53,1776316928.14,23942099936):
  raise ValueError("German 2025 solar values differ from source; investigate a new source vintage")
 return {
  "period":"2025","currency":"EUR",
  "feed_in":{
   "solar_electricity_kwh":feed_vol,
   "solar_feed_in_remuneration_eur":feed_eur,
   "all_renewables_feed_in_remuneration_eur":all_feed_eur,
   "table":"EEG-Jahresabrechnung 2025, Anlage 1.1, PDF p1",
  },
  "market_premium":{
   "solar_electricity_kwh":prem_vol,
   "solar_market_premium_eur":prem_eur,
   "all_renewables_market_premium_eur":all_prem_eur,
   "table":"EEG-Jahresabrechnung 2025, Anlage 1.1, PDF p2",
  },
  "source_classification":"OFFICIAL_FOUR_TSO_2025_EEG_REMUNERATION_AND_ELIGIBLE_QUANTITIES",
  "accounting_boundary":"Feed-in payments and floating premiums are gross support category values, NOT total EEG federal-budget outlay or guaranteed private revenues",
 }
def spain(pdf):
 page=pdftotext(pdf,37,37)
 flat=re.sub(r"\s+","",page)
 # Glyph positioning in OMIE annual PDF can insert spaces *inside* numbers and
 # accented headings. Anchors verify characteristic annual monthly table totals.
 for needle in ["26.433","3.917","335.490","189.443.474","1.391.881"]:
  if needle not in flat:raise ValueError("OMIE table missing annual total "+needle)
 entries=[]
 for (mon,inc,auc,exempt,total,periods,alloc,demand,rate) in OMIE_MONTHLY:
  entries.append({"month":"2025-"+str(MONTHS.index(mon)+3).zfill(2),
   "producer_income_eur":inc,"auction_energy_mwh":auc,
   "market_exempt_energy_mwh":exempt,"total_settled_energy_mwh":total,
   "market_exemption_periods":periods,
   "acquisition_unit_allocation_eur":alloc,
   "acquisition_demand_mwh":demand,"reported_unit_cost_eur_mwh":rate})
 keys={"producer_receipts_eur":"producer_income_eur","auction_energy_mwh":"auction_energy_mwh",
  "price_exempt_energy_mwh":"market_exempt_energy_mwh",
  "total_settled_energy_mwh":"total_settled_energy_mwh",
  "price_exempt_market_periods":"market_exemption_periods",
  "domestic_acquisition_allocation_eur":"acquisition_unit_allocation_eur",
  "domestic_acquisition_eligible_demand_mwh":"acquisition_demand_mwh"}
 sums={name:sum(x[k] for x in entries) for name,k in keys.items()}
 for name,n in sums.items():
  published=OMIE_PUBLISHED_TOTAL[name]
  if abs(n-published)>(1 if name in ["producer_receipts_eur","total_settled_energy_mwh"] else 0):
   raise ValueError("OMIE annual monthly reconciliation failed for "+name)
 for r in entries:
  if abs(r["market_exempt_energy_mwh"]+r["auction_energy_mwh"]-r["total_settled_energy_mwh"])>1:
   raise ValueError("OMIE printed per-month MWh totals cannot reconcile")
  expected=-r["acquisition_unit_allocation_eur"]/r["acquisition_demand_mwh"]
  if abs(expected-r["reported_unit_cost_eur_mwh"])>1e-6:
   raise ValueError("OMIE unit burden and allocation inconsistent")
 return {"source_classification":"REPORTED_OBSERVED_2025_OMIE_REER_OPERATOR_SETTLEMENT_WITH_ROUNDED_MONTHLY_VALUES",
  "months":entries,"annual_reported":OMIE_PUBLISHED_TOTAL,
  "sum_of_rounded_monthly_values":sums,
  "rounding_caveat":"2025 month-level producer incomes sum EUR1 above annual, monthly total MWh sum 1 above annual; recorded table round-off, NOT corrected or allocated",
  "table":"OMIE Informe anual 2025 §4.5, PDF p37 (printed p35)",
  "recipient_scope":"Registered REER plants in operation and Spanish domestic market acquisition units, NOT final households or all renewable generators"}
def main():
 a=argparse.ArgumentParser()
 a.add_argument("--german-pdf",required=True)
 a.add_argument("--spanish-pdf",required=True)
 a.add_argument("--german-xlsx",required=False)
 a.add_argument("--out",required=True)
 args=a.parse_args()
 de=Path(args.german_pdf);es=Path(args.spanish_pdf)
 if not (de.is_file() and es.is_file()):raise ValueError("Primary PDFs required for repeatable source extraction")
 src={
  "de_tso_annual_pdf":{"uri":DE_PDF_URL,"sha256":sha(de),"source_bytes":de.stat().st_size,"published":"2026-09-04"},
  "es_omie_annual_pdf":{"uri":OMIE_URL,"sha256":sha(es),"source_bytes":es.stat().st_size,"published":"2026-03"},
 }
 if args.german_xlsx:
  x=Path(args.german_xlsx)
  src["de_tso_annual_xlsx_cross_reference"]={"uri":DE_XLSX_URL,"sha256":sha(x),"source_bytes":x.stat().st_size,
   "extraction_role":"source fingerprint cross-reference only; figures extracted from PDF, not XLSX"}
 out={"schema":"policylab.europe_2025_actual_support_settlements_e5c.v0.1",
  "frozen_as_of":"2026-10-19","sources":src,
  "germany_eeg_annual_accounts_2025":germany(de),
  "spain_reer_annual_settlement_2025":spain(es),
  "germany_federal_budget_2025":{
   "published_rounded_all_renewables_eeg_subsidy_billion_eur":16.5,
   "source_url":BMF_URL,
   "source_classification":"OFFICIAL_BMF_PRELIMINARY_2025_BUDGET_REPORT_ROUNDED_NOT_PDF_EXTRACTED_HERE",
   "financing":"2025 federal core budget funds EEG; historical consumer EEG levy abolished starting 2023",
   "no_arithmetic_bridge_to_tso":"Do not subtract 2025 solar gross support categories from federal funding to infer other technologies' shares or calculate double-entry balance"},
  "classification_constraints":[
   "Same calendar year 2025, but Germany EEG encompasses a mature multi-cohort support stock, while Spain REER reports a newly active, narrow operating cohort from March 2025",
   "Germany 2025 solar feed-in tariff/payment includes legacy/self-consumption payments; market-premium volumes and remuneration are distinct; combining supported-category totals is not equal to total German solar industry revenue",
   "Spain REER auction eligible energy and exempt energy have different settlement eligibility; annual rounded values may not sum exactly from 10 monthly rounded rows",
   "Germany EEG federal budget funding is distinct from gross payment categories; Spain REER deficit charged to domestic acquisition units is not automatically Spain tax-funded expenditure or household bill burden",
   "Ratio EUR/MWh can be computed only within each accounting category with its own eligible volume; never compare PV 2025 Germany cohort to Spain 2025 REER operating projects as matched technologies",
   "No final-consumer tax or retail pass-through, levelized cost, investment ROI, causality or policy welfare evidenced",
  ]}
 outpath=Path(args.out);outpath.parent.mkdir(parents=True,exist_ok=True)
 outpath.write_text(json.dumps(out,indent=2,ensure_ascii=False)+"\n")
 print(json.dumps({"source_hashes":{k:v["sha256"] for k,v in src.items()},
   "DE_solar_feed_in_eur":out["germany_eeg_annual_accounts_2025"]["feed_in"]["solar_feed_in_remuneration_eur"],
   "DE_solar_market_premium_eur":out["germany_eeg_annual_accounts_2025"]["market_premium"]["solar_market_premium_eur"],
   "ES_monthly_rows":len(out["spain_reer_annual_settlement_2025"]["months"]),
   "ES_2025_deficit_eur":out["spain_reer_annual_settlement_2025"]["annual_reported"]["domestic_acquisition_allocation_eur"]},indent=2))
if __name__=="__main__":main()
