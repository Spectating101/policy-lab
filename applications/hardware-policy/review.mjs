import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createApplicationRegistry, evaluateApplication } from '../../packages/policy-foundation/src/index.js';

export const EVIDENCE_SCHEMA = 'hardware_splicer.policy_evidence.v1';
export const POLICY_SCHEMA = 'policylab.hardware_policy.v1';
export const REVIEW_SCHEMA = 'policylab.hardware_policy_review.v1';
export const ADAPTER_VERSION = '1.1.0';
const APPLICATION = 'hardware-design-review';
const BOUNDARY = 'A modeled design review under declared targets. No physical operation, measurement, fabrication, purchase or payment is authorized.';
const AUDIT_SCOPE = 'Stored revision identity, declared result consistency, artifact hashes and ZIP membership only; no new native verification, measurement or physical test.';
const SHA = /^[a-f0-9]{64}$/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PHYSICAL_FLAGS = new Set(['physical_authority_granted', 'physical_work_requested', 'physical_validation_performed',
  'physical_validation', 'physical_ready', 'fabrication_authorized', 'power_on_authorized', 'firmware_authorized',
  'flight_authorized', 'physical_fit_or_operation_proven', 'firmware_flash_authorized', 'flash_authorized',
  'motion_authorized', 'operational_authorized', 'release_authorized']);

// A versioned unit dictionary prevents a renamed unit from reinterpreting a value.
// Additional HS case metrics need an explicit contract update in both adapters.
export const FACT_UNITS = Object.freeze({
  "payload_mass_g": "g",
  "max_mass_g": "g",
  "gust_scale": "1",
  "mass_g": "g",
  "mass_margin_g": "g",
  "tracking_rms_m": "m",
  "hover_error_m": "m",
  "gust_recovery_error_m": "m",
  "max_tracking_tilt_deg": "deg",
  "landing_speed_m_s": "m/s",
  "force_balance_rms_m_s2": "m/s^2",
  "position_velocity_rms_m_s": "m/s",
  "max_rpm": "rpm",
  "peak_current_a_est": "A",
  "consumed_mah_est": "mAh",
  "yaw_error_at_hold_deg": "deg",
  "rows": "count",
  "seconds": "s",
  "minimum_work_runtime_h": "h",
  "minimum_supply_margin_a": "A",
  "maximum_case_width_mm": "mm",
  "maximum_case_depth_mm": "mm",
  "maximum_case_height_mm": "mm",
  "printer_bed_x_mm": "mm",
  "printer_bed_y_mm": "mm",
  "pi_work_current_a": "A",
  "keyboard_current_a": "A",
  "work_runtime_lower_h": "h",
  "work_runtime_upper_h": "h",
  "stress_current_margin_a": "A",
  "minimum_supply_current_margin_a": "A",
  "planning_cost_usd": "USD",
  "solid_petg_mass_g": "g",
  "case_width_mm": "mm",
  "case_depth_mm": "mm",
  "case_height_mm": "mm",
  "work_system_power_w": "W",
  "ordinary_source_margin_a": "A",
  "high_keyboard_source_margin_a": "A",
  "drawing_width_mm": "mm",
  "drawing_height_mm": "mm",
  "paper_width_mm": "mm",
  "paper_height_mm": "mm",
  "pen_diameter_mm": "mm",
  "pen_lift_mm": "mm",
  "mount_pitch_mm": "mm",
  "mount_boss_front_mm": "mm",
  "mount_bolt_engagement_mm": "mm",
  "mount_interference_mm3": "mm^3",
  "adapter_volume_mm3": "mm^3",
  "cap_volume_mm3": "mm^3",
  "printed_mass_g_at_1_27_g_cm3": "g",
  "plate_to_adapter_airgap_mm": "mm",
  "pen_tip_to_clamp_mm": "mm",
  "beam_proxy_deflection_mm_at_2N": "mm",
  "clamp_open_gap_mm": "mm",
  "clamp_screw_tip_to_plate_mm": "mm",
  "parking_plate_volume_mm3": "mm^3",
  "parking_tnut_profile_interference_mm3": "mm^3",
  "parking_radiator_hole_pitch_mm": "mm",
  "draw_length_mm": "mm",
  "travel_length_mm": "mm",
  "ideal_feed_time_s": "s",
  "segment_count": "count",
  "stroke_count": "count",
  "pen_center_bed_margin_mm": "mm",
  "fixture_bed_clearance_mm": "mm",
  "controller_travel_margin_mm": "mm",
  "non_drawing_XY_without_lift": "count",
  "minimum_commanded_Z_mm": "mm",
  "maximum_commanded_Z_mm": "mm",
  "fitted_canvas_width_mm": "mm",
  "fitted_canvas_height_mm": "mm"
});

