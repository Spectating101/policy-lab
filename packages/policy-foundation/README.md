# Policy Lab application foundation

Local prototype for composing domain modules with the existing constraint-core decision and receipt primitives. It is a workspace package, not an independently published or packed SDK.

The foundation accepts a versioned policy, application evidence and a requested action quantity. A registered domain module interprets its own facts and supplies admission checks and an entitlement. Common rules bind the subject, enforce the action limit and preserve the requested amount. Existing `buildConstraintEvaluation`, `buildDecisionResult` and `buildDecisionReceipt` create the outputs; their implementation and schemas are reused directly.

## Separation of responsibilities

| Layer | Responsibility | Example |
|---|---|---|
| Source adapter | Obtain and interpret permitted inputs | A local contribution record or energy export |
| Domain module | Explain what those facts support under application rules | Accepted tasks × configured reward rate |
| Foundation | Bind input identities, evaluate common gates and quantities, preserve receipts | Subject match, policy enabled, requested quantity within bounds |
| Execution adapter | Convert an admitted decision into a specific action | EIP-712 authorization for the local token |
| Execution system | Enforce its own authority and state constraints | ERC20 contract enforcing signer, event replay and lifetime issuance cap |

The crypto example contains community and energy modules. A separate test installs an inventory-allocation module that returns `widgets`, with no blockchain, energy or token assumptions.

## Minimal module

```js
import { createApplicationRegistry, evaluateApplication } from './src/index.js';

const registry = createApplicationRegistry([{
  id: 'my-application',
  version: '1.0.0',
  assess({ policy, evidence, request }) {
    // Validate domain-specific parameters and facts here.
    return {
      entitlement: 20,
      checks: [{ id: 'eligible', pass: true, explanation: 'The declared application condition is satisfied.' }],
    };
  },
}]);
```

Call `evaluateApplication` with that registry, a policy using `policylab.application_policy.v1`, evidence using `policylab.application_evidence.v1`, and `{subject, quantity}` as the request. Executable examples live in `applications/crypto-lab/modules.js` and `test/application.test.mjs`.

The v1 prototype uses whole quantities from 1 to 1,000,000,000; an entitlement may be zero. It refuses fractions and implicit string/boolean coercion. An excessive request is BLOCKED instead of silently reduced. Broader precision needs an explicitly versioned quantity interface.

Inputs are copied, validated as plain JSON and frozen before module evaluation. SHA-256 identities bind policy, evidence, request and module version. The event identity binds application and event ID independently of policy versions, recipients, amounts and re-encoded evidence. The execution adapter is responsible for actually consuming that identity.

`verifyApplicationAssessment` re-runs the registered module and common rules from the supplied snapshots, comparing the complete result and receipt. It does not merely accept a matching stored digest.

## Trust and versioning

Registered module code is trusted application logic. Its version label is not independent code attestation. Reproduction uses the installed implementation. Acceptance flags are domain inputs; their real-world legitimacy depends on the source adapter and the responsible authority. Snapshots include the supplied application facts, so exports need an appropriate audience when a future module handles private data.

The foundation itself does not mint assets, assume a reserve model, authorize a real-world claimant or impose a monetary design. An execution module must establish and enforce its own authorization and state requirements.

Run from the repository root using Node 22:

```sh
node --test packages/policy-foundation/test/application.test.mjs
npm run policy-lab:applications:test
```
