#!/usr/bin/env python3
"""Trial acquisition/preparation, never changes the product screen. Stdlib only."""
import csv
import calendar
import math
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import fcntl
import hashlib
import io
import json
import os
import subprocess
import sys
import uuid
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/real-pass-check'
LOCAL = ROOT / 'downloads/real-pass-check'
BASE = 'https://oedi-data-lake.s3.amazonaws.com/'
NS = {'s': 'http://s3.amazonaws.com/doc/2006-03-01/'}


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
    temporary.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + '\n')
    os.replace(temporary, path)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def get(url):
    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {
        'schema': 'policylab.real_pass_check.acquisition.v1',
        'selection_rule': 'docs/real-pass-check/SELECTION.md', 'requests': []}
    old = next((r for r in manifest['requests'] if r['url'] == url), None)
    if old:
        path = ROOT / old['path']
        if path.exists():
            data = path.read_bytes()
            assert sha(data) == old['sha256'], path
            return data
    at = datetime.now(timezone.utc).isoformat()
    request = urllib.request.Request(url, headers={'User-Agent': 'PolicyLab-real-pass-check/1.0'})
    for attempt in range(3):
        try:
            try:
                response = urllib.request.urlopen(request, timeout=90)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                data = response.read()
                record = {'url': url, 'final_url': response.url, 'retrieved_at': at,
                          'status': response.code, 'bytes': len(data), 'sha256': sha(data),
                          'path': str((LOCAL / 'responses' / (sha(url.encode()) + '.bin')).relative_to(ROOT))}
            break
        except (TimeoutError, urllib.error.URLError) as error:
            with (LOCAL / 'manifest.lock').open('a') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                manifest = json.loads(manifest_path.read_text())
                manifest.setdefault('transport_errors', []).append({
                    'url': url, 'attempt': attempt + 1, 'at': datetime.now(timezone.utc).isoformat(),
                    'error': str(error), 'response_sha256': None, 'note': 'No complete response saved; no response hash exists'})
                save(manifest_path, manifest)
            print('RETRY', url, str(error), flush=True)
            if attempt == 2:
                raise
    if old:
        assert record['sha256'] == old['sha256'], 'Remote bytes changed: ' + url
    path = ROOT / record['path']
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    if not old:
        with (LOCAL / 'manifest.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else manifest
            existing = next((r for r in manifest['requests'] if r['url'] == url), None)
            if existing:
                assert record['sha256'] == existing['sha256']
            else:
                manifest['requests'].append(record)
                save(manifest_path, manifest)
    print(record['status'], len(data), url, flush=True)
    return data


def listing(prefix, delimiter=None):
    result = {'keys': [], 'prefixes': []}
    query = {'list-type': '2', 'prefix': prefix, 'max-keys': '1000'}
    if delimiter:
        query['delimiter'] = delimiter
    while True:
        root = ET.fromstring(get(BASE + '?' + urllib.parse.urlencode(query)))
        result['keys'] += [{'key': c.find('s:Key', NS).text,
                           'bytes': int(c.find('s:Size', NS).text)}
                          for c in root.findall('s:Contents', NS)]
        result['prefixes'] += [c.find('s:Prefix', NS).text for c in root.findall('s:CommonPrefixes', NS)]
        if root.find('s:IsTruncated', NS).text != 'true':
            return result
        query['continuation-token'] = root.find('s:NextContinuationToken', NS).text


def records(data):
    return list(csv.DictReader(io.StringIO(data.decode('utf-8-sig'))))


def discover():
    get('https://raw.githubusercontent.com/openEDI/documentation/main/pvdaq.md')
    get('https://data.openei.org/submissions/4568')
    listing('pvdaq/csv/', '/')
    index = records(get(BASE + 'pvdaq/csv/systems_20250729.csv'))
    save(LOCAL / 'index.json', index)
    print('INDEX HEADER', list(index[0]), 'N', len(index))
    print('FIRST ROWS', json.dumps(index[:12], indent=2))
    save(LOCAL / 'csv-layout.json', listing('pvdaq/csv/pvdata/', '/'))
    save(LOCAL / 'old-layout.json', listing('pvdaq/', '/'))
    save(LOCAL / 'prize-layout.json', listing('pvdaq/2023-solar-data-prize/', '/'))


def verify():
    manifest = json.loads((OUT / 'manifest.json').read_text())
    for record in manifest['requests']:
        data = (ROOT / record['path']).read_bytes()
        assert len(data) == record['bytes'] and sha(data) == record['sha256'], record['url']
    print('Verified', len(manifest['requests']), 'responses')


def pvdb_inventory():
    index = {int(r['system_id']): r for r in json.loads((LOCAL / 'index.json').read_text())}
    ids = sorted(i for i in index if 14500 <= i < 15000)
    def metadata(i):
        m = json.loads(get(BASE + f'pvdaq/csv/system_metadata/{i}_system_metadata.json'))
        channels = [k for k, v in m.get('Metrics', {}).items() if v.get('common_name') == 'AC power'
                    and v.get('units') == 'kW' and v.get('aggregation_type') == 'avg']
        return {'id': i, 'channels': channels, 'eligible_channel': channels[0] if len(channels) == 1 else None,
                'reason': None if len(channels) == 1 else 'Multiple inverter AC channels; no assumed system total'}
    with ThreadPoolExecutor(max_workers=8) as pool:
        candidates = list(pool.map(metadata, ids))
    save(OUT / 'pvdb-candidates.json', candidates)
    rank = []
    for year in range(2014, 2020):
        for month in range(1, 13):
            if month in (3, 11):
                continue
            start = datetime(year, month, 1)
            end = datetime(year + month // 12, month % 12 + 1, 1)
            covered = [c for c in candidates if c['eligible_channel'] and
                       datetime.strptime(index[c['id']]['first_timestamp'], '%m/%d/%Y %H:%M') <= start and
                       datetime.strptime(index[c['id']]['last_timestamp'], '%m/%d/%Y %H:%M') >= end]
            rank.append({'month': f'{year}-{month:02}', 'metadata_covered': len(covered),
                         'candidate_ids': [c['id'] for c in covered]})
    rank.sort(key=lambda r: (r['metadata_covered'], r['month']), reverse=True)
    rank = rank[:12]
    save(OUT / 'pvdb-months.json', rank)
    def availability(c):
        if not c['eligible_channel']:
            return c
        months = [r['month'] for r in rank if c['id'] in r['candidate_ids']]
        if not months:
            return c
        layout = listing(f"pvdaq/csv/pvdata/system_id={c['id']}/")
        inspected = []
        for year in sorted({int(month[:4]) for month in months}):
            files = [f for f in layout['keys'] if f'/year={year}/' in f['key']
                     and f"/{c['id']}_ac_" in f['key'] and f['key'].endswith('_corrected.csv')]
            if len(files) != 1:
                inspected.append({'year': year, 'excluded': 'No unique corrected native AC file', 'files': files})
                continue
            url = BASE + files[0]['key']
            data = get(url)
            rows = records(data)
            bymonth = Counter()
            seen = set()
            bad = Counter()
            for r in rows:
                stamp = r['measured_on']
                month = stamp[:7]
                if month not in months:
                    continue
                try:
                    value = float(r[c['eligible_channel']])
                except (ValueError, KeyError):
                    bad[month] += 1
                    continue
                # An unresolved million-kW placeholder is not an observed measurement.
                if not math.isfinite(value) or value == -1000000:
                    bad[month] += 1
                    continue
                assert stamp not in seen, (c['id'], stamp)
                seen.add(stamp)
                dt = datetime.fromisoformat(stamp)
                if dt.second == 0 and dt.minute % 5 == 0:
                    bymonth[month] += 1
            for month in months:
                if int(month[:4]) != year:
                    continue
                expected = calendar.monthrange(year, int(month[5:]))[1] * 288
                inspected.append({'month': month, 'observed_on_lattice': bymonth[month],
                                  'expected': expected, 'share': bymonth[month] / expected,
                                  'bad_cells': bad[month], 'source_url': url, 'source_sha256': sha(data),
                                  'eligible': bymonth[month] / expected >= .98})
        return {**c, 'availability': inspected}
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(availability, candidates))
    save(OUT / 'pvdb-candidates.json', results)
    for r in rank:
        r['eligible_ids'] = [c['id'] for c in results if any(a.get('month') == r['month'] and a.get('eligible') for a in c.get('availability', []))]
    save(OUT / 'pvdb-months.json', rank)
    print('PVDB MONTHS', [(r['month'], len(r['eligible_ids'])) for r in rank])


def write_mapped(system_id, month, channel, sources, context, minutes, alignment, time_column='measured_on'):
    """Rename/convert only as TRY_IT describes; retain raw AC cells and source lines."""
    rows = []
    lineage = []
    zone = timezone(timedelta(hours=context['utc_offset_hours']))
    shift = {'L': 0, 'R': minutes, 'C': minutes / 2}[alignment]
    for url in sources:
        data = get(url)
        for line, r in enumerate(records(data), 2):
            source_zone = timezone.utc if time_column == 'utc_measured_on' else zone
            stamp = datetime.fromisoformat(r[time_column]).replace(tzinfo=source_zone).astimezone(zone) - timedelta(minutes=shift)
            if stamp.strftime('%Y-%m') != month:
                continue
            rows.append([stamp.isoformat(), f'PVDAQ-{system_id}', r[channel], minutes,
                         context['lat'], context['lon'], context['capacity_kw'], context['utc_offset_hours']])
            lineage.append([url, line])
    order = sorted(range(len(rows)), key=lambda i: rows[i][0])
    rows = [rows[i] for i in order]
    lineage = [lineage[i] for i in order]
    present = set()
    negatives = 0
    bad = 0
    for r in rows:
        try:
            value = float(r[2])
            if not math.isfinite(value) or value == -1000000 or value < -context['capacity_kw']:
                raise ValueError()
            present.add(r[0])
            negatives += value < 0
        except ValueError:
            bad += 1
    expected = calendar.monthrange(int(month[:4]), int(month[5:]))[1] * 1440 // minutes
    path = LOCAL / 'prepared' / month / f'{system_id}.csv'
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(['timestamp', 'site', 'kw', 'interval_minutes', 'lat', 'lon', 'capacity_kw', 'utc_offset_hours'])
        writer.writerows(rows)
    save(path.with_suffix('.lineage.json'), lineage)
    return {'system_id': system_id, 'month': month, 'channel': channel, 'context': context,
            'minutes': minutes, 'alignment': alignment, 'source_urls': sources,
            'time_column': time_column,
            'mapped_path': str(path.relative_to(ROOT)), 'mapped_sha256': sha(path.read_bytes()),
            'lineage_path': str(path.with_suffix('.lineage.json').relative_to(ROOT)),
            'lineage_sha256': sha(path.with_suffix('.lineage.json').read_bytes()),
            'rows': len(rows), 'expected': expected, 'present_measurements': len(present),
            'negatives': negatives, 'bad_cells': bad, 'share': len(present) / expected,
            'eligible': len(present) / expected >= .98}


def nist():
    # Inspect latest months until the maximum possible cohort of three qualifies.
    months = ['2018-02', '2018-01', '2017-12', '2017-10', '2017-09', '2017-08',
              '2017-07', '2017-06', '2017-05', '2017-04', '2017-02', '2017-01']
    inspected = []
    best = []
    for month in months:
      configs = []
      for system_id in [4901, 4902, 4903]:
        meta = json.loads(get(BASE + f'pvdaq/csv/system_metadata/{system_id}_system_metadata.json'))
        metric_url = BASE + f'pvdaq/parquet/metrics/metrics__system_{system_id}__part000.parquet'
        import pyarrow as pa
        import pyarrow.parquet as pq
        metrics = pq.read_table(pa.BufferReader(get(metric_url))).to_pylist()
        metric = next(m for m in metrics if m['sensor_name'] == 'InvPAC_kW_Avg')
        assert metric['units'] == 'kW' and metric['aggregation_type'] == 'avg'
        assert len(meta['Inverters']) == 1
        assert next(iter(meta['Inverters'].values()))['time_interval'] == 'L'
        year, mo = map(int, month.split('-'))
        layout = listing(f'pvdaq/csv/pvdata/system_id={system_id}/year={year}/month={mo}/')
        urls = [BASE + f['key'] for f in layout['keys'] if f['key'].endswith('.csv')]
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(get, urls))
        context = {'lat': float(meta['Site']['latitude']), 'lon': float(meta['Site']['longitude']),
                   'capacity_kw': float(meta['System']['power']), 'utc_offset_hours': -5}
        # Check publisher UTC against local time rather than guessing numeric sign.
        p = listing(f'pvdaq/parquet/pvdata/system_id={system_id}/year={year}/month={mo}/day=1/')
        utc_url = BASE + p['keys'][0]['key']
        times = pq.read_table(pa.BufferReader(get(utc_url)), columns=['measured_on', 'utc_measured_on']).to_pylist()
        deltas = sorted({(r['utc_measured_on'] - r['measured_on']).total_seconds() / 3600 for r in times})
        offset = -deltas[0]
        assert len(deltas) == 1 and offset in (-5, -4), deltas
        context['utc_offset_hours'] = offset
        mapped = write_mapped(system_id, month, metric['standard_name'], urls, context, 1, 'L')
        mapped.update({'metric_url': metric_url, 'timezone_evidence_url': utc_url,
                       'utc_minus_local_hours': deltas})
        configs.append(mapped)
      inspected.extend(configs)
      eligible = [c for c in configs if c['eligible']]
      if len(eligible) > len(best):
          best = eligible
      save(OUT / 'nist-inspected.json', inspected)
      save(OUT / 'nist-preparation.json', best)
      print('NIST', month, [(r['system_id'], r['share'], r['negatives']) for r in configs], flush=True)
      if len(best) == 3:
          break


