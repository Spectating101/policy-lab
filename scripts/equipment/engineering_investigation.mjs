#!/usr/bin/env node
/** Decision-directed DC investigation, not a hardware controller or calibrated metrology engine. */
import { createHash } from 'node:crypto';
import { readFile, mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inspectOfflineEvidence, relativeCapturePath } from '../energy_reference_v3/intake_core.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const CASE_SCHEMA = 'policylab.engineering_investigation_case.v1';
const ORDER_SCHEMA = 'hardware_splicer.experiment_work_order.v1';
const SCHEMA = 'policylab.engineering_investigation.v1';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const valid = n => typeof n === 'number' && Number.isFinite(n);
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const requireIt = (condition, message) => {
  if (!condition) throw Error('INVESTIGATION_REJECTED: ' + message);
};
const exact = (value, keys, label) => requireIt(obj(value) &&
  JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort()), label + ' requires exact keys');
const idOk = v => typeof v === 'string' && /^[a-z][a-z0-9_-]{2,63}$/.test(v);
const probability = x => valid(x) && x >= 0 && x <= 1;
const number = (x, label, low = 0, high = 1e12) => {
  requireIt(valid(x) && x >= low && x <= high, label + ' is outside its permitted range');
  return x;
};
const sum = a => a.reduce((a, b) => a + b, 0);
const closeToOne = xs => Math.abs(sum(xs) - 1) <= 1e-9;
const sortedBest = (rows, key) => [...rows].sort((a, b) => a[key] - b[key] || a.id.localeCompare(b.id))[0];

