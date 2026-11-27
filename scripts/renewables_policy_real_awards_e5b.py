#!/usr/bin/env python3
"""Extract verifiable auction round and observed REER settlement facts.
Raw publisher documents must be downloaded separately and are not mirrored in git.
No finance/fiscal inference is generated from award volumes or bid prices.
"""
import argparse
from bs4 import BeautifulSoup
from pathlib import Path
import hashlib
import json
import re
import subprocess
from decimal import Decimal
from datetime import date

URLS={
 "de_ground":"https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/Ausschreibungen/Solaranlagen1/BeendeteAusschreibungen/start.html",
 "de_rooftop":"https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/Ausschreibungen/Solaranlagen2/BeendeteAusschreibungen/start.html",
 "es_jan":"https://www.miteco.gob.es/es/prensa/ultimas-noticias/2021/01/el_miteco_celebralaprimerasubastarenovabledelperiodo2020-2025par.html",
 "es_oct":"https://www.miteco.gob.es/content/dam/miteco/es/prensa/211020elmitecoadjudica3124mwderenovablesquerebajaranlafacturadelaelectricidadyfacilitaranlaaccionclimatica1_tcm30-531951.pdf",
 "omie_2025":"https://www.omie.es/sites/default/files/2026-03/informe-anual-2025_2.pdf",
}
def sha(raw):return hashlib.sha256(raw).hexdigest()
def number(text):
 t=re.sub(r"\s+","",text).replace(".","").replace(",",".")
 return float(Decimal(t))
def pdf_text(path):
 return subprocess.run(["pdftotext","-layout",str(path),"-"],check=True,capture_output=True,text=True).stdout
def normalized(text):
 return re.sub(r"\s+"," ",text).strip()
def enforce(context,pattern):
 m=re.search(pattern,context,re.IGNORECASE)
 if not m:raise ValueError("Missing published text regex: "+pattern[:130])
 return m
def extract_de(path,segment):
 soup=BeautifulSoup(path.read_bytes(),'html.parser')
 cases=[]
 for year in [2025,2026]:
  candidate=None
  for table in soup.select("table"):
   prior=table.find_previous(["h2","h3"])
   if prior and re.search(r"\b"+str(year)+r"\b",prior.get_text(" ",strip=True)):
    candidate=table;break
  if candidate is None:raise ValueError("German "+segment+" "+str(year)+" auction table missing")
  rows=[]
  for tr in candidate.select("tr"):
   t=[normalized(n.get_text(" ",strip=True)) for n in tr.find_all(["td","th"],recursive=False)]
   if len(t)>1:rows.append(t)
  def match(label):
   for row in rows:
    if label in row[0]:return row[1:]
   raise ValueError("Missing German award table row: "+label)
  months=[m for m in match("Gebotstermin") if m.strip()]
  volumes=match("Zuschlagsmenge")
  prices=match("Durchschnittlicher, mengengewichteter Zuschlagswert")
  floors=match("Niedrigster Gebotswert (mit Zuschlag)" if segment=="ground_mounted" else "Niedrigster bezuschlagter Gebotswert")
  ceilings=match("Höchster Gebotswert (mit Zuschlag)" if segment=="ground_mounted" else "Höchster bezuschlagter Gebotswert")
  winners=match("Zuschläge")
  scheme=match("Preismechanismus")
  month_numbers={"März":3,"Juli":7,"Dez":12,"Dezember":12,"Februar":2,"Juni":6,"Oktober":10}
  for i,month in enumerate(months):
   simple=month.split()[0].rstrip(".")
   mm=month_numbers.get(simple)
   if not mm:raise ValueError("Unrecognized auction month "+repr(month))
   cents=number(prices[i])
   c={
    "case_id":"DE_"+segment+"_"+str(year)+"_"+str(mm).zfill(2),
    "country":"DE","award_date":f"{year}-{mm:02d}-01",
    "technology":"solar_pv","segment":segment,
    "auction_award_price_eur_mwh":round(cents*10,2),
    "auction_average_units_original":"ct/kWh",
    "source_rounded_value_ct_kwh":cents,
    "awarded_capacity_mw":round(number(volumes[i])/1000,3),
    "winner_count":int(number(winners[i])),
    "lowest_award_eur_mwh":round(number(floors[i])*10,2),
    "highest_award_eur_mwh":round(number(ceilings[i])*10,2),
    "award_mechanism":scheme[i],
    "settlement_mechanism":"EEG sliding market premium (not modeled here)",
    "award_status":"PUBLISHED_AUCTION_RESULT_CAPACITY_NOT_EVIDENCE_OF_OPERATION",
    "publication_source":"de_ground" if segment=="ground_mounted" else "de_rooftop",
    "source_publisher":"Bundesnetzagentur",
   }
   if c["lowest_award_eur_mwh"]>c["auction_award_price_eur_mwh"] or c["auction_award_price_eur_mwh"]>c["highest_award_eur_mwh"]:
    raise ValueError("German weighted auction value outside reported bounds")
   cases.append(c)
 return cases
