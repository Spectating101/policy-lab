#!/usr/bin/env node
// Export the public Policy Lab release from this private repository.
//
//   node scripts/export_public_release.mjs <empty-output-dir>
//
// Only tracked files on the current commit that match PUBLIC are copied, minus PRIVATE.
// It is an allowlist: anything not named here stays private (thesis, grants, outreach,
// internal handoffs, operator state, the separate IE-JDE project, SPK contracts).
// The output gets a PUBLIC_EXPORT.json naming the source commit, so a release can be traced.
// In exported Markdown, a link to a file that is not exported becomes plain text, so the public
// release has no dead links into private material.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PUBLIC = Object.freeze([
  // Project front matter and governance
  'README.md', 'docs/PROJECT_MAP.md', 'docs/SOURCE_OF_TRUTH.md', 'LICENSE', 'CODE_OF_CONDUCT.md', 'GOVERNANCE.md', 'PRIVACY.md', 'SECURITY.md',
  'PUBLIC_INTEREST.md', 'CITATION.cff', 'NOTICE', 'CONTRIBUTING.md', 'CHANGELOG.md', 'CURRENT_SURFACE.json', 'AGENTS.md', 'DOCS.md', 'HANDOFF.md',
  '.claude/HANDOFF.md', 'PRODUCT.md', 'DESIGN.md', 'package.json', 'package-lock.json', '.nvmrc',
  '.gitignore', '.gitleaksignore', '.gitleaks.toml',
  // Software
  'packages/', 'applications/', 'protocol/', 'frontend/', 'abi/',
  // Sample and template inputs, benchmark definitions and reviewed dependency backports
  'data/', 'benchmark/', 'security/', 'examples/', 'products/',
  // Generated product and simulation outputs the site's earlier tools display
  'state/product/', 'state/proofs/spk_product_empirics.json', 'state/keeper_logs/summary.json',
  // Build, check and research scripts the software and the study use
  'scripts/',
  'test-node/',
  // Workflows (current and the archived copies CURRENT_SURFACE names)
  '.github/', 'archive/github-workflows/',
  // Documentation and research
  'docs/index.html', 'docs/.nojekyll',
  'docs/TRY_IT.md', 'docs/POLICY_LAB_CONTEXT.md', 'docs/CLAIMS_BOUNDARY.md', 'docs/INDEX.md', 'docs/SOURCE_OF_TRUTH.md',
  'docs/pilot/', 'docs/planted-faults/', 'docs/solar-position-checks/', 'docs/witness-node/',
  'docs/PVDAQ_TRIAL.md', 'docs/PVDAQ_SUBDAILY_TRIAL.md', 'docs/PVDAQ_FIXES_RECHECK.md', 'docs/REAL_PASS_CHECK.md',
  'docs/VERDICT_SPLIT_CHECK.md', 'docs/pvdaq-subdaily-selection.txt',
  'docs/pvdaq-trial/', 'docs/pvdaq-subdaily/', 'docs/pvdaq-fixes-recheck/', 'docs/real-pass-check/',
  'docs/research/', 'docs/external-cases/', 'docs/protocol/', 'docs/specs/', 'docs/examples/', 'docs/media/', 'docs/standard/', 'docs/economics/',
  'docs/product/e8_reviewer_packet/', 'docs/product/rc1/', 'docs/product/e11_starter_kit/', 'docs/product/e15_quickstart/',
  'docs/product/pilot/', 'docs/product/PLUG_IN_GUIDE.md', 'docs/product/claims-and-nonclaims.v1.json',
  'docs/product/SIGNED_REVIEWER_RECORD_GATE.md',
  'docs/product/positioning_v1/examples/',
  'docs/product/E12_SOURCE_AWARE_FORMATS.md', 'docs/product/E13_CROSS_SOURCE_RECONCILIATION.md',
  'docs/submission/opportunities-2026/dpg-registry/DPG_APPLICATION_DRAFT.md',
]);

export const PRIVATE = Object.freeze([
  // HS equipment tests read the equipment and reference evidence, which stays private with them.
  'test-node/dc_bench_capture.test.mjs', 'test-node/engineering_investigation.test.mjs',
  'IE-JDE/', 'thesis_package/', 'scripts/exploration/', 'docs/thesis/', 'docs/grants/', 'docs/opportunities/', 'docs/archive/',
  'docs/superpowers/', 'docs/ops/', 'docs/foundation/', 'docs/exploration/',
  'docs/OUTREACH_DRAFT.md', 'docs/HS_POLICY_LAB_HANDOFF.md',
  // Tests of material that stays private: the SPK currency contracts and the commercial conversion study.
  'test-node/currency_framework_readiness.test.js', 'test-node/e17_conversion_readiness.test.js',
  // Tests of commercial offer, product packaging and release handoffs, which stay private.
  'test-node/energy_reference_release.test.mjs', 'test-node/energy_reference_v1.test.mjs', 'test-node/energy_reference_v2.test.mjs', 'test-node/energy_reference_v2_release.test.mjs', 'test-node/energy_reference_v3.test.mjs', 'test-node/energy_reference_v4.test.mjs', 'test-node/internal_claim_benchmark.test.mjs', 'test-node/inverter_generation_dossier.test.js', 'test-node/offer_v1_product_package.test.js', 'test-node/plrs_reference_report.test.js', 'test-node/plrs_v2_release.test.js', 'test-node/plrs_v3_recheck.test.js', 'test-node/plrs_v3_release.test.js', 'test-node/product_launch_gate.test.js', 'test-node/rc1_public_value.test.js', 'test-node/source_truth_pins.test.mjs', 'test-node/tracked_artifacts.test.js', 'test-node/value_consolidation.test.mjs', 'test-node/value_v2_public_source.test.js', 'test-node/value_v3_directional.test.js', 'test-node/verify_claim_handoff.test.mjs',
  // Tests of the SPK contracts and Sepolia operation, which stay private.
  'test-node/pilot_stack_scripts.test.js', 'test-node/spk_v1_launch.test.js',
  // The unsubmitted paper draft lives in research/, which stays private, so its test does too.
  'test-node/paper_fabricated_site.test.mjs',
  // Tests of research and experiment folders outside the public release.
  'test-node/e7_external_assessment.test.js', 'test-node/renewables_consolidated_release.test.js',
  // Workflows that operate SPK on Sepolia or publish legacy packages need private state and keys.
  '.github/workflows/foundation_autosync.yml', '.github/workflows/spk_v1_operator.yml',
  '.github/workflows/hardhat-deploy.yml', '.github/workflows/deploy_constraint_protocol_alpha_sepolia.yml',
  '.github/workflows/nasa_keeper.yml', '.github/workflows/publish.yml',
  // The list of held third-party studies, and the test that pins it.
  'scripts/export_holds.private.json', 'test-node/export_holds_private.test.mjs',
  // Builds the anonymised review bundle of a paper under double-blind review; it names the paper.
  'scripts/export_paper08_anon.mjs',
]);

