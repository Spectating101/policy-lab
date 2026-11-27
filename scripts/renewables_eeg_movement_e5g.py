#!/usr/bin/env python3
"""E5g: read original four-TSO public 2025 EEG movement archives.

Aggregate source records ONLY by TSO, Veraeusserungsform and Monat (0-12).
Do not publish granular installation identifiers / raw records.
Monat is *entitlement reference month*, not payment posting date.
The raw ZIP files remain local; exact hashes, source URLs, and aggregate sums
make the CI-safe offline evidence reproducible without mirroring the originals.
"""
import argparse,csv,hashlib,io,json,zipfile
from collections import defaultdict
from decimal import Decimal,ROUND_HALF_UP
from pathlib import Path
from importlib.util import module_from_spec,spec_from_file_location
SOURCES={
 "50Hertz":"https://www.netztransparenz.de/cdn/files/0687a707-cf7c-45c1-29cf-08defc51206b/50hertz%20transmission%20gmbh%20eeg-zahlungen%20bewegungsdaten%202025.zip",
 "Amprion":"https://www.netztransparenz.de/cdn/files/56b98c32-4c16-44ed-29d0-08defc51206b/amprion%20gmbh%20eeg-zahlungen%20bewegungsdaten%202025.zip",
 "TenneT":"https://www.netztransparenz.de/cdn/files/ff4ee575-7857-431e-f919-08def218fc48/tennet%20tso%20gmbh%20eeg-zahlungen%20bewegungsdaten%202025.zip",
 "TransnetBW":"https://www.netztransparenz.de/cdn/files/a43d4021-c55e-420b-29d2-08defc51206b/transnetbw%20gmbh%20eeg-zahlungen%20bewegungsdaten%202025.zip"
}
NAMES={"1":"Einspeiseverguetung","2":"Marktpraemie","3":"Mieterstromzuschlag","4":"Ausfallverguetung","5":"Sonstiges"}
COLUMNS=["EEG_Mastr_Nr","EEG_Anlagenschluessel","NB_Mastr_Nr","UENB_Mastr_Nr","Veraeusserungsform","Verguetungskategorie","Strommenge","EEG_Zahlung","EEG_Einnahmen","Monat"]
SOURCE_PARSER=Path(__file__).with_name("renewables_eeg_xlsx_audit.py")
def load_workbook(path):
 spec=spec_from_file_location("source_e5d_ooxml_reader",SOURCE_PARSER)
 m=module_from_spec(spec);spec.loader.exec_module(m)
 return m.excel_to_cell_dict(path)
def sha(path):
 h=hashlib.sha256()
 with open(path,"rb") as fp:
  for b in iter(lambda:fp.read(1<<20),b""):h.update(b)
 return h.hexdigest()
def money_microeur(s):
 if s=="" or s is None:raise ValueError("Missing money field, can't assume 0")
 val=Decimal(s.replace(".","").replace(",","."))
 fixed=val*1000000
 if fixed!=fixed.to_integral_value(rounding=ROUND_HALF_UP):raise ValueError("EEG money has more than 6 decimal places")
 return int(fixed)
def energy_millikwh(s):
 val=Decimal(s.replace(".","").replace(",","."))*1000
 if val!=val.to_integral_value(rounding=ROUND_HALF_UP):
  raise ValueError("Source kWh has >3 decimals: "+str(s))
 return int(val)
