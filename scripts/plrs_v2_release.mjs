#!/usr/bin/env node
/** PLRS-2 local reference package. Validates pre-committed oracle and exposed trust limitations. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const OUT=path.join(ROOT,'docs/product/spk_reference_v2');
const sha=x=>createHash('sha256').update(x).digest('hex');
const ck=(v,m)=>{if(!v)throw Error('PLRS-2 reference release: '+m)};
const protoBytes=await readFile(path.join(OUT,'FROZEN_PROTOCOL.json'));
const protocol=JSON.parse(protoBytes);
const result=JSON.parse(await readFile(path.join(ROOT,'dist/research/plrs-v2/RESULTS.json')));
ck(protocol.schema==='policylab.policy_bound_spk_v2_reference.v1','expected frozen source protocol');
ck(result.schema==='policylab.policy_bound_spk_reference_v2_run.v1','invalid runner result');
ck(result.protocol_sha256===sha(protoBytes),'protocol hash mismatch');
ck(result.local_hardhat_only && result.test_only_token_symbol==='SPK-REF' &&
 result.legacy_spk_code_unchanged && result.third_party_meter_attestation_verified===false,
 'not safe to package as test-only');
ck(result.onchain_claim_binding_tested && result.observations.length===14 &&
 result.observations.every(x=>x.status==='PASS'),'incomplete reference tests');
const details=Object.fromEntries(result.observations.map(x=>[x.id,x]));
ck(Object.keys(details).length===14,'duplicated suite item');
const m=details.V2_BOUND_SIMULATED_MINT_PAYMENT_REDEMPTION;
ck(m?.simulation_mint_kwh===protocol.assumptions.claim_admitted &&
 m.producer_after_fee_spk===protocol.assumptions.mint_recipient_net_spk &&
 m.invoice_spk===protocol.assumptions.invoice_spk &&
 m.shortfall_kwh===protocol.assumptions.shortfall_kwh &&
 m.eip712_matches_ethers_reference===true,'observed mint/settlement mismatch');
for(const id of ['NO_LEGACY_MINT_SURFACE','KNOWN_ACTIVE_CLAIM_REQUIRED',
 'EXECUTOR_MUST_BE_AUTHORIZED','DUAL_INDEPENDENT_ROLE_SIGNATURES',
 'TIME_GATES_CLOSED_AND_UNEXPIRED','PERMIT_FIELD_TAMPER_REJECTED',
 'CLAIM_SUBJECT_AND_EVIDENCE_HASH_MATCH','CUMULATIVE_CLAIM_ALLOWANCE_AND_DOUBLE_SPEND',
 'WHOLE_UNIT_CONSERVATIVE_MAPPING','VERSION_AND_DISPUTE_DISABLE_ISSUANCE',
 'ROLE_ROTATION_AND_PAUSE','CROSS_CONTRACT_DOMAIN_REPLAY_REFUSED',
 'OPEN_SIGNER_COLLUSION_AND_PHYSICAL_SOURCE_TRUST']){
 ck(details[id],'missing mandatory scenario '+id);
}
ck(details.OPEN_SIGNER_COLLUSION_AND_PHYSICAL_SOURCE_TRUST.still_possible===true &&
 result.authorized_source_signers_can_collude && result.production_or_migration!=='APPROVED',
 'reported assurances overstate what signatures prove');
ck(result.decision.production_or_migration==='NO_GO' &&
 result.prior_deployed_spk_v1_bypasses_remain_unfixed &&
 !result.physical_energy_delivered && !result.legal_issuance_approved,
 'release must stay NO-GO');

const report=[
 '# PLRS-2 — SPK policy-bound issuance, local reference result','',
 '**Decision: new local contract issue path enforced for tested invariants; deployment/real SPK migration NO-GO.**',
 '',
 'Protocol expected cases and numeric results were committed **before implementation**.',
 'No Sepolia/mainnet calls, old-SPK modifications, commercial balances, real energy,',
 'meter signatures or independently accredited meter custody were present.',
 '',
 '## Current contribution',
 '',
 'A separate `SolarPunkPolicyBoundReferenceV2.sol` implements a test-only ERC-20',
 'named **SolarPunk Policy-Bound Reference (TEST ONLY)**, symbol **SPK-REF**.',
 'This is **not** a migration of the original SPK and is **not** equivalent to',
 'its complete reserve, oracle, grid-stress, PI stabilization or treasury economics.',
 '',
 '### Sole new local mint route',
 '',
 '1. A pre-existing active PolicyRegistry manifest and ClaimRegistry claim match the',
 '   research policy ID, version, evidence hash, subject, quantities and 6-decimal unit convention.',
 '2. A separate `DECISION_REGISTRAR_ROLE` binds one Policy Lab decision ID to that claim',
 '   on-chain, once. This prevents subsequent mint permits from silently changing that decision.',
 '   It does **not** independently recompute Policy Lab or verify registrar truth.',
 '3. A typed EIP-712 signed permit includes **claim ID, decision ID, original evidence ID,',
 '   policy ID/hash, source hash, bounded issued quantity, time window and recipient**.',
 '   The digest includes current chain ID and verifying contract address.',
 '4. Two **distinct** policy and meter signers (separately role-authorized) must',
 '   both sign the *same* permit; executor cannot mint without them.',
 '5. The contract rechecks the on-chain active claim, active policy/version, claim-to-decision',
 '   anchor, recipient and cumulative allowance. It rejects reuse of a source hash and',
 '   permits only whole test kWh units (1,000,000 six-decimal research units).',
 '6. No `mintFromSurplus`, `ownerMint` or any alternate privileged mint method exists',
 '   in the **new** reference token. Pausing and role revocation stop the new mint path.',
 '',
 '## Recorded local economic/accounting exercise',
 '',
 '| Operation | Actual local result |',
 '|---|---:|',
 '| Hypothetical Policy Lab counterfactual admitted | 126 research claim units |',
 '| Authorized test-only EIP-712 permit | 126 whole simulated kWh |',
 '| Recipient after 10 bp fee | **125.874 SPK-REF** |',
 '| Treasury half of fee | 0.063 SPK-REF |',
 '| Stability recipient half of fee | 0.063 SPK-REF |',
 '| Existing `SolarPunkCurrencySystem` invoice | **25 SPK-REF** |',
 '| Existing currency contract redemption | 20 simulated kWh owed |',
 '| Operator-declared delivery | 12 simulated kWh |',
 '| Shortfall booked | **8 simulated kWh** |',
 '',
 'The on-chain claim and currency interfaces now interoperate **in the same mint transaction**',
 'as a policy/quantity read-and-check, replacing PLRS-1\'s voluntary-only off-chain mint ceiling.',
 'The old original SPK still has the prior bypasses; no existing network was migrated.',
 '',
 '## Negative / adversarial controls',
 '',
 'All **14/14 new tests** passed, including intentional isolation tests for legacy function',
 'absence, executor privilege, wrong signer or matching signer, expiries, forged signed fields,',
 'wrong claim subject, unregistered decision, cumulative over-issue, fractional quantity,',
 'disabled/updated policy, disputed claim, paused issuance, revoked roles and cross-contract replay.',
 '',
 '**Open remaining attack:** an authorized decision registrar and the two approved signing',
 'actors can jointly authorize a made-up meter source. A sample test explicitly',
 'shows how an invented source hash still obtains test tokens when both trusted',
 'signers approve an otherwise valid registered claim. No smart contract can independently',
 'establish a real meter reading, source custody, operator authority or energy ownership.',
 'Governance can also reassign roles and manipulate the registry. This is a trust model,',
 'not a formally verified proof that all signatures reflect genuine facts.',
 '',
 '## Additional limits',
 '',
 '- The new `SPK-REF` token has **no reserve custody**, revenue-grade verification,',
 '  warranty of physical delivery, legal certificate or real economic redemption.',
 '- Its compatibility redemption functions only satisfy the old CurrencySystem interface;',
 '  recorded delivered energy is an operator declaration, not measured grid delivery.',
 '- Contract has not been independently audited, formally verified or tested under',
 '  adversarial mainnet conditions, real ERC-20 reserve assets or production governance.',
 '- Cryptographic role separation at address level does **not** prove different people',
 '  or organizational independence.',
 '- Frozen 126-unit TYN counterfactual is a familiar fixture, not an empirical gold-standard',
 '  measurement; 1 claim unit = 1 simulated kWh remains **explicitly artificial**.',
 '',
 '## Reproduce locally',
 '',
 '```sh',
 'npm run research:spk-v2:build',
 'npm run research:spk-v2:test',
 '```',
 '',
 'Run emits [RESULTS.json](RESULTS.json), verifies the frozen protocol SHA and all',
 'mandatory observations, then regenerates this report from the local Hardhat test.',
 '',
 '**Next release gate:** independently assess governance and custody; design audited role',
 'rotation and source sign-off; test contract migration/reserve backing/real settlement',
 'under approval. No public launch, contract deployment or real token issuance.',
 ''
].join('\n');
await mkdir(OUT,{recursive:true});
await writeFile(path.join(OUT,'RESULTS.json'),JSON.stringify(result,null,2)+'\n');
await writeFile(path.join(OUT,'REPORT.md'),report);
process.stdout.write(JSON.stringify({protocol_sha256:sha(protoBytes),observations:result.observations.length,
 status:result.decision,simulation:m},null,2)+'\n');