def extract_es_jan(path):
 text=normalized(BeautifulSoup(path.read_bytes(),'html.parser').get_text(" ",strip=True))
 enforce(text,r"24,47\s*€/MWh.+?fotovoltaica")
 # Text says 2.036 MW correspond to photovoltaic category in this Jan 2021 auction.
 enforce(text,r"2\.036\s+MW\s+corresponden\s+a\s+la\s+tecnolog[ií]a\s+fotovoltaica")
 return {"case_id":"ES_REER_SOLAR_2021_01","country":"ES","award_date":"2021-01-26","technology":"solar_pv",
  "segment":"REER_2021_01_all_PV","auction_award_price_eur_mwh":24.47,
  "auction_average_units_original":"EUR/MWh",
  "awarded_capacity_mw":2036,
  "lowest_award_eur_mwh":14.89,"highest_award_eur_mwh":28.90,
  "award_mechanism":"pay_as_bid","settlement_mechanism":"REER RD 960/2020 regulated delivery with market-price adjustment",
  "award_status":"PUBLISHED_AUCTION_RESULT_NOT_METERED_DELIVERY","publication_source":"es_jan",
  "source_publisher":"MITECO"}
def extract_es_oct(path):
 text=normalized(pdf_text(path))
 enforce(text,r"31,65\s*€/MWh\s+para\s+la\s+tecnolog[ií]a\s+fotovoltaica")
 enforce(text,r"866\s+MW\s+fotovoltaicos")
 return {"case_id":"ES_REER_SOLAR_2021_10","country":"ES","award_date":"2021-10-19","technology":"solar_pv",
  "segment":"REER_2021_10_solar_multiple_reservations",
  "auction_award_price_eur_mwh":31.65,"auction_average_units_original":"EUR/MWh",
  "awarded_capacity_mw":866,
  "lowest_award_eur_mwh":None,"highest_award_eur_mwh":None,
  "award_mechanism":"pay_as_bid","settlement_mechanism":"REER RD 960/2020 regulated delivery with market-price adjustment",
  "award_status":"PUBLISHED_AUCTION_RESULT_NOT_METERED_DELIVERY","publication_source":"es_oct",
  "source_publisher":"MITECO"}
def extract_omie(path):
 text=normalized(pdf_text(path))
 # The two amounts are in one clause on the 2025 settlements. Capture separately
 # but do not equate gross generator receipt with public fiscal expenditure.
 # Pdftotext OMIE glyph positions insert spaces inside words/digits. Cross-check visual PDF page 9.
 enforce(text,r"2025.{0,90}ingresode1\.\s*391\.881\s*€")
 enforce(text,r"335\.490\s*€")
 return {
  "year":2025,
  "settlement_start_reported":"2025-03-15",
  "producer_settlement_income_eur":1391881,
  "market_acquisition_units_allocated_deficit_eur":335490,
  "administrator":"OMIE market operator",
  "scope":"2025 actual REER settlement for participating operational installations, not all awarded capacity",
  "type":"REPORTED_ACTUAL_OPERATOR_SETTLEMENT_AGGREGATES",
  "source_publisher":"OMIE","publication_source":"omie_2025",
  "report_page_printed":7,"report_pdf_page_one_based":9,
  "fiscal_caution":"Deficit distributed across Spanish domestic acquisition units in final program; not described as direct tax-funded state expenditure.",
 }
