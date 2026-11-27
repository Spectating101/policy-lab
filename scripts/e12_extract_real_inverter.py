#!/usr/bin/env python3
"""E12: verify exact original third-party inverter source before extracting fixed site rows."""
import argparse,csv,hashlib,io,json
from pathlib import Path
MANIFEST=Path(__file__).resolve().parent.parent/'docs/research/data/e12_inverter_site/manifest.json'
def export(data, manifest):
    assert hashlib.sha256(data).hexdigest()==manifest['source_sha256'],'Source SHA changed; review/re-pin before using'
    assert len(data)==manifest['source_bytes'],'Original source size changed'
    inp=csv.DictReader(io.StringIO(data.decode('utf-8-sig')))
    cols=['datetime_local','active_power_kw','daily_energy_kwh','cumulative_energy_kwh','inverter_status']
    assert set(cols).issubset(inp.fieldnames),'Huawei inverter fields missing'
    rows=[{k:r[k] for k in cols} for r in inp if '2025-06-10'<=r['datetime_local'][:10]<='2025-06-11']
    assert len(rows)==48,'Missing/duplicated site hours'
    out=io.StringIO(newline='');writer=csv.DictWriter(out,fieldnames=cols,lineterminator='\n')
    writer.writeheader();writer.writerows(rows)
    result=out.getvalue().encode('utf-8')
    assert hashlib.sha256(result).hexdigest()==manifest['excerpt_sha256'],'Unexpected excerpt hash'
    return result
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--source',required=True);p.add_argument('--out',required=True)
    opts=p.parse_args();manifest=json.loads(MANIFEST.read_text())
    data=export(Path(opts.source).read_bytes(),manifest)
    Path(opts.out).write_bytes(data)
    print(json.dumps({'verified_original_sha256':manifest['source_sha256'],'excerpt_sha256':hashlib.sha256(data).hexdigest(),'hours':48}))
if __name__=='__main__':main()
