#!/usr/bin/env node
/** Canonicalize a completed LOCAL ONLY Hardhat reference test.
 * Important: pass all five intentional tests, INCLUDING bypass reproduction.
 * This is a reproducible engineering finding with explicit production NO-GO.
 */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const SOURCE=path.join(ROOT,'dist/research/plrs-v1/RESULTS.json');
const DEST=path.join(ROOT,'docs/product/spk_reference_v1');
const h=x=>createHash('sha256').update(x).digest('hex');
const ck=(v,m)=>{if(!v)throw Error('PLRS-1 release check: '+m)};
const bytes=await readFile(path.join(DEST,'FROZEN_PROTOCOL.json'));
const p=JSON.parse(bytes),r=JSON.parse(await readFile(SOURCE));
ck(p.schema==='policylab.spk_reference_benchmark.v1','frozen protocol mismatch');
ck(r.protocol_sha256===h(bytes),'result protocol hash mismatch');
ck(r.schema==='policylab.spk_reference_run.v1'&&
  r.scenario_type==='LOCAL_HARDHAT_SIMULATION_NOT_PHYSICAL_OR_MONETARY','not local simulated contract execution');
const e=p.independent_oracle_expected;
ck(r.policy_l0==='BLOCKED'&&r.policy_l0_max_claim_units===e.pilot_L0_admission &&
 r.synthetic_counterfactual_L2_decision==='ADMIT_WITH_LIMIT'&&
 r.synthetic_counterfactual_max_claim_units===e.pilot_L2_admission,'policy decision mismatch');
ck(r.real_v3_source_reported_export_kwh===29.177&&r.real_v3_issuance_allowed===false,
 'real historical L0 data was admitted');
ck(r.physical_meter_custody_authenticated===false&&r.certified_energy_issued===false&&
  r.mock_usdc_reserve===true,'unsafe issuance/custody claims');
ck(Array.isArray(r.observations)&&r.observations.length===5,'incomplete actual execution');
const found=Object.fromEntries(r.observations.map(o=>[o.id,o]));
ck(Object.keys(found).length===5,'duplicate case');
const real=found.L0_POLICY_REFUSAL,lab=found.LAB_SIMULATION_L2_MINT_PAYMENT_SHORTFALL,
 guard=found.FORGED_OR_EXPIRED_ATTESTATION_AND_QUANTITY_GATES,
 bypass=found.KNOWN_OPEN_LEGACY_PRIVILEGED_MINT_BYPASS,
 signer=found.KNOWN_OPEN_TRUSTED_ORACLE_ARBITRARY_SOURCE;
ck(real?.real_issuance_denied===true,'L0 scenario not refused');
ck(lab?.admitted_research_claim_units===e.pilot_L2_admission &&
 lab.spk_simulation_mint_input_whole_units===e.onchain_mint_input_integer_kwh &&
 lab.producer_after_fee_spk===e.recipient_spk_expected &&
 lab.invoice_settled_spk===e.network_invoice_spk &&
 lab.redemption_owed_kwh===e.redemption_spk &&
 lab.operator_declared_delivered_kwh===e.declared_delivery_kwh &&
 lab.recorded_shortfall_kwh===e.shortfall_kwh &&
 lab.physical_energy_delivered_verified===false &&
 lab.claim_registry_decision_binding_verified===true &&
 lab.separate_settlement_ledger_shortfall_kwh===e.shortfall_kwh &&
 lab.spk_mint_atomically_policy_bound===false,'local SPK or redemption arithmetic mismatch');
ck(guard?.inflated_127_blocked_offchain&&guard.unauthorized_signer_blocked_onchain&&
 guard.expired_attestation_blocked_onchain,'missing tested guards');
ck(bypass?.bypass_exists===true&&bypass.classified_as_security_gap===true,
 'privileged mint architecture issue not disclosed');
ck(signer?.bypass_exists===true&&signer.classified_as_security_gap===true,
 'operator signing trust gap not disclosed');
ck(r.release_gate?.engineering_reference_complete===true &&
 r.release_gate?.production_issuance_safe===false &&
 r.release_gate?.privileged_legacy_mint_path_open===true &&
 r.release_gate?.trusted_oracle_arbitrary_source_open===true,
 'failure to maintain production no-go');
