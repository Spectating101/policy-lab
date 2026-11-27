#!/usr/bin/env python3
"""E5h: source-verified 2025 -> Sep 2026 EEG cash-channel timeline.

Original four-TSO published PDF snapshots (not per-payee bank journals).
Exactly parse month-column values in integer EUR cents and verify page-1
income/expenses, §19/§20 recovery/settlement channel, and positive-balance
§6 federal repayment. Do NOT assign transfers to individual prior years.
"""
import argparse
from decimal import Decimal
import hashlib,json,re,subprocess
from pathlib import Path
PDF2026_SHA="e03caf908a70db67f4399a7d5e8f94c1a2093a0927c6c7abe54133b702ff00fd"
PDF2025_SHA="2430842aab15715fb3378ea0b1cf55fac2df10e6c9a404c009ec007e06662016"
SRC2026="https://www.netztransparenz.de/cdn/files/62bd1c14-42f9-4265-a668-08df22d1ba8a/aktuelle_daten_zu_den_einnahmen-_und_ausgabenpositionen_nach_enfg%20ivm%20eeg_september_2026.pdf"
SRC2025="https://www.netztransparenz.de/cdn/files/a8bfef12-df90-47bd-d485-08dea9a89783/aktuelle_daten_zu_den_einnahmen-_und_ausgabenpositionen_nach_enfg_ivm_%20eeg_dezember_2025.pdf"
MONEY=re.compile(r"(?<![0-9])[+-]?(?:[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]+),[0-9]{2}(?![0-9])")
def cents(s):
 return int(Decimal(s.replace(".","").replace(",","."))*100)
def verify(x,why):
 if not x:raise ValueError("Original EEG account source-check failed: "+why)
def sha(path):
 return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def text_lines(path,monthyear):
 p=subprocess.run(["pdftotext","-f","1","-l","1","-layout",str(path),"-"],
  capture_output=True,text=True,check=True)
 text=p.stdout
 verify("Anlage 1 EnFG" in text and ("Stand 30. September 2026" if monthyear==2026 else "Stand 31. Dezember 2025") in text,
  "Incorrect statement source/period")
 return text.splitlines()
def split_account(lines):
 marker=next(i for i,l in enumerate(lines) if l.startswith("Ausgaben [€] im jeweiligen Monat"))
 return lines[:marker],lines[marker:]
def source_line(lines,label,n=13):
 rows=[x for x in lines if x.strip().startswith(label)]
 verify(len(rows)==1,"Statement must have ONE "+label+" row, found "+str(len(rows)))
 values=[cents(z) for z in MONEY.findall(rows[0])]
 verify(len(values)>=n,"Numeric row incomplete "+label+" "+str(len(values)))
 return values
def add_category(container,id,rows,label,year,annual=None):
 values=source_line(rows,label,13)
 monthly=values[:12]
 total=values[12]
 verify(abs(sum(monthly)-total)<=12,"Month sum mismatches cash-source total "+id)
 if annual is not None:verify(total==annual,"Changed published cash-account amount "+id)
 container[id]={
  "source_label":label,
  "monthly_eur_cents":monthly,
  "year_to_date_eur_cents":total,
  "reference":"OBSERVED_MONTH_CASH_BOOKING_NOT_GENERATION_ENTITLEMENT_YEAR",
 }
 return values
