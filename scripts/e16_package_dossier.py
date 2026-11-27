#!/usr/bin/env python3
"""E16: fixed-metadata archives of an already VERIFIED, fictional Claim Dossier.

ZIP bytes are reproducible for an identical input dossier directory. Building a
fresh dossier changes runtime receipt timestamps; do not claim identical ZIPs
across fresh builds. Full ZIP contains normalized readings: private for real data.
"""
import argparse, hashlib, json, pathlib, subprocess, zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
def sha(b): return hashlib.sha256(b).hexdigest()
def archive(files,destination):
    destination.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(destination,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for name,path in sorted(files):
            if not path.is_file(): raise RuntimeError('Missing '+name)
            info=zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0))
            info.external_attr=0o644<<16
            info.compress_type=zipfile.ZIP_DEFLATED
            z.writestr(info,path.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(destination) as z:
        if z.testzip() is not None: raise RuntimeError('ZIP CRC failure')
        if sorted(z.namelist())!=sorted(name for name,_ in files):raise RuntimeError('Missing ZIP member')
    return {'path':str(destination),'sha256':sha(destination.read_bytes()),
            'bytes':destination.stat().st_size,'members':len(files)}
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--dir',required=True)
    p.add_argument('--out',required=True,help='Output PREFIX; generates PREFIX-full.zip and PREFIX-summary.zip')
    opt=p.parse_args()
    directory=pathlib.Path(opt.dir).resolve()
    manifest=json.loads((directory/'manifest.json').read_text())
    if manifest.get('preparation')!='DECLARED_FICTIONAL_PUBLIC_SAMPLE':
        raise RuntimeError('Demonstration archive can distribute only the vetted fictional input')
    command=['node','scripts/e16_claim_dossier.mjs','verify','--dir',str(directory)]
    subprocess.run(command,cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
    members=[]
    for path in sorted(directory.rglob('*')):
        if path.is_symlink():raise RuntimeError('No symlinks in archive')
        if path.is_file():members.append(('EXAMPLE-PV-CLAIM-001/'+path.relative_to(directory).as_posix(),path))
    prefix=pathlib.Path(opt.out).resolve()
    full=archive(members,pathlib.Path(str(prefix)+'-full.zip'))
    # A summary must NEVER accidentally ship the source or case evidence.
    kept=['SHAREABLE_SUMMARY.json','DOSSIER.md']
    summary=archive([('EXAMPLE-PV-CLAIM-001/'+x,directory/x) for x in kept],
                    pathlib.Path(str(prefix)+'-summary.zip'))
    with zipfile.ZipFile(summary['path']) as z:
        if any('evidence-envelope' in n or n.endswith('.csv') for n in z.namelist()):
            raise RuntimeError('Summary archive accidentally includes source intervals')
    print(json.dumps({'full_replay_contains_readings':True,'summary_only_contains_no_readings':True,
                      'fresh_builds_may_change_receipt_timestamps':True,
                      'full':full,'summary':summary},indent=2))
if __name__=='__main__':main()
