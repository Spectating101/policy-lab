#!/usr/bin/env python3
"""Independent analytic oracle for a SYNTHETIC isolated low-voltage DC bus.

This tool deliberately does not import Policy Lab's JS constraints/policies.
It generates a reproducible CSV fixture from a PRE-COMMITTED profile; the
separate JavaScript validator must independently reproduce the arithmetic.
Neither instrument is a real hardware reading.
"""
import argparse,csv,datetime as dt,hashlib,json,pathlib,sys
from decimal import Decimal,getcontext
getcontext().prec=42
ROOT=pathlib.Path(__file__).resolve().parents[2]
PROTOCOL=ROOT/'docs/product/energy_reference_v1/FROZEN_PROTOCOL.json'
HEADERS=['start_utc','pv_w','load_w','charge_bus_w','discharge_bus_w',
         'spill_w','grid_export_w','secondary_pv_wh','secondary_load_wh']
D=lambda v:Decimal(str(v))
def ck(ok,message):
 if not ok:raise ValueError('PLRS-4 independent oracle: '+message)
def main():
 a=argparse.ArgumentParser();a.add_argument('--out',required=True);args=a.parse_args()
 destination=pathlib.Path(args.out).resolve()
 ck(not destination.exists(),'output path must be new for immutable replay')
 ck(str(destination).startswith(str(ROOT/'dist/research/energy-reference-v1/')),
    'outputs must remain in ignored private research path')
 data=PROTOCOL.read_bytes();protocol=json.loads(data)
 ck(protocol['schema']=='policylab.reference_station_dc_plant.v1.frozen','protocol mismatch')
 ck(protocol['site_type']=='ISOLATED_OFF_GRID_DC_BUS','not an isolated off-grid bench')
 rating=protocol['rated'];measurement=protocol['measurement']
 dt_h=D(protocol['cadence_minutes'])/D(60)
 charge_eff=D(rating['battery_charge_efficiency_decimal'])
 discharge_eff=D(rating['battery_discharge_efficiency_decimal'])
 ck(D(0)<charge_eff<=D(1) and D(0)<discharge_eff<=D(1),'bad battery efficiency')
 soc=D(rating['initial_soc_wh'])
 sums={k:D(0) for k in ['pv_wh','load_wh','charge_bus_wh','discharge_bus_wh',
                         'spill_wh','grid_export_wh','secondary_pv_wh','secondary_load_wh']}
 loss=D(0);prev_end=None;output=[]
 for i,r in enumerate(protocol['time_series']):
  t=dt.datetime.fromisoformat(r['start_utc'].replace('Z','+00:00'))
  ck(t.utcoffset()==dt.timedelta(0),'UTC required')
  if prev_end is not None:ck(prev_end==t,'gap/overlap in frozen source')
  prev_end=t+dt.timedelta(minutes=int(protocol['cadence_minutes']))
  values={k:D(r[k]) for k in ['pv_w','load_w','charge_bus_w','discharge_bus_w','spill_w','grid_export_w']}
  ck(all(x>=0 for x in values.values()),'negative energy flow')
  pv=values['pv_w'];load=values['load_w'];charge=values['charge_bus_w']
  discharge=values['discharge_bus_w'];spill=values['spill_w'];grid=values['grid_export_w']
  ck(grid==0,'off-grid bus has no utility export meter')
  ck(charge==0 or discharge==0,'simultaneous charge/discharge')
  for name,limit in [('pv_w','pv_max_w'),('load_w','load_max_w'),
                     ('charge_bus_w','charge_bus_max_w'),('discharge_bus_w','discharge_bus_max_w')]:
   ck(values[name]<=D(rating[limit]),'exceeds declared bench rating '+name)
  ck(pv+discharge==load+charge+spill,'DC bus power balance')
  charge_wh=charge*dt_h;discharge_wh=discharge*dt_h
  soc+=charge_wh*charge_eff-discharge_wh/discharge_eff
  loss+=charge_wh*(D(1)-charge_eff)+discharge_wh*(D(1)/discharge_eff-D(1))
  ck(D(0)<=soc<=D(rating['battery_capacity_wh']),'SOC outside rated range')
  for name in ['pv_w','load_w','charge_bus_w','discharge_bus_w','spill_w','grid_export_w']:
   sums[name.replace('_w','_wh')]+=values[name]*dt_h
  for key,origin in [('secondary_pv_wh','pv'),('secondary_load_wh','load')]:
   v=D(r[key]);ck(v>=0,'negative secondary meter')
   ck(abs(v-values[origin+'_w']*dt_h)<=D(measurement['secondary_per_interval_tolerance_wh']),
      'secondary channel outside tolerance '+key)
   sums[key]+=v
  output.append([r[h] for h in HEADERS])
 expected=protocol['expected']
 for field,v in sums.items():
  ck(abs(v-D(expected[field]))<D('0.00000001'),'frozen answer differs for '+field)
 ck(abs(soc-D(expected['soc_final_wh']))<D('0.000000000001'),'SOC expectation changed')
 ck(abs(loss-D(expected['battery_loss_wh']))<D('0.000000000001'),'battery loss expectation changed')
 ck(abs(sums['pv_wh']+sums['discharge_bus_wh']-sums['load_wh']
        -sums['charge_bus_wh']-sums['spill_wh'])<D('0.0000001'),'bus budget differs')
 ck(abs(sums['pv_wh']-sums['load_wh']-sums['spill_wh']-
        (soc-D(rating['initial_soc_wh']))-loss)<D('0.0000001'),'whole-system budget differs')
 ck(abs(soc-D(measurement['terminal_soc_observer_wh']))<=D(measurement['soc_tolerance_wh']),
    'secondary SOC reading disagreement')
 destination.mkdir(parents=True,mode=0o700)
 artifact=destination/'synthetic_offgrid_dc_readings.csv'
 with artifact.open('w',newline='',encoding='utf8') as f:
  writer=csv.writer(f,lineterminator='\n');writer.writerow(HEADERS);writer.writerows(output)
 summary={'schema':'policylab.plrs4_decimal_oracle.v1',
  'source_assurance':'SYNTHETIC_NOT_MEASURED', 'source_signature_verified':False,
  'physical_instrument_calibrated':False,'grid_export_register_present':False,
  'site_type':'ISOLATED_OFF_GRID_DC_BUS','policy_eligible_surplus_wh':'0',
  'source_frozen_protocol_sha256':hashlib.sha256(data).hexdigest(),
  'csv_sha256':hashlib.sha256(artifact.read_bytes()).hexdigest(),
  'rows':len(output),'integrator':'Python decimal independent oracle; no shared JS source',
  'totals':{k:str(v) for k,v in sums.items()},
  'battery_soc_final_wh':str(soc),
  'battery_internal_loss_wh':str(loss),
  'battery_observer_wh':str(measurement['terminal_soc_observer_wh']),
  'bus_energy_residual_wh':'0', 'claims_from_grid_export_allowed':False}
 (destination/'PYTHON_ORACLE.json').write_text(json.dumps(summary,indent=2)+'\n')
 print(json.dumps(summary,indent=2))
if __name__=='__main__':
 try:main()
 except Exception as error:print(str(error),file=sys.stderr);sys.exit(1)
