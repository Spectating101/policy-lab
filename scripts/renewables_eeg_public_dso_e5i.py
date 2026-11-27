#!/usr/bin/env python3
"""Audit public distribution-network-operator annual EEG support rows in Anlage 1h.

This is a SOURCE DISCOVERY / entitlement population check, NOT a payment
posting-date bridge. Do not sum the intermediate '(ÜNB)' duplicate subtotal
with the underlying SNB rows; do not equate SNB-row amounts with cash transfers.

Original official XLSX remains outside Git; no individual SNB IDs are exported.
"""
import argparse,hashlib,importlib.util,json
from decimal import Decimal,ROUND_HALF_UP
from pathlib import Path
PARSER=Path(__file__).with_name("renewables_eeg_xlsx_audit.py")
GROUPS=[("50Hertz",5,165,158),("Amprion",165,383,215),("TenneT",383,735,350),("TransnetBW",735,864,127)]
COLUMNS={"B":"feed_in_remuneration_eur","C":"market_premium_eur","D":"tenant_solar_eur",
 "E":"flexibility_eur","F":"municipal_participation_eur",
 "G":"project_security_eur","H":"penalty_claims_eur","I":"avoided_grid_fees_eur"}
def demand(valid,message):
 if not valid:raise ValueError(message)
def as_cents(x):
 return int((Decimal(str(x))*100).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
def cached(sheet,col,row):
 c=sheet.get(col+str(row))
 demand(c is not None and c["cached"] is not None,"Missing original worksheet cell "+col+str(row))
 return as_cents(c["cached"])
def main():
 arg=argparse.ArgumentParser()
 arg.add_argument("--xlsx",required=True)
 arg.add_argument("--e5d-audit",default="docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json")
 arg.add_argument("--out",required=True)
 a=arg.parse_args()
 sha=hashlib.sha256(Path(a.xlsx).read_bytes()).hexdigest()
 e5d=json.loads(Path(a.e5d_audit).read_text())
 demand(sha==e5d["workbook_sha256"],"Original 2025 EEG XLSX not same as E5d audited official source")
 spec=importlib.util.spec_from_file_location("original_e5d_xlsx_parser",PARSER)
 parser=importlib.util.module_from_spec(spec);spec.loader.exec_module(parser)
 sheet=parser.excel_to_cell_dict(a.xlsx)["Anlage 1h"]
 region=[]
 for operator,lo,hi,expected_count in GROUPS:
  demand(sheet["A"+str(lo)]["cached"]==operator,"Operator and source row layout changed")
  children=[]
  for row in range(lo+1,hi):
   key=sheet.get("A"+str(row),{}).get("cached") or ""
   if key.startswith("SNB"):
    children.append(row)
  demand(len(children)==expected_count,"DSO source row count changed for "+operator)
  data={}
  for col,name in COLUMNS.items():
   regional=cached(sheet,col,lo)
   source_subrows=sum(cached(sheet,col,n) for n in children)
   # The published (ÜNB) intermediate subtotal contains the same DSO
   # population and must not be added AGAIN to the individual DSO values.
   diff=source_subrows-regional
   demand(abs(diff)<=10,"Material >EUR0.10 XLSX DSO-vs-regional variance "+operator+" "+name)
   data[name]={"regional_total_eur_cents":regional,
     "sum_published_dso_rows_eur_cents":source_subrows,
     "source_child_rows_minus_region_eur_cents":diff}
  region.append({"tso":operator,"original_annual_parent_row":lo,
    "original_annual_dso_row_count":len(children),
    "intermediate_tso_subtotal_included_in_child_sum":False,
    "support_categories":data,
    "contains_bank_posting_dates":False})
 demand(sheet["A864"]["cached"]=="Summe","Annual EEG national row changed")
 for col,name in COLUMNS.items():
  nation=cached(sheet,col,864)
  parents=sum(x["support_categories"][name]["regional_total_eur_cents"] for x in region)
  demand(nation==parents,"National annual EEG total does not sum official TSO parent rows "+name)
 out={
  "schema":"policylab.eeg_2025_public_dso_annual_entitlement_source_inventory_e5i.v0.1",
  "source":"Four German transmission operators, original published EEG-Jahresabrechnung 2025, Anlage 1h",
  "original_xlsx_sha256":sha,
  "original_sheet":"Anlage 1h",
  "reporting_year":2025,
  "source_grain":"Public DSO/TSO identifier annual support-category entitlements; no bank transaction date or payment posting reference",
  "dso_rows":sum(x["original_annual_dso_row_count"] for x in region),
  "unique_dso_entities_claimed":False,
  "published_regional_groups":region,
  "original_national_source_row":864,
  "amprion_minor_discrepancies_preserved":True,
  "no_double_count_ubnb_subtotal":True,
  "statute":"EnFG §51(1)(2)(c) requires annual settlement disclosures summarized per distribution-network operator",
  "research_limits":[
   "The DSO and TSO intermediate published subgroups overlap; add DSO rows only once and do not add an (ÜNB) subtotal again.",
   "850 source DSO rows are not 850 unique network companies; a DSO may appear in more than one TSO region.",
   "Original workbook's Amprion DSO-row sum differs by nine cents in the market premium and by three cents in the feed-in category from the published regional total; differences remain visible.",
   "Annual support entitlements by DSO do not identify bank posting timestamps, payment/recipient journal references, September 2026 statutory year-end true-up batches, or the E5f remaining cross-period €723.70m residual.",
   "Raw DSO source IDs are not included in the derived audit artifact; original publisher document is not republished.",
   "Public disclosure under §51 does not itself establish commercial content rights for all independently collected third-party primary records.",
  ],
 }
 dest=Path(a.out);dest.parent.mkdir(parents=True,exist_ok=True)
 dest.write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n")
 print(json.dumps({"dso_rows":out["dso_rows"],"by_tso":{x["tso"]:x["original_annual_dso_row_count"] for x in region},
   "amprion_premium_delta_eur":next(x for x in region if x["tso"]=="Amprion")["support_categories"]["market_premium_eur"]["source_child_rows_minus_region_eur_cents"]/100,
   "out":str(dest)},indent=2))
if __name__=="__main__":main()
