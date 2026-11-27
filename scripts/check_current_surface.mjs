#!/usr/bin/env node
import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES_WORKFLOW_NAME = 'Deploy Policy Lab to GitHub Pages';
const ROOT_PACKAGE_NAME = 'policy-lab-research-workbench';
const CLAIM_PACKAGE_SCHEMA = 'policylab.claim_assessment_package.v0.1';
const CLAIM_PACKAGE_PROFILE = 'policylab.energy_linked_claim.v0';

function fail(message) {
  throw new Error(`current-surface check failed: ${message}`);
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(ROOT, relativePath), 'utf8'));
}

async function readText(relativePath) {
  return readFile(path.join(ROOT, relativePath), 'utf8');
}

async function requirePath(relativePath) {
  const full = path.join(ROOT, relativePath);
  await access(full);
  return stat(full);
}

async function pathExists(relativePath) {
  try {
    await access(path.join(ROOT, relativePath));
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const surface = await readJson('CURRENT_SURFACE.json');
  if (surface.schema !== 'solarpunk.policy_lab.current_surface.v1') fail('unexpected manifest schema');
  if (surface.identity?.primary_name !== 'Policy Lab') fail('Policy Lab must be the primary current identity');
  if (surface.identity?.root_package_name !== ROOT_PACKAGE_NAME) fail('root package identity drifted from Policy Lab');

  for (const [key, relativePath] of Object.entries(surface.executable_truth || {})) {
    try {
      await requirePath(relativePath);
    } catch {
      fail(`missing executable-truth path ${key}: ${relativePath}`);
    }
  }

  const rootPackage = await readJson(surface.executable_truth.root_package);
  for (const [key, expected] of Object.entries({
    csv_screen_importer: 'packages/constraint-core/src/screenCsv.js',
    csv_screen_cli: 'packages/policy-lab/bin/screen.mjs',
    csv_screen_demo: 'packages/policy-lab/demo/index.html',
    csv_screen_guide: 'docs/TRY_IT.md',
    pilot_kit_builder: 'scripts/pilot_kit.mjs',
    pilot_kit_guide: 'docs/pilot/README.md',
    pilot_public_builder: 'scripts/build_pilot_public.mjs',
    research_public_builder: 'scripts/build_research_public.mjs',
  })) {
    if (surface.executable_truth[key] !== expected) fail(`CSV screening entrypoint drifted: ${key}`);
  }
  if (rootPackage.name !== ROOT_PACKAGE_NAME) fail(`root package name must be ${ROOT_PACKAGE_NAME}`);
  if (rootPackage.private !== true) fail('root package must remain private');
  if (!String(rootPackage.description || '').startsWith('Policy Lab:')) fail('root package description must identify Policy Lab first');
  for (const scriptName of ['policy-lab:surface', 'policy-lab:preflight', 'policy-lab:test-core', 'policy-lab:test-frontend', 'policy-lab:build']) {
    if (!rootPackage.scripts?.[scriptName]) fail(`missing canonical root command: ${scriptName}`);
  }
  if (rootPackage.scripts?.['policy-lab:pilot-kit'] !== 'node scripts/pilot_kit.mjs') fail('pilot-kit command drifted');
  if (rootPackage.scripts?.['policy-lab:pilot-score'] !== 'node scripts/pilot_kit.mjs score') fail('review scorer command drifted');
  const hardware = surface.hardware_policy_layer;
  if (hardware?.application_id !== 'hardware-design-review'
      || hardware.input_schema !== 'hardware_splicer.policy_evidence.v1'
      || hardware.review_schema !== 'policylab.hardware_policy_review.v1'
      || hardware.evidence_kind !== 'digital_design'
      || hardware.physical_authority_granted !== false) fail('hardware policy layer contract or boundary drifted');
  if (rootPackage.scripts?.['policy-lab:hardware'] !== 'node applications/hardware-policy/run.mjs'
      || rootPackage.scripts?.['policy-lab:hardware:verify'] !== 'node applications/hardware-policy/run.mjs verify'
      || rootPackage.scripts?.['policy-lab:hardware:test'] !== 'node --test applications/hardware-policy/test/*.test.mjs') {
    fail('hardware policy CLI or verification command drifted');
  }
  const hardwareModule = await import(pathToFileURL(path.join(ROOT, surface.executable_truth.hardware_policy_module)).href);
  if (typeof hardwareModule.evaluateHardwarePolicy !== 'function'
      || typeof hardwareModule.verifyHardwareReview !== 'function') fail('hardware policy executable entrypoint missing');
  const frontendPackage = await readJson('frontend/package.json');
  if (frontendPackage.scripts?.prebuild !== 'node ../scripts/build_pilot_public.mjs && node ../scripts/build_research_public.mjs') {
    fail('frontend must build the public pilot preview and the site-hosted research files before every build');
  }

  const publicEntrypoint = await readText(surface.executable_truth.public_entrypoint);
  if (!publicEntrypoint.startsWith('# Policy Lab')) fail('public README must identify Policy Lab first');
  if (!publicEntrypoint.includes('CURRENT_SURFACE.json')) fail('public README must point readers to machine current-surface truth');
  if (!publicEntrypoint.includes('Historical SolarPunk / SPK material')) fail('public README must label historical SolarPunk/SPK material explicitly');

  const agentInstructions = await readText(surface.executable_truth.agent_instructions);
  if (!agentInstructions.startsWith('# Policy Lab')) fail('AGENTS.md must identify Policy Lab first');
  if (!agentInstructions.includes('Do **not** reconstruct current project state from historical Markdown')) fail('AGENTS.md must reject historical Markdown as current authority');
  if (!agentInstructions.includes('npm run policy-lab:surface')) fail('AGENTS.md must require current-surface verification');
  if (agentInstructions.includes('SolarPunk Public Lab v1.0** on Ethereum Sepolia')) fail('obsolete SPK product authority re-entered AGENTS.md');

  const handoff = await readText(surface.executable_truth.handoff_redirect);
  if (!handoff.startsWith('# Policy Lab')) fail('HANDOFF.md must be a Policy Lab redirect');
  if (!handoff.includes('There is no authoritative Markdown handoff')) fail('HANDOFF.md must reject handoff authority');
  if (!handoff.includes('CURRENT_SURFACE.json')) fail('HANDOFF.md must redirect to current surface');

  const claudeHandoff = await readText(surface.executable_truth.claude_handoff_redirect);
  if (!claudeHandoff.startsWith('# Policy Lab')) fail('.claude/HANDOFF.md must be a Policy Lab redirect');
  if (!claudeHandoff.includes('no longer a source of current project state')) fail('.claude/HANDOFF.md must retire its historical authority');
  if (claudeHandoff.includes('SolarPunk Protocol is a DeFi derivatives protocol')) fail('obsolete DeFi identity re-entered .claude/HANDOFF.md');

  const docsIndex = await readText(surface.executable_truth.documentation_index);
  if (!docsIndex.startsWith('# Policy Lab')) fail('DOCS.md must identify Policy Lab first');
  if (!docsIndex.includes('navigation aid, not a source of runtime truth')) fail('DOCS.md must remain explicitly non-authoritative');
  if (!docsIndex.includes('CURRENT_SURFACE.json')) fail('DOCS.md must redirect current-state questions to the machine surface');

  const pack = await readJson(surface.executable_truth.interactive_case_pack);
  const expectedCases = surface.interactive_pack.case_ids;
  const expectedPolicies = surface.interactive_pack.policy_ids;
  if (pack.case_pack_id !== surface.interactive_pack.case_pack_id) fail('interactive case-pack identity drifted');
  if (pack.empirical_claim !== false) fail('controlled case pack must remain non-empirical');
  if (JSON.stringify(pack.case_ids) !== JSON.stringify(expectedCases)) fail('interactive case IDs drifted from current-surface manifest');
  if (JSON.stringify(pack.policy_ids) !== JSON.stringify(expectedPolicies)) fail('interactive policy IDs drifted from current-surface manifest');
  if (pack.case_ids.includes(surface.outside_data_checkpoint.case_id)) fail('outside-data checkpoint must not be silently promoted into the controlled interactive pack');

  const checkpointModule = await import(pathToFileURL(path.join(ROOT, surface.outside_data_checkpoint.machine_surface)).href);
  const checkpoint = checkpointModule.PUBLIC_EVIDENCE_CHECKPOINT;
  if (!checkpoint) fail('public evidence checkpoint export missing');
  if (checkpoint.case_id !== surface.outside_data_checkpoint.case_id) fail('public evidence case identity drifted');
  if (checkpoint.provenance.workflow_run_id !== surface.outside_data_checkpoint.workflow_run_id) fail('public evidence workflow provenance drifted');
  if (checkpoint.provenance.artifact_id !== surface.outside_data_checkpoint.artifact_id) fail('public evidence artifact provenance drifted');
  if (checkpoint.evidence.assurance !== 'L0') fail('public evidence checkpoint must preserve actual L0 assurance');
  if (checkpoint.decisions.open.result !== 'ADMIT_WITH_LIMIT') fail('audited open-policy result drifted');
  if (checkpoint.decisions.pilot.result !== 'BLOCKED') fail('audited pilot-policy result drifted');
  if (checkpoint.verification.decision_reproduction !== 'PASS') fail('audited decision reproduction must remain PASS');
  if (checkpoint.boundaries.R4 !== 'UNTESTED') fail('R4 must remain UNTESTED in the current checkpoint');

  const portable = surface.portable_assessment_package;
  if (!portable) fail('portable assessment package declaration missing');
  if (portable.schema !== CLAIM_PACKAGE_SCHEMA) fail('portable assessment package schema declaration drifted');
  if (portable.profile !== CLAIM_PACKAGE_PROFILE) fail('portable assessment package profile declaration drifted');
  if (portable.source_case !== checkpoint.case_id) fail('portable assessment package must remain bound to the audited outside-data case');

  const packageSchema = await readJson(surface.executable_truth.claim_assessment_package_schema);
  if (packageSchema?.properties?.schema?.const !== CLAIM_PACKAGE_SCHEMA) fail('published portable-package schema constant drifted');
  if (packageSchema?.properties?.profile?.properties?.id?.const !== CLAIM_PACKAGE_PROFILE) fail('published portable-package profile constant drifted');

  const externalCaseWorkflow = await readText(surface.executable_truth.public_case_workflow);
  if (!externalCaseWorkflow.includes('build_claim_assessment_package.mjs')) fail('outside-data workflow no longer builds the portable assessment package');
  if (!externalCaseWorkflow.includes('verify_claim_assessment_package.mjs')) fail('outside-data workflow no longer verifies the portable assessment package');
  if (!externalCaseWorkflow.includes('cmp state/external/public-001p-ausgrid/claim-assessment-package.json')) fail('outside-data workflow no longer proves byte-identical package rebuild');

  for (const archived of surface.historical_reference.archived_workflows || []) {
    if (!(await pathExists(archived))) fail(`declared archived workflow missing: ${archived}`);
  }
  for (const forbidden of surface.historical_reference.forbidden_active_workflows || []) {
    if (await pathExists(forbidden)) fail(`historical operation is active under GitHub Actions: ${forbidden}`);
  }

  const pagesWorkflow = await readText(surface.executable_truth.pages_publish_workflow);
  if (!pagesWorkflow.includes(`name: ${PAGES_WORKFLOW_NAME}`)) fail('current Pages workflow name drifted');
  if (!pagesWorkflow.includes('docs/demo')) fail('current Pages workflow no longer publishes the Policy Lab demo mirror');
  if (!pagesWorkflow.includes('policy_lab_preflight.mjs')) fail('current Pages workflow is not gated by Policy Lab preflight');
  if (pagesWorkflow.includes('public-lab:preflight')) fail('legacy Public Lab preflight re-entered the current Pages workflow');

  const publishScript = await readText(surface.executable_truth.pages_publish_script);
  if (!publishScript.includes('policy_lab_preflight.mjs')) fail('Pages publish script is not gated by Policy Lab preflight');
  if (publishScript.includes('state/runtime/spk_v1.json')) fail('Pages publish script still refreshes historical SPK runtime state');

  const smokeWorkflow = await readText(surface.executable_truth.live_smoke_workflow);
  if (!smokeWorkflow.includes(`workflows: ["${PAGES_WORKFLOW_NAME}"]`)) fail('live smoke no longer follows the current Pages deployment workflow');
  if (/^\s+run:\s*npm ci\b/m.test(smokeWorkflow)) fail('live smoke must not require a root package-lock.json via npm ci');
  if (/\bcache:\s*npm\b/.test(smokeWorkflow)) fail('live smoke must not cache npm against a missing root lockfile');
  if (!smokeWorkflow.includes('playwright@1.61.1')) fail('live smoke no longer installs isolated Playwright');

  const routes = await readText(surface.executable_truth.frontend_routes);
  for (const route of surface.historical_reference.active_but_secondary_routes) {
    if (!routes.includes(`'${route}'`)) fail(`declared historical/reference route missing: ${route}`);
  }

  const app = await readText(surface.executable_truth.frontend_entry);
  if (!app.includes('<div className="brand-name">Policy Lab</div>')) fail('live frontend brand name is not Policy Lab');
  if (app.includes('<div className="brand-name">Solarpunk</div>')) fail('historical SolarPunk identity re-entered the live primary brand');
  if (!app.includes('aria-label="Policy Lab sections"')) fail('primary navigation accessibility label is not Policy Lab first');

  console.log(JSON.stringify({
    ok: true,
    primary_identity: surface.identity.primary_name,
    root_package_name: rootPackage.name,
    root_package_private: rootPackage.private,
    canonical_root_commands: Object.keys(rootPackage.scripts).filter((name) => name.startsWith('policy-lab:')),
    authoritative_entrypoints: {
      public: surface.executable_truth.public_entrypoint,
      agent: surface.executable_truth.agent_instructions,
      handoff: surface.executable_truth.handoff_redirect,
      claude: surface.executable_truth.claude_handoff_redirect,
      docs_index: surface.executable_truth.documentation_index,
    },
    pages_workflow_name: PAGES_WORKFLOW_NAME,
    pages_publish_workflow: surface.executable_truth.pages_publish_workflow,
    interactive_case_pack: pack.case_pack_id,
    interactive_case_count: pack.case_ids.length,
    outside_data_checkpoint: checkpoint.case_id,
    outside_data_assurance: checkpoint.evidence.assurance,
    outside_data_reproduction: checkpoint.verification.decision_reproduction,
    portable_assessment_package: {
      schema: portable.schema,
      profile: portable.profile,
      source_case: portable.source_case,
    },
    hardware_policy_layer: hardware,
    archived_workflow_count: surface.historical_reference.archived_workflows.length,
    forbidden_active_workflow_count: surface.historical_reference.forbidden_active_workflows.length,
    historical_reference_routes: surface.historical_reference.active_but_secondary_routes,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
