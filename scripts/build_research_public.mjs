#!/usr/bin/env node
// Copy the study files the public Research page links to into the static site, so the links
// work for visitors without access to the source repository. Generated output; gitignored.
// Markdown is served as .txt, which every browser displays as text instead of downloading.
import { mkdir, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'frontend/public/research');

export const RESEARCH_FILES = Object.freeze([
  ['docs/research/claim_readiness_benchmark_v1/PAPER_DRAFT.md', 'benchmark-v1/PAPER_DRAFT.txt'],
  ['docs/research/claim_readiness_benchmark_v1/README.md', 'benchmark-v1/README.txt'],
  ['docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json', 'benchmark-v1/FROZEN_PROTOCOL.json'],
  ['docs/research/claim_readiness_benchmark_v1/RESULTS.json', 'benchmark-v1/RESULTS.json'],
  ['docs/research/claim_readiness_benchmark_v1/EXPLORATORY.json', 'benchmark-v1/EXPLORATORY.json'],
  ['docs/research/claim_readiness_benchmark_v1/CASE_HASHES.csv', 'benchmark-v1/CASE_HASHES.csv'],
  ['docs/research/fabricated_site_benchmark_v1/README.md', 'fabricated-site-v1/README.txt'],
  ['docs/research/fabricated_site_benchmark_v1/FROZEN_PROTOCOL.json', 'fabricated-site-v1/FROZEN_PROTOCOL.json'],
  ['docs/research/fabricated_site_benchmark_v1/RESULTS.json', 'fabricated-site-v1/RESULTS.json'],
  ['docs/research/fabricated_site_benchmark_v1/FAKE_HASHES.csv', 'fabricated-site-v1/FAKE_HASHES.csv'],
  ['docs/planted-faults/README.md', 'planted-faults/README.txt'],
  ['docs/solar-position-checks/README.md', 'solar-position-checks/README.txt'],
  ['docs/witness-node/README.md', 'witness-node/README.txt'],
  // Project documents linked from the site footer.
  ['PUBLIC_INTEREST.md', 'project/PUBLIC_INTEREST.txt'],
  ['GOVERNANCE.md', 'project/GOVERNANCE.txt'],
  ['PRIVACY.md', 'project/PRIVACY.txt'],
  ['SECURITY.md', 'project/SECURITY.txt'],
  ['CODE_OF_CONDUCT.md', 'project/CODE_OF_CONDUCT.txt'],
  ['LICENSE', 'project/LICENSE.txt'],
]);

await rm(output, { recursive: true, force: true });
for (const [source, target] of RESEARCH_FILES) {
  const destination = path.join(output, target);
  await mkdir(path.dirname(destination), { recursive: true });
  await copyFile(path.join(root, source), destination);
}
console.log(`research_public=${RESEARCH_FILES.length} files -> frontend/public/research`);