/** Explicit one-step EVSI: all probabilities/losses are scenario assumptions, not observations. */
export function rankExperiments(model) {
  exact(model, ['assumption_scope', 'loss_unit', 'hypotheses', 'actions', 'experiments'], 'assumption model');
  requireIt(model.assumption_scope === 'ILLUSTRATIVE_SCENARIO_PRIORS_NOT_EMPIRICAL',
    'probability scenario must explicitly state its unvalidated status');
  requireIt(typeof model.loss_unit === 'string' && /^[a-z_]{3,60}$/.test(model.loss_unit),
    'loss unit must be explicitly named');
  requireIt(Array.isArray(model.hypotheses) && model.hypotheses.length >= 2 && model.hypotheses.length <= 8,
    '2 to 8 hypotheses required');
  requireIt(Array.isArray(model.actions) && model.actions.length >= 2 && model.actions.length <= 12,
    '2 to 12 candidate actions required');
  requireIt(Array.isArray(model.experiments) && model.experiments.length >= 1 && model.experiments.length <= 12,
    '1 to 12 candidate experiments required');
  const h = model.hypotheses.map(row => {
    exact(row, ['id', 'probability'], 'hypothesis');
    requireIt(idOk(row.id) && probability(row.probability), 'invalid hypothesis');
    return row.id;
  });
  requireIt(new Set(h).size === h.length && closeToOne(model.hypotheses.map(row => row.probability)),
    'hypothesis priors must be unique and sum to one');
  const prior = Object.fromEntries(model.hypotheses.map(row => [row.id, row.probability]));
  const lossFor = (action, posterior) => sum(h.map(id => posterior[id] * action.loss_by_hypothesis[id]));
  const actions = model.actions.map(action => {
    exact(action, ['id', 'loss_by_hypothesis'], 'action');
    requireIt(idOk(action.id) && obj(action.loss_by_hypothesis) &&
      JSON.stringify(Object.keys(action.loss_by_hypothesis).sort()) === JSON.stringify([...h].sort()),
    'action loss matrix must cover exactly the hypotheses');
    for (const cost of Object.values(action.loss_by_hypothesis)) number(cost, 'action loss', 0, 1000000);
    return action;
  });
  requireIt(new Set(actions.map(a => a.id)).size === actions.length, 'duplicate action ID');
  const decisions = posterior => sortedBest(actions.map(a =>
    ({ id: a.id, expected_loss: lossFor(a, posterior) })), 'expected_loss');
  const before = decisions(prior);
  const experiments = model.experiments.map(item => {
    exact(item, ['id', 'cost_points', 'risk', 'likelihood_by_hypothesis', 'requested_observations'], 'experiment');
    requireIt(idOk(item.id) && ['low', 'moderate', 'high'].includes(item.risk), 'invalid experiment ID/risk');
    number(item.cost_points, 'experiment cost', 0, 1000000);
    requireIt(obj(item.likelihood_by_hypothesis) &&
      JSON.stringify(Object.keys(item.likelihood_by_hypothesis).sort()) === JSON.stringify([...h].sort()),
    'experiment likelihood must describe every hypothesis');
    const first = item.likelihood_by_hypothesis[h[0]];
    requireIt(obj(first) && Object.keys(first).length >= 2 && Object.keys(first).length <= 8,
      'each experiment needs 2 to 8 distinct outcomes');
    const outcomes = Object.keys(first);
    requireIt(outcomes.every(idOk), 'outcome IDs must be explicit');
    for (const id of h) {
      const likelihoods = item.likelihood_by_hypothesis[id];
      requireIt(obj(likelihoods) &&
        JSON.stringify(Object.keys(likelihoods).sort()) === JSON.stringify(outcomes.sort()),
        'likelihood outcomes must match for every hypothesis');
      requireIt(Object.values(likelihoods).every(probability) &&
        closeToOne(Object.values(likelihoods)), 'each conditional likelihood must sum to one');
    }
    requireIt(Array.isArray(item.requested_observations) && item.requested_observations.length > 0,
      'an experiment must request physical observations');
    const probabilities = outcomes.map(outcome => {
      const p = sum(h.map(id => prior[id] * item.likelihood_by_hypothesis[id][outcome]));
      if (p === 0) return { outcome, probability: 0, best_action: null, posterior_expected_loss: 0 };
      const posterior = Object.fromEntries(h.map(id =>
        [id, prior[id] * item.likelihood_by_hypothesis[id][outcome] / p]));
      const after = decisions(posterior);
      return { outcome, probability: p, best_action: after.id, posterior_expected_loss: after.expected_loss };
    });
    const expectedAfter = sum(probabilities.map(o => o.probability * o.posterior_expected_loss));
    const evsi = Math.max(0, before.expected_loss - expectedAfter);
    const net = evsi - item.cost_points;
    return { id: item.id, risk: item.risk, estimated_cost_points: item.cost_points,
      expected_loss_without_test: before.expected_loss,
      expected_loss_after_test: expectedAfter, gross_value_of_information_points: evsi,
      net_value_points: net, outcomes: probabilities,
      requested_observations: item.requested_observations };
  });
  requireIt(new Set(experiments.map(e => e.id)).size === experiments.length, 'duplicate experiment ID');
  const ranked = experiments.sort((a, b) => b.net_value_points - a.net_value_points || a.id.localeCompare(b.id));
  const allowed = ranked.filter(e => e.risk === 'low' && e.net_value_points > 1e-12);
  return { schema: 'policylab.one_step_evsi.v1', loss_unit: model.loss_unit,
    validity: 'UNVERIFIED_SCENARIO_PROBABILITIES_AND_LOSSES',
    prior, current_best_action: before.id, current_expected_loss_points: before.expected_loss,
    ranking: ranked, preferred_low_risk_experiment_id: allowed[0]?.id ?? null,
    physical_tests_executed: 0, decision_authorized: false };
}