// Workflows that belong in the public repository: one verify job (every suite), the secrets scan, Slither,
// the four the current-surface check pins as executable truth, and the two release provenance inventories. The others run private material
// (thesis assets, submission capsules, historical SPK backends, research pilots), so in public they could only fail.
export const PUBLIC_WORKFLOWS = Object.freeze(['verify.yml', 'security-secrets.yml', 'solidity-security.yml',
  'current-surface.yml', 'deploy.yml', 'external-case-001p-ausgrid.yml', 'policy-lab-live-smoke.yml',
  // Inventoried by scripts/build_policy_lab_release_provenance.mjs; their contract steps skip without contracts.
  'case_workbench_v2.yml', 'constraint_protocol_alpha.yml']);

const inList = (file, list) => list.some((entry) => (entry.endsWith('/') ? file.startsWith(entry) : file === entry));

// Studies of a named third party stay private until that party has been asked about the findings.
// The patterns live in a file that is itself not exported, so the public release names no one.
// Where the file is absent (the public repository), nothing is held.
const HOLDS_FILE = 'scripts/export_holds.private.json';
function loadHolds() {
  try {
    return JSON.parse(readFileSync(path.join(root, HOLDS_FILE), 'utf8')).patterns.map((source) => new RegExp(source));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
export const HELD_FOR_THIRD_PARTY = Object.freeze(loadHolds());

export function selectPublic(files) {
  return files.filter((file) => inList(file, PUBLIC) && !inList(file, PRIVATE) && !HELD_FOR_THIRD_PARTY.some((held) => held.test(file))
    && (!file.startsWith('.github/workflows/') || PUBLIC_WORKFLOWS.includes(file.slice('.github/workflows/'.length))));
}

const LINK = /\[([^\]]*)\]\(([^)\s]+)\)/g;
// The source repository is private, so a link into it is a dead end for a public reader.
const PRIVATE_REPO = /^https:\/\/github\.com\/Spectating101\/solarpunk-coin(\/|$)/i;

/**
 * Turn Markdown links to files outside the export into plain text. External links, in-page
 * anchors and links to exported files or folders are kept.
 * @param {string} markdown the document
 * @param {string} docPath its path in the repository
 * @param {Set<string>} exported the exported file paths
 * @param {Set<string>} [tracked] every file tracked in the private repository; when given, only links to
 *   tracked files or folders that the export leaves out are unlinked, so links to build outputs (dist/) stay
 */
export function unlinkPrivate(markdown, docPath, exported, tracked = null) {
  const dirsOf = (files) => { const dirs = new Set(); for (const file of files) for (let d = path.posix.dirname(file); d !== '.'; d = path.posix.dirname(d)) dirs.add(d); return dirs; };
  const dirs = dirsOf(exported);
  const trackedDirs = tracked ? dirsOf(tracked) : null;
  return markdown.replace(LINK, (whole, text, href) => {
    if (PRIVATE_REPO.test(href)) return text;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('/')) return whole;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(docPath), href.split('#')[0])).replace(/\/$/, '');
    if (target === '.' || exported.has(target) || dirs.has(target)) return whole;
    if (tracked && !tracked.has(target) && !trackedDirs.has(target)) return whole;
    return text;
  });
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('usage: export_public_release.mjs <empty-output-dir>');
  const target = path.resolve(out);
  await mkdir(target, { recursive: true });
  if ((await readdir(target)).length) throw new Error(`output directory is not empty: ${target}`);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('commit or stash tracked changes first');
  const files = selectPublic(git('ls-files', '-z').split('\0').filter(Boolean));
  const exported = new Set(files);
  const tracked = new Set(git('ls-files', '-z').split('\0').filter(Boolean));
  let unlinked = 0;
  for (const file of files) {
    const destination = path.join(target, file);
    await mkdir(path.dirname(destination), { recursive: true });
    if (file.endsWith('.md')) {
      const text = await readFile(path.join(root, file), 'utf8');
      const cleaned = unlinkPrivate(text, file, exported, tracked);
      if (cleaned !== text) unlinked += 1;
      await writeFile(destination, cleaned);
    } else {
      await copyFile(path.join(root, file), destination);
    }
  }
  const manifest = { source_commit: git('rev-parse', 'HEAD'), exported_at: new Date().toISOString(), files: files.length,
    markdown_files_with_private_links_unlinked: unlinked };
  await writeFile(path.join(target, 'PUBLIC_EXPORT.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`public_export files=${files.length} source=${manifest.source_commit.slice(0, 12)} -> ${target}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