const insist = (condition, message) => { if (!condition) throw new Error(message); };
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const IMPLEMENTATION = Object.freeze(Object.fromEntries([
  './review.mjs', '../../packages/policy-foundation/src/index.js',
  '../../packages/constraint-core/src/constraints.js', '../../packages/constraint-core/src/decision.js',
  '../../packages/constraint-core/src/receipt.js', '../../packages/constraint-core/src/stable.js',
].map((name) => [name, sha256(readFileSync(new URL(name, import.meta.url)))])));
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const identifier = (value) => typeof value === 'string' && IDENTIFIER.test(value);
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

/** Refuse duplicate object keys before crossing the Python/JavaScript boundary. */
export function parseJsonBytes(bytes) {
  insist(bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= 8 * 1024 * 1024,
    'Provide nonempty UTF-8 JSON bytes, at most 8 MiB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // Negative zero has the same numeric meaning as zero across JSON runtimes.
  // The transport hash still binds its exact original spelling.
  const result = JSON.parse(text, (_key, item) => typeof item === 'number' && Object.is(item, -0) ? 0 : item);
  let offset = 0;
  const whitespace = () => { while (/\s/.test(text[offset] ?? '') && offset < text.length) offset++; };
  function string() {
    const start = offset++;
    while (offset < text.length) {
      if (text[offset] === '\\') { offset += 2; continue; }
      if (text[offset++] === '"') return JSON.parse(text.slice(start, offset));
    }
    throw new Error('Unterminated JSON string.');
  }
  function value(depth) {
    insist(depth <= 32, 'JSON nesting exceeds 32 levels.');
    whitespace();
    if (text[offset] === '"') { string(); return; }
    if (text[offset] === '{') {
      offset++; whitespace();
      const keys = new Set();
      while (text[offset] !== '}') {
        const key = string();
        insist(!keys.has(key), `Duplicate JSON key: ${key}`);
        keys.add(key); whitespace(); offset++; value(depth + 1); whitespace();
        if (text[offset] === ',') { offset++; whitespace(); } else break;
      }
      offset++; return;
    }
    if (text[offset] === '[') {
      offset++; whitespace();
      while (text[offset] !== ']') {
        value(depth + 1); whitespace();
        if (text[offset] === ',') { offset++; whitespace(); } else break;
      }
      offset++; return;
    }
    while (offset < text.length && !/[\s,}\]]/.test(text[offset])) offset++;
  }
  value(0); plainJson(result);
  return result;
}

function plainJson(value, depth = 0) {
  insist(depth <= 32, 'JSON nesting exceeds 32 levels.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || finite(value)) return;
  if (Array.isArray(value)) { value.forEach((item) => plainJson(item, depth + 1)); return; }
  insist(record(value) && Object.getPrototypeOf(value) === Object.prototype, 'Only finite, plain JSON values are supported.');
  for (const [key, item] of Object.entries(value)) {
    insist(!FORBIDDEN_KEYS.has(key), `Unsupported JSON key: ${key}`);
    plainJson(item, depth + 1);
  }
}

function digitalOnly(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    insist(!PHYSICAL_FLAGS.has(key) || item === false, `Digital evidence cannot claim ${key}.`);
    digitalOnly(item);
  }
}

