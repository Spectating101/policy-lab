#!/usr/bin/env python3
"""E5f independently reads official 2025 EEG recipient annual PDF page 20
and XLSX Anlage 1h rows 864 and 1727, contrasting E5e signed cash-account
report without misidentifying unmatched transactions.

Original PDF/XLSX/German EEG source hashes MUST match previously frozen E5d
and E5e primary-source manifests. Values are exact integer EUR cents.
"""
import argparse
from decimal import Decimal,ROUND_HALF_UP
import hashlib
import json
from pathlib import Path
import re
import subprocess
import importlib.util
SCRIPT=Path(__file__).with_name("renewables_eeg_xlsx_audit.py")
NAMES=["feed_in_remuneration","market_premium","tenant_solar","flexibility",
       "municipal_participation","project_security","penalty_claims","avoided_grid_fees"]
SIGNS=[1,1,1,1,1,1,-1,-1]
EARLY_E5E_EXPECTED=1851261395602
BASE_EXPECTED=1753823868792
CORRECTION_EXPECTED=25067634971
ADJUSTED_EXPECTED=1778891503763
def check(x,msg):
 if not x:raise ValueError(msg)
def cents(x):
 return int((Decimal(str(x))*100).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
def source_sha(path):
 return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def pdf_text(path,page):
 return subprocess.run(["pdftotext","-f",str(page),"-l",str(page),"-layout",str(path),"-"],
     capture_output=True,check=True,text=True).stdout
def euro_string_to_cents(x):
 return cents(x.replace(".","").replace(",","."))
def extract_pdf_rows(path):
 text=pdf_text(path,20)
 check("Zusammenfassung der Einspeisevergütungen" in text and "Zwischenergebnis" in text,
       "Not original EEG annual accounting summary page 20")
 check("Nachträgliche" in text and "Korrekturen" in text,
       "Original EEG §20 correction source text absent")
 rows=[r.split() for r in text.splitlines() if re.match(r"^\s*Summe\s+",r)]
 check(len(rows)==2,"Expected two unambiguous totals in official annual PDF page 20")
 base=[euro_string_to_cents(x) for x in rows[0][1:]]
 correction=[euro_string_to_cents(x) for x in rows[1][1:]]
 check(len(base)==9 and len(correction)==10,
       "Official PDF summary category count not 8+subtotal / 8+subtotal+adjusted")
 return base,correction
def get_excel_rows(path):
 spec=importlib.util.spec_from_file_location("e5d_primary_workbook_parser",SCRIPT)
 module=importlib.util.module_from_spec(spec)
 spec.loader.exec_module(module)
 cells=module.excel_to_cell_dict(path)["Anlage 1h"]
 def row(n,columns):
  result=[]
  for col in columns:
   c=cells.get(col+str(n))
   check(c and c.get("cached") is not None,"Required worksheet cached cell missing: "+col+str(n))
   result.append(cents(c["cached"]))
  return result
 check(cells["A864"]["cached"]=="Summe" and cells["A1727"]["cached"]=="Summe",
       "EEG XLSX source total rows changed")
 return row(864,"BCDEFGHIJ"),row(1727,"BCDEFGHIJK")
def run():
 p=argparse.ArgumentParser()
 p.add_argument("--annual-pdf",required=True)
 p.add_argument("--annual-xlsx",required=True)
 p.add_argument("--e5e-registry",default="docs/research/data/europe_de_2025_eeg_financing_bridge_e5e_registry.json")
 p.add_argument("--e5d-audit",default="docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json")
 p.add_argument("--out",required=True)
 x=p.parse_args()
 early=json.loads(Path(x.e5e_registry).read_text())
 prev=json.loads(Path(x.e5d_audit).read_text())
 check(source_sha(x.annual_pdf)==prev["pdf_sha256"],"Original annual source PDF checksum changed")
 check(source_sha(x.annual_xlsx)==prev["workbook_sha256"],"Original annual XLSX source checksum changed")
 check(early["source"]["sha256"]=="2430842aab15715fb3378ea0b1cf55fac2df10e6c9a404c009ec007e06662016",
       "E5e original December 2025 EEG account source changed")
 early_cash=early["lines"]["primary_eeg_support_outlays"]["annual_eur_cents"]
 check(early_cash==EARLY_E5E_EXPECTED,"E5e observed cash-account principal outlay changed")
 pdf_base,pdf_adj=extract_pdf_rows(x.annual_pdf)
 xlsx_base,xlsx_adj=get_excel_rows(x.annual_xlsx)
 check(pdf_base==xlsx_base and pdf_adj==xlsx_adj,
       "Original annual PDF versus independently parsed source XLSX difference")
 def ledger(rows,total_pos):
  values={k:v for k,v in zip(NAMES,rows[:8])}
  total=sum(v*direction for v,direction in zip(rows[:8],SIGNS))
  check(total==rows[total_pos],"Net annual subtotal not reproducible")
  return {
   "categories_eur_cents":values,
   "category_signs":dict(zip(NAMES,SIGNS)),
   "net_eur_cents":total,
  }
 base=ledger(pdf_base,8)
 correction=ledger(pdf_adj,8)
 check(base["net_eur_cents"]==BASE_EXPECTED and correction["net_eur_cents"]==CORRECTION_EXPECTED,
       "2025 recipient-based net support subtotal changed")
 check(base["net_eur_cents"]+correction["net_eur_cents"]==ADJUSTED_EXPECTED,
       "2025 recipient report adjusted total does not add")
 check(pdf_adj[9]==ADJUSTED_EXPECTED,"Official source final adjusted total changed")
 naive=pdf_base[0]+pdf_base[1]
 check(naive==early["e5c_annual_2025_technology_payment_context"]["technology_two_categories_total_eur_cents"],
       "Original E5e simple feed-in/premium baseline differs")
 residual_old=early_cash-naive
 net_other=base["net_eur_cents"]-naive
 adjusted_increase=ADJUSTED_EXPECTED-naive
 still_open=early_cash-ADJUSTED_EXPECTED
 check(residual_old==92087204782 and adjusted_increase==19717312943 and still_open==72369891839,
       "E5e versus annual §20 adjustment comparison changed")
 result={
  "schema":"policylab.de_eeg_2025_adjustment_crosswalk_e5f.v0.1",
  "source_period":"2025",
  "source_annual_pdf_sha256":source_sha(x.annual_pdf),
  "source_annual_xlsx_sha256":source_sha(x.annual_xlsx),
  "source_early_account_sha256":early["source"]["sha256"],
  "annual_report_published":"2026-09-04",
  "annual_report_data_dated":"2026-07-30",
  "early_account_snapshot_as_of":"2025-12-31",
  "annual_report_source_locator":"Official annual EEG PDF page 20, XLSX Anlage 1h row 864 (base), row 1727 (corrections+final)",
  "annual_initial":base,
  "prior_year_corrections":correction,
  "annual_adjusted_support_total_eur_cents":ADJUSTED_EXPECTED,
  "e5e_cash_account_main_outlays_eur_cents":early_cash,
  "reconciliation_arithmetic":{
   "naive_feed_in_plus_premium_eur_cents":naive,
   "base_additional_categories_net_eur_cents":net_other,
   "prior_year_corrections_net_eur_cents":correction["net_eur_cents"],
   "combined_increment_to_naive_eur_cents":adjusted_increase,
   "old_cash_minus_two_categories_eur_cents":residual_old,
   "cash_minus_adjusted_annual_eur_cents":still_open,
   "share_of_naive_gap_reduced_in_adjusted_report":round(adjusted_increase/residual_old,8),
  },
  "classification":{
   "observed_cash_account_and_adjusted_annual_categories":"PUBLISHED_OFFICIAL_MONETARY_ACCOUNTS",
   "proven_same_transaction_level_reconciliation":False,
   "remaining_difference_identified_recipient":"NOT_IDENTIFIED",
   "accounting_basis_equivalent":"NO_DIFFERENT_REPORT_VINTAGE_AND_CASH_VERSUS_ENTITLEMENT_SCOPE",
   "solar_specific_recipient_allocation":"NOT_ESTABLISHED",
   "taxpayer_or_customer_welfare":"NOT_OBSERVED",
  },
  "known_limitations":[
   "The EUR 197.17m change is an improvement in comparable published TOTALS, not a matched transaction-by-transaction reconciliation.",
   "Published PDF and XLSX summarize 2025 generation/support entitlements and retrospective §20 adjustments, not necessarily 2025 bank-account outgoing payments.",
   "December 2025 cash account and July/September 2026 adjusted recipient-year data have different settlement cutoffs and scopes.",
   "The EUR 723.70m remainder is unallocated; do not call it fraud, subsidies to a named beneficiary, missing funds, or taxpayer savings.",
   "No program-level fiscal cash reconciliation, final consumer pass-through, project bankability or causal welfare result.",
  ],
 }
 out=Path(x.out);out.parent.mkdir(parents=True,exist_ok=True)
 out.write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n")
 print(json.dumps({"source_verified":True,"adjusted_annual_eur":ADJUSTED_EXPECTED/100,
  "prior_year_corrections_eur":CORRECTION_EXPECTED/100,
  "old_gap_eur":residual_old/100,"remaining_not_identified_eur":still_open/100,
  "out":str(out)},indent=2))
if __name__=="__main__":run()
