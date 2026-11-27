#!/usr/bin/env node
/** Promote a LOCAL Hardhat simulation to a source-aware PLRS-3 review result.
 * The original physical meter/source rights are NOT verified.
 */
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(root,'docs/product/spk_reference_v3');
const digest=x=>createHash('sha256').update(x).digest('hex');
const check=(ok,msg)=>{if(!ok)throw Error('PLRS-3 packaging: '+msg)};
const raw=await readFile(path.join(dir,'FROZEN_PROTOCOL.json'));
const p=JSON.parse(raw);
const result=JSON.parse(await readFile(path.join(root,'dist/research/plrs-v3/RESULTS.json')));
check(p.schema==='policylab.plrs3_source_authority_reference.v1','unrecognized frozen protocol');
check(result.schema==='policylab.source_authority_spk_reference_v3_run.v1','unrecognized run');
check(result.protocol_sha256===digest(raw),'frozen protocol hash mismatch');
check(result.local_hardhat_only&&result.legacy_spk_code_unchanged&&
 !result.legal_issuance_approved&&!result.physical_energy_delivered&&
 !result.third_party_meter_attestation_verified&&!result.source_identity_independently_verified,
 'cannot claim physical/regulated assurance');
check(result.observations.length===23&&result.observations.every(x=>x.status==='PASS'),
 '23 mandatory scenarios not all exercised');
const obs=Object.fromEntries(result.observations.map(x=>[x.id,x]));
check(Object.keys(obs).length===23,'duplicate case');
const required=['NO_LEGACY_MINT_SURFACE','V3_SOURCE_BOUND_SIMULATED_MINT_PAYMENT_REDEMPTION',
 'KNOWN_ACTIVE_CLAIM_REQUIRED','EXECUTOR_MUST_BE_AUTHORIZED',
 'DUAL_INDEPENDENT_ROLE_SIGNATURES','TIME_GATES_CLOSED_AND_UNEXPIRED',
 'PERMIT_FIELD_TAMPER_REJECTED','CLAIM_SUBJECT_AND_EVIDENCE_HASH_MATCH',
 'CUMULATIVE_CLAIM_ALLOWANCE_AND_DOUBLE_SPEND','WHOLE_UNIT_CONSERVATIVE_MAPPING',
 'VERSION_AND_DISPUTE_DISABLE_ISSUANCE','ROLE_ROTATION_AND_PAUSE',
 'CROSS_CONTRACT_DOMAIN_REPLAY_REFUSED','OPEN_SIGNER_COLLUSION_AND_PHYSICAL_SOURCE_TRUST',
 'SOURCE_REGISTRATION_AUTHORIZATION','UNREGISTERED_SOURCE_REJECTED',
 'SOURCE_KEY_BOUND_NOT_GENERIC_METER_ROLE','REVOCATION_AND_NONREUSABLE_SOURCE_ID',
 'SOURCE_AUTHORIZATION_EXPIRY','SOURCE_MEASUREMENT_WINDOW_COVERAGE',
 'SOURCE_IDENTITY_AND_DOCUMENT_HASH_BINDING','SOURCE_BENEFICIARY_EXACT_MATCH',
 'OPEN_GOVERNANCE_FABRICATED_SOURCE'];
for(const x of required)check(obs[x],'missing frozen control '+x);
const m=obs.V3_SOURCE_BOUND_SIMULATED_MINT_PAYMENT_REDEMPTION;
check(m.simulation_mint_kwh===p.sample.claim_units&&m.producer_after_fee_spk==='125.874'&&
 m.invoice_spk==='25'&&m.shortfall_kwh==='8'&&m.eip712_matches_ethers_reference,
 'local accounting differs from prior reference');
check(obs.OPEN_GOVERNANCE_FABRICATED_SOURCE.still_possible===true&&
 obs.OPEN_SIGNER_COLLUSION_AND_PHYSICAL_SOURCE_TRUST.still_possible===true&&
 result.decision.production_or_migration==='NO_GO',
 'fail-open claims about false paperwork');
