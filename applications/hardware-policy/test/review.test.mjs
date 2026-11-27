import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { evaluateHardwarePolicy, inspectHardwareEvidence, parseJsonBytes, sha256, verifyHardwareReview,
  FACT_UNITS } from '../review.mjs';

const POLICY = JSON.parse(await readFile(new URL('../examples/portable-terminal.json', import.meta.url)));
const AT = '2026-11-19T00:00:00.000Z';
const clone = (value) => structuredClone(value);
const encode = (value) => Buffer.from(JSON.stringify(value) + '\n');

// Controlled transport specimen only. These digests do not claim a physical build
// or an independently run HS exporter. The real cross-repo pilot is separate.
function specimen() {
  const project = 'digital-' + 'a'.repeat(32);
  const run = 'b'.repeat(32);
  const manifest = { 'model.json': { sha256: 'c'.repeat(64), bytes: 120 },
    'STUDY.zip': { sha256: 'd'.repeat(64), bytes: 450 } };
  const summary = { case_id: 'fielddeck-5', artifact_integrity: true, requirements_met: true,
    requirements: { minimum_work_runtime_h: 2.5, minimum_supply_margin_a: 0.3, pi_work_current_a: 1, keyboard_current_a: 0.1 },
    metrics: { work_runtime_lower_h: 3.166, ordinary_source_margin_a: 0.48, work_system_power_w: 7.25 },
    constraints: [{ id: 'work_runtime', actual: 3.166, limit: 2.5, unit: 'h', passed: true },
      { id: 'ordinary_source_margin', actual: 0.48, limit: 0.3, unit: 'A', passed: true }],
    source_sha256: { 'design.json': 'f'.repeat(64) }, engine: 'Controlled transport fixture',
    physical_work_requested: false, physical_authority_granted: false,
    scope_limits: ['Controlled software fixture, not independent empirical evidence.'],
  };
  return projectFacts({ schema: 'hardware_splicer.policy_evidence.v1', project_id: project, revision: 1,
    run_id: run, case_id: 'fielddeck-5', evidence_kind: 'digital_design', physical_authority_granted: false,
    source_revision: { repository_commit: null, working_tree_dirty: null, exporter_sha256: 'e'.repeat(64),
      meaning: 'Controlled transport fixture; no exporter execution claimed.' },
    study: { revision: 1, run_id: run, saved_at: AT, attempt_id: null, parent_revision: null,
      change_request: '', job_id: null, summary, artifact_manifest: manifest },
    package: { path: 'STUDY.zip', ...manifest['STUDY.zip'] }, facts: [], unmapped_numeric_fields: [],
    integrity_audit: { schema: 'hardware_splicer.digital_audit.v1', project_id: project, revision: 1, run_id: run,
      ok: true, artifact_integrity: true, error: null, requirements_met: true, physical_authority_granted: false,
      native_verification: { requested: false, performed: false },
      checks: { 'model.json': true, 'STUDY.zip': true, verified_claims_and_revision_identity: true, zip_contents_match_verified_files: true } },
    audit_scope: 'Stored revision identity, declared result consistency, artifact hashes and ZIP membership only; no new native verification, measurement or physical test.',
  });
}

function projectFacts(source) {
  source.facts = [];
  source.unmapped_numeric_fields = [];
  for (const [kind, field, basis] of [['metric', 'metrics', 'modeled'], ['requirement', 'requirements', 'design_requirement']]) {
    for (const [name, value] of Object.entries(source.study.summary[field])) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const source_path = `/study/summary/${field}/${name}`;
      if (!Object.hasOwn(FACT_UNITS, name)) source.unmapped_numeric_fields.push(source_path);
      else source.facts.push({ id: `${kind}.${name}`, value, source_path, basis, unit: FACT_UNITS[name] });
    }
  }
  source.facts.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  source.unmapped_numeric_fields.sort();
  return source;
}

async function review(source = specimen(), policy = POLICY, extra = {}) {
  const evidenceBytes = encode(source);
  return evaluateHardwarePolicy({ evidenceBytes, expectedSha256: sha256(evidenceBytes), policy,
    evaluatedAt: AT, ...extra });
}

