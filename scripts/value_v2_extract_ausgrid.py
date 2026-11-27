#!/usr/bin/env python3
"""Offline Ausgrid gross-meter extract from source-pinned public archive.

Exact two-source customer/date selection comes from precommitted protocol.
Raw interval excerpts are NEVER committed or placed into public frontend.
Source publisher rights require separate checking before redistribution.
"""
import argparse,csv,datetime as dt,hashlib,io,json,pathlib,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PROTOCOL=ROOT/'docs/product/value_benchmark_v2/FROZEN_PROTOCOL.json'
def sha(b):return hashlib.sha256(b).hexdigest()
def check(ok,msg):
 if not ok:raise ValueError('Ausgrid source extraction: '+msg)
def main():
 p=argparse.ArgumentParser()
 p.add_argument('--archive',required=True)
 p.add_argument('--out',required=True)
 a=p.parse_args()
 protocol_bytes=PROTOCOL.read_bytes();protocol=json.loads(protocol_bytes)
 check(protocol['schema']=='policylab.cross_provider_claim_decision_protocol.v2','unknown protocol')
 source=protocol['source'];selection=protocol['selection']
 archive=pathlib.Path(a.archive).resolve();out=pathlib.Path(a.out).resolve()
 check(out!=ROOT and not str(out).startswith(str(ROOT/'frontend/public')) and
       not str(out).startswith(str(ROOT/'docs')) and
       (not str(out).startswith(str(ROOT)) or str(out).startswith(str(ROOT/'dist/research/'))),
       'no tracked/public output')
 check(not out.exists(),'output folder must not already exist')
 raw=archive.read_bytes()
 check(sha(raw)==source['archive_sha256'],'source ZIP SHA-256 differs from frozen protocol')
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  check(source['annual_inner_filename'] in z.namelist(),'annual file missing')
  original=z.read(source['annual_inner_filename'])
 check(sha(original)==source['annual_inner_sha256'],'original annual CSV differs')
 fp=io.StringIO(original.decode('utf-8-sig'),newline='')
 rdr=csv.reader(fp)
 next(rdr);headers=next(rdr)
 check(headers[:5]==['Customer','Generator Capacity','Postcode','Consumption Category','date'],
       'unexpected source schema')
 check(headers[5]=='0:30' and headers[-1]=='0:00' and len(headers)==53,'unsupported time labels')
 dates=set(selection['dates']);ids=set(selection['customer_ids'])
 groups={}
 for line in rdr:
  if len(line)!=len(headers):continue
  customer,capacity,postcode,category,date=line[:5]
  if customer not in ids or date not in dates:continue
  check(category in selection['required_categories'],'unexpected category for selected case')
  key=(customer,date,category)
  check(key not in groups,'duplicate customer/day/category')
  vals=[float(v) if v.strip() else None for v in line[5:]]
  check(all(x is not None and x>=0 for x in vals),'blank/negative/nonfinite selected reading')
  groups[key]={'capacity_kw':float(capacity),'postcode':postcode,'values':vals}
 check(len(groups)==len(ids)*len(dates)*len(selection['required_categories']),
       'missing selected customer/date/category groups')
 out.mkdir(parents=True,mode=0o700)
 outputs=[]
 for cid in selection['customer_ids']:
  csvname='customer_'+cid+'_gross_channels_30min.csv'
  dest=out/csvname
  rows=[]
  capacity_set=set()
  for date in selection['dates']:
   data={}
   for category in selection['required_categories']:
    data[category]=groups[(cid,date,category)]
    capacity_set.add(data[category]['capacity_kw'])
   check(len(capacity_set)==1,'inconsistent stated generation capacity')
   for idx in range(48):
    dateobj=dt.datetime.strptime(date,'%d-%b-%y')
    start=dateobj+dt.timedelta(minutes=idx*30)
    stop=start+dt.timedelta(minutes=30)
    off=dt.timezone(dt.timedelta(hours=10))
    st=start.replace(tzinfo=off).isoformat(timespec='seconds')
    en=stop.replace(tzinfo=off).isoformat(timespec='seconds')
    rows.append([cid,st,en,
       *[format(data[k]['values'][idx],'.12g') for k in ('GG','GC','CL')]])
  check(len(rows)==selection['half_hour_intervals_per_customer'],'bad interval count')
  with dest.open('w',newline='') as f:
   writer=csv.writer(f,lineterminator='\n')
   writer.writerow(['customer_id','window_start','window_end','gross_generation_kwh',
        'general_consumption_kwh','controlled_load_kwh'])
   writer.writerows(rows)
  outputbytes=dest.read_bytes()
  outputs.append({'customer_id':cid,'filename':csvname,'derived_csv_sha256':sha(outputbytes),
    'source_original_annual_sha256':source['annual_inner_sha256'],
    'rows':len(rows),'declared_generator_capacity_kw':list(capacity_set)[0],
    'source_type':'AUSGRID_GROSS_METER_SEPARATE_CHANNELS_NOT_EXPORT'})
 (out/'source_provenance.json').write_text(json.dumps({
  'schema':'policylab.ausgrid_pinned_external_extract.v1',
  'protocol_sha256':sha(protocol_bytes),
  'archive_sha256':source['archive_sha256'],
  'annual_csv_sha256':source['annual_inner_sha256'],
  'source_custody_independently_authenticated':False,
  'time_zone':'Australia/Sydney July 2010 AEST UTC+10 only',
  'original_category_semantics':'GG generation; GC general; CL controlled load; NOT meter export',
  'outputs':outputs
 },indent=2)+'\n')
 print(json.dumps({'out':str(out),'outputs':outputs,'source_provenance_file':'source_provenance.json'},indent=2))
if __name__=='__main__':
 try:main()
 except Exception as e:
  print(str(e),file=sys.stderr);sys.exit(1)