function safePath(value) {
  return typeof value === 'string' && value.length > 0 && value.length < 256
    && !value.startsWith('/') && !value.includes('\\') && !value.includes('\0')
    && value.split('/').every((part) => part && part !== '.' && part !== '..');
}

function sourceValue(source, pointer) {
  return pointer.slice(1).split('/').reduce((item, key) => record(item) && Object.hasOwn(item, key) ? item[key] : undefined, source);
}

/** Validate a pinned exporter envelope. This does not rerun CAD or verify hardware. */
export function inspectHardwareEvidence(evidenceBytes, expectedSha256, expectedSource = {}) {
  insist(evidenceBytes instanceof Uint8Array && evidenceBytes.byteLength > 0 && evidenceBytes.byteLength <= 8 * 1024 * 1024,
    'Provide the original nonempty HS evidence bytes (at most 8 MiB).');
  insist(typeof expectedSha256 === 'string' && SHA.test(expectedSha256), 'An expected evidence SHA-256 is required.');
  insist(sha256(evidenceBytes) === expectedSha256, 'HS evidence bytes do not match the expected SHA-256.');
  const source = parseJsonBytes(evidenceBytes);
  plainJson(source); digitalOnly(source);
  insist(isDeepStrictEqual(Object.keys(source).sort(), ['schema', 'project_id', 'revision', 'run_id', 'case_id', 'evidence_kind',
    'physical_authority_granted', 'source_revision', 'study', 'package', 'facts', 'unmapped_numeric_fields', 'integrity_audit', 'audit_scope'].sort()),
  'Unexpected HS evidence fields.');
  insist(source.schema === EVIDENCE_SCHEMA && source.evidence_kind === 'digital_design'
    && source.physical_authority_granted === false, 'Expected non-actuating HS digital-design evidence.');
  insist(/^digital-[a-f0-9]{32}$/.test(source.project_id) && /^[a-f0-9]{32}$/.test(source.run_id) && identifier(source.case_id)
    && positiveInteger(source.revision), 'Invalid HS project, revision, run or case identity.');
  for (const [key, value] of Object.entries(expectedSource)) {
    insist(['project_id', 'revision', 'run_id'].includes(key), `Unsupported source identity field: ${key}`);
    insist(source[key] === value, `HS ${key} differs from the expected source identity.`);
  }
  const study = source.study;
  const summary = study?.summary;
  insist(record(study) && study.revision === source.revision && study.run_id === source.run_id,
    'HS study identity differs from the exported revision or run.');
  insist(record(summary) && (summary.case_id ?? 'hs3g-b') === source.case_id, 'HS case identity differs from the study.');
  insist(summary.physical_work_requested === false && summary.artifact_integrity === true
    && typeof summary.requirements_met === 'boolean', 'HS study is missing its digital integrity or engineering result.');
  insist(record(summary.requirements) && Object.keys(summary.requirements).length > 0
    && Object.values(summary.requirements).every(finite), 'HS requirements must be finite numeric values.');
  // HS also retains outcome flags and position vectors here. Only the explicit
  // finite scalar projection below becomes policy facts; plainJson already
  // rejects nonfinite numbers recursively, including inside retained metadata.
  insist(record(summary.metrics), 'HS metrics must be an object.');
  insist(Object.entries(summary.metrics).every(([name, value]) => !Object.hasOwn(FACT_UNITS, name) || finite(value)),
    'A mapped HS numeric metric has a nonnumeric value.');
  const constraints = summary.constraints;
  insist(Array.isArray(constraints) && constraints.length > 0
    && constraints.every((item) => record(item) && identifier(item.id) && typeof item.passed === 'boolean')
    && new Set(constraints.map((item) => item.id)).size === constraints.length, 'HS engineering constraints are malformed or duplicated.');
  insist(summary.requirements_met === constraints.every((item) => item.passed),
    'HS engineering acceptance contradicts its individual constraints.');
  insist(record(summary.source_sha256) && Object.keys(summary.source_sha256).length > 0
    && Object.entries(summary.source_sha256).every(([name, hash]) => safePath(name) && typeof hash === 'string' && SHA.test(hash)),
  'HS design-source hashes are missing or invalid.');
  const manifest = study.artifact_manifest;
  insist(record(manifest) && Object.keys(manifest).length > 0
    && Object.entries(manifest).every(([name, item]) => safePath(name) && record(item) && SHA.test(item.sha256)
      && Number.isSafeInteger(item.bytes) && item.bytes >= 0), 'HS artifact manifest is invalid.');
  insist(source.package?.path === 'STUDY.zip'
    && source.package.sha256 === manifest['STUDY.zip']?.sha256
    && source.package.bytes === manifest['STUDY.zip']?.bytes, 'HS package does not match its artifact manifest.');
  const audit = source.integrity_audit;
  insist(audit?.schema === 'hardware_splicer.digital_audit.v1' && audit.project_id === source.project_id
    && audit.revision === source.revision && audit.run_id === source.run_id && audit.ok === true
    && audit.artifact_integrity === true && audit.error === null && audit.requirements_met === summary.requirements_met
    && audit.physical_authority_granted === false && audit.native_verification?.requested === false
    && audit.native_verification?.performed === false && record(audit.checks)
    && audit.checks.verified_claims_and_revision_identity === true && audit.checks.zip_contents_match_verified_files === true
    && Object.values(audit.checks).every((value) => value === true)
    && Object.keys(manifest).every((name) => audit.checks[name] === true), 'HS integrity-audit identity or checks are inconsistent.');
  const revision = source.source_revision;
  insist(record(revision) && isDeepStrictEqual(Object.keys(revision).sort(), ['repository_commit', 'working_tree_dirty', 'exporter_sha256', 'meaning'].sort())
    && (revision.repository_commit === null || typeof revision.repository_commit === 'string' && /^[a-f0-9]{40,64}$/.test(revision.repository_commit))
    && (revision.working_tree_dirty === null || typeof revision.working_tree_dirty === 'boolean')
    && typeof revision.exporter_sha256 === 'string' && SHA.test(revision.exporter_sha256)
    && typeof revision.meaning === 'string' && revision.meaning.length > 0 && source.audit_scope === AUDIT_SCOPE,
  'HS exporter revision and audit scope must be retained accurately.');
  insist(Array.isArray(source.facts) && source.facts.length > 0 && source.facts.length <= 256, 'HS numeric facts are required.');
  const seen = new Set();
  for (const fact of source.facts) {
    insist(record(fact) && typeof fact.id === 'string' && /^(metric|requirement)\.[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(fact.id)
      && !seen.has(fact.id) && finite(fact.value), 'HS fact is malformed, duplicated or nonfinite.');
    seen.add(fact.id);
    const [kind, name] = fact.id.split('.');
    const location = kind === 'metric' ? 'metrics' : 'requirements';
    const pointer = `/study/summary/${location}/${name}`;
    // The drone mass is a top-level summary field rather than a metrics entry.
    const massPointer = kind === 'metric' && ['mass_g', 'mass_margin_g'].includes(name) ? `/study/summary/${name}` : null;
    insist((fact.source_path === pointer || fact.source_path === massPointer)
      && sourceValue(source, fact.source_path) === fact.value, `HS fact ${fact.id} differs from its source value or path.`);
    insist(Object.hasOwn(FACT_UNITS, name) && FACT_UNITS[name] === fact.unit, `HS fact ${fact.id} has an unknown or incompatible unit.`);
    insist(fact.basis === (kind === 'metric' ? 'modeled' : 'design_requirement'), `HS fact ${fact.id} cannot claim measured evidence.`);
  }
  const projected = [];
  const unmapped = [];
  for (const [kind, values, pointer, basis] of [
    ['metric', summary.metrics, '/study/summary/metrics', 'modeled'],
    ['requirement', summary.requirements, '/study/summary/requirements', 'design_requirement'],
    ['metric', Object.fromEntries(['mass_g', 'mass_margin_g'].filter((name) => Object.hasOwn(summary, name)).map((name) => [name, summary[name]])),
      '/study/summary', 'modeled'],
  ]) {
    for (const [name, value] of Object.entries(values)) {
      if (!finite(value)) continue;
      if (!Object.hasOwn(FACT_UNITS, name)) { unmapped.push(`${pointer}/${name}`); continue; }
      projected.push({ id: `${kind}.${name}`, value, unit: FACT_UNITS[name], source_path: `${pointer}/${name}`, basis });
    }
  }
  projected.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0); unmapped.sort();
  insist(isDeepStrictEqual(source.facts, projected) && isDeepStrictEqual(source.unmapped_numeric_fields, unmapped),
    'HS facts or unmapped fields do not reproduce the complete numeric projection.');
  return source;
}

