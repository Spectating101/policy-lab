#!/usr/bin/env python3
"""Publish ONLY pinned CC BY 4.0 public source exemplar, never arbitrary evidence.
Exact verified inverter-only dossier is packaged with deterministic metadata.
The contained original is PUBLIC third-party research data; verifier does NOT
authenticate meter source, owner, export, rights, or externally signed custody.
"""
import hashlib,json,os,pathlib,subprocess,sys,tempfile,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
SOURCE=ROOT/'docs/product/rc1/site_a_frozen_48h.csv'
ZIP=ROOT/'frontend/public/kits/policy-lab-public-inverter-full-replay.zip'
META=ROOT/'docs/product/offer_v1/PUBLIC_INVERTER_REPLAY.json'
EXPECTED_SOURCE='c75822f7a7aa40bc690eeb7a75ecceeb5a1a2cafcb0257e3555067d768e8a319'
SOURCE_ORIGINAL_REV='a26efb4cb001618037602e1df571b5df0cf264e6'
PREFIX='PUBLIC-INVERTER-CASE/'
def sha(b):return hashlib.sha256(b).hexdigest()
def check(x,msg):
 if not x:raise RuntimeError('Public inverter replay: '+msg)
def run(args):
 p=subprocess.run([sys.executable if args[0].endswith('.py') else 'node',*args],
   cwd=ROOT,capture_output=True,text=True,timeout=100)
 check(p.returncode==0,'assessment/replay failed: '+p.stderr[:400])
 return json.loads(p.stdout)
def main():
 b=SOURCE.read_bytes()
 check(sha(b)==EXPECTED_SOURCE,'PUBLIC source was modified; do not publish')
 protocol=json.loads((ROOT/'docs/product/rc1/BENCHMARK_PROTOCOL_FROZEN.json').read_text())
 p=protocol['sources'][0]
 check(p['id']=='site_a' and p['revision']==SOURCE_ORIGINAL_REV and p['capacity_kw']==50 and
       p['offset']=='+03:00','frozen source protocol changed unexpectedly')
 with tempfile.TemporaryDirectory(prefix='policy-lab-published-replay-') as tmp:
  case=pathlib.Path(tmp)/'case'
  built=run(['scripts/inverter_generation_dossier.mjs','build','--csv',str(SOURCE),
   '--capacity-kw','50','--utc-offset','+03:00','--out',str(case),'--acknowledge-authorized'])
  check(built['source_sha256']==EXPECTED_SOURCE and built['gross_ac_kwh']==366.2526,
    'public case results changed')
  replay=run(['scripts/inverter_generation_dossier.mjs','verify','--dir',str(case),
   '--expect-manifest-sha256',built['manifest_sha256']])
  check(replay['verified'] and not replay['source_custody_authenticated'] and
    all(x['result']=='BLOCKED' for x in replay['policies']),
    'public replay has unsupported energy claim')
  members=[]
  for f in case.rglob('*'):
   check(not f.is_symlink(),'symlink in source case')
   if f.is_file():
    relative=f.relative_to(case).as_posix()
    check(all(v.isalnum() or v in '._-/' for v in relative),'unsafe path')
    members.append((PREFIX+relative,f.read_bytes()))
  check(len(members)==6,'incorrect full replay inventory')
  attribution=(
   '# Published research evidence, not authenticated meter export\n\n'
   'Original source: Linca et al., PV-Generation-Dataset,\n'
   'https://github.com/upb-nlp/PV-Generation-Dataset\n'
   f'Pinned original repository revision: {SOURCE_ORIGINAL_REV}\n'
   'Publisher dataset license declaration: CC BY 4.0.\n'
   f'48-hour derived CSV SHA-256: {EXPECTED_SOURCE}\n'
   'The 50 kW capacity and +03:00 fixed offset are declared screening inputs;\n'
   'not independently audited plant metadata, grid export or legal rights.\n'
   'Previously analyzed full-year source: not pristine scientific holdout.\n\n'
   'From matching Node 22 repository checkout after extraction:\n'
   'node scripts/inverter_generation_dossier.mjs verify --dir ./PUBLIC-INVERTER-CASE '
   '--expect-manifest-sha256 '+built['manifest_sha256']+'\n\n'
   'This local replay independently re-executes the *same* E12/constraint-core\n'
   'algorithm. It does not authenticate the physical measurements. The ZIP maker\n'
   'and manifest pin both originate from this repository; an independent trusted\n'
   'release pin is needed to resist malicious replacement of the entire source.\n'
  )
  members.append(('PUBLIC_SOURCE_ATTRIBUTION_AND_REPLAY.txt',attribution.encode()))
  ZIP.parent.mkdir(parents=True,exist_ok=True)
  with zipfile.ZipFile(ZIP,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
   for name,payload in sorted(members):
    info=zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0))
    info.external_attr=0o600<<16
    info.compress_type=zipfile.ZIP_DEFLATED
    z.writestr(info,payload)
  with zipfile.ZipFile(ZIP) as z:
   check(z.testzip() is None and len(z.namelist())==7,'ZIP invalid')
   check(sha(z.read(PREFIX+'source/input.csv'))==EXPECTED_SOURCE,'source ZIP mismatch')
   check(sha(z.read(PREFIX+'manifest.json'))==built['manifest_sha256'],'manifest ZIP mismatch')
  meta={'schema':'policylab.published_inverter_full_replay_example.v1',
   'research_only':True,'published_source_only':True,
   'source_sha256':EXPECTED_SOURCE,
   'manifest_sha256':built['manifest_sha256'],
   'zip_sha256':sha(ZIP.read_bytes()),
   'zip_bytes':ZIP.stat().st_size,'entries':7,
   'source_custody_authenticated':False,'verified_grid_export':False,
   'issuance_authorized':False,
   'claim_outcomes':[x['result'] for x in replay['policies']],
   'included_original_rows':True,
   'original_license':'Publisher CC BY 4.0; attribution in archive',
   'replay':'node scripts/inverter_generation_dossier.mjs verify --dir PATH --expect-manifest-sha256 '+built['manifest_sha256']}
  META.write_text(json.dumps(meta,indent=2)+'\n')
  print(json.dumps(meta,indent=2))
if __name__=='__main__':
 try:main()
 except Exception as e:
  print(str(e),file=sys.stderr);sys.exit(1)
