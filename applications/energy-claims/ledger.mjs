/**
 * The SolarPunk ledger: the shared registry that pipeline runs read and append to.
 *
 * Each run appends one entry, derived from its bundle: the claims it recorded, the SPK it minted, the
 * Wh it added to each hour pool and drew from it, and the compute it covered. The current state is a
 * fold over the entries, so nothing is stored that cannot be recomputed. It is what makes runs see
 * each other:
 * - a second mint on energy an earlier run minted is refused;
 * - hour pools add up across sites and runs;
 * - a consumption record is never covered beyond its energy.
 *
 * verifyLedger re-folds the entries and replays every bundle against the state before it.
 */
import { createHash } from 'node:crypto';
import { stableStringify } from '../../packages/constraint-core/src/stable.js';
import { findConflicts } from './layers.mjs';

export const LEDGER_SCHEMA = 'policylab.spk_ledger.v1';

export const bundleDigest = (bundle) => createHash('sha256').update(stableStringify(bundle)).digest('hex');

export function emptyLedger() {
  return { schema: LEDGER_SCHEMA, entries: [] };
}

/** The ledger entry a bundle produces. */
export function entryFromBundle(bundle, seq) {
  return {
    seq,
    bundle_sha256: bundleDigest(bundle),
    evaluated_at: bundle.evaluated_at,
    claims: bundle.sites.filter((s) => s.minted_spk > 0).map((s) => s.recorded_claim),
    mints: bundle.sites.filter((s) => s.minted_spk > 0).map((s) => ({ site_key: s.site_key, readiness_id: s.readiness.readiness_id, spk: s.minted_spk })),
    pools_backed: bundle.pools_added,
    pool_shifts: bundle.pool_shifts ?? [],
    pool_draws: bundle.retirements.flatMap((r) => r.draws),
    coverage: bundle.retirements.filter((r) => r.burned_spk > 0).map((r) => ({ record_id: r.record_id, wh: r.burned_spk * 1000 })),
    retired_spk: bundle.balance.retired_spk,
    redemptions: (bundle.redemptions ?? []).filter((r) => r.redeemed_spk > 0).map((r) => ({ retailer_id: r.retailer_id, request_id: r.request_id, spk: r.redeemed_spk })),
  };
}

/** Fold the entries into the current state. */
export function ledgerState(ledger) {
  if (ledger?.schema !== LEDGER_SCHEMA) throw new Error(`ledger must use ${LEDGER_SCHEMA}`);
  const pools = new Map();
  const pool = (period) => pools.get(period) ?? pools.set(period, { period, backed_wh: 0, covered_wh: 0 }).get(period);
  const recordCovered = new Map();
  const claims = [];
  const mints = [];
  let retired = 0;
  const redeemedBy = new Map();
  for (const entry of ledger.entries) {
    claims.push(...entry.claims);
    mints.push(...entry.mints);
    for (const { period, wh } of entry.pools_backed) pool(period).backed_wh += wh;
    for (const { period, wh } of entry.pool_shifts ?? []) pool(period).backed_wh += wh;
    for (const { period, wh } of entry.pool_draws) pool(period).covered_wh += wh;
    for (const { record_id, wh } of entry.coverage) recordCovered.set(record_id, (recordCovered.get(record_id) ?? 0) + wh);
    retired += entry.retired_spk;
    for (const { retailer_id, spk } of entry.redemptions ?? []) redeemedBy.set(retailer_id, (redeemedBy.get(retailer_id) ?? 0) + spk);
  }
  const redeemed = [...redeemedBy.values()].reduce((sum, spk) => sum + spk, 0);
  return {
    claims,
    mints,
    pools: [...pools.values()].sort((a, b) => a.period.localeCompare(b.period)),
    record_covered: Object.fromEntries([...recordCovered].sort(([a], [b]) => a.localeCompare(b))),
    minted_spk: mints.reduce((sum, m) => sum + m.spk, 0),
    retired_spk: retired,
    redeemed_spk: redeemed,
    redeemed_by_retailer: Object.fromEntries([...redeemedBy].sort(([a], [b]) => a.localeCompare(b))),
    circulating_spk: mints.reduce((sum, m) => sum + m.spk, 0) - retired - redeemed,
  };
}

export function appendBundle(ledger, bundle) {
  return { ...ledger, entries: [...ledger.entries, entryFromBundle(bundle, ledger.entries.length + 1)] };
}

/**
 * Check a ledger: each entry matches its bundle, each bundle replays against the state before it, and
 * the folded state keeps its invariants.
 * @param {object} ledger
 * @param {(sha: string) => Promise<object>} readBundle returns the bundle with that digest
 * @param {(bundle: object, state: object) => Promise<{ok: boolean, problems: string[]}>} verifyBundle
 */
export async function verifyLedger(ledger, readBundle, verifyBundle) {
  const problems = [];
  let prefix = emptyLedger();
  for (const entry of ledger.entries) {
    let bundle;
    try { bundle = await readBundle(entry.bundle_sha256); } catch (error) { problems.push(`entry ${entry.seq}: bundle missing (${error.message})`); prefix = { ...prefix, entries: [...prefix.entries, entry] }; continue; }
    if (bundleDigest(bundle) !== entry.bundle_sha256) problems.push(`entry ${entry.seq}: bundle digest does not match`);
    if (stableStringify(entryFromBundle(bundle, entry.seq)) !== stableStringify(entry)) problems.push(`entry ${entry.seq}: entry does not match its bundle`);
    if (stableStringify(bundle.ledger_before) !== stableStringify(ledgerState(prefix))) problems.push(`entry ${entry.seq}: bundle was not run against the ledger state before it`);
    const check = await verifyBundle(bundle);
    for (const problem of check.problems) problems.push(`entry ${entry.seq}: ${problem}`);
    prefix = { ...prefix, entries: [...prefix.entries, entry] };
  }
  const state = ledgerState(ledger);
  for (const pool of state.pools) if (pool.covered_wh > pool.backed_wh) problems.push(`pool ${pool.period} covers more than it backs`);
  if (state.retired_spk + state.redeemed_spk > state.minted_spk) problems.push('more SPK retired and redeemed than minted');
  const values = state.claims.filter((c) => c.layer === 'value');
  values.forEach((claim, i) => {
    if (findConflicts(claim, values.slice(0, i)).length) problems.push(`two value claims on the same energy at ${claim.site_key} ${claim.start_day}`);
  });
  return { ok: problems.length === 0, problems };
}