export function validateHardwarePolicy(policy) {
  plainJson(policy);
  insist(policy?.schema === POLICY_SCHEMA && identifier(policy.id) && identifier(policy.version), 'Invalid hardware policy identity.');
  insist(['digital_design', 'physical_operation'].includes(policy.scope), 'Unknown hardware policy scope.');
  insist(typeof policy.enabled === 'boolean' && Array.isArray(policy.constraints) && policy.constraints.length <= 64,
    'Hardware policy must declare enabled and up to 64 constraints.');
  const ids = new Set();
  for (const item of policy.constraints) {
    insist(record(item) && identifier(item.id) && !ids.has(item.id)
      && typeof item.fact === 'string' && /^(metric|requirement)\.[A-Za-z][A-Za-z0-9_]{0,79}$/.test(item.fact)
      && ['>=', '<=', '=='].includes(item.operator) && finite(item.value)
      && typeof item.unit === 'string' && item.unit.length > 0 && item.unit.length < 32,
    'Invalid, nonfinite or duplicated policy constraint.');
    ids.add(item.id);
    const name = item.fact.split('.')[1];
    insist(!Object.hasOwn(FACT_UNITS, name) || FACT_UNITS[name] === item.unit, `Policy unit does not match ${item.fact}.`);
  }
  insist(record(policy.revision_requirements), 'Policy revision_requirements must be an explicit object.');
  insist(Object.entries(policy.revision_requirements).every(([name, value]) => /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(name) && finite(value)),
    'Revision requirements must be named finite numeric overrides.');
  if (Object.hasOwn(policy, 'design_candidates')) validateDesignCandidates(policy);
  return JSON.parse(JSON.stringify(policy));
}

