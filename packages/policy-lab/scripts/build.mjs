#!/usr/bin/env node
/**
 * Reproducible distribution builder from the existing, maintained monorepo
 * constraint-core. No copied forked source files are checked in.
 * A packed tarball contains only vetted dependency closure and public fixtures.
 */
import { readFile, copyFile, mkdir, rm, writeFile, readdir, chmod } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildDemo } from './build-demo.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(packageRoot, '..', '..');
const sourceRoot = path.join(repoRoot, 'packages/constraint-core/src');
const packageVersion = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8')).version;
const dst = path.join(packageRoot, 'dist');
const write = async (rel, content) => {
  const file = path.join(dst, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, 'utf8');
  await chmod(file, 0o644);
};
const copy = async (src, dest) => {
  await mkdir(path.dirname(path.join(dst, dest)), { recursive: true });
  await copyFile(src, path.join(dst, dest));
  await chmod(path.join(dst, dest), 0o644);
};
const read = (file) => readFile(file, 'utf8');
const assert = (ok, message) => { if (!ok) throw new Error(`policy-lab pack: ${message}`); };
const coreFiles = new Set();
// Statically traverse only relative JS imports; reject external dependencies.
async function follow(file) {
  assert(/^[A-Za-z0-9-]+\.js$/.test(file), `unsafe core file ${file}`);
  if (coreFiles.has(file)) return;
  const content = await read(path.join(sourceRoot, file));
  assert(!/\bimport\s*\(/.test(content) && !/\brequire\s*\(/.test(content),
    `dynamic or CommonJS dependency forbidden in ${file}`);
  const deps = [...content.matchAll(/^\s*import\s+[^;]*?\s+from\s*['"]([^'"]+)['"]\s*;/gm)]
    .map(m => m[1])
    .concat([...content.matchAll(/^\s*import\s*['"]([^'"]+)['"]\s*;/gm)].map(m => m[1]));
  for (const dep of deps) {
    assert(dep.startsWith('./'), `external dependency not permitted: ${file} -> ${dep}`);
    const relative = dep.slice(2);
    assert(/^[A-Za-z0-9-]+\.js$/.test(relative), `unsafe relative import ${file} -> ${dep}`);
    await follow(relative);
  }
  coreFiles.add(file);
}
await rm(dst, { recursive: true, force: true });
await mkdir(dst, { recursive: true });
for (const file of ['adapters.js', 'claimReadiness.js', 'fleetScreen.js', 'csv.js', 'screenCsv.js']) await follow(file);
for (const file of [...coreFiles].sort()) await copy(path.join(sourceRoot, file), `core/${file}`);
await write('core/api.js', [
  "export { normalizeGenericCsv } from './adapters.js';",
  "export { assessClaimReadiness, renderClaimReadinessMarkdown, fingerprintExportIntervals } from './claimReadiness.js';",
  "export { screenFleet, calibrateFleet, readGenerationCsv, BENCHMARK_DEFAULT_THRESHOLDS } from './fleetScreen.js';",
  "export { CsvImportError, importScreenCsv, screenCsv, screenTable, SMALL_NEGATIVE_POWER_TOLERANCE_KW } from './screenCsv.js';",
  '',
].join('\n'));
const srcScripts = {
  'policy_lab_readiness.mjs': [
    ["../packages/constraint-core/src/index.js", "../core/api.js"]
  ],
  'policy_lab_fleet_screen.mjs': [
    ["../packages/constraint-core/src/csv.js", "../core/csv.js"],
    ["../packages/constraint-core/src/fleetScreen.js", "../core/fleetScreen.js"],
    ["../packages/constraint-core/src/screenOutcomes.js", "../core/screenOutcomes.js"],
    ["../packages/constraint-core/src/screenCsv.js", "../core/screenCsv.js"]
  ]
};
for (const [file, changes] of Object.entries(srcScripts)) {
  let source = await read(path.join(repoRoot, 'scripts', file));
  for (const [before, after] of changes) {
    assert(source.includes(before), `upstream CLI import changed: ${file}`);
    source = source.replaceAll(before, after);
  }
  assert(!source.includes('../packages/constraint-core'), `monorepo path remains in ${file}`);
  await write(`scripts/${file}`, source);
}
await copy(path.join(repoRoot, 'scripts/policy_lab_pvanalytics_bridge.py'), 'scripts/policy_lab_pvanalytics_bridge.py');
await copy(path.join(repoRoot, 'scripts/policy_lab_espi_import.py'), 'scripts/policy_lab_espi_import.py');
await copy(path.join(repoRoot, 'docs/product/SIGNED_REVIEWER_RECORD_GATE.md'), 'docs/SIGNED_REVIEWER_RECORD_GATE.md');
await copy(path.join(packageRoot, 'bin/policy-lab.mjs'), 'bin/policy-lab.mjs');
await write('bin/screen.mjs', (await read(path.join(packageRoot, 'bin/screen.mjs')))
  .replace('../../constraint-core/src/screenCsv.js', '../core/screenCsv.js'));
await chmod(path.join(dst, 'bin/policy-lab.mjs'), 0o755);
await copy(path.join(repoRoot, 'examples/readiness/fictional-rooftop-2026-03-01.csv'),
  'examples/readiness/fictional-rooftop-2026-03-01.csv');
for (const file of ['request-self-use-ready.json', 'request-token-mint-problems.json'])
  await copy(path.join(repoRoot, 'examples/readiness', file), `examples/readiness/${file}`);
await copy(path.join(repoRoot, 'docs/examples/fleet_screen/sites.csv'), 'examples/fleet/sites.csv');
const fleetDir = path.join(repoRoot, 'docs/examples/fleet_screen/files');
const fleetNames = (await readdir(fleetDir)).sort();
assert(fleetNames.length === 14 && fleetNames.every(f => /^SITE-\d{2}\.csv$/.test(f)),
  'public synthetic fleet fixture has unexpected files');
for (const file of fleetNames) await copy(path.join(fleetDir, file), `examples/fleet/files/${file}`);
await buildDemo();
for (const file of ['index.html', 'engine.js', 'example.csv'])
  await copy(path.join(packageRoot, 'demo', file), `demo/${file}`);
await copy(path.join(repoRoot, 'docs/TRY_IT.md'), 'docs/TRY_IT.md');
// Include hashes for build review, not independent proof of custody.
const manifest = {
  schema: 'policylab.pack_manifest.v1',
  version: packageVersion,
  source_project: 'Spectating101/solarpunk-coin',
  module_files: [...coreFiles].sort(),
  examples: 'synthetic test fixtures only',
  external_network_required: false,
  authority: 'Research evidence screening only; no certification, settlement or issuance authority'
};
await write('PACK_MANIFEST.json', JSON.stringify(manifest, null, 2) + '\n');
process.stderr.write(`Policy Lab package built: ${coreFiles.size} core modules, offline CLIs and demo, synthetic fixtures.\n`);
