#!/usr/bin/env python3
"""Independently trace maxima to pinned raw cells/metadata and recompute ratios."""
import csv
from decimal import Decimal
import gzip
import hashlib
import io
import json
import math
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'downloads/pvdaq-fixes-recheck'
load = lambda p: json.loads(p.read_text())
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
replay = load(OUT / 'replay.json')
acquisition = load(OUT / 'acquisition.json')
by_url = {r['url']: r for r in acquisition}
traces = []
for profile in replay['profiles']:
    sid, peak = profile['id'], profile['peak']
    metadata = next(r for r in acquisition if r['url'].endswith(f'/{sid}_system_metadata.json'))
    meta_path = ROOT / metadata['path']
    assert sha(meta_path) == metadata['sha256']
    meta = load(meta_path)
    key = 'power(kW DC)' if 'power(kW DC)' in meta['System'] else 'power'
    capacity = Decimal(str(meta['System'][key]))
    assert capacity == Decimal(str(peak['capacity_kw']))
    if profile.get('lineage'):
        wanted_url, wanted_line = peak['source']
    else:
        wanted_url, wanted_line = profile['sources'][0], None
    rec = by_url[wanted_url]
    source_path = ROOT / rec['path']
    assert sha(source_path) == rec['sha256']
    matched = []
    with source_path.open(newline='') as handle:
        for line, row in enumerate(csv.DictReader(handle), 2):
            if wanted_line is not None:
                match = line == wanted_line
            elif profile['cohort'] == 'earlier-daily':
                match = row[''] == peak['timestamp'][:10]
            else:
                match = row['measured_on'][:19].replace(' ', 'T') == peak['timestamp'][:19]
            if match:
                assert Decimal(row[profile['channel']]) == Decimal(peak['raw_value'])
                value = Decimal(row[profile['channel']])
                hours = Decimal(peak['interval_minutes']) / 60
                energy = value * hours if peak['raw_unit'] == 'kW' else value
                ratio = energy / (capacity * hours)
                assert math.isclose(float(ratio), peak['ratio'], rel_tol=1e-14)
                matched.append({'source_line': line, 'raw_value': row[profile['channel']],
                                'raw_timestamp': row.get('measured_on', row.get('')), 'ratio_decimal': str(ratio)})
    assert len(matched) == 1, sid
    traces.append({'id': sid, 'source_url': wanted_url, 'source_sha256': rec['sha256'],
                   'metadata_url': metadata['url'], 'metadata_sha256': metadata['sha256'],
                   'capacity_field': 'System.' + key, 'capacity_kw': str(capacity), **matched[0]})

# The extra earlier System 4 has committed paired averages, but blank interval
# alignment in original equipment metadata. Report its ratio separately, not as
# another fully specified CSV screen or independent healthy-system validation.
base = ROOT / 'docs/research/data/external_engines'
manifest = load(base / 'e6e_pvdaq_system4_source_manifest.json')
paired = base / 'e6e_pvdaq_system4_paired_minutes.csv.gz'
plain = gzip.decompress(paired.read_bytes())
assert sha(paired) == manifest['paired_gzip_sha256']
assert hashlib.sha256(plain).hexdigest() == manifest['paired_uncompressed_sha256']
rows = list(csv.DictReader(io.StringIO(plain.decode())))
peak = max(rows, key=lambda r: Decimal(r['ac_w']))
metadata = load(base / 'e6e_pvdaq_system4_original_metadata.json')
assert metadata['System']['power'] == '1.0'
assert not metadata['Inverters']['Inverter 0']['time_interval']
system4 = {'id': 4, 'rows': len(rows), 'paired_sha256': sha(paired),
           'uncompressed_sha256': hashlib.sha256(plain).hexdigest(),
           'metadata_sha256': sha(base / 'e6e_pvdaq_system4_original_metadata.json'),
           'metric_dictionary_sha256': sha(base / 'e6e_pvdaq_system4_metric_dictionary.parquet'),
           'max_average_ac_w': peak['ac_w'], 'peak_utc': peak['utc_measured_on'],
           'capacity_kw_dc': 1.0, 'ratio': float(Decimal(peak['ac_w']) / 1000),
           'screened': False, 'reason': 'Original inverter interval alignment is blank; no start/center/end convention invented.'}
result = {'scope': 'All 52 reported peak cells traced to raw response rows and capacity metadata; Decimal ratio cross-check. System 4 committed paired-average diagnostic kept separate.',
          'traces': traces, 'system4': system4}
scaled = []
for sid in [2107, 4901]:
    with (ROOT / f'downloads/planted-faults/inputs/{sid}.csv').open() as handle:
        base_rows = list(csv.DictReader(handle))
    with (OUT / f'{sid}-power-and-capacity-x1000.csv').open() as handle:
        scaled_rows = list(csv.DictReader(handle))
    assert len(base_rows) == len(scaled_rows)
    for a, b in zip(base_rows, scaled_rows):
        assert {k: v for k, v in a.items() if k not in ('kw', 'capacity_kw')} == {
            k: v for k, v in b.items() if k not in ('kw', 'capacity_kw')}
        for key in ['kw', 'capacity_kw']:
            assert math.isclose(float(b[key]), float(Decimal(a[key]) * 1000), rel_tol=1e-14)
    scaled.append({'id': sid, 'verified_rows': len(base_rows),
                   'scope': 'Every power/capacity cell scaled by 1000; all other cells and gaps unchanged.'})
result['scaled_plants'] = scaled
peer_reviews = []
for profile in (p for p in replay['profiles'] if p['cohort'] == 'earlier-subdaily'):
    rec = by_url[profile['sources'][0]]
    previous, first_gap, usable, unusable, blank = None, None, 0, 0, 0
    with (ROOT / rec['path']).open(newline='') as handle:
        for line, row in enumerate(csv.DictReader(handle), 2):
            if not row['measured_on'].startswith('2019-05'):
                continue
            stamp = datetime.fromisoformat(row['measured_on'])
            if previous and (stamp - previous[1]).total_seconds() > 300 and first_gap is None:
                first_gap = {'before_source_line': previous[0], 'after_source_line': line,
                             'before_local_label': previous[1].isoformat(), 'after_local_label': stamp.isoformat(),
                             'absent_five_minute_slots': int((stamp - previous[1]).total_seconds() / 300) - 1}
            previous = (line, stamp)
            raw = row[profile['channel']]
            if raw and math.isfinite(float(raw)) and float(raw) >= 0:
                usable += 1
            else:
                unusable += 1
                blank += not bool(raw)
    assert usable == profile['usable'] and unusable - blank == profile['negative'] + profile['invalid']
    assert first_gap and usable < 8928
    peer_reviews.append({'id': profile['id'], 'source_url': rec['url'], 'source_sha256': rec['sha256'],
                         'expected_slots': 8928, 'usable_slots': usable, 'unusable_cells': unusable,
                         'blank_cells_omitted_by_original_mapper': blank,
                         'absent_or_unusable_slots': 8928 - usable, 'first_raw_gap': first_gap,
                         'classification': 'Evidence unavailable due to confirmed peer input gaps/unusable records; no new physical-fault finding. Clock/physical health unresolved.'})
result['new_peer_hold_reviews'] = peer_reviews
(OUT / 'capacity-audit.json').write_text(json.dumps(result, indent=2) + '\n')
print('Verified 52 raw peak cells, their capacity metadata and independent Decimal ratios; System 4 committed hashes checked.')
