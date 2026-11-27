import { APPLICATION_POLICY_SCHEMA, APPLICATION_EVIDENCE_SCHEMA, createApplicationRegistry,
  wholeQuantity } from '../../packages/policy-foundation/src/index.js';

function moduleFor(id, inputField, acceptanceField, explanation) {
  return { id, version: '1.0.0', assess({ policy, evidence }) {
    const inputs = wholeQuantity(evidence.facts[inputField], `facts.${inputField}`, { zero: true });
    const rate = wholeQuantity(policy.parameters.units_per_input, 'parameters.units_per_input');
    const entitlement = wholeQuantity(inputs * rate, 'calculated entitlement', { zero: true });
    if (typeof evidence.facts[acceptanceField] !== 'boolean') throw new Error(`facts.${acceptanceField} must be boolean`);
    return { entitlement, checks: [{ id: 'accepted-input', pass: evidence.facts[acceptanceField], explanation }] };
  } };
}

export const APPLICATIONS = Object.freeze([
  { id: 'community-rewards', title: 'Community rewards', inputField: 'accepted_tasks',
    acceptanceField: 'reviewer_accepted', inputLabel: 'Contributions in the fictional record',
    acceptanceLabel: 'Fictional contribution review accepted', defaultInputs: 8, defaultRate: 2,
    description: 'A contribution record becomes a bounded reward allocation.' },
  { id: 'energy-units', title: 'Energy units', inputField: 'export_kwh',
    acceptanceField: 'operator_accepted', inputLabel: 'Whole exported kWh in the fictional record',
    acceptanceLabel: 'Fictional operator record accepted', defaultInputs: 12, defaultRate: 1,
    description: 'An operator-declared energy record becomes a bounded lab allocation.' },
]);

export const applicationRegistry = createApplicationRegistry([
  moduleFor('community-rewards', 'accepted_tasks', 'reviewer_accepted', 'The fictional contribution review must be accepted.'),
  moduleFor('energy-units', 'export_kwh', 'operator_accepted', 'The fictional operator record must be accepted; this is not meter authentication.'),
]);

export function defaultPolicy(id) {
  const application = APPLICATIONS.find((item) => item.id === id);
  if (!application) throw new Error('unknown application');
  return { schema: APPLICATION_POLICY_SCHEMA, id: `${id}-example`, version: '1',
    application_id: id, adapter_version: '1.0.0', output_unit: 'PLT',
    max_per_action: 50, enabled: true, parameters: { units_per_input: application.defaultRate } };
}

export function fictionalEvidence({ applicationId, eventId, subject, inputs, accepted }) {
  const application = APPLICATIONS.find((item) => item.id === applicationId);
  if (!application) throw new Error('unknown application');
  return { schema: APPLICATION_EVIDENCE_SCHEMA, application_id: applicationId,
    event_id: eventId, subject, source_kind: 'fictional-local-example',
    facts: { [application.inputField]: inputs, [application.acceptanceField]: accepted } };
}

