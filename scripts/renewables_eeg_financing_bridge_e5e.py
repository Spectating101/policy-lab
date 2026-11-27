#!/usr/bin/env python3
"""Source-verified 2025 EEG account cash bridge: official four-TSO EnFG ledger.

Reads the original publisher December 2025 EEG account PDF, page 1.
Numerical data are bank-account cashflow-period totals, NOT solar-only support.
No raw PDF is redistributed; the publisher PDF SHA256 is pinned.
"""
import argparse,hashlib,json,re,subprocess
from decimal import Decimal
from pathlib import Path
PDF_URL="https://www.netztransparenz.de/cdn/files/a8bfef12-df90-47bd-d485-08dea9a89783/aktuelle_daten_zu_den_einnahmen-_und_ausgabenpositionen_nach_enfg_ivm_%20eeg_dezember_2025.pdf"
BMF_URL="https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2026/01/Inhalte/Kapitel-2-Analysen/2-1-abschluss-bundeshaushalt-ktf-svik-2025.html"
PDF_SHA256="2430842aab15715fb3378ea0b1cf55fac2df10e6c9a404c009ec007e06662016"
AMOUNT=re.compile(r"(?<![0-9])[+-]?(?:[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]+),[0-9]{2}(?![0-9])")
def euro(s):
 return int((Decimal(s.replace(".","").replace(",","."))*100).to_integral_exact())
def report(p):
 return subprocess.run(["pdftotext","-f","1","-l","1","-layout",str(p),"-"],
   check=True,capture_output=True,text=True).stdout.splitlines()
def find_row(lines,needle,prefix=None):
 opts=[x for x in lines if (needle in x) and (prefix is None or x.strip().startswith(prefix))]
 if len(opts)!=1:raise ValueError("Original account PDF missing/ambiguous "+needle+"; found "+str(len(opts)))
 amounts=AMOUNT.findall(opts[0])
 if len(amounts)<13:raise ValueError("Account PDF row missing 12 months + annual values: "+needle)
 return opts[0],[euro(x) for x in amounts]
def key(lines,needle,expected,prefix=None):
 raw,values=find_row(lines,needle,prefix)
 if values[12]!=expected:raise ValueError("2025 official year mismatch "+needle+": "+str(values[12])+" != "+str(expected))
 if abs(sum(values[:12])-values[12])>12:raise ValueError("2025 month cashflows do not sum to published annual "+needle)
 return {"monthly_eur_cents":values[:12],"annual_eur_cents":values[12],
  "source_row_label":raw.split("  ")[0].strip(), "source_page_one_based":1}