def excel_cents(value):
 return int((Decimal(str(value))*100).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
def aggregate(path,ts):
 total=defaultdict(lambda:{"records":0,"electricity_millikwh":0,"eeg_payments_microeur":0,"eeg_receipts_microeur":0})
 n=0
 unusual_extra_fields=0
 unknown_nonzero_extra=0
 with zipfile.ZipFile(path) as zipf:
  csvs=[name for name in zipf.namelist() if name.lower().endswith(".csv")]
  if not csvs:raise ValueError("No EEG CSV data inside "+ts)
  for name in sorted(csvs):
   with zipf.open(name) as fd:
    stream=io.TextIOWrapper(fd,encoding="utf-8-sig",errors="replace",newline="")
    rows=csv.reader(stream,delimiter=";")
    headers=next(rows)
    headers=[h.replace("EEG-Anlagenschluessel","EEG_Anlagenschluessel").replace("Veraeusserungsform (Code)","Veraeusserungsform") for h in headers]
    indices={}
    for required in COLUMNS:
     if headers.count(required)!=1:
      raise ValueError("Missing/duplicated EEG required field "+required+" in "+ts+" "+name+": "+str(headers))
     indices[required]=headers.index(required)
    if any(h.strip() and h not in COLUMNS and h not in ["NB_BNR","Netzbetreiber"] for h in headers):
     raise ValueError("Unknown declared EEG source field "+ts+" "+name+": "+str(headers))
    for cells in rows:
     if len(cells)<len(headers):
      raise ValueError("Truncated original EEG source fields in "+ts+" "+name)
     extra=[cells[i] for i,field in enumerate(headers) if not field.strip()]+cells[len(headers):]
     if any(c.strip() for c in extra):
      unusual_extra_fields+=1
      if any(c.strip() not in ("","0","0,0","0,00","0,000") for c in extra):
       unknown_nonzero_extra+=1
     row={field:cells[index] for field,index in indices.items()}
     form=row["Veraeusserungsform"]
     if form not in NAMES:raise ValueError("Unknown 2025 EEG marketing form "+str(form))
     month=row["Monat"].strip()
     if month=="":month="13" # explicitly blank/UNASSIGNED, distinct from published '0'
     if not month.isdigit() or not 0<=int(month)<=13:raise ValueError("Invalid entitlement reference month")
     if not row["Verguetungskategorie"]:raise ValueError("Missing remuneration category")
     key=(form,int(month))
     t=total[key]
     t["records"]+=1
     t["electricity_millikwh"]+=energy_millikwh(row["Strommenge"])
     t["eeg_payments_microeur"]+=money_microeur(row["EEG_Zahlung"])
     t["eeg_receipts_microeur"]+=money_microeur(row["EEG_Einnahmen"])
     n+=1
 byform={}
 for form in NAMES:
  vals=[(month,total.get((form,month),{"records":0,"electricity_millikwh":0,"eeg_payments_microeur":0,"eeg_receipts_microeur":0})) for month in range(14)]
  byform[form]={
   "label":NAMES[form],
   "row_count":sum(v["records"] for _,v in vals),
   "electricity_millikwh":sum(v["electricity_millikwh"] for _,v in vals),
   "eeg_payments_microeur":sum(v["eeg_payments_microeur"] for _,v in vals),
   "eeg_receipts_microeur":sum(v["eeg_receipts_microeur"] for _,v in vals),
   "reference_months":[{"reference_month":("UNASSIGNED_BLANK" if month==13 else month),**v} for month,v in vals],
  }
 return {"row_count":n,"csv_member_count":len(csvs),"extra_undeclared_trailing_data_rows":unusual_extra_fields,
  "unknown_nonzero_extra_rows":unknown_nonzero_extra,"by_marketing_form":byform}
def main():
 p=argparse.ArgumentParser()
 p.add_argument("--dir",required=True,help="Directory of four SOURCE TSO 2025 ZIP archives")
 p.add_argument("--xlsx",required=True,help="Original TSO 2025 annual source XLSX from E5d")
 p.add_argument("--e5d",default="docs/research/data/europe_de_2025_eeg_xlsx_source_audit.json")
 p.add_argument("--out",required=True)
 a=p.parse_args()
 e5d=json.loads(Path(a.e5d).read_text())
 if sha(a.xlsx)!=e5d["workbook_sha256"]:raise ValueError("Annual XLSX original sha does not match independently verified E5d")
 tabs=load_workbook(a.xlsx);t=tabs["Anlage 1h"]
 # Source publisher annual XLSX row and column C: regional + national
 # original 2025 floating market premium, in EUR, not cash posting dates.
 rows={"50Hertz":5,"Amprion":165,"TenneT":383,"TransnetBW":735}
 out={}
 for ts,row in rows.items():
  file=Path(a.dir)/(ts+".zip")
  if not file.exists():raise FileNotFoundError("All 4 primary ZIPs required; missing "+str(file))
  print("SOURCE",ts,file.stat().st_size,flush=True)
  data=aggregate(file,ts)
  reference=excel_cents(t["C"+str(row)]["cached"])*10000
  observed=data["by_marketing_form"]["2"]["eeg_payments_microeur"]
  # We do not manufacture the mapping: exact matching may fail if source
  # payment forms overlap annual classifications; preserve any discrepancy.
  data.update({"zip_sha256":sha(file),"zip_bytes":file.stat().st_size,
   "source_url":SOURCES[ts],"official_annual_premium_microeur":reference,
   "difference_movement_form2_vs_annual_premium_microeur":observed-reference,
   "remuneration_month_is_cash_transfer_date":False})
  out[ts]=data
  print("AGG",ts,data["row_count"],"PREMIUM",observed,"ANNUAL",reference,"DIFF",observed-reference,flush=True)
 res={
  "schema":"policylab.de_eeg_2025_movement_data_e5g.v0.1",
  "reporting_year":2025,
  "source_release":"2026-09-04",
  "source_publisher":"Four TSOs via netztransparenz.de",
  "source_page":"https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen/EEG-Bewegungsdaten",
  "original_xlsx_sha256":e5d["workbook_sha256"],
  "original_pdf_sha256":e5d["pdf_sha256"],
  "marketing_form_codes":NAMES,
  "monatsfeld_interpretation":"MONTH_OF_ANNUAL_MARKET_PREMIUM_ENTITLEMENT_NOT_CASH_TRANSFER_DATE",
  "blank_month_treatment":"PRESERVED_AS_SEPARATE_UNASSIGNED_BLANK_NOT_ASSUMED_MONTH_ZERO_OR_PAYMENT_DATE",
  "data_grain":"Publisher-reported installation/remuneration line but committed outputs AGGREGATED BY TSO AND MARKETING FORM ONLY",
  "all_four_tso":out,
  "privacy_restriction":"No installation, grid operator or MaStR identifiers or payment rows committed",
  "limitations":[
   "Published Monat is a support-period reference month (and often 0 for annual), not a dated bank remittance.",
   "Public movement EEG_Zahlung and EEG_Einnahmen do not reconstruct the 2025 EEG account's transfer-date journal.",
   "Marketing forms 1-5 must not be silently mapped to the full multiple-account support categories or fiscal tax expenditures.",
   "A match of the official annual market-premium amount verifies annual recipient claims, not actual month-level cash disbursements.",
   "2025 annual source published Sep 2026 and December 2025 source bank snapshot published Jan 2026 are different vintages.",
   "No public installation-level unredacted data are mirrored to this research branch; source license and commercial reuse need external review.",
  ],
 }
 result=Path(a.out);result.parent.mkdir(parents=True,exist_ok=True)
 result.write_text(json.dumps(res,ensure_ascii=False,indent=2)+"\n")
 print("SAVED",result,flush=True)
if __name__=="__main__":main()