def sas():
    configs = []
    for system_id, meter in [(14200, 3105), (14201, 3106)]:
        meta = json.loads(get(BASE + f'pvdaq/csv/system_metadata/{system_id}_system_metadata.json'))
        layout = listing(f'pvdaq/csv/pvdata/system_id={system_id}/')
        urls = [BASE + f['key'] for f in layout['keys'] if '/year=2022/' in f['key'] and f['key'].endswith('.csv')]
        context = {'lat': float(meta['Site']['latitude']), 'lon': float(meta['Site']['longitude']),
                   'capacity_kw': float(meta['System']['power']), 'utc_offset_hours': -4}
        metric = meta['Metrics'][f'ac_power_meter_{meter}']
        assert metric['units'] == 'kW' and metric['aggregation_type'] == 'avg'
        assert meta['Meters']['Meter 0']['time_interval'] == 'R'
        config = write_mapped(system_id, '2022-10', f'ac_power_meter_{meter}', urls, context, 5, 'R', 'utc_measured_on')
        configs.append(config)
    save(OUT / 'sas-preparation.json', configs)
    print('SAS', [(r['system_id'], r['share'], r['negatives']) for r in configs])


def bounty():
    months = ['2023-10', '2023-09', '2023-08', '2023-07', '2023-06', '2023-05',
              '2023-04', '2023-02', '2023-01', '2022-12', '2022-10', '2022-09']
    from zoneinfo import ZoneInfo
    best = []
    inspected = []
    for month in months:
        configs = []
        for i, channel, filename in [(2107, 'meter_revenue_grade_ac_output_meter_149578', '2107_meter_15m_data.csv'),
                                     (9068, 'meter_ac_power_(kw)_meter_150150', '9068_ac_power_data.csv')]:
            url = BASE + f'pvdaq/2023-solar-data-prize/{i}_OEDI/metadata/{i}_system_metadata.json'
            meta = json.loads(get(url))
            metric = meta['Metrics'][channel]
            assert metric['units'].lower() == 'kw' and metric['aggregation_type'] == 'avg'
            assert meta['Meters']['Meter 0']['time_interval'] == 'L'
            offset = -7 if i == 9068 else datetime.fromisoformat(month + '-01').replace(tzinfo=ZoneInfo('PST8PDT')).utcoffset().total_seconds() / 3600
            context = {'lat': float(meta['Site']['latitude']), 'lon': float(meta['Site']['longitude']),
                       'capacity_kw': float(meta['System']['power(kW DC)']), 'utc_offset_hours': offset}
            source = BASE + f'pvdaq/2023-solar-data-prize/{i}_OEDI/data/{filename}'
            mapped = write_mapped(i, month, channel, [source], context, 15 if i == 2107 else 5, 'L')
            configs.append(mapped)
        inspected.extend(configs)
        eligible = [c for c in configs if c['eligible']]
        if len(eligible) > len(best):
            best = eligible
        save(OUT / 'bounty-inspected.json', inspected)
        save(OUT / 'bounty-preparation.json', best)
        print('BOUNTY', month, [(c['system_id'], c['share'], c['negatives']) for c in configs], flush=True)
        if len(best) == 2:
            break


