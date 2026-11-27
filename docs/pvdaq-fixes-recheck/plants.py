#!/usr/bin/env python3
"""Replay PR #174's exact scripts, redirecting only imports/root/evidence paths."""
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'downloads/pvdaq-fixes-recheck'
EVIDENCE = 'downloads/pvdaq-fixes-recheck/plants-evidence.json'
scripts = {}
for name in ['run.mjs', 'supplement-4901.mjs', 'audit.py']:
    source = ROOT / 'docs/planted-faults' / name
    body = source.read_text()
    scripts[str(source.relative_to(ROOT))] = hashlib.sha256(source.read_bytes()).hexdigest()
    body = body.replace('docs/planted-faults/evidence.json', EVIDENCE)
    body = body.replace('docs/planted-faults/audit.json', 'downloads/pvdaq-fixes-recheck/plants-audit.json')
    if name.endswith('.mjs'):
        body = body.replace('../../packages/', ROOT.as_uri() + '/packages/')
        body = body.replace("fileURLToPath(new URL('../../', import.meta.url))", json.dumps(str(ROOT) + '/'))
        command = ['node', str(OUT / name)]
        if name == 'run.mjs':
            command.append(str(ROOT / 'downloads/real-pass-check'))
    else:
        body = body.replace('Path(__file__).resolve().parents[2]', 'Path(' + repr(str(ROOT)) + ')')
        command = ['python3', str(OUT / name)]
    (OUT / name).write_text(body)
    subprocess.run(command, cwd=ROOT, check=True)

old = json.loads((ROOT / 'docs/planted-faults/evidence.json').read_text())
new = json.loads((ROOT / EVIDENCE).read_text())
for run in old['runs']:
    if run['key'] == 'example':
        continue
    restored = next(r for r in new['runs'] if r['key'] == run['key'])
    assert restored['input_sha256'] == run['input_sha256'], run['key']
assert {p['key']: p['classification'] for p in old['plants']} == {
    p['key']: p['classification'] for p in new['plants']}
(OUT / 'plant-script-hashes.json').write_text(json.dumps(scripts, indent=2) + '\n')
print('All 24 original control/plant input hashes match PR #174; all 12 classifications reproduced.')
