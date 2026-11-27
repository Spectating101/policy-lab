#!/usr/bin/env python3
"""Restore only frozen study dependencies; never update the original manifests.

Run from the repository root. All acquired/mapped meter data stay in downloads/.
The original real_pass_check.write_mapped and subdaily preparation code are reused.
"""
import argparse
import csv
import hashlib
import importlib.util
import io
import json
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'downloads/pvdaq-fixes-recheck'
BASE = 'https://oedi-data-lake.s3.amazonaws.com/'


def load(p):
    return json.loads((ROOT / p).read_text())


def digest(body):
    return hashlib.sha256(body).hexdigest()


def save(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, indent=2) + '\n')


def module(name, p):
    spec = importlib.util.spec_from_file_location(name, ROOT / p)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive-root', action='append', default=[],
                        help='Read-only checkout root containing an earlier downloads directory')
    archives = [Path(p).resolve() for p in parser.parse_args().archive_root]
    OUT.mkdir(parents=True, exist_ok=True)
    frozen = load('docs/real-pass-check/PRE_SCREEN.json')
    real = load('docs/real-pass-check/manifest.json')['requests']
    sub = load('docs/pvdaq-subdaily/manifest.json')['requests']
    daily = load('docs/pvdaq-trial/manifest.json')['files']
    prep = load('docs/pvdaq-subdaily/preparation.json')
    selection = load('docs/pvdaq-trial/selection.json')['selected']
    wanted = {u for f in frozen['families'] for s in f['systems'] for u in s['source_urls']}
    wanted |= {r['url'] for r in real for f in frozen['families'] for s in f['systems']
               if r['url'].endswith(f"/{s['system_id']}_system_metadata.json")}
    wanted |= {s[k] for s in prep['systems'] for k in ('source_url', 'metadata_url')}
    wanted |= {BASE + s[k] for s in selection for k in ('source_key', 'metadata_key')}
    wanted.add('https://raw.githubusercontent.com/openEDI/documentation/main/pvdaq.md')
    # Retain NIST channel/UTC provenance as well as the objects used by the mapper.
    wanted |= {s[k] for f in frozen['families'] for s in f['systems']
               for k in ('metric_url', 'timezone_evidence_url') if k in s}
    records = {}
    for manifest, rr in [('docs/real-pass-check/manifest.json', real),
                         ('docs/pvdaq-subdaily/manifest.json', sub),
                         ('docs/pvdaq-trial/manifest.json', daily)]:
        for rec in rr:
            if rec['url'] not in wanted:
                continue
            assert rec.get('sha256') and rec.get('path'), rec['url']
            prior = records.get(rec['url'])
            if prior:
                assert prior['sha256'] == rec['sha256'], rec['url']
                prior['manifests'].append(manifest)
                prior['paths'].append(rec['path'])
            else:
                records[rec['url']] = {**rec, 'manifests': [manifest], 'paths': [rec['path']]}
    assert wanted == records.keys(), wanted - records.keys()

    def acquire(rec):
        available = [ROOT / p for p in rec['paths'] if (ROOT / p).exists()]
        archive = next((base / p for base in archives for p in rec['paths']
                        if (base / p).is_file()), None)
        p = available[0] if available else ROOT / rec['path']
        mode = 'existing' if available else 'copied from read-only archive' if archive else 'downloaded'
        at = datetime.now(timezone.utc).isoformat()
        if available:
            body = p.read_bytes()
        elif archive:
            body = archive.read_bytes()
            assert len(body) == rec['bytes'] and digest(body) == rec['sha256'], archive
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(body)
        else:
            req = urllib.request.Request(rec['url'], headers={'User-Agent': 'PolicyLab-fixes-recheck/1.0'})
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(req, timeout=90) as response:
                        assert response.status == 200, rec['url']
                        body = response.read()
                    break
                except (OSError, TimeoutError):
                    if attempt == 2:
                        raise
            assert len(body) == rec['bytes'] and digest(body) == rec['sha256'], rec['url']
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(body)
        assert len(body) == rec['bytes'] and digest(body) == rec['sha256'], rec['url']
        print(mode, rec['bytes'], rec['url'], flush=True)
        return {'url': rec['url'], 'path': str(p.relative_to(ROOT)), 'bytes': len(body),
                'sha256': digest(body), 'checked_at': at, 'mode': mode, 'manifests': rec['manifests']}

    with ThreadPoolExecutor(max_workers=4) as pool:
        acquired = list(pool.map(acquire, records.values()))
    save(OUT / 'acquisition.json', acquired)
    by_url = {r['url']: r for r in acquired}

    def read(url):
        rec = by_url[url]
        body = (ROOT / rec['path']).read_bytes()
        assert digest(body) == rec['sha256']
        return body

    original = module('real_pass', 'scripts/real_pass_check.py')
    original.get = read
    mapped = []
    for family in frozen['families']:
        for s in family['systems']:
            got = original.write_mapped(s['system_id'], s['month'], s['channel'], s['source_urls'],
                                        s['context'], s['minutes'], s['alignment'], s['time_column'])
            for key in ('mapped_sha256', 'lineage_sha256', 'rows'):
                assert got[key] == s[key], (s['system_id'], key)
            mapped.extend([{'path': s['mapped_path'], 'sha256': s['mapped_sha256']},
                           {'path': s['lineage_path'], 'sha256': s['lineage_sha256']}])
        content = []
        for i, s in enumerate(family['systems']):
            lines = (ROOT / s['mapped_path']).read_text().splitlines()
            content.extend(lines if i == 0 else lines[1:])
        p = ROOT / family['fleet_path']
        p.write_text('\n'.join(content) + '\n')
        assert digest(p.read_bytes()) == family['fleet_sha256']
        mapped.append({'path': family['fleet_path'], 'sha256': family['fleet_sha256']})

    # Redirect the original preparation's evidence write, preserving its mapping.
    original_sub = module('subdaily', 'scripts/pvdaq_subdaily_trial.py')
    original_sub.read = read
    mirror = OUT / 'subdaily-records'
    save(mirror / 'candidate-inventory.json', load('docs/pvdaq-subdaily/candidate-inventory.json'))
    original_sub.MANIFEST = mirror / 'manifest.json'
    original_sub.prepare_diagnostic()
    assert json.loads((mirror / 'preparation.json').read_text()) == prep
    for s in prep['systems']:
        assert digest((ROOT / s['input_path']).read_bytes()) == s['input_sha256']
        mapped.append({'path': s['input_path'], 'sha256': s['input_sha256']})
    fleet = ROOT / 'downloads/pvdaq-subdaily/diagnostic-inputs/fleet.csv'
    assert digest(fleet.read_bytes()) == prep['fleet_sha256']
    mapped.append({'path': str(fleet.relative_to(ROOT)), 'sha256': prep['fleet_sha256']})

    # Daily records have pinned raw responses and row lineage, but no frozen mapped hash.
    fields = ['timestamp', 'site', 'kwh', 'lat', 'lon', 'capacity_kw', 'utc_offset_hours']
    fleet_rows = []
    for s in selection:
        meta = json.loads(read(BASE + s['metadata_key']))
        raw = csv.DictReader(io.StringIO(read(BASE + s['source_key']).decode()))
        rows, lineage = [], []
        for line, row in enumerate(raw, 2):
            day, value = row[''], row[s['column']]
            if not '2025-01-01' <= day < '2025-02-01':
                continue
            assert value and math.isfinite(float(value)) and float(value) >= 0
            dt = datetime.fromisoformat(day).replace(tzinfo=ZoneInfo(s['timezone']))
            rows.append([dt.isoformat(), f"PVDAQ-{s['system_id']}", value,
                         meta['Site']['latitude'], meta['Site']['longitude'],
                         meta['System']['power'], dt.utcoffset().total_seconds() / 3600])
            lineage.append({'date': day, 'source_line': line})
        assert lineage == s['lineage'] and len(rows) == s['rows']
        assert sum(float(r[2]) for r in rows) == s['total_kwh']
        p = ROOT / f"downloads/pvdaq-trial/prepared/{s['system_id']}.csv"
        p.parent.mkdir(parents=True, exist_ok=True)
        with p.open('w', newline='') as handle:
            writer = csv.writer(handle)
            writer.writerow(fields)
            writer.writerows(rows)
        fleet_rows.extend(rows)
        mapped.append({'path': str(p.relative_to(ROOT)), 'sha256': digest(p.read_bytes()),
                       'hash_scope': 'new mapping; raw hashes and frozen row lineage checked'})
    p = ROOT / 'downloads/pvdaq-trial/prepared/fleet.csv'
    with p.open('w', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(fields)
        writer.writerows(fleet_rows)
    save(OUT / 'mapped.json', mapped)
    print('Verified acquisition objects:', len(acquired), 'bytes:', sum(r['bytes'] for r in acquired))
    print('Verified frozen mappings/lineages:', len(mapped) - len(selection))


if __name__ == '__main__':
    main()
