#!/usr/bin/env python3
"""Compile witness-node netlists, and Hardware Splicer's own stock fixtures, with a
clean Hardware Splicer checkout and summarise each verdict.

    run_hs.py HS_ROOT HS_PYTHON OUT.json

HS_ROOT must be a clean checkout (the script records its commit and refuses a dirty
tree, because Hardware Splicer is run from `src/` without installing). KiCad 9 must be
on PATH. Nothing is written outside a temporary directory except OUT.json.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

root, python, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
here = Path(__file__).parent
dirty = subprocess.run(['git', '-C', str(root), 'status', '--porcelain', '--untracked-files=no'], capture_output=True, text=True).stdout.strip()
if dirty:
    sys.exit('refusing a dirty Hardware Splicer tree')
commit = subprocess.run(['git', '-C', str(root), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
kicad = subprocess.run(['kicad-cli', '--version'], capture_output=True, text=True).stdout.strip()
cases = {p.stem: p for p in sorted((here / 'netlists').glob('*.json'))}
cases.update({f'stock:{p.stem}': p for p in sorted((root / 'examples/netlist_fixtures/json').glob('*.json'))
              if p.stem in ('usb_esp_bme280', 'usb_esp_dht22', 'usb_esp_oled')})
env = {**os.environ, 'PYTHONPATH': str(root / 'src'), 'PYTHONDONTWRITEBYTECODE': '1'}
rows = {}
for name, path in cases.items():
    with tempfile.TemporaryDirectory() as tmp:
        proc = subprocess.run([python, str(root / 'scripts/hardware_splicer.py'), 'netlist-compile', '--netlist', str(path),
                               '--out', tmp, '--no-gerber', '--json'], capture_output=True, text=True, env=env, cwd=root)
        bc = Path(tmp) / 'build_compilation'
        q = json.loads((bc / 'DESIGN_QUALITY.json').read_text()) if (bc / 'DESIGN_QUALITY.json').exists() else {}
        trust = (bc / 'TRUST_REPORT.md').read_text() if (bc / 'TRUST_REPORT.md').exists() else ''
        erc = json.loads((bc / 'KICAD_ERC.json').read_text()) if (bc / 'KICAD_ERC.json').exists() else {}
        errs = [(v['type'], v['items'][0]['description'] if v.get('items') else '')
                for s in erc.get('sheets', []) for v in s.get('violations', []) if v.get('severity') == 'error']
        ino = bc / 'firmware' / 'generic_low_voltage_build.ino'
        rows[name] = {
            'exit': proc.returncode, 'build_ready': q.get('build_ready'), 'fabrication_ready': q.get('fabrication_ready'),
            'circuit_readiness': q.get('circuit_readiness'), 'drc_errors': q.get('drc_errors'),
            'internal_electrical_errors': q.get('electrical_errors'),
            'trust_level': next((l.split('**')[1] for l in trust.splitlines() if 'Trust level' in l), None),
            'kicad_erc_errors': errs, 'warnings': q.get('warnings', []),
            'firmware_lines': len(ino.read_text().splitlines()) if ino.exists() else None,
        }
out.write_text(json.dumps({'hs_commit': commit, 'kicad': kicad, 'results': rows}, indent=1) + '\n')
for n, r in rows.items():
    print(f"{n:34s} trust={r['trust_level']:8s} kicad_erc_errors={len(r['kicad_erc_errors'])} build_ready={r['build_ready']} readiness={r['circuit_readiness']}")