def freeze():
    families = []
    for name in ['nist', 'bounty', 'sas']:
        systems = json.loads((OUT / f'{name}-preparation.json').read_text())
        assert all(s['eligible'] for s in systems)
        families.append({'family': name, 'month': systems[0]['month'], 'systems': systems})
    ranks = json.loads((OUT / 'pvdb-months.json').read_text())
    chosen = max(ranks, key=lambda r: (len(r['eligible_ids']), r['month']))
    candidates = json.loads((OUT / 'pvdb-candidates.json').read_text())
    systems = []
    from zoneinfo import ZoneInfo
    for i in chosen['eligible_ids'][:20]:
        c = next(c for c in candidates if c['id'] == i)
        a = next(a for a in c['availability'] if a.get('month') == chosen['month'])
        meta = json.loads(get(BASE + f'pvdaq/csv/system_metadata/{i}_system_metadata.json'))
        zone = ZoneInfo(meta['System']['timezone_code'])
        offset = datetime.fromisoformat(chosen['month'] + '-01').replace(tzinfo=zone).utcoffset().total_seconds() / 3600
        context = {'lat': float(meta['Site']['latitude']), 'lon': float(meta['Site']['longitude']),
                   'capacity_kw': float(meta['System']['power']), 'utc_offset_hours': offset}
        assert next(iter(meta['Inverters'].values()))['time_interval'] == 'L'
        s = write_mapped(i, chosen['month'], c['eligible_channel'], [a['source_url']], context, 5, 'L')
        assert s['eligible']
        systems.append(s)
    families.append({'family': 'pvdb', 'month': chosen['month'], 'systems': systems})
    for family in families:
        month = family['month']
        path = LOCAL / 'prepared' / month / f"{family['family']}-fleet.csv"
        content = []
        for i, s in enumerate(family['systems']):
            lines = (ROOT / s['mapped_path']).read_text().splitlines()
            content.extend(lines if i == 0 else lines[1:])
        path.write_text('\n'.join(content) + '\n')
        family['fleet_path'] = str(path.relative_to(ROOT))
        family['fleet_sha256'] = sha(path.read_bytes())
    ids = [s['system_id'] for f in families for s in f['systems']]
    assert len(set(ids)) == len(ids)
    document = {'selection_commit': '2244dcb', 'baseline_commit': '592ff5340c83d265eb709dd958d267db94a24d9e',
                'status': 'FROZEN BEFORE REAL-DATA SCREEN', 'audit_and_injection_order': ids,
                'families': families}
    save(OUT / 'PRE_SCREEN.json', document)
    print('FROZEN', [(f['family'], f['month'], [s['system_id'] for s in f['systems']]) for f in families])