def main():
 p=argparse.ArgumentParser()
 for key in URLS:
  p.add_argument("--"+key.replace("_","-"),required=True)
 p.add_argument("--out",required=True)
 a=p.parse_args()
 mapping={k:Path(getattr(a,k)) for k in URLS}
 for k, path in mapping.items():
  if not path.exists() or path.stat().st_size<1000:raise ValueError("Missing source file "+k)
 source={
  key:{"url":URLS[key],"source_sha256":sha(path.read_bytes()),"source_bytes":path.stat().st_size,
    "media_type":"application/pdf" if path.suffix.lower()==".pdf" else "text/html"}
  for key,path in mapping.items()
 }
 cases=extract_de(mapping["de_ground"],"ground_mounted")+extract_de(mapping["de_rooftop"],"rooftop")
 cases +=[extract_es_jan(mapping["es_jan"]),extract_es_oct(mapping["es_oct"])]
 cases.sort(key=lambda v:(v["country"],v["award_date"],v["segment"]))
 assert len(cases)==12, len(cases)
 values={"schema":"policylab.europe_real_renewables_auction_registry.e5b.v0.1",
   "as_of_date":"2026-10-19",
   "source_documents":source,
   "data_classes":["ACTUAL_PUBLISHED_AUCTION_AWARDS","ACTUAL_2025_REER_OPERATOR_SETTLEMENT","ENACTED_REIMBURSEMENT_RULES_AND_LIMITATIONS"],
   "awards":cases,"actual_settlement_es_2025":extract_omie(mapping["omie_2025"]),
   "contract_rules":{
     "DE":"EEG 2023 Annex 1 sliding market premium: for eligible new projects MP=max(0,award-applicable annual solar market value), subject to applicable eligibility and negative-price §51 rules. Not two-way symmetric CfD.",
     "ES":"RD 960/2020 Art 18/23: pay-as-bid REER remuneration has positive and negative market-price differences settled via OMIE among domestic market acquisition units; zero-or-below exemption makes certain output ineligible as auction energy.",
     "EU":"Regulation 2024/1747 Art 19d (new state-supported investment contracts from 17 July 2027; offshore hybrid exception) is prospective and distinct from these country mechanisms.",
   },
   "interpretation_limits":[
    "Germany 2025-2026 ground/rooftop auction awards and Spain 2021 REER auction awards have different cohorts, rules and sites; do not rank national technology costs by these means.",
    "German award price is not an annual producer revenue or public EEG disbursement; Spanish REER auction award is not an actual 2025 settled energy volume.",
    "The OMIE 2025 REER €1.391881m reported producer settlement income and €0.335490m deficit allocated to domestic buyers are related but not arithmetically interchangeable measures; do not fill a fictitious double entry with their difference.",
    "No observed 2025 Germany EEG total settlement amount, state transfer, PPA price or customer bill allocation has been fetched.",
    "No 2025 Spain awarded-cohort generation, per-installation delivery, spot basis, balancing or revenue has been fetched.",
    "No realized causal impacts on electricity price, consumer bills, renewable additionality, emissions or social welfare can be inferred.",
   ],
   "reproduce":"Python 3.9+ bs4 and pdftotext against original bytes at pinned URLs; recheck hashes before treating refreshed pages as same vintage",
 }
 dest=Path(a.out);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(json.dumps(values,indent=2,ensure_ascii=False)+"\n")
 print(json.dumps({"out":str(dest),"cases":len(cases),"2025_ES_reported_generator_settlement_eur":values["actual_settlement_es_2025"]["producer_settlement_income_eur"],"source_sha256":{k:v["source_sha256"] for k,v in source.items()}},indent=2))
if __name__=="__main__":main()
