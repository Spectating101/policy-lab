import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { investigateBundle, investigate, compareInvestigations, assessEnergyDecision, rankExperiments } from '../scripts/equipment/engineering_investigation.mjs';
import { convertCapture } from '../scripts/equipment/dc_bench_capture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = path.join(root, 'docs/equipment-infrastructure/evidence/replay-20261119');
const bundle = path.join(fixture, 'intake');
const designPath = path.join(fixture, 'station/station-design.json');
const cases = path.join(root, 'docs/equipment-infrastructure/investigation-cases');
const get = id => path.join(cases, id + '.example.json');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const inspect = id => investigateBundle({ bundle, designPath, casePath: get(id) });
const copy = x => JSON.parse(JSON.stringify(x));

test('committed fixture CSV retains exact original bytes required by frozen intake', async () => {
  const manifest = JSON.parse(await readFile(path.join(bundle, 'manifest.json')));
  for (const row of manifest.supporting_files) {
    assert.equal(digest(await readFile(path.join(bundle, row.file))), row.sha256,
      'bytes mutated by git/text conversion: ' + row.file);
  }
  for (const row of Object.values(manifest.captures.source_dc))
    assert.equal(digest(await readFile(path.join(bundle, row.file))), row.sha256);
});

test('near-limit budget conservatively refuses the naive energy pass', async () => {
  const { assessment, order } = await inspect('j2-near-limit');
  assert.equal(assessment.decision.classification, 'UNRESOLVED_NEAR_DECISION_BOUNDARY');
  assert.ok(Math.abs(assessment.decision.primary_total_wh - 5.98125) < 1e-10);
  assert.ok(assessment.decision.assumed_union_energy_range_wh[1] > 6);
  assert.equal(assessment.recommended_scenario_experiment_id, 'bounded_load_step_profile');
  assert.equal(assessment.optional_scenario_experiment_ranking.physical_tests_executed, 0);
  assert.ok(assessment.optional_scenario_experiment_ranking.ranking[0].net_value_points > 0);
  assert.equal(order.schema, 'hardware_splicer.experiment_work_order.v1');
  assert.equal(order.execution_authorized, false);
  assert.equal(order.source_binding.capture_kind, 'TEST_FIXTURE');
  assert.equal(assessment.physical_claims.physical_decision_authorized, false);
});

test('different predeclared budgets change conditional decisions without physical authority', async () => {
  const pass = await inspect('j2-clear-pass');
  const fail = await inspect('j2-clear-overrun');
  assert.equal(pass.assessment.decision.classification, 'CONDITIONALLY_UNDER_LIMIT');
  assert.equal(fail.assessment.decision.classification, 'CONDITIONALLY_OVER_LIMIT');
  for (const item of [pass, fail]) {
    assert.equal(item.assessment.recommended_scenario_experiment_id, null);
    assert.equal(item.assessment.physical_claims.calibration_verified, false);
    assert.equal(item.order.execution_authorized, false);
  }
});

test('converter efficiency never gets inferred from duplicated J2 measurement paths', async () => {
  const { assessment, order } = await inspect('converter-efficiency-unsupported');
  assert.equal(assessment.decision.classification, 'INCOMPLETE_PHYSICAL_MEASUREMENT_BOUNDARY');
  assert.equal(assessment.decision.converter_efficiency_computed, false);
  assert.ok(order.requested_observations.some(row =>
    row.point === 'CONVERTER_INPUT' && row.quantity === 'ENERGY_WH'));
});

test('a path mismatch prevents a false conclusive result even with a permissive threshold', async () => {
  const primary = JSON.parse(await readFile(path.join(bundle, 'captures/primary.json')));
  const reference = JSON.parse(await readFile(path.join(bundle, 'captures/reference.json')));
  reference.readings[1].energy_wh *= 1.1;
  const settings = (JSON.parse(await readFile(get('j2-clear-pass')))).decision;
  assert.equal(assessEnergyDecision(primary, reference, settings).classification,
    'MEASUREMENT_PATHS_DISAGREE');
  reference.readings[1].start_utc = '2026-11-19T00:02:00Z';
  assert.throws(() => assessEnergyDecision(primary, reference, settings), /unmatched time/);
});

test('scenario EVSI is only a bounded hypothetical calculation and rejects bad probabilities', async () => {
  const model = (JSON.parse(await readFile(get('j2-near-limit')))).assumption_model;
  const report = rankExperiments(model);
  assert.equal(report.validity, 'UNVERIFIED_SCENARIO_PROBABILITIES_AND_LOSSES');
  assert.equal(report.current_best_action, 'revise_load');
  assert.equal(report.preferred_low_risk_experiment_id, 'bounded_load_step_profile');
  assert.ok(report.ranking[0].net_value_points > report.ranking[1].net_value_points);
  const invalid = copy(model);
  invalid.hypotheses[0].probability = 0.9;
  assert.throws(() => rankExperiments(invalid), /sum to one/);
  const missing = copy(model);
  delete missing.actions[0].loss_by_hypothesis.reference_scale_error;
  assert.throws(() => rankExperiments(missing), /loss matrix/);
  const impossible = copy(model);
  impossible.experiments[0].likelihood_by_hypothesis.normal_below.high = 0.5;
  assert.throws(() => rankExperiments(impossible), /conditional likelihood/);
  const invented = copy(model);
  invented.assumption_scope = 'REAL_WORLD_PRIORS_VERIFIED';
  assert.throws(() => rankExperiments(invented), /unvalidated status/);
});