def screen():
    pre = json.loads((OUT / 'PRE_SCREEN.json').read_text())
    env = dict(os.environ, NPM_CONFIG_CACHE=str(LOCAL / 'npm-cache'), TMPDIR=str(LOCAL / 'tmp'))
    runs = []
    for family in pre['families']:
        inputs = [('fleet', family['fleet_path'])] + [(str(s['system_id']), s['mapped_path']) for s in family['systems']]
        for name, source in inputs:
            output = LOCAL / 'reports' / f"{family['family']}-{name}.json"
            output.parent.mkdir(exist_ok=True)
            assert not output.exists(), 'Use a fresh trial directory; do not overwrite reports'
            cmd = ['npx', '--no-install', 'policy-lab', 'screen', str(ROOT / source), '--out', str(output)]
            result = subprocess.run(cmd, cwd=LOCAL / 'installed', env=env, capture_output=True, text=True)
            output.with_suffix('.log').write_text(result.stdout + result.stderr)
            run = {'family': family['family'], 'scope': name, 'input': source,
                   'output': str(output.relative_to(ROOT)), 'exit': result.returncode, 'command': cmd}
            if output.exists():
                run['output_sha256'] = sha(output.read_bytes())
                run['results'] = json.loads(output.read_text())['results']
            else:
                run['error'] = result.stderr
            runs.append(run)
            print(family['family'], name, result.returncode, flush=True)
    save(OUT / 'runs.json', runs)


if __name__ == '__main__':
    if sys.argv[1] == 'discover':
        discover()
    elif sys.argv[1] == 'get':
        get(sys.argv[2])
    elif sys.argv[1] == 'list':
        print(json.dumps(listing(sys.argv[2], '/' if '--delimiter' in sys.argv else None), indent=2))
    elif sys.argv[1] == 'verify':
        verify()
    elif sys.argv[1] == 'pvdb-inventory':
        pvdb_inventory()
    elif sys.argv[1] == 'nist':
        nist()
    elif sys.argv[1] == 'sas':
        sas()
    elif sys.argv[1] == 'bounty':
        bounty()
    elif sys.argv[1] == 'freeze':
        freeze()
    elif sys.argv[1] == 'screen':
        screen()
