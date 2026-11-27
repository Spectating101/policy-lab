// Regression tests for behaviours that a 2026-11-05 mutation pass showed were
// not pinned by any existing core test: flipping each guarded operator below
// left the whole core suite green. Every test here fails on that mutation.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SETTLEMENT_CAPACITY_CALCULATOR,
  baseUnitsToQuantityString,
  buildConstraintEvaluation,
  buildDecisionResult,
  createCalculatorRegistry,
  deriveEligibleSurplus,
  evaluateSettlement,
  normalizeGenericCsv,
  quantityToBaseUnits,
} from '../src/index.js';

const HASH = (digit) => String(digit).repeat(64);

function activeClaim(quantity) {
  return {
    claim_id: 'claim-test-001',
    state: 'ACTIVE',
    quantity,
    issued_quantity: quantity,
    unit: 'ENERGY_CLAIM_UNIT',
    quantity_decimals: 6,
  };
}

function calculator(id) {
  const found = createCalculatorRegistry().calculatorById(id);
  assert.ok(found, `calculator ${id} is registered`);
  return found;
}

// --- Eligible surplus derivation (adapters.js) -----------------------------

test('generation-minus-load surplus reports the positive difference, not zero', () => {
  const result = deriveEligibleSurplus({ generation_kwh: 5, site_load_kwh: 2 });
  assert.equal(result.surplus_basis, 'generation_minus_load');
  assert.equal(result.eligible_surplus_kwh, 3);
});

test('generation-minus-load surplus is floored at zero when load exceeds generation', () => {
  const result = deriveEligibleSurplus({ generation_kwh: 2, site_load_kwh: 5 });
  assert.equal(result.eligible_surplus_kwh, 0);
});

test('complete energy balance needs generation, load and export on the same row', () => {
  const noExport = normalizeGenericCsv(
    'window_start,window_end,generation_kwh,site_load_kwh,meter_id\n2026-01-01T00:00:00Z,2026-01-01T01:00:00Z,4,1,M1\n',
    {
      timestamp: 'window_start',
      window_end: 'window_end',
      generation_kwh: 'generation_kwh',
      site_load_kwh: 'site_load_kwh',
      meter_id: 'meter_id',
    },
  );
  assert.equal(noExport.capabilities.complete_energy_balance, false);

  const complete = normalizeGenericCsv(
    'window_start,window_end,generation_kwh,site_load_kwh,export_kwh,meter_id\n2026-01-01T00:00:00Z,2026-01-01T01:00:00Z,4,1,3,M1\n',
    {
      timestamp: 'window_start',
      window_end: 'window_end',
      generation_kwh: 'generation_kwh',
      site_load_kwh: 'site_load_kwh',
      export_kwh: 'export_kwh',
      meter_id: 'meter_id',
    },
  );
  assert.equal(complete.capabilities.complete_energy_balance, true);
});

// --- Decimal-safe quantities (claim.js) -------------------------------------

test('quantity decimals accept both inclusive bounds 0 and 18', () => {
  assert.equal(quantityToBaseUnits('42', 0), 42n);
  assert.equal(quantityToBaseUnits('1', 18), 10n ** 18n);
  assert.equal(baseUnitsToQuantityString(42n, 0), '42');
  assert.equal(baseUnitsToQuantityString(10n ** 18n, 18), '1');
});

test('quantity decimals outside 0..18 are rejected', () => {
  assert.throws(() => quantityToBaseUnits('1', 19), /between 0 and 18/);
  assert.throws(() => quantityToBaseUnits('1', -1), /between 0 and 18/);
  assert.throws(() => baseUnitsToQuantityString(1n, 19), /between 0 and 18/);
});

test('trailing zeros beyond the declared decimals are not treated as lost precision', () => {
  assert.equal(quantityToBaseUnits('1.500', 2), 150n);
  assert.throws(() => quantityToBaseUnits('1.505', 2), /exceeds 2 decimal places/);
});

// --- Settlement outcomes (claim.js, settlementConstraint.js) ----------------

test('a zero obligation settles rather than reporting a shortfall', () => {
  const result = evaluateSettlement({ claim: activeClaim(0), settlement_capacity: 0 });
  assert.equal(result.result, 'SETTLED');
  assert.equal(result.shortfall_quantity, 0);
});

test('fully covered settlement passes with no warning and a full-coverage explanation', () => {
  const evaluation = SETTLEMENT_CAPACITY_CALCULATOR.evaluate({
    claim: activeClaim(10),
    parameters: { settlement_capacity: 10 },
  });
  assert.equal(evaluation.status, 'PASS');
  assert.deepEqual(evaluation.warnings, []);
  assert.match(evaluation.explanation, /covers the full 10 ENERGY_CLAIM_UNIT obligation/);
});

test('partial settlement warns and explains the uncovered quantity', () => {
  const evaluation = SETTLEMENT_CAPACITY_CALCULATOR.evaluate({
    claim: activeClaim(10),
    parameters: { settlement_capacity: 4 },
  });
  assert.equal(evaluation.status, 'WARNING');
  assert.equal(evaluation.warnings.length, 1);
  assert.match(evaluation.explanation, /^PARTIAL: 4 ENERGY_CLAIM_UNIT covered and 6 ENERGY_CLAIM_UNIT remains uncovered/);
});