// A candidate design change is computed only from exported modeled numbers and
// the explicit assumptions declared here. It is a proposal for HS to rerun, never a fix.
export const CANDIDATE_KIND = 'modelled_candidate_design_change';
const CANDIDATE_MODEL = 'runtime_inverse_to_work_power';
const CANDIDATE_FIELDS = ['id', 'target', 'model', 'power_fact', 'adjust', 'supply_voltage_v', 'export_resolution',
  'step', 'minimum', 'basis'].sort();
const CANDIDATE_LABEL = 'Modelled candidate design change, not a fix. HS must rerun its native study; '
  + 'no physical behaviour is established.';
const CANDIDATE_FORMULA = 'E_min = (R - r/2) x (P - r/2); P_required = E_min / T; '
  + 'dI = (P + r/2 - P_required) / V; I_after = floor((I_before - dI) / step) x step';

function validateDesignCandidates(policy) {
  insist(Array.isArray(policy.design_candidates) && policy.design_candidates.length <= 8,
    'design_candidates must be a list of at most 8 candidates.');
  const ids = new Set();
  for (const item of policy.design_candidates) {
    insist(record(item) && isDeepStrictEqual(Object.keys(item).sort(), CANDIDATE_FIELDS) && identifier(item.id) && !ids.has(item.id),
      'Each design candidate declares exactly: ' + CANDIDATE_FIELDS.join(', ') + '.');
    ids.add(item.id);
    const target = policy.constraints.find((row) => row.id === item.target);
    insist(target && target.operator === '>=' && target.unit === 'h' && target.fact.startsWith('metric.') && target.value > 0,
      `Design candidate ${item.id} needs a positive >= runtime target in hours.`);
    insist(item.model === CANDIDATE_MODEL, `Unsupported design candidate model: ${item.model}`);
    insist(/^metric\.[A-Za-z][A-Za-z0-9_]{0,79}$/.test(item.power_fact) && FACT_UNITS[item.power_fact.slice(7)] === 'W',
      'Design candidate power_fact must be a modeled metric in W.');
    insist(/^requirement\.[A-Za-z][A-Za-z0-9_]{0,79}$/.test(item.adjust) && FACT_UNITS[item.adjust.slice(12)] === 'A',
      'Design candidate adjust must be an HS requirement current in A.');
    insist(!Object.hasOwn(policy.revision_requirements, item.adjust.slice(12)),
      'A design candidate cannot adjust a requirement the policy already sets.');
    for (const name of ['supply_voltage_v', 'export_resolution', 'step']) {
      insist(finite(item[name]) && item[name] > 0 && item[name] < 1000, `Design candidate ${name} must be positive and finite.`);
    }
    insist(finite(item.minimum) && item.minimum >= 0, 'Design candidate minimum must be finite and nonnegative.');
    insist(typeof item.basis === 'string' && item.basis.length > 0 && item.basis.length <= 1000, 'Design candidate needs a stated basis.');
  }
}

