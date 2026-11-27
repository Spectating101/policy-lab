#!/usr/bin/env python3
"""E17: measured local E16 dossier delivery effort, distinct from unmeasured human labor.

Research-only, fictional sample. No hosted inference, payment or customer data.
"""
import argparse, json, math, os, platform, resource, shutil, statistics, subprocess, sys, tempfile, time, zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
POLICIES=['LAB-CASE-OPEN-004','ENERGY-CASE-PILOT-005','ENERGY-CASE-STRICT-006']
def call(args):
    before=resource.getrusage(resource.RUSAGE_CHILDREN)
    start=time.perf_counter()
    p=subprocess.run(args,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=180)
    wall=time.perf_counter()-start
    after=resource.getrusage(resource.RUSAGE_CHILDREN)
    if p.returncode:
        raise RuntimeError('command failed: '+' '.join(args[:2])+' '+p.stderr[:550])
    return {'wall_s':round(wall,4),
      'child_cpu_user_s':round(after.ru_utime-before.ru_utime,4),
      'child_cpu_system_s':round(after.ru_stime-before.ru_stime,4)}
def quantile(xs,q):
    ordered=sorted(xs)
    return round(ordered[max(0,math.ceil(q*len(xs))-1)],4)
def stats(items,key):
    xs=[v[key] for v in items]
    return {'n':len(xs),'min':round(min(xs),4),'median':round(statistics.median(xs),4),
      'p90_nearest_rank':quantile(xs,.9),'max':round(max(xs),4)}
def sampled_fixture():
    csv=ROOT/'docs/product/e8_reviewer_packet/sample-unsigned.csv'
    return max(0,len(csv.read_text().splitlines())-1)
def bench(runs,warmups):
    records=[]
    for idx in range(runs+warmups):
        with tempfile.TemporaryDirectory(prefix='e17-conversion-') as base:
            base=Path(base)
            dossier=base/'claim'
            stages={}
            stages['build']=call(['node','scripts/e16_claim_dossier.mjs','build','--out',str(dossier)])
            stages['verify']=call(['node','scripts/e16_claim_dossier.mjs','verify','--dir',str(dossier)])
            stages['package']=call(['python3','scripts/e16_package_dossier.py','--dir',str(dossier),'--out',str(base/'published')])
            full=base/'published-full.zip'
            summary=base/'published-summary.zip'
            with zipfile.ZipFile(full) as z:
                assert len(z.namelist())==35,'unexpected deliverable ZIP'
                z.extractall(base/'extracted')
            stages['extracted_reverify']=call(['node','scripts/e16_claim_dossier.mjs','verify','--dir',str(base/'extracted'/'EXAMPLE-PV-CLAIM-001')])
            manifest=json.loads((dossier/'manifest.json').read_text())
            assert len(manifest['artifacts'])==34,'dossier inventory changed'
            assert [p['result'] for p in manifest['separate_policy_runs']]==['ADMIT_WITH_LIMIT','BLOCKED','BLOCKED']
            line={'stages':stages,
               'total_wall_s':round(sum(v['wall_s'] for v in stages.values()),4),
               'total_child_cpu_s':round(sum(v['child_cpu_user_s']+v['child_cpu_system_s'] for v in stages.values()),4),
               'full_archive_bytes':full.stat().st_size,'summary_archive_bytes':summary.stat().st_size,
               'full_archive_members':35,'dossier_inventory_files':34}
            if idx>=warmups:records.append(line)
    stagekeys=['build','verify','package','extracted_reverify']
    return {'schema':'policylab.e17_conversion_delivery_benchmark.v1',
      'classification':'MEASURED_NONCOMMERCIAL_MACHINE_RESOURCE_ONLY',
      'input':'THREE_HOUR_FICTIONAL_L0_CASE',
      'source_rows':sampled_fixture(),
      'source_policies':POLICIES,
      'execution_environment':{'platform':platform.system(),'arch':platform.machine(),
       'cpu_logical':os.cpu_count(),'python_version':platform.python_version(),
       'node_version':subprocess.run(['node','--version'],text=True,capture_output=True).stdout.strip()},
      'runs':runs,'warmup_runs_excluded':warmups,'stage_wall_seconds':{k:stats([x['stages'][k] for x in records],'wall_s') for k in stagekeys},
      'overall_wall_seconds':stats(records,'total_wall_s'),
      'overall_child_cpu_seconds':stats(records,'total_child_cpu_s'),
      'full_archive_bytes':{'min':min(x['full_archive_bytes'] for x in records),'max':max(x['full_archive_bytes'] for x in records)},
      'summary_archive_bytes':{'min':min(x['summary_archive_bytes'] for x in records),'max':max(x['summary_archive_bytes'] for x in records)},
      'details':records,
      'limits':['Benchmark excludes human intake, provenance verification, legal/privacy review, interpretation, client questions, and support.',
       'Machine wall time depends on Optiplex load; per-run CPU is aggregate child process usage, not metered power or cloud cost.',
       'Dossier builder is fixed to fictional three-row data; not a general customer ingestion service.',
       'All benchmark source values are invented; no source authenticity or commercial willingness-to-pay implied.']}
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--runs',type=int,default=7)
    p.add_argument('--warmup',type=int,default=1)
    p.add_argument('--out',required=True)
    a=p.parse_args()
    if not 2<=a.runs<=30 or not 0<=a.warmup<=3:p.error('runs 2..30; warmup 0..3')
    result=bench(a.runs,a.warmup)
    out=Path(a.out);out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({'saved_to':str(out),'runs':a.runs,
     'wall':result['overall_wall_seconds'],'child_cpu':result['overall_child_cpu_seconds'],
     'stage_medians':{k:v['median'] for k,v in result['stage_wall_seconds'].items()},
     'full_bytes':result['full_archive_bytes'],'summary_bytes':result['summary_archive_bytes']},indent=2))
if __name__=='__main__':main()
