#!/usr/bin/env python3
"""Independent source-row review of the frozen trial; no product decisions changed."""
import json
import math
from collections import Counter
from datetime import datetime, timedelta, timezone
import real_pass_check as t


def altitude(dt, lat, lon):
    """Separate NOAA fractional-year approximation; only a clock sanity diagnostic."""
    utc = dt.astimezone(timezone.utc)
    hour = utc.hour + utc.minute / 60 + utc.second / 3600
    gamma = 2 * math.pi / 365 * (utc.timetuple().tm_yday - 1 + (hour - 12) / 24)
    equation = 229.18 * (0.000075 + 0.001868 * math.cos(gamma) - 0.032077 * math.sin(gamma)
                        - 0.014615 * math.cos(2 * gamma) - 0.040849 * math.sin(2 * gamma))
    declination = (0.006918 - .399912 * math.cos(gamma) + .070257 * math.sin(gamma)
                   - .006758 * math.cos(2 * gamma) + .000907 * math.sin(2 * gamma)
                   - .002697 * math.cos(3 * gamma) + .00148 * math.sin(3 * gamma))
    angle = math.radians((hour * 60 + equation + 4 * lon) / 4 - 180)
    phi = math.radians(lat)
    return math.degrees(math.asin(math.sin(phi) * math.sin(declination)
                                 + math.cos(phi) * math.cos(declination) * math.cos(angle)))


