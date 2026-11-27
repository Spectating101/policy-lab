import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateApplication, verifyApplicationAssessment, createApplicationRegistry,
  wholeQuantity } from '../src/index.js';
import { applicationRegistry, defaultPolicy, fictionalEvidence } from '../../../applications/crypto-lab/modules.js';

const base = (applicationId = 'community-rewards') => ({ registry: applicationRegistry,
  policy: defaultPolicy(applicationId),
  evidence: fictionalEvidence({ applicationId, eventId: 'event-001', subject: 'member:alice', inputs: 8, accepted: true }),
  request: { subject: 'member:alice', quantity: 12 }, evaluated_at: '2026-11-16T00:00:00Z' });

test('community and energy use the existing decision and receipt schemas through one foundation', async () => {
  for (const id of ['community-rewards', 'energy-units']) {
    const input = base(id); input.request.quantity = 6;
    const result = await evaluateApplication(input);
    assert.equal(result.decision.schema, 'solarpunk.constraint.decision_result.v1');
    assert.equal(result.receipt.schema, 'solarpunk.constraint.decision_receipt.v1');
    assert.equal(result.decision.decision, 'ADMIT_WITH_LIMIT');
    assert.equal(result.decision.capacity.admitted_maximum, 6);
    assert.equal(result.decision.capacity.unit, 'PLT');
    assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(result)), applicationRegistry), true);
  }
});

test('the foundation can run a third module that allocates inventory instead of tokens or energy', async () => {
  const registry = createApplicationRegistry([{ id: 'inventory', version: '1.0.0', assess({ evidence }) {
    return { entitlement: wholeQuantity(evidence.facts.stock, 'stock'), checks: [
      { id: 'available', pass: evidence.facts.stock > 0, explanation: 'Stock must be available.' },
    ] };
  } }]);
  const input = base();
  input.registry = registry;
  Object.assign(input.policy, { application_id: 'inventory', output_unit: 'widgets' });
  Object.assign(input.evidence, { application_id: 'inventory', facts: { stock: 20 } });
  const result = await evaluateApplication(input);
  assert.equal(result.decision.capacity.unit, 'widgets');
  assert.equal(result.decision.capacity.admitted_maximum, 12);
});

test('requests beyond evidence or policy are blocked rather than silently clipped', async () => {
  const input = base(); input.request.quantity = 17;
  let result = await evaluateApplication(input);
  assert.equal(result.decision.decision, 'BLOCKED');
  assert.equal(result.decision.capacity.evaluated, false);
  assert.equal(result.allowable_quantity, 16);
  input.request.quantity = 12; input.policy.max_per_action = 10;
  result = await evaluateApplication(input);
  assert.equal(result.decision.decision, 'BLOCKED');
  assert.equal(result.allowable_quantity, 10);
});

test('rejected source, disabled policy and recipient substitution block admission', async () => {
  for (const mutate of [
    (x) => { x.evidence.facts.reviewer_accepted = false; },
    (x) => { x.policy.enabled = false; },
    (x) => { x.request.subject = 'member:mallory'; },
  ]) {
    const input = base(); mutate(input);
    const result = await evaluateApplication(input);
    assert.equal(result.decision.decision, 'BLOCKED');
    assert.ok(result.receipt.blocking_rules.length);
  }
});

test('identities are deterministic across JSON key ordering and retain all binding ceilings', async () => {
  const input = base(); input.evidence.facts.accepted_tasks = 6; input.policy.max_per_action = 12;
  const first = await evaluateApplication(input);
  const second = await evaluateApplication({ ...input,
    request: { quantity: 12, subject: 'member:alice' } });
  assert.deepEqual(first, second);
  assert.equal(first.decision.capacity.binding_constraints.length, 3);
});

test('a change to inputs, policy or requested quantity changes the decision identity', async () => {
  const first = await evaluateApplication(base());
  for (const mutate of [
    (x) => { x.evidence.facts.accepted_tasks = 9; },
    (x) => { x.policy.version = '2'; },
    (x) => { x.request.quantity = 11; },
  ]) {
    const input = base(); mutate(input);
    assert.notEqual((await evaluateApplication(input)).decision.decision_id, first.decision.decision_id);
  }
});

test('event identity survives changed policy versions, amounts, recipients and evidence bytes', async () => {
  const first = await evaluateApplication(base());
  const input = base(); input.policy.version = '2'; input.request.quantity = 2;
  input.evidence.subject = 'member:bob'; input.request.subject = 'member:bob'; input.evidence.note = 'repackaged';
  const second = await evaluateApplication(input);
  assert.equal(first.event_key, second.event_key);
  assert.notEqual(first.decision.decision_id, second.decision.decision_id);
});

test('verification re-executes rules and rejects altered decisions, snapshots, identity and receipts', async () => {
  const source = await evaluateApplication(base());
  for (const mutate of [
    (x) => { x.decision.capacity.admitted_maximum = 900; },
    (x) => { x.evidence.facts.accepted_tasks = 999; },
    (x) => { x.event_key = '0'.repeat(64); },
    (x) => { x.receipt.result = 'BLOCKED'; },
    (x) => { x.entitlement = 999; },
  ]) {
    const result = structuredClone(source); mutate(result);
    await assert.rejects(verifyApplicationAssessment(result, applicationRegistry), /does not reproduce/);
  }
});

test('fractional, coerced, non-finite, zero and unsafe issuance quantities fail closed', async () => {
  for (const quantity of [1.5, '12', true, null, 0, -1, NaN, Infinity, 1_000_000_001]) {
    const input = base(); input.request.quantity = quantity;
    await assert.rejects(evaluateApplication(input));
  }
  const input = base(); input.policy.parameters.units_per_input = 1_000_000_000;
  await assert.rejects(evaluateApplication(input), /calculated entitlement/);
});

test('module identities, versions and evidence schemas must match explicitly', async () => {
  for (const mutate of [
    (x) => { x.policy.application_id = 'unknown'; },
    (x) => { x.policy.adapter_version = '2'; },
    (x) => { x.evidence.application_id = 'energy-units'; },
    (x) => { x.evidence.schema = 'unknown'; },
    (x) => { x.evidence.facts.reviewer_accepted = 'true'; },
  ]) {
    const input = base(); mutate(input);
    await assert.rejects(evaluateApplication(input));
  }
});

test('a caller cannot change retained snapshots after evaluation', async () => {
  const input = base(); const result = await evaluateApplication(input);
  input.policy.max_per_action = 900; input.evidence.facts.accepted_tasks = 999;
  assert.equal(result.policy.max_per_action, 50);
  assert.equal(result.evidence.facts.accepted_tasks, 8);
  assert.equal(await verifyApplicationAssessment(result, applicationRegistry), true);
});

test('unsupported JSON, prototype keys, cycles and duplicate modules are refused', async () => {
  for (const extra of [undefined, () => 1, new Date(), 1n]) {
    const input = base(); input.evidence.extra = extra;
    await assert.rejects(evaluateApplication(input), /plain JSON/);
  }
  const input = base(); input.evidence = JSON.parse(JSON.stringify(input.evidence).replace('"facts":', '"__proto__":{},"facts":'));
  await assert.rejects(evaluateApplication(input), /unsupported input key/);
  const cyclic = base(); cyclic.evidence.extra = cyclic.evidence;
  await assert.rejects(evaluateApplication(cyclic), /nesting/);
  const module = { id: 'duplicate', version: '1', assess() {} };
  assert.throws(() => createApplicationRegistry([module, module]), /duplicate application/);
});
