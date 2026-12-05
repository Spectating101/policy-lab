#!/usr/bin/env node
// Verify the whole repository with one command.
//
//   npm run verify              full tier: every suite (contracts, core, toolkit, foundation, applications,
//                               scripts, frontend, build, Python, pipeline, standard, surface, preflight)
//   npm run verify -- --tier fast   the seconds-long subset (also used by the local repo-check Stop hook)
//   npm run verify -- --json out.json   also write a machine-readable report
//
// Suites run one at a time, so frontend timing tests are not starved by parallel work.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const tier = args.includes('--tier') ? args[args.indexOf('--tier') + 1] : 'full';
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
if (!['fast', 'full'].includes(tier)) throw new Error('--tier must be fast or full');

// Python packages live in the real user's site directory; agent sessions may point HOME elsewhere,
// so that directory is always added when it exists.
function pythonEnv() {
  const env = { ...process.env };
  const lib = path.join(os.userInfo().homedir, '.local/lib');
  const site = existsSync(lib) ? readdirSync(lib).filter((d) => d.startsWith('python3')).map((d) => path.join(lib, d, 'site-packages')).find(existsSync) : null;
  if (site) env.PYTHONPATH = [site, env.PYTHONPATH].filter(Boolean).join(path.delimiter);
  return env;
}

// Node 22's test runner does not accept folders, so list the test files.
// A folder that is not in this checkout (the public export leaves some out) contributes no files.
const testFiles = (dir, pattern = /\.test\.m?js$/) => (existsSync(path.join(root, dir)) ? readdirSync(path.join(root, dir)).filter((f) => pattern.test(f)).sort().map((f) => `${dir}/${f}`) : []);

const node = process.execPath;
const SUITES = [
  // fast: seconds
  ['foundation + applications', 'fast', node, ['--test', 'packages/policy-foundation/test/application.test.mjs', 'packages/policy-foundation/test/product-standard.test.mjs',
    ...['applications/energy-claims/test', 'applications/hardware-policy/test', 'applications/mechanical-fixture-policy/test', 'applications/witness-envelope/test']
      .flatMap((dir) => testFiles(dir))]],
  ['product standard (SolarPunk)', 'fast', node, ['scripts/check_product.mjs', 'products/solarpunk/product.json']],
  ['pipeline: fleet run against a fresh ledger, replayed', 'fast', node, ['scripts/spk_pipeline.mjs', 'run', '--claims', 'examples/fleet/claims.json',
    '--workloads', 'examples/fleet/workloads.json', '--irradiance', 'examples/fleet/irradiance.json', '--attestations', 'examples/fleet/attestations.json', '--record-issuers', 'examples/fleet/record_issuers.json', '--reconciliations', 'examples/fleet/reconciliations.json', '--storage', 'examples/fleet/storage.json', '--retailers', 'examples/fleet/retailers.json', '--ledger', path.join(path.join(os.tmpdir(), `spk-verify-${process.pid}`), 'ledger.json'), '--at', '2026-11-27T00:00:00Z', '--out', path.join(path.join(os.tmpdir(), `spk-verify-${process.pid}`), 'run')]],
  ['pipeline: ledger verifies', 'fast', node, ['scripts/spk_pipeline.mjs', 'ledger', '--ledger', path.join(path.join(os.tmpdir(), `spk-verify-${process.pid}`), 'ledger.json')]],
  ['current surface', 'fast', node, ['scripts/check_current_surface.mjs']],
  ['release preflight', 'fast', node, ['scripts/policy_lab_preflight.mjs']],
  ['public governance', 'fast', node, ['scripts/check_public_governance.mjs']],
  // full
  ...(existsSync(path.join(root, 'hardhat.config.js')) ? [['contracts (Hardhat)', 'full', 'npx', ['hardhat', 'test']]] : []),
  ['constraint core', 'full', node, ['--test', ...testFiles('packages/constraint-core/test')]],
  ['Policy Lab toolkit', 'full', 'npm', ['--prefix', 'packages/policy-lab', 'test', '--silent']],
  // Its stdio test starts src/stdio.mjs relative to the package, so it runs through the package's own script.
  ['MCP server', 'full', 'npm', ['--prefix', 'packages/policy-lab-mcp', 'test', '--silent']],
  ['research pilots', 'full', node, ['--test', ...testFiles('research/pilots/ai-energy-boundary/test'), ...testFiles('research/pilots/physical-economy-ledger/test')]],
  ['scripts and studies (test-node)', 'full', node, ['--test', ...testFiles('test-node')]],
  ['frontend tests', 'full', 'npx', ['--prefix', 'frontend', 'vitest', 'run', '--root', 'frontend']],
  ['frontend build', 'full', 'npm', ['--prefix', 'frontend', 'run', 'build', '--silent']],
  ['Python (energy_derivatives, pilots, freeze)', 'full', 'python3', ['-m', 'pytest', '-q',
    ...['energy_derivatives/tests/', 'research/pilots/gb-market-capture/', 'docs/research/freezes/hs-pl-physical-economy-2026-11-20/'].filter((p) => existsSync(path.join(root, p)))]],
];

