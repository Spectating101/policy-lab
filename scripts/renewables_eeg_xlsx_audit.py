#!/usr/bin/env python3
"""Independently audit Germany's 2025 4-TSO EEG annual XLSX against the official PDF.

Uses Python standard-library OOXML ZIP/XML reader and Poppler pdftotext,
not cached prior E5c transcription. The original workbook itself is unmodified.
All 200 published numeric cells (four TSOs + total, across five table sections,
seven technologies + total) are independently read and compared to the PDF.
Workbook formula *cached results* are checked; formulas are NOT recomputed.
"""
import argparse
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import json
from pathlib import Path
import posixpath
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile

MAIN="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
DOCREL="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
TSOS=["50Hertz","Amprion","TenneT","TransnetBW","Summe"]
SECTIONS=[
 {"id":"feed_in_eligible_kwh","tab":"Anlage 1a","xls_rows":[7,8,9,10,11],"page":1,"pdf_group":0,"units":"kWh"},
 {"id":"feed_in_remuneration_eur","tab":"Anlage 1a","xls_rows":[18,19,20,21,22],"page":1,"pdf_group":1,"units":"EUR"},
 {"id":"market_premium_payment_eur","tab":"Anlage 1b","xls_rows":[8,9,10,11,12],"page":2,"pdf_group":0,"units":"EUR"},
 {"id":"market_premium_eligible_kwh","tab":"Anlage 1b","xls_rows":[19,20,21,22,23],"page":2,"pdf_group":1,"units":"kWh"},
 {"id":"other_direct_marketing_kwh","tab":"Anlage 1b","xls_rows":[31,32,33,34,35],"page":2,"pdf_group":2,"units":"kWh"},
]
SOURCE_BASIS={"pdf":"de_tso_annual_pdf","xlsx":"de_tso_annual_xlsx_cross_reference"}
def digest(path):
 h=hashlib.sha256()
 with path.open("rb") as inp:
  for chunk in iter(lambda:inp.read(1024*1024),b""):h.update(chunk)
 return h.hexdigest()
def assert_(condition,msg):
 if not condition:raise ValueError(msg)
def parse_de(text):
 return Decimal(text.replace(".","").replace(",","."))
def as_decimal(x):
 return Decimal(x)
def rounded(x,unit):
 return x.quantize(Decimal("0.01") if unit=="EUR" else Decimal("1"),rounding=ROUND_HALF_UP)
def excel_to_cell_dict(path):
 """Low-level Office Open XML read, no change to workbook or embedded cached formula."""
 sheets={}
 with zipfile.ZipFile(path,"r") as z:
  members=set(z.namelist())
  shared=[]
  if "xl/sharedStrings.xml" in members:
   root=ET.fromstring(z.read("xl/sharedStrings.xml"))
   shared=["".join(i.itertext()) for i in root.findall("{%s}si"%MAIN)]
  wb=ET.fromstring(z.read("xl/workbook.xml"))
  rel=ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
  namespace="http://schemas.openxmlformats.org/package/2006/relationships"
  names={x.get("Id"):x.get("Target") for x in rel.findall("{%s}Relationship"%namespace)}
  for sh in wb.findall(".//{%s}sheet"%MAIN):
   name=sh.get("name")
   target=names[sh.get("{%s}id"%DOCREL)]
   member=target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("xl",target))
   assert_(member in members,"XLSX relationship missing "+member)
   x=ET.fromstring(z.read(member))
   cells={}
   for c in x.findall(".//{%s}sheetData/{%s}row/{%s}c"%(MAIN,MAIN,MAIN)):
    value=c.find("{%s}v"%MAIN)
    formula=c.find("{%s}f"%MAIN)
    inline=c.find("{%s}is"%MAIN)
    cached=value.text if value is not None else None
    if c.get("t")=="s" and cached is not None:cached=shared[int(cached)]
    if c.get("t")=="inlineStr" and inline is not None:cached="".join(inline.itertext())
    cells[c.get("r")]={"cached":cached,"formula":formula.text if formula is not None else None}
   sheets[name]=cells
 return sheets