def run():
 p=argparse.ArgumentParser()
 p.add_argument("--pdf2025",required=True)
 p.add_argument("--pdf2026",required=True)
 p.add_argument("--e5e",default="docs/research/data/europe_de_2025_eeg_financing_bridge_e5e_registry.json")
 p.add_argument("--e5f",default="docs/research/data/europe_de_2025_eeg_adjustment_e5f_registry.json")
 p.add_argument("--out",required=True)
 a=p.parse_args()
 verify(sha(a.pdf2025)==PDF2025_SHA,"Original 2025 December PDF SHA256")
 verify(sha(a.pdf2026)==PDF2026_SHA,"Original 2026 September PDF SHA256")
 previous=json.loads(Path(a.e5e).read_text())
 oldgap=json.loads(Path(a.e5f).read_text())
 verify(previous["source"]["sha256"]==PDF2025_SHA and oldgap["reconciliation_arithmetic"]["cash_minus_adjusted_annual_eur_cents"]==72369891839,
  "Missing source linkage to E5e/E5f")
 inc,exp=split_account(text_lines(a.pdf2026,2026))
 entries={}
 add_category(entries,"recoveries_enfg_18_19_20_income",inc,"3. Erlöse aus Rückforderungsansprüchen",2026,126267704128)
 add_category(entries,"federal_advance_to_eeg_income",inc,"2. Zahlungen der Bundesrepublik Deutschland an die Übertragungsnetzbetreiber",2026,1259217944288)
 add_category(entries,"correction_enfg20_expense",exp,"2. Zahlungen auf Grund von nachträglichen Korrekturen",2026,27484356120)
 add_category(entries,"repayment_enfg19_expense",exp,"3. Rückzahlungen der Übertragungsnetzbetreiber",2026,54796630323)
 add_category(entries,"main_eeg_plant_support_outflow",exp,"1. Zahlungen nach § 19 EEG und § 50 EEG",2026,1317214486366)
 add_category(entries,"federal_repayment_enfg6_7_expense",exp,"11. Zahlungen der Übertragungsnetzbetreiber an die Bundesrepublik Deutschland",2026,154026565447)
 add_category(entries,"total_income",inc,"Gesamt [€]",2026,1665402596658)
 add_category(entries,"total_expense",exp,"Gesamt [€]",2026,1588432546498)
 add_category(entries,"net_cash_movement",exp,"Saldo [€]",2026,76970050160)
 for i in range(12):
  incmoney=entries["total_income"]["monthly_eur_cents"][i]
  expmoney=entries["total_expense"]["monthly_eur_cents"][i]
  balance=entries["net_cash_movement"]["monthly_eur_cents"][i]
  verify(incmoney-expmoney==balance,"2026 cash month does not balance "+str(i+1))
 for x in entries.values():
  verify(all(v==0 for v in x["monthly_eur_cents"][9:]),"September 2026 snapshot contains nonzero future-month entries")
 opening=cents(MONEY.findall(source_line_str(exp,"Kontostand zum 31.12.2025:"))[0])
 auditdiff=cents(MONEY.findall(source_line_str(exp,"Abweichung zu geprüfter Kontoabrechnung 2025 gemäß"))[0])
 revised=cents(MONEY.findall(source_line_str(exp,"Kontostand laut geprüfter Kontoabrechnung 2025 gemäß"))[0])
 sep_account_book=source_line(exp,"Kontostand [€]",9)
 verify(sep_account_book[8]==230902254554,"September 2026 published bank balance changed")
 verify(opening+entries["net_cash_movement"]["year_to_date_eur_cents"]==sep_account_book[8],
        "2026 January-September cash movement does not yield actual September account balance")
 verify(opening==153932204394 and auditdiff==68094778 and revised==154000299172,"2025 audited EEG balance changed")
 verify(opening+auditdiff==revised,"Audited account balance arithmetic")
 verify(opening==previous["account_dec_2025_book_balance_eur_cents"],"2025 closing balance not matched across sources")
 verify(revised==previous["account_post_correction_balance_eur_cents"],"2025 audited balance not matched across sources")
 sep=8;may=4
 recovery=entries["recoveries_enfg_18_19_20_income"]["monthly_eur_cents"][sep]
 paid20=entries["correction_enfg20_expense"]["monthly_eur_cents"][sep]
 paid19=entries["repayment_enfg19_expense"]["monthly_eur_cents"][sep]
 refund=entries["federal_repayment_enfg6_7_expense"]["monthly_eur_cents"][may]
 verify(recovery==125187678953 and paid20==27313607585 and paid19==54393928000,
  "Sep 2026 recovery/settlement categories changed")
 verify(refund==154026565447,"May 2026 federal refund source changed")
 verify(all(entries["federal_repayment_enfg6_7_expense"]["monthly_eur_cents"][i]==0 for i in range(12) if i!=may),
  "Expected May-only federal repayment")
 inc25,exp25=split_account(text_lines(a.pdf2025,2025))
 oldchannels={
  "recoveries_enfg_18_19_20_income":source_line(inc25,"3. Erlöse aus Rückforderungsansprüchen",14)[12],
  "correction_enfg20_expense":source_line(exp25,"2. Zahlungen auf Grund von nachträglichen Korrekturen",14)[12],
  "repayment_enfg19_expense":source_line(exp25,"3. Rückzahlungen der Übertragungsnetzbetreiber",14)[12],
 }
 verify(oldchannels=={
  "recoveries_enfg_18_19_20_income":129337176293,
  "correction_enfg20_expense":20163372376,
  "repayment_enfg19_expense":35311378854,
 },"2025 earlier account settlement category totals do not match")
 result={
  "schema":"policylab.de_2025_to_2026_eeg_clearing_channel_e5h.v0.1",
  "source2025":{"sha256":PDF2025_SHA,"url":SRC2025,"accounting_period":"2025 full calendar year","release_date":"2026-01-12"},
  "source2026":{"sha256":PDF2026_SHA,"url":SRC2026,"accounting_period":"January-September 2026 as of 2026-09-30","release_date":"2026-10-09"},
  "source_scope":"FOUR_TSO_PUBLIC_MONTHLY_ACCOUNTING_AGGREGATES_NOT_TRANSACTION_POSTING_IDS",
  "data_grain":"2026 monthly cash-account category and nine-month cumulative totals, all EEG technologies",
  "legal_timing":{
    "statute":"EnFG §19(1) and (2), §20 and §6",
    "prior_year_settlement_due_date":"2026-08-31",
    "payment_claim_due_date":"2026-09-15",
    "match_2025_beneficiaries_from_2026_aggregate":False,
  },
  "entries":entries,
  "recovered_prior_year_account_opening_eur_cents":opening,
  "published_2025_account_audit_adjustment_eur_cents":auditdiff,
  "audited_prior_year_end_balance_eur_cents":revised,
  "reported_september_2026_book_balance_eur_cents":sep_account_book[8],
  "actual_may_2026_federal_remittance_eur_cents":refund,
  "may_remittance_minus_audited_2025_year_end_balance_eur_cents":refund-revised,
  "actual_september_2026_settlement_related_eur_cents":{
    "mixed_18_19_20_recoveries_in_eur_cents":recovery,
    "20_correction_out_eur_cents":paid20,
    "19_repayment_out_eur_cents":paid19,
    "net_of_selected_account_categories_eur_cents":recovery-paid20-paid19,
    "NO_CAUSAL_ASSIGNMENT_TO_2025":True,
  },
  "prior_2025_account_selected_channels_eur_cents":oldchannels,
  "remaining_e5f_cash_to_entitlement_gap_eur_cents":72369891839,
  "underlying_transfer_reconciliation_completed":False,
  "limitations":[
    "The September income category combines §18 recoveries, §19 claims and §20 corrections, not a pure 2025 §19 receipt.",
    "The cash statement is aggregated nationwide across TSOs and calendar months; it does not disclose party-specific transfer IDs, original entitlement years or plant classification.",
    "Statutory end-August/15-September timing and a September cash-flow spike are observationally consistent, not a proved match to the €723.70m cross-vintage residual.",
    "May repayment to the federal government is close to, but not exactly equal to, the audited prior-year balance; €262,662.75 remains unallocated to interest/adjustments without payment statement.",
    "The 2026 September source is only YTD through Sep, not a full-year 2026 operating statement.",
    "Does not establish retail/taxpayer incidence, policy causal welfare, bankable PV economics, missing money or any original payee ledger reconciliation.",
  ],
  "next_needed":"TSO/DSO settlement invoice/payment date, originating entitlement year, debtor/creditor identifiers (secure redacted aggregates), account booking and subsequent adjustment reference",
 }
 out=Path(a.out)
 out.parent.mkdir(parents=True,exist_ok=True)
 out.write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n")
 print(json.dumps({"source2026_sha256":PDF2026_SHA,"may_federal_refund_eur":refund/100,
  "september_recoveries_eur":recovery/100,"september_20_out_eur":paid20/100,
  "september_19_out_eur":paid19/100,"unmatched_cash_entitlement_eur":723698918.39,
  "out":str(out)},indent=2))
def source_line_str(lines,prefix):
 found=[l for l in lines if l.strip().startswith(prefix) and len(MONEY.findall(l))==1]
 verify(len(found)==1,"Unique 2026 balance row "+prefix)
 return found[0]
if __name__=="__main__":run()