export function assessEnergyDecision(primary, reference, limits) {
  exact(limits, ['max_load_energy_wh', 'primary_relative_uncertainty_percent',
    'reference_relative_uncertainty_percent', 'max_cross_path_disagreement_percent'], 'energy decision');
  const threshold = number(limits.max_load_energy_wh, 'energy allowance', 1e-12);
  const uP = number(limits.primary_relative_uncertainty_percent, 'primary assumed percent', 0, 100) / 100;
  const uR = number(limits.reference_relative_uncertainty_percent, 'reference assumed percent', 0, 100) / 100;
  const disagreement = number(limits.max_cross_path_disagreement_percent, 'disagreement percent', 0, 100) / 100;
  requireIt(primary?.role === 'primary' && reference?.role === 'reference' &&
    primary?.channel === reference?.channel && Array.isArray(primary.readings) &&
    primary.readings.length === reference.readings?.length && primary.readings.length >= 3,
    'incompatible measurement paths');
  let p = 0, r = 0, maxMismatch = 0;
  for (let i = 0; i < primary.readings.length; i++) {
    const left = primary.readings[i], right = reference.readings[i];
    requireIt(left.start_utc === right.start_utc && left.end_utc === right.end_utc,
      'unmatched time windows');
    for (const row of [left, right]) number(row.energy_wh, 'energy reading', 0, 100000);
    p += left.energy_wh; r += right.energy_wh;
    const denom = Math.max(left.energy_wh, right.energy_wh);
    const mismatch = denom > 0 ? Math.abs(left.energy_wh - right.energy_wh) / denom : 0;
    maxMismatch = Math.max(maxMismatch, mismatch);
  }
  const low = Math.min(p * (1 - uP), r * (1 - uR));
  const high = Math.max(p * (1 + uP), r * (1 + uR));
  let classification;
  if (maxMismatch > disagreement) classification = 'MEASUREMENT_PATHS_DISAGREE';
  else if (high <= threshold) classification = 'CONDITIONALLY_UNDER_LIMIT';
  else if (low > threshold) classification = 'CONDITIONALLY_OVER_LIMIT';
  else classification = 'UNRESOLVED_NEAR_DECISION_BOUNDARY';
  return { classification, threshold_wh: threshold, primary_total_wh: p, reference_total_wh: r,
    assumed_union_energy_range_wh: [low, high], assumed_max_path_disagreement_fraction: disagreement,
    observed_max_path_disagreement_fraction: maxMismatch,
    interval_method: 'CONSERVATIVE_UNION_OF_TWO_DECLARED_RELATIVE_UNCERTAINTY_INTERVALS',
    uncertainty_is_assumed_not_calibrated: true, action_authorized: false };
}


const requiredObservations = [
  { point: 'J2_LOAD', quantity: 'VOLTAGE_V' },
  { point: 'J2_LOAD', quantity: 'CURRENT_A' },
  { point: 'J2_LOAD', quantity: 'ENERGY_WH' },
];
function combineObservations(...groups) {
  const unique = new Map();
  for (const row of groups.flat()) {
    exact(row, ['point', 'quantity'], 'requested observation');
    requireIt(typeof row.point === 'string' && typeof row.quantity === 'string',
      'observation point/quantity must be typed');
    unique.set(row.point + ':' + row.quantity, row);
  }
  return [...unique.values()];
}

