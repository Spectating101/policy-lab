#!/usr/bin/env python3
"""Deterministic, static self-service starter kit. No tokens, keys or private source inputs."""
from pathlib import Path
import zipfile, hashlib, shutil, json, os, subprocess

ROOT=Path(__file__).resolve().parent.parent
PACK=ROOT/"docs/product/e11_starter_kit"
PUB=ROOT/"frontend/public/kits"
CONTEXT=ROOT/"docs/research/data/e11_opsd_context"
SAMPLE=ROOT/"docs/product/e8_reviewer_packet/sample-unsigned.csv"
EXCERPT=CONTEXT/"opsd_de_solar_2018_07_01_02.csv"

NODE=r'''
import {readFile,writeFile} from 'node:fs/promises';
import {assessLocalCsv,portableE7Report} from './frontend/src/lib/e7ExternalAssessment.js';
import {makeEvidenceCheckBrief} from './frontend/src/lib/e11ProductBrief.js';
const csv=await readFile('docs/product/e8_reviewer_packet/sample-unsigned.csv','utf8');
const report=await assessLocalCsv({text:csv,capacityKw:5,filename:'sample-unsigned.csv'});
const exportReport=portableE7Report(report);
if(report.provenance_level!=='L0'||report.policies[0].result!=='ADMIT_WITH_LIMIT'
||report.policies[1].result!=='BLOCKED'||report.policies[2].result!=='BLOCKED')throw Error('Starter example policy boundaries changed');
await writeFile('docs/product/e11_starter_kit/example-assessment.json',JSON.stringify(exportReport,null,2)+String.fromCharCode(10));
await writeFile('docs/product/e11_starter_kit/example-brief.md',makeEvidenceCheckBrief(report));
console.log(JSON.stringify({example:report.case_id,policies:report.policies.map(x=>x.result)}));
'''
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
    PUB.mkdir(exist_ok=True,parents=True)
    (ROOT/"frontend/public/data").mkdir(exist_ok=True,parents=True)
    manifest=json.loads((CONTEXT/"manifest.json").read_text())
    if sha(EXCERPT)!=manifest["excerpt_sha256"] or not manifest["capacity_is_country_aggregate"] or manifest["allow_e7_single_site_csv"]:
        raise ValueError("Source-pinned OPSD context violated grid-only contract")
    subprocess.run(["node","--input-type=module","-e",NODE],cwd=ROOT,check=True)
    shutil.copyfile(SAMPLE,PUB/"sample-unsigned.csv")
    shutil.copyfile(EXCERPT,ROOT/"frontend/public/data/opsd_de_solar_2018_07_01_02.csv")
    paths={
       "START_HERE.md":PACK/"START_HERE.md",
       "CSV_SCHEMA.md":PACK/"CSV_SCHEMA.md",
       "LIMITS_AND_USE.md":PACK/"LIMITS_AND_USE.md",
       "sample-unsigned.csv":SAMPLE,
       "example-assessment.json":PACK/"example-assessment.json",
       "example-brief.md":PACK/"example-brief.md",
       "real-grid-context.csv":EXCERPT,
       "real-grid-manifest.json":CONTEXT/"manifest.json",
       "real-site-inverter-hourly.csv":ROOT/"docs/research/data/e12_inverter_site/site_a_2025_06_10_11.csv",
       "real-site-inverter-manifest.json":ROOT/"docs/research/data/e12_inverter_site/manifest.json",
       "utility-directional-sample.csv":PACK/"utility-directional-sample.csv",
       "SOURCE_FORMATS.md":ROOT/"docs/product/E12_SOURCE_AWARE_FORMATS.md",
       "CROSS_SOURCE_RECONCILIATION.md":ROOT/"docs/product/E13_CROSS_SOURCE_RECONCILIATION.md",
       "FICTIONAL-matched-utility-70pct.csv":PACK/"e13_synthetic_matched_utility.csv",
    }
    dest=PUB/"policy-lab-evidence-check-starter.zip"
    with zipfile.ZipFile(dest,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as zipf:
        for name,path in sorted(paths.items()):
            info=zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0))
            info.compress_type=zipfile.ZIP_DEFLATED
            info.external_attr=0o644<<16
            zipf.writestr(info,path.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    quick=ROOT/"docs/product/e15_quickstart"
    small_files={name:quick/name for name in ["START_HERE.md","EXAMPLE_RESULT.md","FICTIONAL-sample.csv"]}
    quick_dest=PUB/"policy-lab-quickstart.zip"
    with zipfile.ZipFile(quick_dest,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for name,path in sorted(small_files.items()):
            info=zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0))
            info.compress_type=zipfile.ZIP_DEFLATED
            info.external_attr=0o644<<16
            z.writestr(info,path.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    if small_files["FICTIONAL-sample.csv"].read_bytes()!=SAMPLE.read_bytes():
        raise ValueError("Quickstart sample diverged from canonical fixture")
    print(json.dumps({"bundle":str(dest),"sha256":sha(dest),"files":sorted(paths),"bytes":dest.stat().st_size,
        "quickstart_bundle":str(quick_dest),"quickstart_sha256":sha(quick_dest),"quickstart_files":sorted(small_files)}))
if __name__=="__main__":main()