await writeFile(path.join(dir,'RESULTS.json'),JSON.stringify(result,null,2)+'\n');
const report=`# PLRS-3 — declared meter-source authority reference

**Reference verdict: on-chain source declaration checks pass. Independently verified meter/custody/rights: NOT ESTABLISHED. Production: NO-GO.**

Pre-scored test contract: [FROZEN_PROTOCOL.json](FROZEN_PROTOCOL.json) (committed separately as \`4ef7ceb29d17503e29842258782308d54ce1bfb9\`). Run record: [RESULTS.json](RESULTS.json).

## Current owned software reference

This stage adds **MeterSourceAuthorityReferenceV3** and a distinct **SolarPunkSourceBoundReferenceV3** (symbol **SPK-SRC**, TEST ONLY). Both are standalone Hardhat lab contracts. Historic SPK and PLRS-2 / SPK-REF are preserved and unchanged.

Meter registration is a **registrar assertion** containing a source ID, meter-identity hash, paperwork commitment hash, authorized test-beneficiary, designated meter signing key, observation time coverage and authorization expiry. Separate registrar/revoker roles are not granted automatically to the owner. Source IDs are single-use; once revoked, they cannot be restored under the same ID. Events expose registration and revocation with commitment IDs but not source records.

SPK-SRC rechecks the existing active claim, PolicyRegistry manifest/version, registered decision ID, remaining issuance allowance and typed EIP-712 signatures. Its permit additionally commits the exact source ID, meter identity and authorization document hash. The meter signature must be from the **source-designated meter key**, not just any key with a global meter-signing role. Source expiry/revocation, date-window mismatch, claim-subject mismatch, tampered commitments, replay and conflicting identities cause rejection.

## Benchmark and fair comparison

- Existing TYN-001 L2 hypothetical fixture only: **126 research claim units**, conventionally mapped to **126 simulated kWh** on an explicitly artificial local basis.
- Test-only mint: **125.874 SPK-SRC** received after fee; existing SolarPunkCurrencySystem processes **25** network invoice tokens, **20** simulated kWh owed and **8** operator-declared shortfall.
- **23/23 test cases passed**, consisting of the 14 prior policy-bound conformance/attack scenarios and nine additional source-registry/identity/authorization controls. Passing vulnerability-reproduction tests **do not** mean the vulnerability is closed.
- The original external European source-reported **29.177 kWh grid export** remains L0 and blocked for SPK issuance. No real source was promoted into the L2 fixture.

## Unresolved trust and governance threats

**The source document and meter identity are merely registered hashes, not independently examined proof.** A malicious authorized source registrar can register fictitious paperwork and a false meter identity. Two approved signers can then jointly authorize a fictitious meter reading, and the contract will issue test tokens if the claim is otherwise valid. Both behaviors are intentionally exposed by the adversarial tests.

Address-level separation is not proof of different employees, corporate governance, real authorized operator/utility participation, secure key custody, genuine kWh measurements or legal certificate ownership. An admin can grant roles to coordinated actors or an authorized claim issuer can create an unsupported active claim. The contracts never verify a real meter's physical output.

These **two remaining OPEN assurance gaps** cannot be solved by adding another hash. Real adoption would require independently verifiable authorized custodian records, permission agreements, source-to-meter calibration identity, revocation services, signer organization governance and external audit. This prototype **does not** implement SPK v1's reserve/stabilization economics, actual physical settlement, on-chain rights issuance, mainnet deployment, or approved customer custody. Existing deployed coin issues remain unchanged.

## Reproduction (local only)

\`\`\`sh
npm run research:spk-v3:build
npm run research:spk-v3:test
\`\`\`

This creates an ignored local Hardhat run, checks 23 observed scenarios against the frozen protocol, and rebuilds these documents. It does not call a network RPC or move assets.

**Release gate:** reference engineering demonstrator, **NOT** a verified source-truth layer, energy security standard, financial product, production SPK upgrade or accredited gold standard.
`;
await writeFile(path.join(dir,'REPORT.md'),report);
console.log(JSON.stringify({count:result.observations.length,protocol_sha256:digest(raw),gate:result.decision},null,2));