/** No result is physical truth. Receipts only prove structural ingestion of submitted bytes. */
export function investigate({ input, caseFile, stationDesign, hashes }) {
  exact(caseFile, ['schema', 'case_id', 'question_type', 'decision', 'assumption_model'], 'case');
  requireIt(caseFile.schema === CASE_SCHEMA && idOk(caseFile.case_id), 'unknown case schema or ID');
  requireIt(['LOAD_ENERGY_BUDGET', 'CONVERTER_EFFICIENCY'].includes(caseFile.question_type),
    'unsupported question type');
  const { receipt, manifest, primary, reference, conversion } = input;
  requireIt(receipt && manifest && conversion &&
    ['TEST_FIXTURE', 'DECLARED_BENCH_CAPTURE'].includes(receipt.capture_kind) &&
    receipt.capture_kind === manifest.capture_kind && receipt.capture_kind === conversion.capture_kind,
  'invalid or mixed capture kinds');
  requireIt(receipt.physical_ready === false && receipt.spk_issuance_allowed === false &&
    conversion.physical_ready === false, 'physical claim promotion is forbidden');
  requireIt(stationDesign.schema_version === 'hardware_splicer.dc_measurement_station.v1' &&
    stationDesign.physical_status === 'UNBUILT_UNVERIFIED' &&
    stationDesign.measurement_boundary.startsWith('Both voltage channels measure at J2'),
  'expected documented unbuilt J2 station design');
  let decision;
  let evsi = null;
  let extraObservations = [];
  let proposedExperiment = null;
  if (caseFile.question_type === 'LOAD_ENERGY_BUDGET') {
    decision = assessEnergyDecision(primary, reference, caseFile.decision);
    if (caseFile.assumption_model !== null) {
      evsi = rankExperiments(caseFile.assumption_model);
      if (decision.classification === 'UNRESOLVED_NEAR_DECISION_BOUNDARY' ||
          decision.classification === 'MEASUREMENT_PATHS_DISAGREE') {
        proposedExperiment = evsi.preferred_low_risk_experiment_id;
        const candidate = evsi.ranking.find(t => t.id === proposedExperiment);
        extraObservations = candidate?.requested_observations ?? [];
      }
    }
  } else {
    exact(caseFile.decision, ['minimum_converter_efficiency_percent'], 'converter decision');
    number(caseFile.decision.minimum_converter_efficiency_percent, 'minimum efficiency percent', 0, 100);
    requireIt(caseFile.assumption_model === null, 'no valid efficiency model from one-sided load measurements');
    decision = { classification: 'INCOMPLETE_PHYSICAL_MEASUREMENT_BOUNDARY',
      reason: 'Two independent methods both observe J2 load energy. No converter input energy was measured.',
      minimum_converter_efficiency_percent: caseFile.decision.minimum_converter_efficiency_percent,
      converter_efficiency_computed: false, action_authorized: false };
    extraObservations = [
      { point: 'CONVERTER_INPUT', quantity: 'VOLTAGE_V' },
      { point: 'CONVERTER_INPUT', quantity: 'CURRENT_A' },
      { point: 'CONVERTER_INPUT', quantity: 'ENERGY_WH' },
    ];
  }
  const requested = combineObservations(requiredObservations, extraObservations);
  const order = { schema: ORDER_SCHEMA, case_id: caseFile.case_id,
    question_type: caseFile.question_type,
    source_binding: { capture_evidence_root_sha256: receipt.evidence_root_sha256,
      station_design_sha256: hashes.station_design_sha256, capture_kind: receipt.capture_kind },
    requested_observations: requested,
    purpose: proposedExperiment ? ('Plan discriminating experiment: ' + proposedExperiment) :
      (caseFile.question_type === 'CONVERTER_EFFICIENCY' ? 'Add independent converter-input energy acquisition and reference' :
        'Validate physical J2 energy acquisition, reference and uncertainty'),
    execution_authorized: false };
  return { assessment: { schema: SCHEMA, case_id: caseFile.case_id, question_type: caseFile.question_type,
    origin: { capture_evidence_root_sha256: receipt.evidence_root_sha256,
      capture_kind: receipt.capture_kind, ...hashes },
    measurement_boundary: stationDesign.measurement_boundary,
    decision, optional_scenario_experiment_ranking: evsi,
    recommended_scenario_experiment_id: proposedExperiment,
    physical_claims: { physical_measurements_authenticated: false,
      station_built: false, calibration_verified: false, physical_decision_authorized: false },
    limits: ['Scenario probabilities, costs and loss matrices are not empirically estimated.',
      'Relative uncertainty percentages are planning assumptions, not a metrological uncertainty budget.',
      'Hash consistency establishes submitted-byte lineage, not physical device identity or custody.',
      'The proposed HS work order does not authorize construction, electrical operation or design revision.'] },
    order };
}