def main():
 a=argparse.ArgumentParser()
 a.add_argument("--pdf",required=True)
 a.add_argument("--e5c-registry",default="docs/research/data/europe_policy_actual_settlement_2025_e5c_registry.json")
 a.add_argument("--out",required=True)
 o=a.parse_args();p=Path(o.pdf);raw=p.read_bytes()
 digest=hashlib.sha256(raw).hexdigest()
 if digest!=PDF_SHA256:raise ValueError("EEG account original source file SHA256 differs from audited 2025 release")
 lines=report(p)
 whole="\n".join(lines)
 if "Stand 31. Dezember 2025" not in whole or "Anlage 1 EnFG" not in whole:
  raise ValueError("Wrong programme or reporting year")
 rows={}
 # Incomes and expenditures each have their own 'Gesamt [€]' row: keep positional
 # separation using the "Ausgaben [€]" heading, NEVER selecting one by coincidence.
 cut=next(i for i,s in enumerate(lines) if "Ausgaben [€] im jeweiligen Monat" in s)
 income_lines=lines[:cut];expense_lines=lines[cut:]
 rows["federal_government_contribution"]=key(income_lines,
   "Zahlungen der Bundesrepublik Deutschland an die Übertragungsnetzbetreiber nach",
   1648783945695,prefix="2.")
 rows["eeg_market_sales_revenue"]=key(income_lines,
   "Erlöse aus der Vermarktung nach § 2 EEV",225089155160,prefix="1.")
 rows["all_income_total"]=key(income_lines,"Gesamt [€]",2039228284080,prefix="Gesamt [€]")
 rows["primary_eeg_support_outlays"]=key(expense_lines,
   "Zahlungen nach § 19 EEG und § 50 EEG",1851261395602,prefix="1.")
 rows["all_expense_total"]=key(expense_lines,"Gesamt [€]",1956445267592,prefix="Gesamt [€]")
 rows["monthly_net_account_movement"]=key(expense_lines,"Saldo [€]",82783016488,prefix="Saldo [€]")
 # Verify each month cash sign, not only the annual total.
 for i in range(12):
  balance=rows["all_income_total"]["monthly_eur_cents"][i]-rows["all_expense_total"]["monthly_eur_cents"][i]
  if balance!=rows["monthly_net_account_movement"]["monthly_eur_cents"][i]:
   raise ValueError("EEG monthly income - outflow - saldo mismatch "+str(i+1))
 initial_line=next((line for line in expense_lines if "Kontostand zum 31.12.2024:" in line),None)
 if not initial_line:raise ValueError("Missing bank opening balance")
 opens=[euro(x) for x in AMOUNT.findall(initial_line)]
 if opens!=[71149187906]:raise ValueError("Wrong published 2024 account opening balance")
 closed_line,close_vals=find_row(expense_lines,"Kontostand [€]",prefix="Kontostand [€]")
 if close_vals[11]!=153932204394 or close_vals[12]!=154000299172:
  raise ValueError("Official December book balance or restated year end mismatch")
 if opens[0]+rows["monthly_net_account_movement"]["annual_eur_cents"]!=close_vals[11]:
  raise ValueError("2025 EEG year end balance does not match opening + cashflow")
 # The correction column is not equivalent to the underlying current-year cash movement.
 _,income_amounts=find_row(income_lines,"Gesamt [€]",prefix="Gesamt [€]")
 _,expense_amounts=find_row(expense_lines,"Gesamt [€]",prefix="Gesamt [€]")
 if income_amounts[13]!=27514826 or expense_amounts[13]!=-40579952:
  raise ValueError("Correction column mismatch")
 correction=income_amounts[13]-expense_amounts[13]
 if close_vals[11]+correction!=close_vals[12]:
  raise ValueError("Corrected EEG 2025 bank account balance does not reconcile")
 e5c=json.loads(Path(o.e5c_registry).read_text())
 german=e5c["germany_eeg_annual_accounts_2025"]
 annual_technologies=int(round((german["feed_in"]["all_renewables_feed_in_remuneration_eur"]+
  german["market_premium"]["all_renewables_market_premium_eur"])*100))
 if annual_technologies!=1759174190820:raise ValueError("E5c source annual all-technology support categories unexpectedly changed")
 # Annual all-technology technology-report totals and monthly EEG account expenses
 # are DIFFERENT accounting bases/report vintages, so only report residual as
 # NOT-YET-RECONCILED, never assign it to any recipient.
 out={
  "schema":"policylab.de_2025_eeg_tso_account_federal_financing_e5e.v0.1",
  "frozen_at":"2026-10-20",
  "source":{
   "url":PDF_URL,"sha256":digest,"pdf_bytes":len(raw),
   "publisher":"Four German Transmission System Operators, netztransparenz.de",
   "as_of":"2025-12-31","published":"2026-01-12",
   "notice":"Publisher disclaimer: monthly EEG account data recorded up to each month-end; original report disclaims warranty of substantive correctness",
  },
  "reporting_basis":"2025 four-TSO EnFG EEG ACCOUNT CASHFLOW (all supported technologies, cash timing)",
  "monthly_keys":["2025-"+str(i).zfill(2) for i in range(1,13)],
  "lines":rows,
  "account_opening_2024_year_end_eur_cents":opens[0],
  "account_dec_2025_book_balance_eur_cents":close_vals[11],
  "account_post_correction_balance_eur_cents":close_vals[12],
  "prior_year_account_corrections_eur_cents":{
    "income_adjustment":income_amounts[13],
    "expense_adjustment":expense_amounts[13],
    "net_adjustment":correction,
    "not_2025_monthly_operations":True,
  },
  "e5c_annual_2025_technology_payment_context":{
   "feed_in_all_renewables_eur_cents":int(round(german["feed_in"]["all_renewables_feed_in_remuneration_eur"]*100)),
   "market_premium_all_renewables_eur_cents":int(round(german["market_premium"]["all_renewables_market_premium_eur"]*100)),
   "technology_two_categories_total_eur_cents":annual_technologies,
   "account_primary_eeg_outlays_minus_annual_two_categories_eur_cents":
     rows["primary_eeg_support_outlays"]["annual_eur_cents"]-annual_technologies,
   "interpretation":"UNALLOCATED_SCOPE_AND_TIMING_DIFFERENCE; comparing cash-flow report captured Jan 2026 against later annual 2025 generation/payments release Sept 2026 does NOT establish omitted beneficiary payments",
  },
  "federal_finance_ministry_rounding_check":{
   "reported_official_2025_federal_eeg_outlay_billion_eur":16.5,
   "source_url":BMF_URL,
   "precision":"one decimal billion EUR: independently published provisional 2025 budget, consistent to rounding with TSO account annual federal contribution",
   "not_taxpayer_group_incidence":True,
  },
  "warnings":[
    "2025 federal EEG transfer is ALL technology system EEG account finance, not 2025 solar-only fiscal subsidy.",
    "Income includes federal transfer + own-market electricity proceeds + other receipts and corrections; costs include main EEG generator outlay + ancillary expenses.",
    "Cash-flow source published in Jan 2026 does not equal annual recipient-category tables published Sept 2026. Unexplained residual is NOT an identified transfer or government saving.",
    "Opening, closing and prior-year adjustments distinguish accounts from annual surplus; no profit or taxpayer benefit inference.",
    "No identifiable allocation to income-group taxpayers, retail electricity purchasers or incidence via public borrowing and taxes.",
    "No social-welfare or causal effects inferred from accounting transfers.",
  ]}
 path=Path(o.out);path.parent.mkdir(parents=True,exist_ok=True)
 path.write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n")
 print(json.dumps({"source_sha256":digest,"federal_2025_eur_cents":rows["federal_government_contribution"]["annual_eur_cents"],
  "marketing_revenue_eur_cents":rows["eeg_market_sales_revenue"]["annual_eur_cents"],
  "cash_income_eur_cents":rows["all_income_total"]["annual_eur_cents"],
  "cash_expense_eur_cents":rows["all_expense_total"]["annual_eur_cents"],
  "account_closing_eur_cents":close_vals[11],
  "out":str(path)},indent=2))
if __name__=="__main__":main()
