#!/usr/bin/env python3
"""Source-pinned Belgian Fluvius register extractor for Policy Lab V3.
Original household meter numbers, names and raw records stay in private source
checkout; derived selected interval file is scratch-only and intentionally has
no meter/site ID. Validating source bytes ≠ independent physical custody.
"""
import argparse,csv,datetime as dt,hashlib,json,pathlib,subprocess,sys
from zoneinfo import ZoneInfo
ROOT=pathlib.Path(__file__).resolve().parent.parent
PROTO=ROOT/'docs/product/value_benchmark_v3/FROZEN_PROTOCOL.json'
FIELDS=['window_start','window_end','grid_import_kwh','grid_export_kwh','solar_generation_kwh']
def sha(b):return hashlib.sha256(b).hexdigest()
def ck(cond,msg):
 if not cond:raise ValueError('directional source extract: '+msg)
def numeric(x):return float(x) if x not in ('','NaN','nan','NA') else None
def main():
 p=argparse.ArgumentParser()
 p.add_argument('--source-root',required=True);p.add_argument('--out',required=True)
 a=p.parse_args()
 source_root=pathlib.Path(a.source_root).resolve()
 out=pathlib.Path(a.out).resolve()
 ck(not out.exists(),'output must be new')
 ck(out!=ROOT and not str(out).startswith(str(ROOT/'docs')) and not str(out).startswith(str(ROOT/'frontend/public')) and
    (not str(out).startswith(str(ROOT)) or str(out).startswith(str(ROOT/'dist/research/'))),'no public/committed output')
 protocol_bytes=PROTO.read_bytes();protocol=json.loads(protocol_bytes)
 s=protocol['source'];dates=protocol['selection']['days_utc']
 ck(protocol['schema']=='policylab.directional_export_cross_source.v3.frozen','unsupported protocol')
 try:
  revision=subprocess.check_output(['git','-C',str(source_root),'rev-parse','HEAD'],text=True,stderr=subprocess.DEVNULL).strip()
 except (subprocess.CalledProcessError,FileNotFoundError):
  raise ValueError('third-party source must be a Git checkout of exact original revision')
 ck(revision==s['revision'],'source Git revision mismatch')
 for name,digest in [(s['processed_path'],s['processed_sha256']),(s['raw_grid_meter_path'],s['raw_grid_meter_sha256']),
   ('process_data.py',s['processing_script_sha256'])]:
  file=source_root/name
  ck(file.is_file() and not file.is_symlink() and sha(file.read_bytes())==digest,
   'input source fingerprint mismatch '+name)
 record={}
 with (source_root/s['processed_path']).open(newline='') as f:
  for r in csv.DictReader(f):
   stamp=r.get('','').replace(' ','T')
   if any(stamp.startswith(d) for d in dates):
    ck(stamp not in record,'duplicate processed timestamp')
    record[stamp]=r
 ck(len(record)==192,'frozen processed window missing or has wrong rows')
 local=ZoneInfo('Europe/Brussels')
 register={}
 with (source_root/s['raw_grid_meter_path']).open(encoding='latin-1',newline='') as f:
  for row in csv.DictReader(f,delimiter=';'):
   kind=row['Registre']
   if kind not in ('Prélèvement Total','Injection Total'):continue
   if row['Unité']!='KWH':continue
   rawdate=row['Au (date)']+' '+row['À (heure)']
   end=dt.datetime.strptime(rawdate,'%d-%m-%y %H:%M:%S').replace(tzinfo=local).astimezone(dt.timezone.utc)
   stamp=end.isoformat(timespec='seconds').replace('+00:00','+00:00')
   key=stamp[:10]
   if key not in dates:continue
   bucket=register.setdefault(stamp,{})
   ck(kind not in bucket,'duplicate original register '+kind)
   val=numeric(row['Volume'])
   ck(val is not None and val>=0,'bad original register reading')
   bucket[kind]=val
 ck(len(register)==192,'original register 192 interval window absent')
 output=[]
 discrepancies=[]
 for ts,row in sorted(record.items()):
  expected=ts.replace(' ','T')
  ck(expected.endswith('+00:00'),'processed timestamps must explicitly be UTC')
  raw=register.get(expected)
  ck(raw and all(k in raw for k in ('Prélèvement Total','Injection Total')),
    'missing original directional register in interval')
  start=dt.datetime.fromisoformat(expected)-dt.timedelta(minutes=15)
  st=start.isoformat(timespec='seconds')
  end=dt.datetime.fromisoformat(expected).isoformat(timespec='seconds')
  imp=numeric(row.get('grid_import_kwh')); exp=numeric(row.get('grid_export_kwh'))
  ck(imp is not None and exp is not None,'missing processed register')
  if abs(imp-raw['Prélèvement Total'])>1e-9 or abs(exp-raw['Injection Total'])>1e-9:
   discrepancies.append({'time':expected,'processed_import':imp,'raw_import':raw['Prélèvement Total'],
      'processed_export':exp,'raw_export':raw['Injection Total']})
  pv=numeric(row.get('pv_kwh'))
  output.append([st,end,format(imp,'.12g'),format(exp,'.12g'),'' if pv is None else format(pv,'.12g')])
 # Freeze raw vs processed disagreements instead of hiding them.
 ck(not discrepancies,'processed source differs from original meter registers: '+json.dumps(discrepancies[:2]))
 ck(len(output)==protocol['selection']['expected_rows'],'wrong frozen window rows')
 ck(all(dt.datetime.fromisoformat(output[i][0])==dt.datetime.fromisoformat(output[i-1][1]) for i in range(1,len(output))),
    'source quarter hour intervals not contiguous')
 out.mkdir(parents=True,mode=0o700)
 derived=out/'selected_private_directional_15m.csv'
 with derived.open('w',newline='') as f:
  w=csv.writer(f,lineterminator='\n')
  w.writerow(FIELDS);w.writerows(output)
 summary={'schema':'policylab.v3_original_meter_reconciliation.v1',
  'protocol_sha256':sha(protocol_bytes),
  'source_commit_pinned':s['revision'],
  'processed_sha256':s['processed_sha256'],'raw_meter_sha256':s['raw_grid_meter_sha256'],
  'original_registers_reconciled':True,'original_register_mismatches':len(discrepancies),
  'selected_interval_rows':len(output),'derived_private_csv_sha256':sha(derived.read_bytes()),
  'raw_meter_identifiers_exported':False,'physical_custody_independently_authenticated':False,
  'meter_register_semantics':'Fluvius import=Prélèvement Total; export=Injection Total; as recorded in published homeowner project',
  'quantities':{'source_reported_import_kwh':round(sum(float(x[2]) for x in output),6),
    'source_reported_export_kwh':round(sum(float(x[3]) for x in output),6),
    'pv_generation_kwh':round(sum(float(x[4]) for x in output if x[4]),6),
    'solar_missing_intervals':sum(not x[4] for x in output)}}
 (out/'ORIGINAL_REGISTER_RECONCILIATION.json').write_text(json.dumps(summary,indent=2)+'\n')
 print(json.dumps(summary,indent=2))
if __name__=='__main__':
 try:main()
 except Exception as e: print(str(e),file=sys.stderr);sys.exit(1)