test('same archived design admits a three-hour policy and blocks a stricter four-hour target', async () => {
  const source = specimen();
  const admitted = await review(source);
  const stricter = clone(POLICY);
  stricter.id = 'portable-four-hour';
  stricter.constraints[0].value = 4;
  stricter.revision_requirements.minimum_work_runtime_h = 4;
  const blocked = await review(source, stricter);
  assert.equal(admitted.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(admitted.assessment.decision.capacity.unit, 'DIGITAL_REVIEW');
  assert.equal(admitted.assessment.decision.capacity.admitted_maximum, 1);
  assert.equal(blocked.decision, 'BLOCKED');
  assert.deepEqual(blocked.source_binding, admitted.source_binding);
  assert.notEqual(blocked.assessment.decision.decision_id, admitted.assessment.decision.decision_id);
  assert.equal(blocked.unmet_constraints[0].id, 'work-runtime');
  assert.equal(blocked.revision_requirements.minimum_work_runtime_h, 4);
  assert.equal(blocked.physical_authority_granted, false);
});

test('actual HS drone metric flags and position vector stay metadata rather than policy facts', async () => {
  // Exact nominal metrics observed in the Optiplex hs3g-b export
  // 0151fb3b145b4cf51c62856803b7f9ac9a28ca20860f8503f1a8f3edb3b1e58d.
  // These also match HS examples/drone_proving_ground/digital/reference/SIMULATION.json.
  // The surrounding transport specimen remains controlled; no new physical run is claimed.
  const metrics = {
    consumed_mah_est: 20.439417161734806,
    fault_detected: false,
    final_position_m: [-0.01313422286933502, 0.008435790856408979, 0.033262139493817414],
    force_balance_rms_m_s2: 1.4065561081657125e-15,
    gust_recovery_error_m: 0.04001556424009155,
    hover_error_m: 0.011562468474567864,
    landed_contact: true,
    landing_speed_m_s: 0.11659125272444161,
    max_rpm: 15519.219907397937,
    max_tracking_tilt_deg: 4.53086516568853,
    peak_current_a_est: 3.0922431793603975,
    position_velocity_rms_m_s: 4.400928988770165e-15,
    rows: 6720,
    seconds: 28,
    tracking_rms_m: 0.05675998083029617,
    yaw_error_at_hold_deg: 0.00024351102552849953,
  };
  const source = specimen();
  source.case_id = 'hs3g-b';
  delete source.study.summary.case_id;
  source.study.summary.metrics = metrics;
  source.study.summary.requirements = { gust_scale: 1, max_mass_g: 250, payload_mass_g: 0 };
  projectFacts(source);
  const policy = { ...clone(POLICY), id: 'drone-digital-target', constraints: [
    { id: 'tracking', fact: 'metric.tracking_rms_m', operator: '<=', value: 0.1, unit: 'm' },
  ], revision_requirements: {} };
  const result = await review(source, policy);
  assert.equal(result.decision, 'ADMIT_WITH_LIMIT');
  assert.deepEqual(result.assessment.evidence.facts.hs_source.study.summary.metrics, metrics);
  assert.equal(source.facts.some((fact) => ['metric.fault_detected', 'metric.landed_contact', 'metric.final_position_m'].includes(fact.id)), false);
  assert.equal((await verifyHardwareReview(result, encode(source))).verified, true);
  const wantsVector = clone(policy);
  wantsVector.constraints.push({ id: 'vector', fact: 'metric.final_position_m', operator: '<=', value: 1, unit: 'm' });
  const missing = await review(source, wantsVector);
  assert.equal(missing.decision, 'BLOCKED');
  assert.equal(missing.unmet_constraints[0].reason, 'MISSING_FACT');
  const nonfinite = encode(source).toString().replace('-0.01313422286933502', '1e400');
  const bytes = Buffer.from(nonfinite);
  assert.throws(() => inspectHardwareEvidence(bytes, sha256(bytes)), /finite/);
  for (const wrong of [false, [0.05], '0.05']) {
    const malformed = clone(source);
    malformed.study.summary.metrics.tracking_rms_m = wrong;
    projectFacts(malformed);
    await assert.rejects(review(malformed, policy), /mapped HS numeric metric/);
  }
});

test('engineering failure is retained and blocks otherwise permissive policy targets', async () => {
  const source = specimen();
  source.study.summary.constraints[0].passed = false;
  source.study.summary.constraints[0].actual = 2;
  source.study.summary.requirements_met = false;
  source.integrity_audit.requirements_met = false;
  const policy = { ...clone(POLICY), constraints: [] };
  const result = await review(source, policy);
  assert.equal(result.decision, 'BLOCKED');
  assert.equal(result.unmet_constraints[0].id, 'engineering.work_runtime');
  assert.equal(result.assessment.evidence.facts.hs_source.study.summary.constraints[0].actual, 2);
  assert.equal((await verifyHardwareReview(result, encode(source))).verified, true);
});

test('a missing policy fact blocks explicitly and is not treated as zero', async () => {
  const policy = clone(POLICY);
  policy.constraints.push({ id: 'temperature', fact: 'metric.temperature_c', operator: '<=', value: 80, unit: 'C' });
  const result = await review(specimen(), policy);
  const missing = result.unmet_constraints.find((item) => item.id === 'temperature');
  assert.equal(result.decision, 'BLOCKED');
  assert.equal(missing.reason, 'MISSING_FACT');
  assert.equal(missing.actual, null);
});

test('physical-operation scope and disabled policy block with actionable reasons', async () => {
  const result = await review(specimen(), { ...clone(POLICY), scope: 'physical_operation', enabled: false });
  assert.equal(result.decision, 'BLOCKED');
  assert.ok(result.unmet_constraints.some((item) => item.reason === 'PHYSICAL_EVIDENCE_REQUIRED'));
  assert.ok(result.unmet_constraints.some((item) => item.reason === 'POLICY_DISABLED'));
});

test('exact source hash and expected project/revision/run identity are mandatory', async () => {
  const bytes = encode(specimen());
  assert.throws(() => inspectHardwareEvidence(bytes), /SHA-256/);
  assert.throws(() => inspectHardwareEvidence(Buffer.concat([bytes, Buffer.from(' ')]), sha256(bytes)), /SHA-256/);
  for (const expectedSource of [{ revision: 2 }, { project_id: 'different' }, { run_id: 'different' }]) {
    await assert.rejects(review(specimen(), POLICY, { expectedSource }), /expected source identity/);
  }
});

test('malformed and tampered semantic evidence is rejected even with its new byte hash', async () => {
  const mutations = [
    (source) => { source.study.revision = 2; },
    (source) => { source.facts[0].unit = 'seconds'; },
    (source) => { source.facts[0].value += 1; },
    (source) => { source.facts[0].source_path = '/study/summary/requirements/minimum_work_runtime_h'; },
    (source) => { source.facts[0].basis = 'measured'; },
    (source) => { source.facts[0].value = true; },
    (source) => { source.facts.push(clone(source.facts[0])); },
    (source) => { source.facts.pop(); },
    (source) => { source.unmapped_numeric_fields.push('/made/up'); },
    (source) => { source.study.summary.requirements_met = false; },
    (source) => { source.integrity_audit.run_id = 'c'.repeat(32); },
    (source) => { source.integrity_audit.checks['model.json'] = false; },
    (source) => { source.package.sha256 = '0'.repeat(64); },
    (source) => { delete source.source_revision.exporter_sha256; },
    (source) => { source.source_revision.working_tree_dirty = 'false'; },
    (source) => { source.audit_scope = 'Native physical verification complete'; },
  ];
  for (const mutate of mutations) {
    const source = specimen(); mutate(source);
    await assert.rejects(review(source), undefined, mutate.toString());
  }
});

test('physical authority aliases cannot be smuggled through nested evidence', async () => {
  for (const name of ['physical_authority_granted', 'physical_validation_performed', 'motion_authorized',
    'release_authorized', 'operational_authorized', 'firmware_flash_authorized', 'flash_authorized']) {
    const source = specimen(); source.study.summary[name] = true;
    await assert.rejects(review(source), /Digital evidence cannot claim/);
  }
});

test('policy rejects wrong units, executable operators, nonfinite quantities and unsupported requirements', async () => {
  for (const mutate of [
    (policy) => { policy.constraints[0].unit = 's'; },
    (policy) => { policy.constraints[0].operator = 'eval'; },
    (policy) => { policy.constraints[0].value = Infinity; },
    (policy) => { policy.constraints[0].value = NaN; },
    (policy) => { policy.revision_requirements.unsupported_field = 1; },
    (policy) => { policy.revision_requirements.minimum_work_runtime_h = true; },
  ]) {
    const policy = clone(POLICY); mutate(policy);
    await assert.rejects(review(specimen(), policy));
  }
});

test('duplicate keys, escaped duplicate keys and nonfinite JSON literals are refused', () => {
  for (const text of ['{"a":1,"a":2}', '{"a":1,"\\u0061":2}', '{"nested":{"x":1,"x":2}}',
    '[{"a":1,"a":2}]', '{"a":1e400}']) {
    assert.throws(() => parseJsonBytes(Buffer.from(text)), /Duplicate|finite/);
  }
  const valid = { a: 'quote " and slash \\', b: [{}, [], true, null, 2] };
  assert.deepEqual(parseJsonBytes(encode(valid)), valid);
});

test('replay requires original bytes and rejects changed decision, identity, policy, feedback or receipt', async () => {
  const source = specimen();
  const result = await review(source);
  assert.equal((await verifyHardwareReview(result, encode(source))).verified, true);
  await assert.rejects(verifyHardwareReview(result), /original|nonempty/);
  await assert.rejects(verifyHardwareReview(result, Buffer.from(JSON.stringify(source, null, 2))), /SHA-256/);
  for (const mutate of [
    (report) => { report.decision = 'BLOCKED'; },
    (report) => { report.source_binding.revision = 2; },
    (report) => { report.policy.constraints[0].value = 4; },
    (report) => { report.revision_requirements.minimum_work_runtime_h = 8; },
    (report) => { report.target_results[0].actual = 20; },
    (report) => { report.assessment.receipt.runtime.source_revision = 'another-runtime'; },
  ]) {
    const changed = clone(result); mutate(changed);
    await assert.rejects(verifyHardwareReview(changed, encode(source)));
  }
});

test('negative zero round-trips with its original transport hash retained', async () => {
  const source = specimen();
  source.study.summary.metrics.ordinary_source_margin_a = -0;
  projectFacts(source);
  const bytes = Buffer.from(JSON.stringify(source).replaceAll('"ordinary_source_margin_a":0', '"ordinary_source_margin_a":-0')
    .replace('"id":"metric.ordinary_source_margin_a","value":0', '"id":"metric.ordinary_source_margin_a","value":-0'));
  const result = await evaluateHardwarePolicy({ evidenceBytes: bytes, expectedSha256: sha256(bytes), policy: POLICY, evaluatedAt: AT });
  const decoded = JSON.parse(JSON.stringify(result));
  assert.equal((await verifyHardwareReview(decoded, bytes)).verified, true);
});

test('finite CLI keeps blocked reviews, source-bound replay, and idempotent exact-input jobs', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'policy-hardware-test-'));
  try {
    const evidence = path.join(directory, 'evidence.json');
    const policy = path.join(directory, 'policy.json');
    const out = path.join(directory, 'out');
    const bytes = encode(specimen());
    await writeFile(evidence, bytes);
    const strict = clone(POLICY); strict.constraints[0].value = 4;
    await writeFile(policy, encode(strict));
    const cli = fileURLToPath(new URL('../run.mjs', import.meta.url));
    const args = [cli, 'review', '--evidence', evidence, '--policy', policy, '--sha256', sha256(bytes),
      '--out', out, '--job-id', 'trial-1', '--workspace', directory];
    const execute = (items) => spawnSync(process.execPath, items, { encoding: 'utf8', timeout: 15000 });
    const first = execute(args);
    assert.equal(first.status, 2, first.stderr);
    assert.equal(JSON.parse(first.stdout).job.status, 'completed');
    const second = execute(args);
    assert.equal(second.status, 2, second.stderr);
    assert.equal(JSON.parse(second.stdout).job.status, 'reused');
    const check = execute([cli, 'verify', '--review', path.join(out, 'review.json'), '--evidence', evidence]);
    assert.equal(check.status, 0, check.stderr);
    assert.equal(JSON.parse(check.stdout).verified, true);
    strict.constraints[0].value = 5;
    await writeFile(policy, encode(strict));
    const changed = execute(args);
    assert.equal(changed.status, 1);
    assert.match(changed.stderr, /different request/);
    const saved = execute([cli, 'result', '--job-id', 'trial-1', '--workspace', directory]);
    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(JSON.parse(saved.stdout).policy.constraints[0].value, 4);
    const { openJobStore } = await import('../../owned-jobs/store.mjs');
    const store = openJobStore(path.join(directory, 'hardware-policy-jobs/jobs.sqlite'));
    try {
      const input = JSON.parse(store.read('trial-1').input);
      assert.deepEqual(Buffer.from(input.evidence_base64, 'base64'), bytes);
      assert.equal(JSON.parse(Buffer.from(input.policy_base64, 'base64')).constraints[0].value, 4);
    } finally { store.close(); }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

const CANDIDATE_POLICY = JSON.parse(await readFile(new URL(
  '../evidence/change-dossier-20261120/policies/runtime-4h-pi-load-candidate.json', import.meta.url)));

test('an unmet runtime target yields a bounded modelled candidate, never a fix', async () => {
  const result = await review(specimen(), CANDIDATE_POLICY);
  assert.equal(result.decision, 'BLOCKED');
  assert.deepEqual(result.revision_requirements, { minimum_work_runtime_h: 4 });
  const [candidate] = result.candidate_design_changes;
  assert.equal(candidate.kind, 'modelled_candidate_design_change');
  assert.equal(candidate.status, 'PROPOSED');
  assert.match(candidate.label, /not a fix/);
  assert.equal(candidate.input, 'pi_work_current_a');
  assert.equal(candidate.before, 1);
  assert.equal(candidate.after, 0.697);
  assert.deepEqual(candidate.requirement_overrides, { pi_work_current_a: 0.697 });
  // Least favourable rounding: (3.166 - 0.0005) x (7.25 - 0.0005) Wh.
  assert.ok(Math.abs(candidate.numbers.usable_energy_lower_bound_wh - 3.1655 * 7.2495) < 1e-5);
  assert.ok(candidate.numbers.required_current_reduction_a > 0.3);
  assert.ok(candidate.assumptions.some((line) => /not predicted here/.test(line)));
  // Independent check of the claim under least-favourable rounding (P + r/2).
  const power = 7.25 + 0.0005 - (1 - candidate.after) * 5;
  assert.ok(candidate.numbers.usable_energy_lower_bound_wh / power >= 4);
});

test('a met target or an unreachable target proposes no requirement change', async () => {
  const met = clone(CANDIDATE_POLICY);
  met.constraints[0].value = 3;
  met.revision_requirements = {};
  const [notNeeded] = (await review(specimen(), met)).candidate_design_changes;
  assert.equal(notNeeded.status, 'NOT_NEEDED');
  assert.equal(notNeeded.requirement_overrides, undefined);
  const far = clone(CANDIDATE_POLICY);
  far.constraints[0].value = 9;
  far.revision_requirements = { minimum_work_runtime_h: 9 };
  const [outside] = (await review(specimen(), far)).candidate_design_changes;
  assert.equal(outside.status, 'OUT_OF_BOUNDS');
  assert.ok(outside.after < 0.4);
  assert.equal(outside.requirement_overrides, undefined);
});

test('candidate specifications are explicit and bounded', async () => {
  const cases = [
    (p) => { p.design_candidates[0].model = 'free_text'; },
    (p) => { p.design_candidates[0].adjust = 'requirement.minimum_work_runtime_h'; },
    (p) => { p.design_candidates[0].power_fact = 'metric.work_runtime_lower_h'; },
    (p) => { p.design_candidates[0].supply_voltage_v = 0; },
    (p) => { p.design_candidates[0].target = 'missing'; },
    (p) => { p.design_candidates[0].extra = 1; },
    (p) => { p.revision_requirements.pi_work_current_a = 0.5; },
  ];
  for (const change of cases) {
    const policy = clone(CANDIDATE_POLICY);
    change(policy);
    await assert.rejects(review(specimen(), policy));
  }
});

test('candidate reviews replay exactly and policies without candidates keep the earlier shape', async () => {
  const source = specimen();
  const bytes = encode(source);
  const result = await review(source, CANDIDATE_POLICY);
  assert.equal((await verifyHardwareReview(result, bytes)).verified, true);
  const altered = clone(result);
  altered.candidate_design_changes[0].after = 0.6;
  await assert.rejects(verifyHardwareReview(altered, bytes), /does not reproduce/);
  assert.equal(Object.hasOwn(await review(source), 'candidate_design_changes'), false);
});

test('non-positive runtime, power or target never yields a candidate', async () => {
  for (const [field, value] of [['work_runtime_lower_h', 0], ['work_system_power_w', 0], ['work_system_power_w', -1],
    ['work_runtime_lower_h', 0.0004]]) {
    const source = specimen();
    source.study.summary.metrics[field] = value;
    const [row] = (await review(projectFacts(source), CANDIDATE_POLICY)).candidate_design_changes;
    assert.equal(row.status, 'NOT_COMPUTABLE', `${field}=${value}`);
    assert.equal(row.requirement_overrides, undefined);
  }
  const zero = clone(CANDIDATE_POLICY);
  zero.constraints[0].value = 0;
  await assert.rejects(review(specimen(), zero), /positive >= runtime target/);
});

test('a reduction that is not positive never raises the input', async () => {
  // Runtime just under the target while power is already low enough within rounding.
  const source = specimen();
  source.study.summary.metrics.work_runtime_lower_h = 3.9999;
  source.study.summary.metrics.work_system_power_w = 0.001;
  const [row] = (await review(projectFacts(source), CANDIDATE_POLICY)).candidate_design_changes;
  assert.notEqual(row.status, 'PROPOSED');
  assert.equal(row.requirement_overrides, undefined);
  const near = specimen();
  near.study.summary.metrics.work_runtime_lower_h = 3.9999;
  const [close] = (await review(projectFacts(near), CANDIDATE_POLICY)).candidate_design_changes;
  assert.equal(close.status, 'PROPOSED');
  assert.ok(close.after < close.before);
});

test('a met target is NOT_NEEDED even when candidate facts are missing', async () => {
  const source = specimen();
  delete source.study.summary.metrics.work_system_power_w;
  const met = clone(CANDIDATE_POLICY);
  met.constraints[0].value = 3;
  met.revision_requirements = {};
  const [row] = (await review(projectFacts(source), met)).candidate_design_changes;
  assert.equal(row.status, 'NOT_NEEDED');
});

test('verify receipt names the exact review bytes it replayed', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'hardware-receipt-'));
  try {
    const source = specimen();
    const evidence = path.join(directory, 'evidence.json');
    await writeFile(evidence, encode(source));
    const result = await review(source, CANDIDATE_POLICY);
    const reviewPath = path.join(directory, 'review.json');
    const reviewBytes = Buffer.from(JSON.stringify(result, null, 2) + '\n');
    await writeFile(reviewPath, reviewBytes);
    const cli = fileURLToPath(new URL('../run.mjs', import.meta.url));
    const done = spawnSync(process.execPath, [cli, 'verify', '--review', reviewPath, '--evidence', evidence], { encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
    const receipt = JSON.parse(done.stdout);
    assert.equal(receipt.verified, true);
    assert.equal(receipt.review_sha256, sha256(reviewBytes));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
