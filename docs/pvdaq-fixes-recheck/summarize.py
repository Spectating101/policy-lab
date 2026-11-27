#!/usr/bin/env python3
"""Create compact public evidence and a static distribution figure; no meter series."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / 'downloads/pvdaq-fixes-recheck'
OUT = ROOT / 'docs/pvdaq-fixes-recheck'
load = lambda p: json.loads(p.read_text())
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
r = load(LOCAL / 'replay.json')
assert len(r['profiles']) == len({p['id'] for p in r['profiles']}) == 52
assert all(s['before']['status'] == s['after']['status'] == 'HOLD'
           and not s['added_findings'] and not s['removed_findings']
           for t in r['comparisons'] for s in t['sites'])
assert all(c['status'] == 'PASS' for t in r['comparisons'] for s in t['sites']
           for c in s['after']['checks'] if c['id'] == 'CAPACITY_BOUND')
assert sum(p['new_classification'] == 'caught' for p in r['plant_comparisons'][:12]) == 6
assert all(p['old_classification'] == p['new_classification'] for p in r['plant_comparisons'])
audit = load(LOCAL / 'capacity-audit.json')
assert len(audit['traces']) == 52 and len(audit['scaled_plants']) == 2
assert len(audit['new_peer_hold_reviews']) == 20
for run in r['comparisons'] + r['plant_comparisons']:
    a, b = load(ROOT / run['after']['path']), load(ROOT / run['before']['path'])
    assert a['thresholds'] == b['thresholds']
    review = {**a['threshold_review'], 'rows': [v for v in a['threshold_review']['rows']
                                              if v['key'] != 'dc_ac_capacity_margin']}
    assert review == b['threshold_review']
    assert next(v for v in a['threshold_review']['rows'] if v['key'] == 'dc_ac_capacity_margin')['value'] == 1.5

def record(v):
    return {k: value for k, value in v.items() if k != 'command'}

comparisons = []
for t in r['comparisons']:
    comparisons.append({**{k: v for k, v in t.items() if k not in ('before', 'after', 'original')},
                        **{k: record(t[k]) for k in ('before', 'after', 'original') if k in t}})
evidence = {'schema': r['schema'], 'commits': r['commits'], 'node': r['node'],
            'acquisition': load(LOCAL / 'acquisition.json'), 'mapped_inputs': load(LOCAL / 'mapped.json'),
            'original_manifest_hashes': {p: sha(ROOT / p) for p in [
                'docs/real-pass-check/PRE_SCREEN.json', 'docs/real-pass-check/manifest.json',
                'docs/pvdaq-subdaily/preparation.json', 'docs/pvdaq-subdaily/manifest.json',
                'docs/pvdaq-trial/selection.json', 'docs/pvdaq-trial/manifest.json',
                'docs/planted-faults/evidence.json']},
            'profiles': r['profiles'], 'distributions': r['distributions'], 'comparisons': comparisons,
            'plant_comparisons': [{**p, 'before': record(p['before']), 'after': record(p['after'])}
                                  for p in r['plant_comparisons']],
            'capacity_audit': audit, 'original_plant_script_hashes': load(LOCAL / 'plant-script-hashes.json'),
            'plant_audit': load(LOCAL / 'plants-audit.json')}
# Compact check records keep status, metrics and thresholds, including unavailable flags.
# Full source-CLI reports/logs remain ignored and are bound by report hashes above.
(OUT / 'evidence.json').write_text(json.dumps(evidence, indent=2) + '\n')

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import PercentFormatter
plt.rcParams.update({'svg.fonttype': 'none', 'svg.hashsalt': 'pvdaq-fixes-recheck', 'font.size': 10})
fig, ax = plt.subplots(figsize=(8, 4.4), layout='constrained')
for label, keep, color, style in [
    ('Subdaily average AC, 32 IDs', lambda p: p['peak']['interval_minutes'] < 1440, '#175E8D', '-'),
    ('Published daily AC rollups, 20 IDs', lambda p: p['peak']['interval_minutes'] == 1440, '#9B4F20', '--')]:
    values = sorted(p['peak']['ratio'] for p in r['profiles'] if keep(p))
    ax.step([0] + values + [1.6], [0] + [(i + 1) / len(values) for i in range(len(values))] + [1],
            where='post', label=label, color=color, linestyle=style, linewidth=2)
ax.axvline(1.5, color='#333333', linewidth=1.5, linestyle=':', label='CAPACITY_BOUND = 1.5')
ax.scatter([1.3389766262466], [1], color='#175E8D', zorder=4)
ax.annotate('Largest observed: 14694, 1.33898', xy=(1.3389766262466, 1), xytext=(.65, .72),
            arrowprops={'arrowstyle': '->', 'color': '#333333'}, fontsize=9)
ax.set(xlim=(0, 1.6), ylim=(0, 1.05), xlabel='Maximum interval energy / (declared DC capacity × interval hours)',
       ylabel='Share of system IDs at or below ratio', title='Observed maxima stay below 1.5 in these selected files')
ax.yaxis.set_major_formatter(PercentFormatter(1))
ax.spines[['right', 'top']].set_visible(False)
ax.grid(axis='y', alpha=.2)
ax.legend(loc='lower right', frameon=False, fontsize=9)
figure = OUT / 'capacity-maxima.svg'
fig.savefig(figure, metadata={'Date': None})
figure.write_text('\n'.join(line.rstrip() for line in figure.read_text().splitlines()) + '\n')
fig.savefig(ROOT / '.dispatch/capacity-maxima.png', dpi=150)
print('Saved public evidence and capacity-maxima.svg; assertions: 52 HOLD→HOLD, no added/removed findings, 6/12 original plants caught.')