const places = (value) => Number(value.toFixed(6));

function designCandidates(source, policy, targets) {
  const facts = new Map(source.facts.map((fact) => [fact.id, fact.value]));
  return policy.design_candidates.map((spec) => {
    const target = targets.find((row) => row.id === spec.target);
    const input = spec.adjust.slice(12);
    const base = { id: spec.id, kind: CANDIDATE_KIND, label: CANDIDATE_LABEL, target: spec.target, input,
      model: spec.model, formula: CANDIDATE_FORMULA, basis: spec.basis };
    if (target.passed) return { ...base, status: 'NOT_NEEDED', explanation: `${target.fact} already meets the target.` };
    const R = facts.get(target.fact), P = facts.get(spec.power_fact), I = facts.get(spec.adjust);
    if (![R, P, I].every(finite)) {
      return { ...base, status: 'NOT_COMPUTABLE', explanation: 'The export lacks the runtime, power or adjusted input fact.' };
    }
    const T = target.value, V = spec.supply_voltage_v, half = spec.export_resolution / 2;
    const notComputable = (explanation) => ({ ...base, status: 'NOT_COMPUTABLE', before: I, explanation });
    if (R - half <= 0 || P - half <= 0) {
      return notComputable('Runtime or work power is not positive within the export resolution; no energy bound exists.');
    }
    const energy = (R - half) * (P - half);
    const required = energy / T;
    const reduction = (P + half - required) / V;
    if (!(reduction > 0)) {
      return { ...base, status: 'NOT_NEEDED', before: I,
        explanation: 'Within the export resolution the modelled power already meets the target; no input reduction is proposed.' };
    }
    // Round down (never up) so the applied reduction is at least the required one.
    let steps = Math.floor((I - reduction) / spec.step);
    while (steps * spec.step > I - reduction) steps -= 1;
    const after = places(steps * spec.step);
    if (!(after < I)) return notComputable('The computed input would not be lower than its current value.');
    if (!(P + half - (I - after) * V > 0)) {
      return notComputable('The computed reduction would leave no positive work power; the linear model does not apply.');
    }
    const numbers = { runtime_h: R, work_power_w: P, target_h: T, supply_voltage_v: V, export_resolution: spec.export_resolution,
      before: I, usable_energy_lower_bound_wh: places(energy), required_work_power_w: places(required),
      required_current_reduction_a: places(reduction) };
    const assumptions = [
      'Runtime is usable energy divided by work system power, and the adjusted input does not change usable energy.',
      `Work power falls by ${V} W for each ampere removed from ${input} (declared supply voltage).`,
      'Exported values are rounded to the declared resolution; the bound takes the least favourable rounding.',
      'Other checks reading this input (for example source margin) are not predicted here; HS must rerun them.',
    ];
    if (after < spec.minimum) {
      return { ...base, status: 'OUT_OF_BOUNDS', before: I, after, numbers, assumptions,
        explanation: `${input} would need to fall to ${after}, below the declared minimum ${spec.minimum}.` };
    }
    return { ...base, status: 'PROPOSED', before: I, after, requirement_overrides: { [input]: after }, numbers, assumptions,
      explanation: `Modelled: ${input} ${I} -> ${after} A lowers work power to about ${places(P - (I - after) * V)} W for ` +
        `a predicted lower-bound runtime of at least ${T} h. Unverified until HS reruns the study.` };
  });
}