test('any original capture-byte corruption fails frozen receiver reinspection', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'hspl-corrupt-'));
  try {
    const copyRoot = path.join(tmp, 'intake');
    await cp(bundle, copyRoot, { recursive: true });
    const csv = path.join(copyRoot, 'raw/primary.csv');
    const raw = await readFile(csv);
    raw[raw.indexOf(Buffer.from('23.925'))] = '3'.charCodeAt(0);
    await writeFile(csv, raw);
    await assert.rejects(() => investigateBundle({ bundle: copyRoot, designPath,
      casePath: get('j2-near-limit') }), /SHA256 mismatch/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('self-promoted receipt is rejected even with intact original source files', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'hspl-promote-'));
  try {
    const copyRoot = path.join(tmp, 'intake');
    await cp(bundle, copyRoot, { recursive: true });
    const receiptPath = path.join(copyRoot, 'intake-receipt.json');
    const receipt = JSON.parse(await readFile(receiptPath));
    receipt.physical_ready = true;
    await writeFile(receiptPath, JSON.stringify(receipt));
    await assert.rejects(() => investigateBundle({ bundle: copyRoot, designPath,
      casePath: get('j2-near-limit') }), /physical claim promotion/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('station-ready fiction is rejected at case boundary', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'hspl-design-'));
  try {
    const staged = path.join(tmp, 'station.json');
    const design = JSON.parse(await readFile(designPath));
    design.physical_status = 'PHYSICALLY_COMMISSIONED';
    await writeFile(staged, JSON.stringify(design));
    await assert.rejects(() => investigateBundle({ bundle, designPath: staged,
      casePath: get('j2-near-limit') }), /unbuilt J2 station design/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});


test('separate synthetic before/after captures show a conditional reduction without a causal claim', async () => {
  const before = await inspect('j2-near-limit');
  const original = async file => readFile(path.join(bundle, file));
  const primaryBytes = Buffer.from((await original('raw/primary.csv')).toString('utf8')
    .replaceAll('23.925', '21.5'));
  const referenceBytes = Buffer.from((await original('raw/reference.csv')).toString('utf8')
    .replaceAll('23.925', '21.5'));
  const configBytes = await original('raw/station-config.json');
  const conversionResult = convertCapture({ primaryBytes, referenceBytes, configBytes });
  assert.notEqual(conversionResult.receipt.evidence_root_sha256,
    before.assessment.origin.capture_evidence_root_sha256);
  const designBytes = await readFile(designPath);
  const candidate = investigate({
    input: { receipt: conversionResult.receipt, manifest: conversionResult.manifest,
      conversion: conversionResult.conversion,
      primary: JSON.parse(conversionResult.files['captures/primary.json']),
      reference: JSON.parse(conversionResult.files['captures/reference.json']) },
    caseFile: JSON.parse(await readFile(get('j2-near-limit'))),
    stationDesign: JSON.parse(designBytes),
    hashes: { station_design_sha256: digest(designBytes),
      case_sha256: before.assessment.origin.case_sha256,
      implementation_sha256: before.assessment.origin.implementation_sha256 },
  });
  assert.equal(candidate.assessment.decision.classification, 'CONDITIONALLY_UNDER_LIMIT');
  const record = { schema: 'policylab.intervention_record.v1', id: 'fixture_lower_bus_voltage',
    classification: 'TEST_FIXTURE_CHANGE',
    change_summary: 'Artificially change both encoded bus-voltage streams from 23.925 V to 21.5 V; no physical engineering change.',
    baseline_evidence_root_sha256: before.assessment.origin.capture_evidence_root_sha256,
    after_evidence_root_sha256: candidate.assessment.origin.capture_evidence_root_sha256 };
  const comparison = compareInvestigations(before, candidate, record);
  assert.equal(comparison.conditional_change, 'CONDITIONAL_ENERGY_REDUCTION');
  assert.equal(comparison.causal_effect_established, false);
  assert.equal(comparison.physical_intervention_verified, false);
  assert.ok(comparison.after.energy_range_wh[1] < comparison.before.energy_range_wh[0]);

  const mismatched = copy(candidate);
  mismatched.assessment.origin.case_sha256 = 'different';
  assert.throws(() => compareInvestigations(before, mismatched, record), /must match/);
  const spoof = { ...record, after_evidence_root_sha256: 'f'.repeat(64) };
  assert.throws(() => compareInvestigations(before, candidate, spoof), /explicitly bound/);
  assert.throws(() => compareInvestigations(before, before, record), /distinct/);
  const promoted = { ...record, classification: 'ACTUAL_VALIDATED_CHANGE' };
  assert.throws(() => compareInvestigations(before, candidate, promoted), /not a verified/);
});
