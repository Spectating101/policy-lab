#!/usr/bin/env python3
"""Apply the PLAN.md decision rules to evidence.json and print markdown tables."""
import json
import sys
from pathlib import Path

ev = json.loads(Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).with_name('evidence.json')).read_text())
C = ev['controls']
SHIFTS = [-120, -90, -60, -45, -30, -15, 15, 30, 45, 60, 90, 120]
THRESH = [30, 45, 60, 90, 120]
DECLARED = [s for s, r in C.items() if r['clock_context'] == 'declared']
UNRES = [s for s, r in C.items() if r['clock_context'] == 'unresolved']
# existing capacity-bound maxima from docs/PVDAQ_FIXES_RECHECK.md (ratio to capacity x interval hours)
OLD_RATIO = {'4901': 0.926598, '4902': 0.945327, '4903': 0.935142, '2107': 0.766137, '9068': 0.735965,
             '14200': 0.656233, '14201': 0.735494}


def lag(m):
    v = m['e1']['lag_min']
    return None if v is None or abs(v) >= 240 else v


def e2(m):
    x = m['e2']
    return x['median_shift_min'] if x.get('assessable') else None


def ok_ctrl(s):
    return lag(C[s]['control']) is not None


print('## Alignment: recovery of whole-file shifts (within 15 min of the planted size)\n')
print('Counts are systems recovered / systems assessable. Declared-clock group has %d systems.\n' % len(DECLARED))
print('| Planted shift | E1 recovered | PVAnalytics (E2) recovered |')
print('| ---: | ---: | ---: |')
for m in SHIFTS:
    r1 = n1 = r2 = n2 = 0
    for s in DECLARED:
        c, p = C[s]['control'], C[s]['shift'][str(m)]
        if lag(c) is not None and lag(p) is not None:
            n1 += 1
            r1 += abs((lag(p) - lag(c)) - m) <= 15
        if e2(c) is not None and e2(p) is not None:
            n2 += 1
            r2 += abs((e2(p) - e2(c)) - m) <= 15
    print(f'| {m:+d} min | {r1}/{n1} | {r2}/{n2} |')

print('\n## Alignment: absolute rule |lag| > T on the shifted file alone (no control to compare)\n')
print('Share of declared-clock systems flagged. The first row is the unshifted control.\n')
print('| Planted shift | ' + ' | '.join(f'T={t}' for t in THRESH) + ' |')
print('| ---: |' + ' ---: |' * len(THRESH))
for m in [0] + SHIFTS:
    cells = []
    for t in THRESH:
        flagged = tot = 0
        for s in DECLARED:
            rec = C[s]['control'] if m == 0 else C[s]['shift'][str(m)]
            v = rec['e1']['lag_min']
            if v is None:
                continue
            tot += 1
            flagged += abs(v) > t
        cells.append(f'{flagged}/{tot}')
    print(f'| {m:+d} min | ' + ' | '.join(cells) + ' |')

print('\n## Step shift from day 16 to end of file\n')
print('| Planted step | E1 mean lag change, median of systems | E2 detects a shift (any day flagged) |')
print('| ---: | ---: | ---: |')
for m in (30, 60):
    deltas = sorted(lag(C[s]['step'][str(m)]) - lag(C[s]['control']) for s in DECLARED
                    if lag(C[s]['step'][str(m)]) is not None and ok_ctrl(s))
    det = sum(1 for s in DECLARED if C[s]['step'][str(m)]['e2'].get('shifted_days', 0) > 0 and C[s]['control']['e2'].get('shifted_days', 0) == 0)
    base = sum(1 for s in DECLARED if C[s]['control']['e2'].get('shifted_days', 0) > 0)
    print(f'| +{m} min | {deltas[len(deltas)//2]:+.1f} | {det}/{len(DECLARED) - base} (controls already flagged: {base}) |')

print('\n## Clear-sky bound (E3): smallest uniform over-reporting it could detect\n')
print('`1/R` from E3 versus the same figure for the existing 1.5 x capacity bound (1.5 / max ratio).\n')
print('| System | E3 R | E3 1/R | existing bound detects | rows over E3 bound |')
print('| --- | ---: | ---: | ---: | ---: |')
for s in DECLARED:
    e3 = C[s]['control']['e3']
    old = 1.5 / OLD_RATIO[s]
    print(f"| {s} | {e3['r_max']} | {e3['min_detectable_inflation']} | {old:.3f} | {e3['rows_over_bound']} |")
print('\nUniform over-reporting plants: systems whose E3 R exceeds 1 (declared-clock group)\n')
print('| Factor | systems over bound |')
print('| ---: | ---: |')
for f in ('1.1', '1.2', '1.35', '1.5'):
    over = [s for s in DECLARED if C[s]['scale'][f]['e3']['r_max'] > 1.0]
    print(f'| x{f} | {len(over)}/{len(DECLARED)} ({", ".join(over) or "none"}) |')

print('\n## Sustained low output (E4)\n')
print('Flags on controls: ' + ', '.join(f"{s}={C[s]['control']['e4']['flagged']}" for s in C))
print()
print('## Existing planted files of PR #174 and the PR #176 scale plants\n')
print('| File | E1 lag | lag change vs control | E3 R | E4 flag | E2 shift |')
print('| --- | ---: | ---: | ---: | --- | ---: |')
for name, rec in ev['existing'].items():
    base = name.split('-')[0]
    c = C[base]['control']
    l, lc = rec['e1']['lag_min'], c['e1']['lag_min']
    d = '' if l is None else f'{l - lc:+.1f}'
    print(f"| {name} | {l} | {d} | {rec['e3'].get('r_max')} | {rec['e4']['flagged']} | {rec['e2'].get('median_shift_min')} |")

print('\n## Unresolved-clock family (reported apart, per plan)\n')
print('| System | E1 | days used | E3 R | readings over bound | off-clock output rows | E2 shift |')
print('| --- | --- | ---: | ---: | ---: | ---: | ---: |')
for s in UNRES:
    c = C[s]['control']
    v = c['e1']['lag_min']
    print(f"| {s} | {'unassessable' if v is None else ('>=240 (search limit)' if abs(v) >= 240 else v)} | {c['e1']['days_used']}/{c['e1']['days_total']} | {c['e3']['r_max']} | {c['e3']['rows_over_bound']} | {c['e3']['rows_off_clock_output']} | {c['e2'].get('median_shift_min')} |")