def pdf_table(path,page):
 text=subprocess.run(["pdftotext","-f",str(page),"-l",str(page),"-layout",str(path),"-"],
   check=True,capture_output=True,text=True).stdout
 rows=[]
 for line in text.splitlines():
  parts=line.split()
  if len(parts)>0 and parts[0] in TSOS:
   assert_(len(parts)==9,"PDF page "+str(page)+" malformed "+parts[0]+" row: "+repr(parts))
   rows.append((parts[0],[parse_de(p) for p in parts[1:]]))
 assert_(len(rows)==(10 if page==1 else 15),"Missing source PDF table rows on page "+str(page))
 return [rows[i:i+5] for i in range(0,len(rows),5)]
def verify(sheets,pdf_tables,e5c):
 checked=0
 output=[]
 max_abs=Decimal(0)
 for section in SECTIONS:
  tab=sheets[section["tab"]]
  pdf_rows=pdf_tables[section["page"]][section["pdf_group"]]
  series=[]
  for i,(pdf_name,values) in enumerate(pdf_rows):
   assert_(pdf_name==TSOS[i],"PDF TSO unexpected order")
   excel_row=section["xls_rows"][i]
   for j in range(8):
    coord=chr(ord("B")+j)+str(excel_row)
    cell=tab.get(coord)
    assert_(cell and cell["cached"] is not None,"Missing XLSX cached numeric cell "+section["tab"]+"!"+coord)
    value=as_decimal(cell["cached"])
    expected=values[j]
    delta=value-expected
    # XML cache may encode binary float noise; round to reported precision
    assert_(rounded(value,section["units"])==expected,"PDF/XLSX mismatch "+section["id"]+" "+pdf_name+" "+coord+": "+str(value)+" vs "+str(expected))
    max_abs=max(max_abs,abs(delta))
    checked+=1
    if j==6:
     series.append({"transmission_operator":pdf_name,
       "xl_cell":section["tab"]+"!"+coord,
       "pdf_reported_solar":float(expected),
       "xlsx_cached_solar":float(rounded(value,section["units"]))})
   # All-technology rightmost total must approximately equal the sum of the
   # seven technology columns, both for a TSO and for the published Summe row.
   row_sum=sum(values[:7])
   assert_(abs(row_sum-values[7])<=Decimal("0.03"),"PDF technology row total changed: "+section["id"]+" "+pdf_name)
   checked+=1
  # Check 4 TSO values vs source *published total* in each of 8 columns.
  for j in range(8):
   subtotal=sum(pdf_rows[i][1][j] for i in range(4))
   assert_(abs(subtotal-pdf_rows[4][1][j])<=Decimal("0.02"),
      "Four-TSO total mismatch section "+section["id"]+" col "+str(j))
   checked+=1
  output.append({"section":section["id"],"units":section["units"],
    "xlsx_tab":section["tab"],"pdf_page":section["page"],
    "checked_operator_and_total_rows":5,"technology_columns_plus_all":8,
    "solar_column":"H","solar_total_source_cell":section["tab"]+"!H"+str(section["xls_rows"][-1]),
    "solar_reported_total":float(pdf_rows[4][1][6]),
    "all_technology_reported_total":float(pdf_rows[4][1][7]),
    "per_transmission_operator_solar":series})
 vals={r["section"]:r["solar_reported_total"] for r in output}
 de=e5c["germany_eeg_annual_accounts_2025"]
 for typ,x in [
  ("feed_in_eligible_kwh",de["feed_in"]["solar_electricity_kwh"]),
  ("feed_in_remuneration_eur",de["feed_in"]["solar_feed_in_remuneration_eur"]),
  ("market_premium_eligible_kwh",de["market_premium"]["solar_electricity_kwh"]),
  ("market_premium_payment_eur",de["market_premium"]["solar_market_premium_eur"]),
 ]:
  assert_(rounded(Decimal(str(vals[typ])),"EUR" if "eur" in typ else "kWh")==Decimal(str(x)),
     "E5c historical registry does not match independent workbook/PDF "+typ)
 direct=vals["other_direct_marketing_kwh"]
 assert_(direct==5885544088,"Other direct marketing source value changed; review")
 assert_(direct>0 and direct!=vals["market_premium_eligible_kwh"],
  "Other direct-marketing solar cannot be silently classified as premium-supported solar")
 return {"validation_cells":checked,"maximum_unrounded_xlsx_vs_pdf_difference":float(max_abs),
  "tables":output,"solar_other_direct_marketing_mwh":direct/1000,
  "nominal_solar_eligible_plus_other_marketing_mwh":(
   vals["feed_in_eligible_kwh"]+vals["market_premium_eligible_kwh"]+direct)/1000,
  "not_an_industry_total":"Sum of reported financial and other direct-marketing kWh groupings is NOT a verified physical national injected generation total; feed-in class may include solar self-consumption remuneration and there are other eligibility regimes."}

