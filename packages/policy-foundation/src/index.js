import { buildConstraintEvaluation } from '../../constraint-core/src/constraints.js';
import { buildDecisionResult } from '../../constraint-core/src/decision.js';
import { buildDecisionReceipt } from '../../constraint-core/src/receipt.js';
import { canonicalTimestamp, sha256Hex, stableStringify } from '../../constraint-core/src/stable.js';

export const APPLICATION_POLICY_SCHEMA = 'policylab.application_policy.v1';
export const APPLICATION_EVIDENCE_SCHEMA = 'policylab.application_evidence.v1';
export const APPLICATION_ASSESSMENT_SCHEMA = 'policylab.application_assessment.v1';
export const MAX_QUANTITY = 1_000_000_000;
const BOUNDARY = 'Application decision under declared inputs and a registered module; source truth and real-world rights remain external.';

export function wholeQuantity(value, field, { zero = false } = {}) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)
      || value < (zero ? 0 : 1) || value > MAX_QUANTITY) {
    throw new Error(`${field} must be a whole number from ${zero ? 0 : 1} to ${MAX_QUANTITY}`);
  }
  return value;
}

function text(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 256) {
    throw new Error(`${field} must be a nonempty string of at most 256 characters`);
  }
  return value;
}

function jsonSnapshot(value, depth = 0) {
  if (depth > 32) throw new Error('input nesting exceeds 32 levels');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => jsonSnapshot(item, depth + 1));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const output = Object.create(null);
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error(`unsupported input key: ${key}`);
      output[key] = jsonSnapshot(item, depth + 1);
    }
    // Return ordinary JSON objects; snapshots must work identically after export/import.
    return JSON.parse(JSON.stringify(output));
  }
  throw new Error('inputs must contain only plain JSON values');
}

function record(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value;
}

function freezeTree(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeTree);
    Object.freeze(value);
  }
  return value;
}

export function createApplicationRegistry(modules) {
  if (!Array.isArray(modules) || !modules.length) throw new Error('at least one application module is required');
  const entries = new Map();
  for (const module of modules) {
    const id = text(module?.id, 'module.id');
    text(module.version, 'module.version');
    if (typeof module.assess !== 'function') throw new Error(`module ${id} requires assess`);
    if (entries.has(id)) throw new Error(`duplicate application module: ${id}`);
    entries.set(id, Object.freeze({ id, version: module.version, assess: module.assess }));
  }
  return Object.freeze({
    ids: Object.freeze([...entries.keys()]),
    get(id) {
      const module = entries.get(id);
      if (!module) throw new Error(`unknown application module: ${id}`);
      return module;
    },
  });
}

