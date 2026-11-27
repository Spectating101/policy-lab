#!/usr/bin/env node
/** Offline-first CLI for the Policy Lab research candidate. */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HELP = `Policy Lab v0.1 release candidate (research)

Usage:
  policy-lab screen FILE.csv [--out REPORT.json] [--lat N --lon N --capacity-kw N --utc-offset-hours N]
    [--unit kwh|kw] [--interval-minutes N] (see screen --help)
  policy-lab readiness --csv FILE --request FILE [--out DIR] [--map KEY=VALUE,...]
    [--source-report IMPORT_REPORT.json]
    [--signed-record JSON --signature BASE64_FILE --trusted-key ED25519_PUBLIC_PEM]
  policy-lab fleet --sites SITES.CSV [--out DIR] [--thresholds JSON] [--qc-python PATH]
  policy-lab espi-import --xml SOURCE.XML --out NEW_DIR [--python PYTHON_EXECUTABLE]
  policy-lab --help

Exit code, for readiness, fleet and screen: 0 when nothing was blocked or held; 2 when a claim
is Blocked or a site is held; 3 when readiness evidence is missing; 1 when the command
could not run (bad arguments, unreadable input). Reports are written in every case but 1.

Both workflows check declared evidence, not independently authenticated meter custody.
PASS or HOLD is not a certificate, professional audit, payment or issuance authority.
`;
const [command, ...args] = process.argv.slice(2);
if (!command || command === '--help' || command === '-h') {
  process.stdout.write(HELP);
} else if (!['readiness', 'fleet', 'screen', 'espi-import'].includes(command)) {
  process.stderr.write(`policy-lab: unknown subcommand ${JSON.stringify(command)}\n${HELP}`);
  process.exitCode = 1; // 2 and 3 are results; a usage error is 1
} else {
  const espi = command === 'espi-import';
  const script = command === 'screen' ? path.join(root, 'bin/screen.mjs') : path.join(root, 'scripts',
    espi ? 'policy_lab_espi_import.py'
      : command === 'readiness' ? 'policy_lab_readiness.mjs' : 'policy_lab_fleet_screen.mjs');
  const pyIndex = espi ? args.indexOf('--python') : -1;
  const python = pyIndex >= 0 ? args[pyIndex + 1] : 'python3';
  const forwarded = [...args];
  if (pyIndex >= 0) {
    if (!python || python.startsWith('--')) {
      process.stderr.write('policy-lab: --python requires an executable path\n');
      process.exit(1);
    }
    forwarded.splice(pyIndex, 2);
  }
  const run = spawnSync(espi ? python : process.execPath, [script, ...forwarded], { stdio: 'inherit' });
  if (run.error) {
    process.stderr.write(`policy-lab: failed to launch ${command}: ${run.error.message}\n`);
    process.exitCode = 1;
  } else process.exitCode = run.status ?? 1;
}
