#!/usr/bin/env node
// Build a runnable, anonymised double-blind review bundle for Paper 08 ("Plausible is not present").
//
//   node scripts/export_paper08_anon.mjs <empty-out-dir>
//
// Includes all runtime dependencies needed to execute the benchmark scripts and verify tables
// (packages/constraint-core/src, claim_readiness_benchmark*.mjs, v1/v2 protocols/results, and
// Paper 08 scripts/results). Preserves hash-pinned JSON/CSV artifacts byte-for-byte so protocol
// and result SHA-256 digests remain verifiable, while scrubbing identifying repository/project
// strings from documentation and manuscript text.
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SCRUB_FILES = [
  'research/paper_fabricated_site/PAPER.md',
  'docs/research/fabricated_site_benchmark_v1/README.md',
];

const VERBATIM_FILES = [
  'research/paper_fabricated_site/figure1.svg',
  'research/paper_fabricated_site/tables.mjs',
  'docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json',
  'docs/research/claim_readiness_benchmark_v2/RESULTS.json',
  'docs/research/fabricated_site_benchmark_v1/FROZEN_PROTOCOL.json',
  'docs/research/fabricated_site_benchmark_v1/RESULTS.json',
  'docs/research/fabricated_site_benchmark_v1/CORRELATION_CHECK_RESULTS.json',
  'docs/research/fabricated_site_benchmark_v1/LEARNED_DETECTOR_RESULTS.json',
  'docs/research/fabricated_site_benchmark_v1/LEARNED_DETECTOR_HARDENED_RESULTS.json',
  'docs/research/fabricated_site_benchmark_v1/LONE_SITE_FALLBACK_RESULTS.json',
  'docs/research/fabricated_site_benchmark_v1/FAKE_HASHES.csv',
  'scripts/claim_readiness_benchmark.mjs',
  'scripts/claim_readiness_benchmark_v2.mjs',
  'scripts/fabricated_site_benchmark.mjs',
  'scripts/fabricated_site_correlation.mjs',
  'scripts/fabricated_site_features.mjs',
  'scripts/fabricated_site_learned_detector.py',
  'scripts/fabricated_site_hardened_ml.mjs',
  'scripts/fabricated_site_hardened_detector.py',
  'scripts/fabricated_site_lone_screen.mjs',
];

const REPLACEMENTS = [
  [/Gemini Neon/gi, 'an AI reviewer'],
  [/Gemini Hydrogen/gi, 'an AI reviewer'],
  [/Spectating101\/solarpunk-coin/gi, 'anonymous/solar-screen-benchmark'],
  [/Spectating101\/policy-lab/gi, 'anonymous/solar-screen-benchmark'],
  [/Spectating101/gi, 'anonymous'],
  [/Policy Lab/g, 'the screening suite'],
  [/SolarPunk/gi, 'the scheme'],
  [/\bSPK\b/g, 'unit'],
];

export function scrubText(text) {
  return REPLACEMENTS.reduce((acc, [re, rep]) => acc.replace(re, rep), text);
}

async function copyConstraintCore(target) {
  const srcDir = path.join(ROOT, 'packages/constraint-core/src');
  const dstDir = path.join(target, 'packages/constraint-core/src');
  await mkdir(dstDir, { recursive: true });
  const entries = await readdir(srcDir);
  let count = 0;
  for (const name of entries) {
    if (!name.endsWith('.js')) continue;
    await copyFile(path.join(srcDir, name), path.join(dstDir, name));
    count += 1;
  }
  await writeFile(
    path.join(target, 'packages/constraint-core/package.json'),
    `${JSON.stringify({ name: 'constraint-core', private: true, type: 'module' }, null, 2)}\n`,
    'utf8',
  );
  return count + 1;
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('usage: node scripts/export_paper08_anon.mjs <empty-out-dir>');
  const target = path.resolve(out);
  await mkdir(target, { recursive: true });
  if ((await readdir(target)).length) throw new Error(`output directory is not empty: ${target}`);

  let scrubbedCount = 0;
  for (const rel of SCRUB_FILES) {
    const raw = await readFile(path.join(ROOT, rel), 'utf8');
    const cleaned = scrubText(raw);
    if (cleaned !== raw) scrubbedCount += 1;
    const dest = path.join(target, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, cleaned, 'utf8');
  }

  for (const rel of VERBATIM_FILES) {
    const dest = path.join(target, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(path.join(ROOT, rel), dest);
  }

  const coreCount = await copyConstraintCore(target);
  await writeFile(
    path.join(target, 'package.json'),
    `${JSON.stringify({ name: 'fabricated-site-benchmark-artifact', private: true, type: 'module' }, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    path.join(target, 'ARTIFACT_README.md'),
    [
      '# Fabricated-Site Benchmark — Double-Blind Review Artifact',
      '',
      '## Quick verification (Node.js 22+)',
      '',
      '```bash',
      'node research/paper_fabricated_site/tables.mjs --check',
      '```',
      '',
      '## Full rerun (requires public Ausgrid 2010–2013 CSVs + pinned CONTEXT.json)',
      '',
      '```bash',
      'node scripts/fabricated_site_benchmark.mjs --source <ausgrid-dir> --context <CONTEXT.json> --out out/bench',
      'node scripts/fabricated_site_hardened_ml.mjs --source <ausgrid-dir> --context <CONTEXT.json> --out out/features.csv --g2bScreenOut out/g2b.json',
      'python3 scripts/fabricated_site_hardened_detector.py --features out/features.csv --g2b-screen out/g2b.json --out out/learned.json',
      '```',
      '',
      'Hash-pinned protocol and result JSON/CSV files are preserved byte-for-byte so SHA-256 digests remain verifiable.',
      '',
    ].join('\n'),
    'utf8',
  );

  const total = SCRUB_FILES.length + VERBATIM_FILES.length + coreCount + 2;
  console.log(`paper08_anon_bundle files=${total} scrubbed_docs=${scrubbedCount} verbatim_pinned=${VERBATIM_FILES.length} -> ${target}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
