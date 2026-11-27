#!/usr/bin/env python3
"""RC1 publicly redistributable seven-file research demonstration package.

Only CC BY 4.0-published third-party *inverter* excerpt (not operator signed
meter) plus benchmark results/protocol. Deterministic ZIP for unchanged inputs.
No private E19/E20 case, meter customer source, account or billing artifact.
"""
import hashlib,json,pathlib,zipfile,shutil
ROOT=pathlib.Path(__file__).resolve().parent.parent
F=ROOT/'docs/product/rc1'
DEST=ROOT/'frontend/public'
def sha(b):return hashlib.sha256(b).hexdigest()
def check(ok,msg):
 if not ok:raise RuntimeError('RC1 packaging: '+msg)
def build():
 p=json.loads((F/'BENCHMARK_PROTOCOL_FROZEN.json').read_text())
 r=json.loads((F/'results.json').read_text())
 check(r['frozen_protocol_sha256']==sha((F/'BENCHMARK_PROTOCOL_FROZEN.json').read_bytes()),'frozen protocol mismatch')
 check(len(r['site_results'])==2,'unexpected site count')
 check(r['key_scoring']['both_sources_evaluated'] and r['key_scoring']['both_sources_refused_grid_export'],
       'RC1 public sample outcomes not verified')
 check(not r['key_scoring']['differentiated_spreadsheet_arithmetic'],
       'do not misrepresent spreadsheet arithmetic advantage')
 files=[]
 for sid in ('site_a','site_b'):
  src=F/(sid+'_frozen_48h.csv')
  record=next(x for x in r['source_manifests'] if x['site']==sid)
  check(sha(src.read_bytes())==record['excerpt_sha256'],'excerpt SHA mismatch '+sid)
  check(len(src.read_text().splitlines())==49,'not exactly 48 hourly source records')
  files.append((sid+'_published_inverter.csv',src.read_bytes()))
  dest=DEST/'data'/('rc1_'+sid+'_public_48h.csv')
  dest.parent.mkdir(parents=True,exist_ok=True)
  dest.write_bytes(src.read_bytes())
 start="""# Evidence Readiness by Policy Lab — RC1 public research example

Two independently published Romanian inverter-site CSV excerpts, **not signed
utility export meters**. Each 48-hour site includes approximate *gross inverter
AC production*, NOT independently verified grid export, site net surplus,
certificates, saleable energy or financial rights.

1. Visit Policy Lab's `#check` interface, use the published-source path.
2. Inspect Site A (366.2526 kWh gross) / Site B (354.4947 kWh gross).
3. Observe all 3 research policies block surplus/export claims for inverter-only
inputs. Positive production is NOT evidence of a grid export transaction.
4. You can also choose Check my data and load one of these CSVs locally: format
inverter hourly, nameplate 50 kW (DECLARED, not verified), fixed offset +03:00
for Aug 18–19 2025. Files stay in the browser.
5. Compare source SHA-256 identities, actual rules and missing source custody.
6. For a *fully replayable private E19 generic interval-kWh* dossier, follow
E19/E20 documentation; inverter-only data cannot be forced into that schema.

This is not an independently blinded scientific holdout. Full original annual
2025 source series were already studied for E6d. These dates are a newly frozen
downstream product check, not a statistically independent site sample.

Attribution: Linca et al., PV-Generation-Dataset (2026),
https://github.com/upb-nlp/PV-Generation-Dataset
Pinned revision a26efb4cb001618037602e1df571b5df0cf264e6
Dataset publisher declares CC BY 4.0. Other original weather columns excluded.
Dataset measurements are not independently authenticated revenue-grade meters.
No signed custody, provenance tier upgrade, legal issuance or revenue claims.

We match a simple spreadsheet's gross-energy arithmetic; our added artifact
is provenance-aware, versioned research-policy refusal and its explanation.
Human time savings, adoption and economic willingness-to-pay remain unmeasured.
"""
 files +=[
  ('START_HERE.md',start.encode()),
  ('BENCHMARK_PROTOCOL_FROZEN.json',(F/'BENCHMARK_PROTOCOL_FROZEN.json').read_bytes()),
  ('BENCHMARK_RESULTS.json',(F/'results.json').read_bytes()),
  ('RESEARCH_REPORT.md',(F/'report.md').read_bytes()),
  ('ANALYST_DECISION_BRIEF.md',(F/'PUBLIC_SITE_A_DECISION_BRIEF.md').read_bytes())
 ]
 # The decision brief must derive from the actual E12 assessment, not
 # hand-written or fabricated meter values. It is a summary, not raw evidence.
 brief=(F/'PUBLIC_SITE_A_DECISION_BRIEF.md').read_text()
 check('366.2526 kWh' in brief and '3 of 3 research policies BLOCK' in brief,
       'analyst brief inconsistent with benchmark')
 check(r['source_manifests'][0]['excerpt_sha256'] in brief,
       'analyst brief source fingerprint mismatch')
 (DEST/'kits'/'policy-lab-rc1-decision-brief.md').parent.mkdir(parents=True,exist_ok=True)
 (DEST/'kits'/'policy-lab-rc1-decision-brief.md').write_text(brief)
 # Rebuild the Vite-local module from the SHA checked original public excerpt.
 # Do not relax Vite's sandbox to allow direct raw CSV imports outside frontend.
 source=F/'site_a_frozen_48h.csv'
 (ROOT/'frontend/src/lib/rc1PublishedInverterSample.js').write_text(
  '/* Generated source-pinned public inverter sample; NOT utility export. */\n'
  +'export default '+json.dumps(source.read_text())+';\n')
 dest=DEST/'kits'/'policy-lab-rc1-public-evidence.zip'
 dest.parent.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  for name,b in sorted(files):
   info=zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0))
   info.external_attr=0o644<<16;info.compress_type=zipfile.ZIP_DEFLATED
   z.writestr(info,b)
 with zipfile.ZipFile(dest) as z:
  check(z.testzip() is None and len(z.namelist())==len(files),'zip bad')
  check(not any('EVIDENCE-PRIVATE' in f or 'evidence-envelope' in f for f in z.namelist()),
        'private content in public starter')
 manifest={'schema':'policylab.rc1_public_product_package.v1',
  'research_only':True,'source_assurance':'L0',
  'full_E19_dossier_for_native_inverter_supported':False,
  'external_user_value_validated':False,
  'source_attribution':'Linca et al., PV-Generation-Dataset CC BY 4.0; https://github.com/upb-nlp/PV-Generation-Dataset',
  'zip_path':'frontend/public/kits/policy-lab-rc1-public-evidence.zip',
  'zip_sha256':sha(dest.read_bytes()),'zip_bytes':dest.stat().st_size,
  'members':[{'name':name,'sha256':sha(b),'bytes':len(b)} for name,b in files]}
 (F/'PUBLIC_PACKAGE_MANIFEST.json').write_text(json.dumps(manifest,indent=2)+'\n')
 print(json.dumps(manifest,indent=2))
if __name__=='__main__':build()
