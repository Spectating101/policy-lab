/** Readiness-gated SPK minting: the oracle signs only after Policy Lab says PASS.
 *
 * Flow: interval CSV + claim request -> normalize -> claim readiness (five checks,
 * with every earlier gated SPK mint for the same site added as an "other claim")
 * -> only on PASS: a source commitment for the oracle to sign and the minter to submit.
 *
 * What this closes:
 *  - The operator cycle used to sign a fabricated bundle (buildCycleBundle). Here the
 *    oracle has nothing to sign unless a real file passes the readiness checks.
 *  - The contract only refuses an identical source hash. Two overlapping files would
 *    otherwise mint the same energy twice; the mint ledger makes each earlier mint a
 *    declared claim on that energy, so NOT_CLAIMED_ELSEWHERE blocks the second one.
 *
 * What it does not change: SolarPunkCoin still trusts any key holding ORACLE_ROLE, and
 * the privileged unsigned mintFromSurplus path still exists on chain. The gate binds
 * honest operators; it cannot bind a dishonest key holder (spk_v2_gated_mint.js closes
 * both gaps on the local policy-bound reference token). Testnet/local research only:
 * evidence stays L0 (declared, not authenticated), and no real energy right is created.
 */
import {
  assessClaimReadiness,
  buildEvidenceEnvelope,
  normalizeGenericCsv,
  stableStringify,
} from '../../packages/constraint-core/src/index.js';

export const GATED_SOURCE_SCHEMA = 'policylab.spk_readiness_gated_source.v1';
export const GATED_MINT_SCHEMA = 'policylab.spk_readiness_gated_mint.v1';
export const LEDGER_SCHEME = 'SPK readiness-gated mint';

function fail(condition, message) {
  if (!condition) throw new Error(`SPK readiness gate: ${message}`);
}

function siteIdentity(intervals) {
  const ids = new Set(intervals.map((row) => stableStringify([row.meter_id ?? null, row.site_id ?? null])));
  fail(ids.size === 1, 'one meter/site per gated mint; split the file by meter');
  const [meterId, siteId] = JSON.parse([...ids][0]);
  return { meter_id: meterId, site_id: siteId };
}

/** Earlier gated mints for the same site, expressed as claims on the energy they used. */
export function ledgerClaimsForSite(ledger, site) {
  return (ledger || [])
    .filter((entry) => entry.schema === GATED_MINT_SCHEMA)
    .filter((entry) => entry.site?.meter_id === site.meter_id && entry.site?.site_id === site.site_id)
    .map((entry) => ({
      scheme: LEDGER_SCHEME,
      covers: entry.claim.basis,
      kwh: entry.claim.kwh,
      period_start: entry.claim.period_start,
      period_end: entry.claim.period_end,
      reference: entry.tx_hash ?? entry.readiness_id,
    }));
}

/**
 * Decide whether a file and claim may be minted, and if so, what the oracle signs.
 * @returns {Promise<{allowed: boolean, readiness: object, reason?: string, site?: object,
 *   evidence_hash?: string, source_payload?: object, source_payload_json?: string,
 *   mint_whole_kwh?: number, window?: {start: number, end: number}}>}
 */
export async function prepareGatedMint({ csvText, mapping = null, request, ledger = [], allowWarning = false }) {
  fail(typeof csvText === 'string' && csvText.length, 'interval CSV text is required');
  fail(request && typeof request === 'object', 'claim request is required');

  const normalized = normalizeGenericCsv(csvText, mapping);
  const blockers = normalized.diagnostics.filter((item) => item.status === 'BLOCK');
  fail(!blockers.length, `CSV has ${blockers.length} blocking problem(s): ${blockers.map((b) => b.detail).join('; ')}`);
  const evidence = await buildEvidenceEnvelope(normalized, { source_label: 'spk-readiness-gate', public_source: false });
  const site = siteIdentity(evidence.intervals);

  // An undeclared "other claims" list must stay undeclared (MISSING_EVIDENCE), even
  // when the ledger has entries; otherwise the ledger would silently stand in for it.
  const priorMints = ledgerClaimsForSite(ledger, site);
  const otherClaims = request.other_claims == null ? null : [...request.other_claims, ...priorMints];
  const readiness = await assessClaimReadiness({ ...request, other_claims: otherClaims, intervals: evidence.intervals });

  const acceptable = readiness.status === 'PASS' || (allowWarning && readiness.status === 'WARNING');
  if (!acceptable) {
    return { allowed: false, readiness, site, reason: `readiness is ${readiness.status}; the oracle must not sign` };
  }
  const mintWholeKwh = Math.floor(readiness.claim.kwh);
  if (mintWholeKwh <= 0) {
    return { allowed: false, readiness, site, reason: 'the claim rounds down to zero whole kWh; SPK mints whole kWh only' };
  }

  // The on-chain source hash commits to the evidence, the site and the claimed energy
  // slice (basis + period), not to the amount or the request: re-submitting the same
  // evidence slice is refused by the contract itself, whatever the claimed amount.
  const sourcePayload = {
    schema: GATED_SOURCE_SCHEMA,
    execution: 'LOCAL_OR_TESTNET_RESEARCH_ONLY',
    evidence_hash: evidence.evidence_hash,
    site,
    basis: readiness.claim.basis,
    period_start: readiness.claim.period_start,
    period_end: readiness.claim.period_end,
  };
  return {
    allowed: true,
    readiness,
    site,
    evidence_hash: evidence.evidence_hash,
    source_payload: sourcePayload,
    source_payload_json: stableStringify(sourcePayload),
    mint_whole_kwh: mintWholeKwh,
    window: {
      start: Math.floor(Date.parse(readiness.claim.period_start) / 1000),
      end: Math.floor(Date.parse(readiness.claim.period_end) / 1000),
    },
  };
}

/** One ledger line per completed mint; feed the ledger back into prepareGatedMint. */
export function gatedMintLedgerEntry(gated, mint) {
  fail(gated?.allowed === true, 'only an allowed gate result can be recorded');
  return {
    schema: GATED_MINT_SCHEMA,
    site: gated.site,
    evidence_hash: gated.evidence_hash,
    readiness_id: gated.readiness.readiness_id,
    readiness_status: gated.readiness.status,
    // The whole claimed energy is consumed, not just the whole kWh minted, so a
    // fractional remainder cannot be claimed again by a later mint.
    claim: {
      basis: gated.readiness.claim.basis,
      kwh: gated.readiness.claim.kwh,
      minted_whole_kwh: gated.mint_whole_kwh,
      period_start: gated.readiness.claim.period_start,
      period_end: gated.readiness.claim.period_end,
    },
    source_hash: mint.source_hash,
    attestation_hash: mint.attestation_hash,
    tx_hash: mint.tx_hash,
    minted_spk: mint.minted_spk,
    network: mint.network ?? null,
    boundary: 'Research mint gated by declared-input readiness checks; L0 evidence, no energy right, no redemption promise.',
  };
}