def review():
    pre = json.loads((t.OUT / 'PRE_SCREEN.json').read_text())
    runs = json.loads((t.OUT / 'runs.json').read_text())
    manifest = {r['url']: r for r in json.loads((t.OUT / 'manifest.json').read_text())['requests']}
    reviews = []
    for family in pre['families']:
        fleet = next(r for r in runs if r['family'] == family['family'] and r['scope'] == 'fleet')
        for system in family['systems']:
            rows = t.records((t.ROOT / system['mapped_path']).read_bytes())
            lineage = json.loads((t.ROOT / system['lineage_path']).read_text())
            delta = timedelta(minutes=system['minutes'])
            stamps = [datetime.fromisoformat(r['timestamp']) for r in rows]
            assert len(set(stamps)) == len(stamps)
            # Verify every mapped cell and time against the retained raw source,
            # independently of both CLI results and the mapping file's own hash.
            groups = {}
            for i, (url, line) in enumerate(lineage):
                groups.setdefault(url, []).append((i, line))
            for url, indices in groups.items():
                raw = t.records(t.get(url))
                for i, line in indices:
                    source = raw[line - 2]
                    assert rows[i]['kw'] == source[system['channel']], (system['system_id'], line)
                    time = datetime.fromisoformat(source[system['time_column']])
                    source_zone = timezone.utc if system['time_column'] == 'utc_measured_on' else stamps[i].tzinfo
                    shifted = time.replace(tzinfo=source_zone).astimezone(stamps[i].tzinfo)
                    fraction = {'L': 0, 'C': .5, 'R': 1}[system['alignment']]
                    assert stamps[i] == shifted - fraction * delta
            first = stamps[0].replace(day=1, hour=0, minute=0, second=0)
            expected = [first + n * delta for n in range(system['expected'])]
            present = set(stamps)
            gaps = [dt for dt in expected if dt not in present]
            gap_runs = []
            for dt in gaps:
                if gap_runs and dt == gap_runs[-1][1] + delta:
                    gap_runs[-1][1] = dt
                else:
                    gap_runs.append([dt, dt])
            def reference(i):
                url, line = lineage[i]
                return {'url': url, 'sha256': manifest[url]['sha256'], 'source_line': line,
                        'mapped_timestamp': rows[i]['timestamp'], 'column': system['channel']}
            bad = []
            negatives = []
            values = []
            for i, r in enumerate(rows):
                try:
                    value = float(r['kw'])
                    if not math.isfinite(value):
                        raise ValueError()
                except ValueError:
                    bad.append(i)
                    values.append(None)
                    continue
                values.append(value)
                if value < 0:
                    negatives.append(i)
                    if value < -system['context']['capacity_kw'] or value == -1000000:
                        bad.append(i)
            usable = [i for i, v in enumerate(values) if v is not None and v >= 0]
            bad_set = set(bad)
            lat, lon = system['context']['lat'], system['context']['lon']
            diagnostics = []
            for shift in ([0, -7] if family['family'] == 'pvdb' else [0]):
                dark_positive = dark_signed = 0
                positive_times = []
                dark_count = negative_dark = 0
                largest = []
                for i, (dt, value) in enumerate(zip(stamps, values)):
                    if value is None or i in bad_set:
                        continue
                    adjusted = dt + timedelta(hours=shift)
                    elevations = [altitude(adjusted + part * delta, lat, lon) for part in (0, .5, 1)]
                    if max(elevations) >= -6:
                        continue
                    dark_count += 1
                    negative_dark += value < 0
                    energy = value * system['minutes'] / 60
                    dark_signed += energy
                    if value > 0:
                        dark_positive += energy
                        positive_times.append(i)
                        largest.append((value, i))
                largest.sort(reverse=True)
                diagnostics.append({'timestamp_shift_hours': shift, 'method': 'independent fractional-year NOAA approximation, all three interval points below -6 degrees',
                                    'dark_intervals': dark_count, 'negative_dark_intervals': negative_dark,
                                    'positive_dark_kwh': dark_positive, 'signed_dark_kwh': dark_signed,
                                    'largest_positive_dark_references': [reference(i) for _, i in largest[:2]]})
            result = next(r for r in fleet['results'] if r['site_id'] == f"PVDAQ-{system['system_id']}")
            individual = next(r for r in runs if r['family'] == family['family'] and r['scope'] == str(system['system_id']))['results'][0]
            daily = Counter()
            for dt, value in zip(stamps, values):
                if value is not None and value >= 0:
                    daily[dt.date().isoformat()] += value * system['minutes'] / 60
            missing_evidence = []
            for start, end in gap_runs[:3]:
                before = next((i for i in range(len(stamps) - 1, -1, -1) if stamps[i] < start), None)
                after = next((i for i, dt in enumerate(stamps) if dt > end), None)
                missing_evidence.append({'first_missing': start.isoformat(), 'last_missing': end.isoformat(),
                                         'missing_count': round((end - start) / delta) + 1,
                                         'before': reference(before) if before is not None else None,
                                         'after': reference(after) if after is not None else None})
            verdict = 'unclear' if system['system_id'] == 2107 else 'true problem'
            reviews.append({'system_id': system['system_id'], 'family': family['family'], 'month': family['month'],
                            'verdict': verdict,
                            'verdict_scope': 'Evidence-only HOLD; no measured data fault found' if verdict == 'unclear' else 'Real source gaps/unusable observations for a nonnegative generation claim; not proof of a physical fault',
                            'fleet_checks': result['checks'], 'individual_checks': individual['checks'],
                            'source_timestamp_rows': len(rows), 'expected': len(expected), 'absent_timestamp_count': len(gaps),
                            'source_values_and_timestamps_verified': len(lineage),
                            'availability_share': system['share'], 'usable_nonnegative_count': len(usable),
                            'negative_cell_count': len(negatives), 'bad_or_placeholder_count': len(bad),
                            'negative_min_kw': min((values[i] for i in negatives), default=None),
                            'negative_max_kw': max((values[i] for i in negatives), default=None),
                            'negative_examples': [reference(i) for i in negatives[:2]],
                            'bad_examples': [reference(i) for i in bad[:2]], 'missing_runs': missing_evidence,
                            'missing_run_count': len(gap_runs), 'dark_diagnostics': diagnostics,
                            'maximum_kw': max(values[i] for i in usable),
                            'daily_observed_nonnegative_kwh_range': [min(daily.values()), max(daily.values())],
                            'source_row_lineage_sha256': system['lineage_sha256']})
    flat = json.loads((t.LOCAL / 'flatline-evidence.json').read_text())[0]
    system = next(s for f in pre['families'] for s in f['systems'] if s['system_id'] == 4903)
    rows = t.records((t.ROOT / system['mapped_path']).read_bytes())
    lineage = json.loads((t.ROOT / system['lineage_path']).read_text())
    indices = [i for i, r in enumerate(rows) if datetime.fromisoformat(r['timestamp']).timestamp()
               in {datetime.fromisoformat(r['time'].replace('Z', '+00:00')).timestamp() for r in flat}]
    for r in reviews:
        if r['system_id'] == 4903:
            r['flatline_verdict'] = 'false alarm for a frozen/unchanged meter: distinct raw readings collapse into one rounded energy bucket'
            r['flatline_evidence'] = {'intervals': len(flat), 'start_utc': flat[0]['time'], 'end_utc': flat[-1]['time'],
                                      'raw_kw_range': [min(x['kw'] for x in flat), max(x['kw'] for x in flat)],
                                      'distinct_power_values': len(set(x['kw'] for x in flat)),
                                      'rounded_interval_kwh': flat[0]['key'] / 1000,
                                      'source_refs': [{'url': lineage[i][0], 'sha256': manifest[lineage[i][0]]['sha256'],
                                                       'source_line': lineage[i][1]} for i in [indices[0], indices[-1]]]}
    t.save(t.OUT / 'review.json', reviews)
    print('REVIEWED', len(reviews), 'systems; no raw series exported')


if __name__ == '__main__':
    review()
