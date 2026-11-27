#!/usr/bin/env python3
"""E17 transparent hypothetical labor-cost sensitivity; NOT live Policy Lab prices."""
import argparse,json
from decimal import Decimal,ROUND_HALF_UP
from pathlib import Path
SCENARIOS=[
 {'id':'LOW_TOUCH_RESEARCH','description':'pre-authorized, supported data, uncomplicated explanation',
  'hours':{'intake':0.5,'data_qa':0.5,'interpretation':0.5,'handoff_support':0.25},
  'loaded_labor_ntd_per_h':800,'overhead_fraction':'0.15','distribution_compute_ntd':50,
  'target_contribution_margin':'0.35','buyer_loaded_ntd_per_h':1500},
 {'id':'BASELINE_MANUAL','description':'intake, structured QA, review memo and one response cycle',
  'hours':{'intake':1.5,'data_qa':1.5,'interpretation':1.5,'handoff_support':0.5},
  'loaded_labor_ntd_per_h':1200,'overhead_fraction':'0.20','distribution_compute_ntd':100,
  'target_contribution_margin':'0.40','buyer_loaded_ntd_per_h':1500},
 {'id':'CUSTOM_COMPLEX','description':'manual unsupported-source handling and additional scope review',
  'hours':{'intake':4,'data_qa':4,'interpretation':3,'handoff_support':3},
  'loaded_labor_ntd_per_h':2000,'overhead_fraction':'0.30','distribution_compute_ntd':500,
  'target_contribution_margin':'0.45','buyer_loaded_ntd_per_h':1500}
]
def money(x):return float(Decimal(str(x)).quantize(Decimal('0.01'),rounding=ROUND_HALF_UP))
def calc(s):
 hours=sum(s['hours'].values())
 labor=Decimal(str(hours))*Decimal(str(s['loaded_labor_ntd_per_h']))
 cost=labor*(1+Decimal(s['overhead_fraction']))+Decimal(str(s['distribution_compute_ntd']))
 fee=cost/(1-Decimal(s['target_contribution_margin']))
 equivalent=fee/Decimal(str(s['buyer_loaded_ntd_per_h']))
 return {**s,'staff_hours_assumed':money(hours),'loaded_labor_cost_ntd':money(labor),
  'modeled_fully_loaded_delivery_cost_ntd':money(cost),
  'hypothetical_fee_needed_for_target_margin_ntd':money(fee),
  'buyer_hours_of_labor_at_assumed_rate_to_equal_fee':money(equivalent)}
def main():
 p=argparse.ArgumentParser();p.add_argument('--out',required=True);args=p.parse_args()
 out=Path(args.out);out.parent.mkdir(parents=True,exist_ok=True)
 result={'schema':'policylab.e17_unit_economics_sensitivity.v1',
  'status':'HYPOTHETICAL_SCENARIOS_NOT_PRICES','currency':'NTD',
  'formula':'delivery_cost=staff_hours*loaded_hourly_cost*(1+overhead_fraction)+assumed_distribution_compute; hypothetical_fee=delivery_cost/(1-target_contribution_margin)',
  'human_time_to_serve_measured':False,'actual_electricity_cost_measured':False,
  'willingness_to_pay_observed':False,'price_recommendation':None,'pricing_authorized':False,
  'scenarios':[calc(x) for x in SCENARIOS],
  'cautions':['Illustrative assumptions; not actual Taiwan wage benchmarks, billing rates, sales quotes or buyer willingness to pay.',
   'Measured machine time must not substitute for human interpretation, owner consent, liability or review.',
   'Buyer hours equivalent is an arithmetic anchor, not measured client productivity gain.',
   'Any offer remains blocked while professional CLI accepts known impossible energy readings and other controls are incomplete.']}
 out.write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps({'saved_to':str(out),'scenarios':[{'id':s['id'],'assumed_hours':s['staff_hours_assumed'],'assumed_cost_ntd':s['modeled_fully_loaded_delivery_cost_ntd'],'hypothetical_fee_for_margin_ntd':s['hypothetical_fee_needed_for_target_margin_ntd']} for s in result['scenarios']]},indent=2))
if __name__=='__main__':main()