/** Pure composition: application-specific facts never enter the shared rule engine. */
export async function evaluateApplication({ registry, policy: rawPolicy, evidence: rawEvidence,
  request: rawRequest, evaluated_at = new Date().toISOString(),
  runtime = { package: '@policylab/application-foundation', package_version: '0.1.0', source_revision: 'local-working-tree' },
}) {
  const policy = freezeTree(jsonSnapshot(record(rawPolicy, 'policy')));
  const evidence = freezeTree(jsonSnapshot(record(rawEvidence, 'evidence')));
  const request = freezeTree(jsonSnapshot(record(rawRequest, 'request')));
  const runtimeSnapshot = freezeTree(jsonSnapshot(record(runtime, 'runtime')));
  if (policy.schema !== APPLICATION_POLICY_SCHEMA) throw new Error('unsupported application policy schema');
  if (evidence.schema !== APPLICATION_EVIDENCE_SCHEMA) throw new Error('unsupported application evidence schema');
  const module = registry.get(text(policy.application_id, 'policy.application_id'));
  if (policy.adapter_version !== module.version) throw new Error('policy adapter version does not match the registered module');
  if (evidence.application_id !== module.id) throw new Error('evidence belongs to another application');
  text(policy.id, 'policy.id'); text(policy.version, 'policy.version');
  text(policy.output_unit, 'policy.output_unit');
  if (typeof policy.enabled !== 'boolean') throw new Error('policy.enabled must be boolean');
  wholeQuantity(policy.max_per_action, 'policy.max_per_action');
  record(policy.parameters, 'policy.parameters'); record(evidence.facts, 'evidence.facts');
  text(evidence.event_id, 'evidence.event_id'); text(evidence.subject, 'evidence.subject');
  text(request.subject, 'request.subject');
  const quantity = wholeQuantity(request.quantity, 'request.quantity');
  const timestamp = canonicalTimestamp(evaluated_at, 'evaluated_at');

  const moduleResult = await module.assess({ policy, evidence, request });
  const entitlement = wholeQuantity(moduleResult?.entitlement, 'module.entitlement', { zero: true });
  if (!Array.isArray(moduleResult.checks) || !moduleResult.checks.length) throw new Error('module must return at least one check');
  const checkIds = new Set();
  const moduleChecks = moduleResult.checks.map((check) => {
    const id = text(check.id, 'module check id');
    if (checkIds.has(id)) throw new Error(`duplicate module check: ${id}`);
    checkIds.add(id);
    if (typeof check.pass !== 'boolean') throw new Error('module check.pass must be boolean');
    return { id: `${module.id}:${id}`, pass: check.pass, explanation: text(check.explanation, 'module check explanation') };
  });
  const evidenceHash = await sha256Hex(stableStringify(evidence));
  const policyHash = await sha256Hex(stableStringify(policy));
  // Policy version, recipient, quantity and file re-encoding cannot reopen an event.
  // The module's event identity is a trust input, not global physical deduplication.
  const eventKey = await sha256Hex(stableStringify({ application_id: module.id, event_id: evidence.event_id }));
  const caseHash = await sha256Hex(stableStringify({ application_id: module.id,
    adapter_version: module.version, evidence_hash: evidenceHash, request }));
  const allowable = Math.min(entitlement, policy.max_per_action);
  const gates = [
    { id: 'foundation:policy-enabled', pass: policy.enabled, explanation: policy.enabled ? 'Application policy is enabled.' : 'Application policy is disabled.' },
    { id: 'foundation:subject-binding', pass: request.subject === evidence.subject, explanation: 'The requested recipient must match the evidence subject.' },
    ...moduleChecks,
    { id: 'foundation:requested-quantity', pass: quantity <= allowable, explanation: `Requested ${quantity}; evidence entitlement ${entitlement}; policy limit ${policy.max_per_action}.` },
  ];
  const common = { calculator_version: '1.0.0', input_refs: [evidenceHash, policyHash],
    boundary: BOUNDARY, assumptions: [], warnings: [] };
  const evaluations = await Promise.all(gates.map((gate) => buildConstraintEvaluation({ ...common,
    calculator_id: gate.id, policy_rule_id: gate.id, constraint_class: 'ADMISSION_GATE',
    status: gate.pass ? 'PASS' : 'BLOCK', explanation: gate.explanation,
  })));
  const blockers = evaluations.filter((item) => item.status === 'BLOCK').map((item) => item.calculator_id);
  const ceilings = blockers.length ? [] : await Promise.all([
    ['module-entitlement', entitlement, 'Quantity supported by the registered application module.'],
    ['policy-action-cap', policy.max_per_action, 'Maximum quantity for one action under this policy.'],
    ['requested-quantity', quantity, 'The user requested this quantity; no extra units are issued.'],
  ].map(([id, capacity, explanation]) => buildConstraintEvaluation({ ...common,
    calculator_id: `foundation:${id}`, policy_rule_id: `foundation:${id}`,
    constraint_class: 'QUANTITY_CEILING', status: 'PASS', unit: policy.output_unit,
    quantity_decimals: 0, capacity, explanation,
  })));
  const decision = await buildDecisionResult({ case_id: `${module.id}:${evidence.event_id}`,
    case_hash: caseHash, policy_id: policy.id, policy_version: policy.version,
    policy_manifest_hash: policyHash, evidence_hashes: [evidenceHash], context_refs: [],
    admission: { result: blockers.length ? 'BLOCK' : 'PASS', evaluations, blocking_rules: blockers },
    capacity: { evaluated: !blockers.length, unit: blockers.length ? null : policy.output_unit,
      quantity_decimals: blockers.length ? null : 0, evaluations: ceilings,
      admitted_maximum: blockers.length ? 0 : quantity,
      binding_constraints: ceilings.filter((item) => item.capacity === quantity).map((item) => item.calculator_id) },
    decision: blockers.length ? 'BLOCKED' : 'ADMIT_WITH_LIMIT',
    warnings: ['This application uses declared facts; an accepted decision does not authenticate its source.'], boundary: BOUNDARY,
  });
  const receipt = buildDecisionReceipt({ decision, evaluated_at: timestamp, runtime: runtimeSnapshot,
    data_boundary: 'Local application assessment; exported snapshots include all supplied application facts.',
    raw_evidence_included: true });
  return { schema: APPLICATION_ASSESSMENT_SCHEMA, application: { id: module.id, version: module.version },
    policy, evidence, request, event_key: eventKey, entitlement, allowable_quantity: allowable, decision, receipt };
}

/** Re-executes the registered module and common rules, not just the stored hash. */
export async function verifyApplicationAssessment(assessment, registry) {
  if (assessment?.schema !== APPLICATION_ASSESSMENT_SCHEMA) throw new Error('unsupported application assessment schema');
  const reproduced = await evaluateApplication({ registry, policy: assessment.policy,
    evidence: assessment.evidence, request: assessment.request,
    evaluated_at: assessment.receipt?.evaluated_at, runtime: assessment.receipt?.runtime });
  if (stableStringify(assessment) !== stableStringify(reproduced)) throw new Error('application assessment does not reproduce');
  return true;
}

export { PRINCIPLES, PHYSICAL_UNITS, PRODUCT_MANIFEST_SCHEMA, PRODUCT_CONFORMANCE_SCHEMA, CLAIM_LAYER_RULE,
  checkProductManifest } from './productStandard.js';