export async function investigateBundle({ bundle, designPath, casePath }) {
  const root = await realpath(bundle);
  const [manifestBytes, receiptBytes, conversionBytes, caseBytes, designBytes, protocolBytes] = await Promise.all([
    readFile(path.join(root, 'manifest.json')),
    readFile(path.join(root, 'intake-receipt.json')),
    readFile(path.join(root, 'conversion.json')),
    readFile(casePath), readFile(designPath),
    readFile(path.join(ROOT, 'docs/product/energy_reference_v3/FROZEN_PROTOCOL.json')),
  ]);
  for (const [kind, bytes] of [['manifest', manifestBytes], ['case', caseBytes], ['design', designBytes],
    ['receipt', receiptBytes], ['conversion', conversionBytes]]) {
    requireIt(bytes.length > 0 && bytes.length <= 1048576, kind + ' is empty or too large');
  }
  const manifest = JSON.parse(manifestBytes), receipt = JSON.parse(receiptBytes);
  const conversion = JSON.parse(conversionBytes);
  const allPaths = new Set(['conversion.json']);
  for (const channel of Object.values(manifest.captures ?? {}))
    for (const role of ['primary', 'reference']) if (channel?.[role]?.file) allPaths.add(channel[role].file);
  for (const item of manifest.supporting_files ?? []) if (item.file) allPaths.add(item.file);
  const files = {};
  for (const name of allPaths) {
    relativeCapturePath(name);
    const real = await realpath(path.join(root, name));
    requireIt(real.startsWith(root + path.sep), 'original evidence path escaped input directory');
    files[name] = await readFile(real);
  }
  const recalculated = inspectOfflineEvidence({ manifest, manifestBytes, files, protocol: JSON.parse(protocolBytes) });
  requireIt(recalculated.evidence_root_sha256 === receipt.evidence_root_sha256 &&
    recalculated.decision === receipt.decision, 'receipt disagrees with recomputed frozen intake');
  requireIt(sha(files['conversion.json']) === sha(conversionBytes), 'conversion bytes mismatch');
  const ch = Object.keys(manifest.captures ?? {});
  requireIt(ch.length === 1 && ['source_dc', 'load_dc'].includes(ch[0]), 'one DC channel required');
  const capture = role => {
    const filename = manifest.captures[ch[0]][role].file;
    return JSON.parse(files[filename]);
  };
  requireIt(conversion.channel === ch[0], 'conversion channel mismatch');
  for (const role of ['primary', 'reference'])
    requireIt(conversion.derived_capture_sha256?.[manifest.captures[ch[0]][role].file] ===
      sha(files[manifest.captures[ch[0]][role].file]), 'derived-capture digest mismatch');
  const values = { input: { receipt, manifest, conversion, primary: capture('primary'),
    reference: capture('reference') }, caseFile: JSON.parse(caseBytes),
    stationDesign: JSON.parse(designBytes),
    hashes: { station_design_sha256: sha(designBytes), case_sha256: sha(caseBytes),
      manifest_sha256: sha(manifestBytes), intake_receipt_sha256: sha(receiptBytes),
      conversion_sha256: sha(conversionBytes), implementation_sha256:
        sha(await readFile(fileURLToPath(import.meta.url))) } };
  return investigate(values);
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv,
    options: { bundle: { type: 'string' }, 'station-design': { type: 'string' },
      case: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' } } });
  if (values.help) {
    console.log('node scripts/equipment/engineering_investigation.mjs --bundle EXISTING_INTAKE_DIR --station-design HS_STATION_DESIGN_JSON --case CASE_JSON --out NEW_DIRECTORY');
    return;
  }
  for (const key of ['bundle', 'station-design', 'case', 'out'])
    requireIt(values[key], '--' + key + ' required');
  const result = await investigateBundle({ bundle: values.bundle,
    designPath: values['station-design'], casePath: values.case });
  const output = path.resolve(values.out);
  await mkdir(path.dirname(output), { recursive: true });
  await mkdir(output, { mode: 0o700 });
  for (const [filename, value] of [['assessment.json', result.assessment],
    ['hs-work-order.json', result.order]]) {
    await writeFile(path.join(output, filename), JSON.stringify(value, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify({ case_id: result.assessment.case_id,
    conditional_result: result.assessment.decision.classification,
    proposed_next_test: result.assessment.recommended_scenario_experiment_id,
    physical_authorized: false, output }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main().catch(error => { console.error(error.message); process.exitCode = 1; });


/** Separate before/after evidence, never a causal attribution or physical validation. */
export function compareInvestigations(before, after, intervention) {
  exact(intervention, ['schema', 'id', 'classification', 'change_summary',
    'baseline_evidence_root_sha256', 'after_evidence_root_sha256'], 'intervention');
  requireIt(intervention.schema === 'policylab.intervention_record.v1' && idOk(intervention.id),
    'invalid intervention identity');
  requireIt(['TEST_FIXTURE_CHANGE', 'DECLARED_NON_AUTHENTICATED_CHANGE'].includes(intervention.classification),
    'intervention is not a verified physical change');
  requireIt(typeof intervention.change_summary === 'string' &&
    intervention.change_summary.length > 0 && intervention.change_summary.length <= 500,
  'a specific operator-described change is required');
  const beforeRoot = before.assessment.origin.capture_evidence_root_sha256;
  const afterRoot = after.assessment.origin.capture_evidence_root_sha256;
  requireIt(beforeRoot !== afterRoot &&
    intervention.baseline_evidence_root_sha256 === beforeRoot &&
    intervention.after_evidence_root_sha256 === afterRoot,
    'before/after evidence roots must be distinct and explicitly bound');
  requireIt(before.assessment.case_id === after.assessment.case_id &&
    before.assessment.question_type === 'LOAD_ENERGY_BUDGET' &&
    after.assessment.question_type === 'LOAD_ENERGY_BUDGET' &&
    before.assessment.origin.capture_kind === after.assessment.origin.capture_kind,
  'identical question and capture kind are required');
  requireIt((intervention.classification === 'TEST_FIXTURE_CHANGE') ===
    (before.assessment.origin.capture_kind === 'TEST_FIXTURE'),
  'intervention classification contradicts capture kind');
  for (const key of ['case_sha256', 'station_design_sha256', 'implementation_sha256']) {
    requireIt(before.assessment.origin[key] &&
      before.assessment.origin[key] === after.assessment.origin[key],
      'before/after decision definition, station and implementation must match');
  }
  const b = before.assessment.decision, a = after.assessment.decision;
  requireIt(b.threshold_wh === a.threshold_wh &&
    b.interval_method === a.interval_method, 'energy decision policy mismatch');
  const bRange = b.assumed_union_energy_range_wh;
  const aRange = a.assumed_union_energy_range_wh;
  const good = (result) => !['MEASUREMENT_PATHS_DISAGREE',
    'INCOMPLETE_PHYSICAL_MEASUREMENT_BOUNDARY'].includes(result.classification);
  let change = 'CHANGE_NOT_RESOLVED_BY_DECLARED_INTERVALS';
  if (good(b) && good(a)) {
    if (aRange[1] < bRange[0]) change = 'CONDITIONAL_ENERGY_REDUCTION';
    else if (aRange[0] > bRange[1]) change = 'CONDITIONAL_ENERGY_INCREASE';
  }
  return { schema: 'policylab.engineering_intervention_comparison.v1',
    intervention, before_evidence_root_sha256: beforeRoot, after_evidence_root_sha256: afterRoot,
    before: { decision: b.classification, energy_range_wh: bRange,
      primary_wh: b.primary_total_wh, reference_wh: b.reference_total_wh },
    after: { decision: a.classification, energy_range_wh: aRange,
      primary_wh: a.primary_total_wh, reference_wh: a.reference_total_wh },
    conditional_change: change,
    causal_effect_established: false, physical_intervention_verified: false,
    operator_approval_required: true,
    limitations: ['Before/after correlation is not causal proof: workload, ambient conditions, instrument changes and other confounders remain untested.',
      'Both ranges use assumed, not calibrated, uncertainty percentages.',
      'A fixture-change demonstration does not establish any physical design improvement.'] };
}