const doc=[
 '# PLRS-1 — Policy Lab → SolarPunk Coin reference benchmark','',
 '**Result: ENGINEERING REFERENCE COMPLETED / REAL ISSUANCE NO-GO.**',
 '',
 'The frozen protocol was committed **before this execution**. Its scenarios',
 'reuse a familiar synthetic Policy Lab TYN-001 case and are NOT an independent holdout.',
 'No production chain, external operator, real energy deliveries or financial payments were used.',
 'MockUSDC collateral was only a local Hardhat mock; it does not prove backing.',
 '',
 '## Evidence → authorization → local simulation',
 '',
 '| Scenario | Policy Lab gate | Result |',
 '|---|---|---|',
 '| Historical European directional meter: 29.177 kWh reported export | L0 + no independently verified ownership/custody | **NO SPK issuance** |',
 '| Controlled fixture, original honest L0 | Pilot policy BLOCKED, ceiling 0 | **NO SPK issuance** |',
 '| Same controlled fixture, hypothetical L2 assurance *counterfactual* | Pilot policy admits **126 research claim units**, conditional | **126 locally simulated kWh** sent to existing SPK contract |',
 '',
 'The simulated unit mapping is explicitly **1 research ENERGY_CLAIM_UNIT = 1 whole kWh for the laboratory only**.',
 'This is not a legal conversion, real energy certificate, operator authorization or production SPK issuance.',
 '',
 '## Live Solidity operations in the local Hardhat test',
 '',
 '| Operation | Verified outcome |',
 '|---|---:|',
 '| Simulated mint input | 126 whole simulated kWh |',
 '| Recipient after 0.1% fee | **125.874 SPK** |',
 '| Mock network invoice settlement | **25 SPK** |',
 '| Simulated redemption obligation | **20 kWh** |',
 '| Operator-declared delivery (not metered) | **12 kWh** |',
 '| Recorded shortfall | **8 kWh** |',
 '| Separate PolicyRegistry/ClaimRegistry binding | Verified policy/evidence hash and 126 claim-unit ceiling |',
 '| Separate SettlementLedger | 20 issued, 12 covered, 8 shortfall (in research units) |',
 '| Atomic SPK ↔ ClaimRegistry enforcement | **Not implemented** |',
 '| Replay same source hash / invoice hash | Blocked |',
 '| Forged external oracle signer / expired attestation | Blocked |',
 '| Off-chain attempt to exceed Policy Lab 126-unit ceiling | Blocked by local bridge, NOT Solidity policy evaluator |',
 '',
 '## Critical weaknesses deliberately reproduced',
 '',
 '**GAP 1 — Legacy privileged mint:** an account with MINTER_ROLE can call',
 '`SolarPunkCoin.mintFromSurplus` without Policy Lab evidence, policy decisions or a signed surplus bundle.',
 'Hardhat successfully simulated such an unauthorized-*under-policy* 29-unit mint.',
 '',
 '**GAP 2 — Trusted oracle can sign arbitrary source:** MINTER_ROLE + ORACLE_ROLE',
 'can together authorize an attestation for a fabricated/unsupported 29-unit source',
 'because `mintFromSurplusAttestation` verifies an oracle key and replay guards,',
 '**not Policy Lab decision identity, evidence custody, policy manifest, or legal scheme approval**.',
 '',
 'These two intentionally passing adversarial tests represent **UNRESOLVED SECURITY/ARCHITECTURAL LIMITATIONS**.',
 'The local JavaScript bridge binds to actual research policy IDs and source hashes',
 'only when callers use that bridge; the contract has no universal enforcement of it.',
 '',
 '## Decision and credible next steps',
 '',
 '- Do not merge, redeploy or use current SPK for issuance based on Policy Lab results.',
 '- For a *new versioned experimental deployment*, consider a contract-level permit',
 '  tied to policy/decision/evidence identity and an allowed quantity; revoke the legacy mint surface',
 '  or restrict it to a separately marked migration-only role. That is a future reviewed contract',
 '  change, not an authorized live modification.',
 '- Require independent operator/meter identity and custody, legal energy entitlement, auditable',
 '  source→permit signers, reserve and redemption treatment, tests and a formal security review.',
 '- The settlement contract tracks an **operator-declared** delivery/shortfall; it does not',
 '  independently enforce real physical electricity delivery.',
 '',
 '## Reproduction',
 '',
 '```sh',
 'npm run research:spk-reference:build',
 'npm run research:spk-reference:test',
 '```',
 '',
 'Read [FROZEN_PROTOCOL.json](FROZEN_PROTOCOL.json) and [RESULTS.json](RESULTS.json).',
 'Five Hardhat reference tests, including the two intentionally demonstrated gaps,',
 'must all pass. The local run uses only in-process Hardhat and deterministic test accounts.',
 ''
].join('\n');
await mkdir(DEST,{recursive:true});
await writeFile(path.join(DEST,'RESULTS.json'),JSON.stringify(r,null,2)+'\n');
await writeFile(path.join(DEST,'REPORT.md'),doc);
process.stdout.write(JSON.stringify({protocol_sha256:h(bytes),result_sha256:h(Buffer.from(JSON.stringify(r,null,2)+'\n')),
 cases:r.observations.map(o=>o.id),release_gate:r.release_gate},null,2)+'\n');
