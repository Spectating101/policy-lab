#!/usr/bin/env python3
"""E19 local-only dossier ZIP exporter. Summary is the safe(r) default.

A full archive contains original and normalized energy readings and requires a
second explicit acknowledgment. Neither variant is an authenticated meter.
"""
import argparse, hashlib, json, os, pathlib, re, subprocess, sys, zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
SCHEMA='policylab.local_authorized_dossier.v1'
def check(flag,msg):
    if not flag: raise RuntimeError('E19 archive: '+msg)
def valid_rel(s):
    return bool(re.fullmatch(r'[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*',s)) and '..' not in s.split('/')
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--dir',required=True,help='existing private full E19 dossier')
    parser.add_argument('--out',required=True,help='brand-new local .zip output path')
    parser.add_argument('--mode',choices=['summary','full'],default='summary')
    parser.add_argument('--confirm-private-source-disclosure',action='store_true')
    args=parser.parse_args()
    check(args.mode!='full' or args.confirm_private_source_disclosure,
          'full ZIP contains original and normalized readings; add --confirm-private-source-disclosure')
    check(args.mode!='summary' or not args.confirm_private_source_disclosure,
          'do not pass the full-export flag to a summary archive')
    root=pathlib.Path(args.dir).resolve()
    out=pathlib.Path(args.out).absolute()
    check(out.suffix.lower()=='.zip','--out must end in .zip')
    check(out.parent.resolve()==out.parent,'output parent must exist and must not be a symlink')
    check(not str(out).startswith(str(ROOT/'frontend/public')+'/') and
          not str(out).startswith(str(ROOT/'docs')+'/'),
          'do not export either archive into publicly served or tracked documentation directories')
    check(not str(out).startswith(str(root)+'/'),'archive must be outside dossier inventory directory')
    mf=json.loads((root/'manifest.json').read_text())
    check(mf.get('dossier_version')==SCHEMA,'not an E19 general authorized dossier')
    check(mf.get('authorization',{}).get('self_declaration_only') is True,
          'missing self-declared authorization boundary')
    check(mf.get('source_assurance')=='L0','higher source assurance cannot be inferred')
    verify=subprocess.run(['node','scripts/e19_authorized_dossier.mjs','verify','--dir',str(root)],
                          cwd=ROOT,capture_output=True,text=True,timeout=180)
    check(verify.returncode==0,'full dossier verifier rejected this input: '+verify.stderr[:260])
    if args.mode=='summary':
        members=[('SHAREABLE_SUMMARY.json',root/'SHAREABLE_SUMMARY.json'),
                 ('SUMMARY_README.md',root/'SUMMARY_README.md')]
        summary=json.loads(members[0][1].read_text())
        check(summary.get('replay_profile')=='SUMMARY_ONLY_REPLAY_UNAVAILABLE',
              'summary claims full replay')
        forbidden=['raw_readings_included','source_fingerprint_included','original_filename_included',
                   'observation_times_included','numerical_energy_amounts_included',
                   'externally_verified_custody']
        check(all(summary.get(x) is False for x in forbidden),'summary may disclose source data')
    else:
        members=[]
        for p in root.rglob('*'):
            check(not p.is_symlink(),'symlink in private directory')
            if p.is_file():
                rel=p.relative_to(root).as_posix()
                check(valid_rel(rel),'unsafe archive path')
                members.append((rel,p))
        check(len(members)>30,'incomplete private dossier')
    # No member names inherit original user-uploaded paths or unsafe user input.
    names=['POLICY-LAB-CASE/'+n for n,_ in members]
    check(len(names)==len(set(names)) and all(valid_rel(x) for x in names),'invalid ZIP members')
    fd=os.open(out,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    try:
        with os.fdopen(fd,'wb') as f,zipfile.ZipFile(f,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
            for name,p in sorted(members):
                info=zipfile.ZipInfo('POLICY-LAB-CASE/'+name,date_time=(1980,1,1,0,0,0))
                info.compress_type=zipfile.ZIP_DEFLATED
                info.external_attr=0o600<<16
                z.writestr(info,p.read_bytes())
        with zipfile.ZipFile(out) as z:
            check(z.testzip() is None,'ZIP CRC failed')
            check(sorted(z.namelist())==sorted(names),'ZIP contents mismatch')
            if args.mode=='summary':
                check(len(z.namelist())==2,'summary contains too many files')
                check(not any('source/' in x or 'cases/' in x or x.endswith('.csv') for x in z.namelist()),
                      'summary leaked original input or normalized evidence')
    except BaseException:
        out.unlink(missing_ok=True)
        raise
    b=out.read_bytes()
    print(json.dumps({'mode':args.mode,'out':str(out),'bytes':len(b),
                      'sha256':hashlib.sha256(b).hexdigest(),'files':len(members),
                      'contains_private_readings':args.mode=='full',
                      'custody_authenticated':False,'permission_verified_externally':False},indent=2))
if __name__=='__main__':
    try:main()
    except Exception as e:
        print(str(e),file=sys.stderr)
        sys.exit(1)
