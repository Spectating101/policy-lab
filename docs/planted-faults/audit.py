#!/usr/bin/env python3
"""Independently verify source lineage and transformations; never invokes the screen."""
import csv
import hashlib
import json
import math
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / 'docs/planted-faults/evidence.json'
e = json.loads(EVIDENCE.read_text())
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def read_csv(p):
    with Path(p).open(newline='') as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        return reader.fieldnames, rows


def near(a, b, tolerance=1e-9):
    assert math.isclose(a, b, rel_tol=1e-12, abs_tol=tolerance), (a, b)


def energy(rows):
    return math.fsum(float(r['kw']) * float(r['interval_minutes']) / 60 for r in rows)


runs = {r['key']: r for r in e['runs']}
for run in runs.values():
    for label in ['input', 'report', 'log']:
        assert sha(ROOT / run[label]) == run[label + '_sha256'], (run['key'], label)
    raw_report = json.loads((ROOT / run['report']).read_text())
    assert run['thresholds'] == raw_report['thresholds']
    if 'results' in run:
        assert run['results'] == raw_report['results']
    assert run['exit'] == 2

source_cells_verified = {}
for c in e['controls']:
    assert sha(ROOT / c['input']) == c['input_sha256']
    assert sha(ROOT / c['lineage']) == c['lineage_sha256']
    if not c['selected']:
        continue
    headers, base = read_csv(ROOT / c['input'])
    assert len(base) == c['rows']
    assert len({r['timestamp'] for r in base}) == len(base)
    near(energy(base), runs[c['run_key']]['results'][0]['total_kwh'], .000501)
    lineage = json.loads((ROOT / c['lineage']).read_text())
    wanted = defaultdict(dict)
    for i, (url, source_row) in enumerate(lineage):
        assert source_row not in wanted[url]
        wanted[url][source_row] = i
    verified = 0
    # Check every selected control value and local instrument timestamp against
    # the copied raw public files, using physical source rows (header = row 1).
    for source in (s for s in e['sources'] if s['system_id'] == c['system_id']):
        p = ROOT / source['path']
        assert sha(p) == source['sha256']
        pending = wanted[source['url']].copy()
        with p.open(newline='') as f:
            for physical_row, raw in enumerate(csv.DictReader(f), 2):
                i = pending.pop(physical_row, None)
                if i is None:
                    continue
                assert raw[c['channel']].strip() == base[i]['kw']
                raw_time = datetime.fromisoformat(raw[c['time_column']])
                mapped_time = datetime.fromisoformat(base[i]['timestamp'])
                assert raw_time == mapped_time.replace(tzinfo=None)
                assert mapped_time.utcoffset().total_seconds() / 3600 == c['context']['utc_offset_hours']
                verified += 1
        assert not pending
    assert verified == len(base)
    source_cells_verified[str(c['system_id'])] = verified

audits = []
for p in e['plants']:
    assert p['classification'] in ['caught', 'missed']
    control = runs[f"{p['system_id']}-control"]
    run = runs[p['key']]
    headers, base = read_csv(ROOT / control['input'])
    plant_headers, planted = read_csv(ROOT / run['input'])
    assert headers == plant_headers and len(base) == len(planted)
    lineage = json.loads((ROOT / 'downloads/planted-faults/plants' / (p['key'] + '.lineage.json')).read_text())
    affected = set(lineage['affected_csv_rows'])
    assert len(affected) == p['affected_intervals']
    changed = [i + 2 for i, (a, b) in enumerate(zip(base, planted)) if a != b]
    assert changed == lineage['changed_csv_rows']
    assert hashlib.sha256(json.dumps(changed, separators=(',', ':')).encode()).hexdigest() == p['changed_rows_sha256']
    numeric_changes = 0
    for i, (a, b) in enumerate(zip(base, planted), 2):
        in_window = i in affected
        permitted = 'timestamp' if p['fault'].startswith('clock') else 'kw'
        assert all(a[h] == b[h] for h in headers if h != permitted)
        if not in_window:
            assert a == b
        if p['fault'].startswith('clock'):
            assert datetime.fromisoformat(b['timestamp']) - datetime.fromisoformat(a['timestamp']) == timedelta(minutes=p['details']['shift_minutes'])
        elif in_window and p['fault'].startswith('drop'):
            near(float(b['kw']), float(a['kw']) / 2)
        elif in_window and p['fault'].startswith('stuck'):
            assert b['kw'] == base[p['details']['seed_csv_row'] - 2]['kw']
        elif in_window and p['fault'] == 'copied-day':
            donor = lineage['donor_csv_rows'][i - min(affected)] - 2
            assert b['kw'] == base[donor]['kw']
        numeric_changes += float(a['kw']) != float(b['kw'])
    if p['fault'].startswith('drop'):
        days = p['details']['local_dates']
        assert len(days) == 5
        assert datetime.fromisoformat(days[-1]) - datetime.fromisoformat(days[0]) == timedelta(days=4)
        assert affected == {i + 2 for i, r in enumerate(base) if r['timestamp'][:10] in days}
        near(energy([r for i, r in enumerate(planted, 2) if i in affected]), p['details']['original_window_kwh'] / 2)
    near(energy(planted), run['results'][0]['total_kwh'], .000501)
    baseline_findings = {f.split(':')[0] for f in control['results'][0]['findings']}
    new = [f for f in run['results'][0]['findings'] if f.split(':')[0] not in baseline_findings]
    assert new == p['new_findings']
    assert p['classification'] == ('caught' if new else 'missed')
    assert run['thresholds'] == control['thresholds']
    # Existing gaps must persist identically, including under a uniform clock shift.
    a_times = [datetime.fromisoformat(r['timestamp']) for r in base]
    b_times = [datetime.fromisoformat(r['timestamp']) for r in planted]
    assert [b-a for a, b in zip(a_times, a_times[1:])] == [b-a for a, b in zip(b_times, b_times[1:])]
    audits.append({'key': p['key'], 'verified': True, 'target_intervals': len(affected),
                   'changed_csv_rows': len(changed), 'changed_power_values': numeric_changes,
                   'kwh_removed': energy(base) - energy(planted)})

result = {'evidence_sha256': sha(EVIDENCE), 'source_cells_verified': source_cells_verified,
          'runs_verified': len(runs), 'plants_verified': audits,
          'scope': 'All selected source cells and plant rows, hashes, report extracts, totals, gap preservation and classifications. No screen or threshold modifications.'}
(ROOT / 'docs/planted-faults/audit.json').write_text(json.dumps(result, indent=2) + '\n')
print(f"Verified {sum(source_cells_verified.values())} source cells, {len(runs)} CLI reports and {len(audits)} plants.")
