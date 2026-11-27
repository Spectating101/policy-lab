// SPK mint v4 attestor: decide whether to sign a MintPermit, at which evidence level, and build it.
//
// An attestor signs only when nothing blocks or holds the claim:
//   REFUSE  the readiness checks found a contradiction (status BLOCK)
//   HOLD    a free context check flagged it, or a readiness check is not clearly passing
//   SIGN    level 1 without an independent record, level 2 with a matching record,
//           level 3 when the site's meter is also one the claimant does not control.
// Several independent attestors run this same deterministic decision and each signs separately;
// the contract mints only with `threshold` distinct signatures.
import { AbiCoder, keccak256 } from 'ethers';

const DAY_MS = 86_400_000;
const BASIS_BITS = { generation: 1, export: 2, self_consumption: 4 };
const CORE_CHECKS = ['CLAIM_WITHIN_FILE', 'NOT_CLAIMED_ELSEWHERE', 'PHYSICALLY_POSSIBLE', 'SITE_RECORDS'];

/**
 * @param {object} readiness result of assessClaimReadiness
 * @param {Array} contextChecks results from contextChecks.js / fleetScreen (status PASS | HOLD | NOT_APPLICABLE)
 * @param {object} site { maxEvidenceLevel = 2, controlledMeter = false }
 */
export function decide(readiness, contextChecks = [], { maxEvidenceLevel = 2, controlledMeter = false } = {}) {
  if (readiness.status === 'BLOCK') {
    return { decision: 'REFUSE', level: 0, reasons: readiness.checks.filter((c) => c.status === 'BLOCK').map((c) => `${c.id}: ${c.explanation}`) };
  }
  const held = contextChecks.filter((c) => c.status === 'HOLD');
  if (held.length) return { decision: 'HOLD', level: 0, reasons: held.map((c) => `${c.id}: ${c.explanation}`) };
  const byId = Object.fromEntries(readiness.checks.map((c) => [c.id, c]));
  const unclear = CORE_CHECKS.filter((id) => byId[id]?.status !== 'PASS');
  if (unclear.length) return { decision: 'HOLD', level: 0, reasons: unclear.map((id) => `${id}: ${byId[id]?.status ?? 'missing'}`) };
  const record = byId.MATCHES_INDEPENDENT_RECORD?.status;
  let level;
  if (record === 'PASS') level = controlledMeter ? 3 : 2;
  else if (record === 'MISSING_EVIDENCE') level = 1;
  else return { decision: 'HOLD', level: 0, reasons: [`MATCHES_INDEPENDENT_RECORD: ${record}`] };
  level = Math.min(level, maxEvidenceLevel);
  if (level < 1) return { decision: 'HOLD', level: 0, reasons: ['the site is not allowed to mint'] };
  return { decision: 'SIGN', level, reasons: [] };
}

/** Whole UTC days covered by a claim period: [floor(start), floor(end)). Consecutive periods never share a day. */
export function claimDays(periodStart, periodEnd) {
  const startDay = Math.floor(Date.parse(periodStart) / DAY_MS);
  const endDay = Math.floor(Date.parse(periodEnd) / DAY_MS);
  if (!(endDay > startDay)) throw new Error('a mintable claim must cover at least one whole UTC day');
  return { startDay, endDay };
}

/** The contract's issuance formula, in SPK base units (1e18 per kWh): energyWh x 1e15 x factor / 1e6, rounded down. */
export function quoteSpk(energyWh, factorPpm) {
  return (BigInt(energyWh) * 10n ** 15n * BigInt(factorPpm)) / 1_000_000n;
}

export const DEFAULT_MINT_FACTORS_PPM = Object.freeze({ 1: 800_000, 2: 952_380, 3: 952_380 });

/** Build the MintPermit an attestor signs for a SIGN decision. */
export function buildMintPermit({ readiness, decision, siteId, recipient, policyVersion = 1, deadline }) {
  if (decision.decision !== 'SIGN') throw new Error(`cannot build a permit for a ${decision.decision} decision`);
  const { startDay, endDay } = claimDays(readiness.claim.period_start, readiness.claim.period_end);
  const basis = BASIS_BITS[readiness.claim.basis];
  if (!basis) throw new Error(`unknown basis ${readiness.claim.basis}`);
  const readinessId = `0x${readiness.readiness_id}`;
  const energyWh = BigInt(Math.floor(readiness.claim.kwh * 1000));
  // Deterministic nonce: the same readiness decision can be minted at most once.
  const nonce = keccak256(AbiCoder.defaultAbiCoder().encode(['bytes32', 'bytes32', 'uint32', 'uint32'], [siteId, readinessId, startDay, endDay]));
  return { siteId, startDay, endDay, basis, energyWh, evidenceLevel: decision.level, readinessId, policyVersion, recipient, deadline, nonce };
}