function evaluateTargets(source, policy) {
  const facts = new Map(source.facts.map((fact) => [fact.id, fact]));
  return policy.constraints.map((target) => {
    const fact = facts.get(target.fact);
    if (!fact) return { ...target, actual: null, source_path: null, basis: null, passed: false,
      reason: 'MISSING_FACT', explanation: `Collect ${target.fact} in ${target.unit}; the exported design contains no such fact.` };
    insist(fact.unit === target.unit, `Policy and source units differ for ${target.fact}.`);
    const passed = target.operator === '>=' ? fact.value >= target.value
      : target.operator === '<=' ? fact.value <= target.value : fact.value === target.value;
    return { ...target, actual: fact.value, source_path: fact.source_path, basis: fact.basis, passed,
      reason: passed ? 'TARGET_MET' : 'TARGET_NOT_MET',
      explanation: `${target.fact} is ${fact.value} ${fact.unit}; target ${target.operator} ${target.value} ${target.unit}.` };
  });
}

function moduleChecks(source, policy) {
  return [
    { id: 'digital-scope', pass: policy.scope === 'digital_design',
      explanation: policy.scope === 'digital_design' ? 'This review concerns modeled digital design only.' : 'Digital design evidence cannot authorize physical operation.' },
    { id: 'engineering-requirements', pass: source.study.summary.requirements_met,
      explanation: source.study.summary.requirements_met ? 'The archived HS engineering constraints passed.' : 'At least one archived HS engineering constraint failed; its result is retained.' },
    ...evaluateTargets(source, policy).map((item) => ({ id: `target.${item.id}`, pass: item.passed, explanation: item.explanation })),
  ];
}

const hardwareRegistry = createApplicationRegistry([{
  id: APPLICATION, version: ADAPTER_VERSION,
  assess({ policy, evidence }) {
    const configuration = validateHardwarePolicy(policy.parameters.hardware_policy);
    return { entitlement: 1, checks: moduleChecks(evidence.facts.hs_source, configuration) };
  },
}]);