// --- Quantity ceilings (constraints.js) -------------------------------------

test('quality filter counts only excluded intervals that carried surplus', () => {
  const evaluation = calculator('QUALITY_FILTERED_CAPACITY').evaluate({
    evidence: {
      evidence_hash: HASH(2),
      intervals: [
        { eligible_surplus_kwh: 0, quality_score: 0.1 },
        { eligible_surplus_kwh: 2, quality_score: 0.1 },
        { eligible_surplus_kwh: 3, quality_score: 0.9 },
      ],
    },
    parameters: { unit: 'ENERGY_CLAIM_UNIT', min_quality: 0.5 },
  });
  assert.equal(evaluation.observed_inputs.excluded_interval_count, 1);
  assert.equal(evaluation.observed_inputs.retained_surplus_kwh, 3);
  assert.equal(evaluation.observed_inputs.excluded_surplus_kwh, 2);
  assert.equal(evaluation.capacity, 3);
});

function resourceRuntime(start, end) {
  return {
    caseManifest: { measurement_window: { start, end } },
    contexts: [{
      context_id: 'resource:test',
      context_type: 'resource_model',
      context_hash: HASH(3),
      values: { annual_ac_kwh: 365 },
    }],
    parameters: { unit: 'ENERGY_CLAIM_UNIT', value_path: 'values.annual_ac_kwh' },
  };
}

test('resource context capacity scales annual context to the measurement window', () => {
  const evaluation = calculator('RESOURCE_CONTEXT_CAPACITY').evaluate(
    resourceRuntime('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
  );
  assert.equal(evaluation.capacity, 1);
});

test('resource context capacity rejects a zero-length measurement window', () => {
  assert.throws(
    () => calculator('RESOURCE_CONTEXT_CAPACITY').evaluate(
      resourceRuntime('2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
    ),
    /positive case measurement window/,
  );
});

// --- Decision identity hashes (decision.js) ---------------------------------

async function admittedDecision(overrides = {}) {
  const gate = await buildConstraintEvaluation({
    calculator_id: 'MIN_PROVENANCE',
    calculator_version: '1.0.0',
    constraint_class: 'ADMISSION_GATE',
    policy_rule_id: 'energy.minimum-provenance.v1',
    status: 'PASS',
    unit: null,
    quantity_decimals: null,
    capacity: null,
    input_refs: [HASH(2)],
    observed_inputs: { observed: 'L2', required: 'L2' },
    parameters: { minimum: 'L2' },
    assumptions: [],
    warnings: [],
    explanation: 'Provenance meets the minimum.',
    boundary: 'Assurance classification is not legal ownership.',
  });
  const ceiling = await buildConstraintEvaluation({
    calculator_id: 'EVIDENCE_BACKED_CAPACITY',
    calculator_version: '1.0.0',
    constraint_class: 'QUANTITY_CEILING',
    policy_rule_id: 'energy.evidence_backed_capacity.v1',
    status: 'PASS',
    unit: 'ENERGY_CLAIM_UNIT',
    quantity_decimals: 6,
    capacity: 10,
    input_refs: [HASH(2)],
    observed_inputs: { capacity: 10 },
    parameters: {},
    assumptions: [],
    warnings: [],
    explanation: 'EVIDENCE_BACKED_CAPACITY permits 10.',
    boundary: 'Declared research capacity only.',
  });
  return {
    case_id: 'TEST-001',
    case_hash: HASH(4),
    policy_id: 'ENERGY-CASE-PILOT-005',
    policy_version: '1.0.0',
    policy_manifest_hash: HASH(1),
    evidence_hashes: [HASH(2)],
    context_refs: [],
    admission: { result: 'PASS', evaluations: [gate], blocking_rules: [] },
    capacity: {
      evaluated: true,
      unit: 'ENERGY_CLAIM_UNIT',
      quantity_decimals: 6,
      evaluations: [ceiling],
      admitted_maximum: 10,
      binding_constraints: ['EVIDENCE_BACKED_CAPACITY'],
    },
    decision: 'ADMIT_WITH_LIMIT',
    warnings: [],
    boundary: 'Research decision under declared inputs; not legal issuance authority.',
    ...overrides,
  };
}

test('an optional case hash is preserved in the decision identity when present', async () => {
  const withHash = await buildDecisionResult(await admittedDecision());
  const withoutHash = await buildDecisionResult(await admittedDecision({ case_hash: null }));
  assert.equal(withHash.case_hash, HASH(4));
  assert.equal(withoutHash.case_hash, null);
  assert.notEqual(withHash.decision_id, withoutHash.decision_id);
});

test('a missing required policy manifest hash is rejected, not silently nulled', async () => {
  await assert.rejects(
    async () => buildDecisionResult(await admittedDecision({ policy_manifest_hash: null })),
    /policy_manifest_hash is required/,
  );
});