def run():
 p=argparse.ArgumentParser()
 p.add_argument("--xlsx",required=True)
 p.add_argument("--pdf",required=True)
 p.add_argument("--e5c-registry",default="docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json")
 p.add_argument("--out",required=True)
 a=p.parse_args()
 book=Path(a.xlsx);pdf=Path(a.pdf);e5c=json.loads(Path(a.e5c_registry).read_text())
 for typ,path in [("pdf",pdf),("xlsx",book)]:
  ref=e5c["sources"][SOURCE_BASIS[typ]]
  assert_(digest(path)==ref["sha256"],typ+" SHA-256 did not match recorded source")
  assert_(path.stat().st_size==ref["source_bytes"],typ+" source size changed")
 sheets=excel_to_cell_dict(book)
 for needed in ["Anlage 1a","Anlage 1b","Anlage 1h"]:
  assert_(needed in sheets,"Official workbook missing "+needed)
 tables={p:pdf_table(pdf,p) for p in [1,2]}
 result=verify(sheets,tables,e5c)
 # Independent workbook cross-tab check: Anlage 1h regional summaries reference
 # the original *all-technology* Annex 1a feed-in / 1b premium (I column),
 # not PV-only (H column). These are 10 more cross-tab account checks.
 summary_rows=[5,165,383,735,864]
 summary_results=[]
 for i,(name,rownum) in enumerate(zip(TSOS,summary_rows)):
  feed_ref="I"+str(SECTIONS[1]["xls_rows"][i])
  premium_ref="I"+str(SECTIONS[2]["xls_rows"][i])
  item=sheets["Anlage 1h"]
  for field,coord,original in [
      ("feed_in_all_technology","B"+str(rownum),sheets["Anlage 1a"][feed_ref]),
      ("premium_all_technology","C"+str(rownum),sheets["Anlage 1b"][premium_ref]),
  ]:
   cache=item[coord]
   assert_(rounded(Decimal(cache["cached"]),"EUR")==rounded(Decimal(original["cached"]),"EUR"),
     "Cross-tab Annex 1h "+coord+" does not agree with original "+name+" "+field)
   result["validation_cells"]+=1
  summary_results.append({"transmission_operator":name,"summary_row":rownum})
 result["additional_cross_tab_checks"]=summary_results
 # Metadata output is evidence about original SOURCE XML caches, not recalc.
 result.update({"schema":"policylab.germany_2025_eeg_workbook_primary_source_reconciliation.v0.1",
  "source":"Original four German TSO annual accounts, Anlagen 1a and 1b, 2025",
  "workbook_sha256":digest(book),"pdf_sha256":digest(pdf),
  "workbook_sheet_count":len(sheets),
  "as_of_date":"2026-10-20",
  "audit_method":"Independent read of 200 XLSX cached numeric worksheet cells and comparison to 200 separately PDF-extracted numeric cells; 25 PDF row totals, 40 PDF four-TSO column sums and 10 independent XLSX cross-tab summary comparisons: 275 numeric checks. Source formula caches verified, not recalculated.",
  "scope_limitations":[
   "The workbook source is SHA-pinned and checked against original PDF, but this is not an external financial statement audit.",
   "Computed caches were checked for numeric agreement; Excel workbook formulas were NOT recalculated with Excel/LibreOffice or verified for hidden external links.",
   "2025 gross eligible categories are NOT 2025 newly installed generation, realized electricity market revenue, state net fiscal spending, investment returns or retail costs.",
   "Other direct marketing PV MWh is a distinct, non-market-premium volume category, not another premium support payment.",
   "Feed-in remuneration category can include self-consumed PV remuneration; therefore category sums do not establish national physical injected PV generation.",
  ]})
 path=Path(a.out);path.parent.mkdir(parents=True,exist_ok=True)
 path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n")
 print(json.dumps({"out":str(path),"numeric_checks":result["validation_cells"],
   "xlsx_sheets":result["workbook_sheet_count"],"other_solar_marketing_mwh":result["solar_other_direct_marketing_mwh"],
   "source_sha_xlsx":result["workbook_sha256"]},indent=2))
if __name__=="__main__":run()