/** Review an immutable HS export through Policy Lab's existing application foundation. */
export async function evaluateHardwarePolicy({ evidenceBytes, policy: rawPolicy, expectedSha256, expectedSource = {},
  evaluatedAt, runtime = { package: 'policylab.hardware-policy', package_version: ADAPTER_VERSION, source_revision: 'local-working-tree' } }) {
  const source = inspectHardwareEvidence(evidenceBytes, expectedSha256, expectedSource);
  const policy = validateHardwarePolicy(rawPolicy);
  plainJson(runtime);
  insist(record(runtime) && isDeepStrictEqual(Object.keys(runtime).sort(), ['package', 'package_version', 'source_revision'].sort())
    && Object.values(runtime).every((value) => typeof value === 'string' && value.length > 0 && value.length <= 256),
  'Runtime requires explicit package, package_version and source_revision labels.');
  for (const name of Object.keys(policy.revision_requirements)) {
    insist(Object.hasOwn(source.study.summary.requirements, name), `HS case does not support revision requirement: ${name}`);
  }
  const sourceBinding = { evidence_sha256: expectedSha256, project_id: source.project_id,
    revision: source.revision, run_id: source.run_id };
  const assessment = await evaluateApplication({ registry: hardwareRegistry,
    policy: { schema: 'policylab.application_policy.v1', id: policy.id, version: policy.version,
      application_id: APPLICATION, adapter_version: ADAPTER_VERSION, enabled: policy.enabled,
      max_per_action: 1, output_unit: 'DIGITAL_REVIEW', parameters: { hardware_policy: policy } },
    evidence: { schema: 'policylab.application_evidence.v1', application_id: APPLICATION,
      event_id: sha256(Buffer.from(JSON.stringify([source.project_id, source.revision, source.run_id]))), subject: source.project_id,
      facts: { evidence_sha256: expectedSha256, hs_source: source, consumer_implementation: IMPLEMENTATION, consumer_runtime: runtime } },
    request: { subject: source.project_id, quantity: 1 },
    evaluated_at: evaluatedAt ?? new Date().toISOString(), runtime,
  });
  const targets = evaluateTargets(source, policy);
  return { schema: REVIEW_SCHEMA, adapter_version: ADAPTER_VERSION, implementation_sha256: IMPLEMENTATION, source_binding: sourceBinding,
    policy, evidence_kind: 'digital_design', physical_authority_granted: false,
    decision: assessment.decision.decision, assessment,
    target_results: targets,
    unmet_constraints: [
      ...(!policy.enabled ? [{ id: 'policy-enabled', reason: 'POLICY_DISABLED', explanation: 'The declared policy is disabled.' }] : []),
      ...(policy.scope !== 'digital_design' ? [{ id: 'digital-scope', reason: 'PHYSICAL_EVIDENCE_REQUIRED',
        explanation: 'Obtain independent physical evidence and an appropriate authorization workflow; this digital source cannot authorize operation.' }] : []),
      ...source.study.summary.constraints.filter((item) => !item.passed).map((item) => ({
        id: `engineering.${item.id}`, reason: 'ENGINEERING_CONSTRAINT_FAILED', actual: item.actual ?? null,
        limit: item.limit ?? null, unit: item.unit ?? null, explanation: `Revise the design to satisfy HS constraint ${item.id}.`,
      })),
      ...targets.filter((item) => !item.passed),
    ],
    revision_requirements: policy.revision_requirements,
    ...(Object.hasOwn(policy, 'design_candidates') ? { candidate_design_changes: designCandidates(source, policy, targets) } : {}),
    evidence_scope: { exporter_audit: 'HS stored-artifact integrity audit; native tools not rerun',
      consumer_check: 'Original export bytes, revision identity, internal consistency, explicit units and policy targets',
      source_authentication: 'Expected hash supplied by caller; a hash alone does not establish source identity or physical truth' },
    boundary: BOUNDARY,
  };
}

/** Original bytes are required; a review cannot verify its own supplied source summary. */
export async function verifyHardwareReview(review, originalEvidenceBytes) {
  plainJson(review);
  insist(review?.schema === REVIEW_SCHEMA, 'Unsupported hardware review schema.');
  const { evidence_sha256, ...expectedSource } = review.source_binding ?? {};
  const reproduced = await evaluateHardwarePolicy({ evidenceBytes: originalEvidenceBytes, policy: review.policy,
    expectedSha256: evidence_sha256, expectedSource,
    evaluatedAt: review.assessment?.receipt?.evaluated_at, runtime: review.assessment?.receipt?.runtime });
  insist(isDeepStrictEqual(review, reproduced), 'Hardware policy review does not reproduce from the original evidence bytes.');
  return { schema: 'policylab.hardware_policy_verification.v1', verified: true,
    source_binding: reproduced.source_binding, decision: reproduced.decision, physical_authority_granted: false };
}