// The MCP server pins its own SDK; install it from the lockfile on a fresh clone.
if (tier === 'full' && !existsSync(path.join(root, 'packages/policy-lab-mcp/node_modules/@modelcontextprotocol'))) {
  spawnSync('npm', ['--prefix', 'packages/policy-lab-mcp', 'ci', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit' });
}

// Slither with CI's settings (solidity-security.yml), when it is installed.
const slither = existsSync(path.join(root, 'hardhat.config.js'))
  ? [path.join(os.userInfo().homedir, '.local/bin/slither'), '/usr/local/bin/slither', '/usr/bin/slither'].find(existsSync) : null;
if (!existsSync(path.join(root, 'hardhat.config.js'))) console.log('skip  contracts and Slither: not in this checkout (the public release leaves the SPK contracts out)');
if (slither) {
  SUITES.push(['Slither (contracts, medium and above)', 'full', slither, ['.', '--filter-paths', 'node_modules', '--compile-force-framework', 'hardhat',
    '--exclude-low', '--exclude-informational', '--exclude-optimization', '--fail-medium']]);
} else if (tier === 'full' && existsSync(path.join(root, 'hardhat.config.js'))) {
  console.log('skip  Slither: not installed (pip install slither-analyzer); CI runs it in solidity-security.yml');
}

const results = [];
for (const [name, suiteTier, cmd, cmdArgs] of SUITES) {
  if (tier === 'fast' && suiteTier !== 'fast') continue;
  // A node --test suite with no test files here, or a Python suite whose folders are absent, is skipped and said so.
  const paths = cmdArgs.filter((a) => !a.startsWith('-') && /\.(m?js|py)$|\/$/.test(a));
  if ((cmd === node && cmdArgs[0] === '--test' && !cmdArgs.some((a) => /\.test\.m?js$/.test(a)))
    || (cmd === 'python3' && paths.length && !paths.some((p) => existsSync(path.join(root, p))))) {
    console.log(`skip  ${name.padEnd(44)}       not in this checkout`);
    continue;
  }
  const started = Date.now();
  const env = cmd === 'python3' || String(cmd).endsWith('slither') ? pythonEnv() : process.env;
  const run = spawnSync(cmd, cmdArgs, { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  const counts = [...output.matchAll(/^# (pass|fail) (\d+)$/gm)].map((m) => `${m[1]} ${m[2]}`).slice(-2).join(', ')
    || (output.match(/(\d+) passing/) ?? output.match(/Tests\s+(\d+ passed[^\n]*)/) ?? output.match(/(\d+ passed[^\n]*)/) ?? [])[0] || '';
  const ok = run.status === 0;
  results.push({ name, tier: suiteTier, ok, seconds: Math.round((Date.now() - started) / 1000), counts: counts.trim() });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(44)} ${String(results.at(-1).seconds).padStart(4)}s  ${counts.trim()}`);
  if (!ok) console.log(output.split('\n').filter((l) => /not ok|FAIL|Error|failing|✗|×/.test(l)).slice(0, 8).map((l) => `      ${l.trim()}`).join('\n'));
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length ? `${failed.length} of ${results.length} suites failed` : `all ${results.length} suites passed`} (${tier} tier)`);
if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify({ tier, ok: !failed.length, results }, null, 2)}\n`);
process.exit(failed.length ? 1 : 0);
