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
    shifted_backing: bundle.shifted_backing ?? [],
    shifted_draws: bundle.retirements.flatMap((r) => (r.fees ?? []).map((f) => ({ period: f.period, storage_id: f.storage_id, fee_milli_spk_per_kwh: f.fee_milli_spk_per_kwh, wh: f.wh }))),
    storage_loss_milli_spk: bundle.balance.storage_loss_milli_spk ?? 0,
    holdbacks: bundle.holdbacks ?? [],
    releases: (bundle.releases ?? []).map((r) => ({ readiness_id: r.readiness_id, released_spk: r.released_spk, forfeited_spk: r.forfeited_spk, statement_digest: r.statement_digest ?? null })),
    forfeits: (bundle.forfeits ?? []).map((f) => ({ readiness_id: f.readiness_id, held_spk: f.held_spk, reason: f.reason ?? null, statement_digest: f.statement_digest ?? null })),
    reconciled: (bundle.reconciled ?? []).map((r) => ({ site_key: r.site_key, readiness_id: r.readiness_id, liquid_spk: r.liquid_spk, verified_kwh: r.verified_kwh })),
    flags: bundle.flags ?? [],
    pools_released: bundle.pools_released ?? [],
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
  const shifted = new Map();
  let lossMilli = 0;
  const holdbacks = new Map();
  let released = 0;
  const flagged = [];
  const deadlineHistory = new Map();
  const missedQuarters = new Set();
  const quarterOf = (periodEnd) => { const d = new Date(Date.parse(periodEnd) - 1); return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`; };
  const reconciledClaims = new Map();
  const normSite = (key) => String(key ?? '').trim().toUpperCase();
  const pushDeadline = (siteKey, outcome) => {
    const key = normSite(siteKey);
    deadlineHistory.set(key, [...(deadlineHistory.get(key) ?? []), outcome].slice(-4));
  };
  for (const entry of ledger.entries) {
    // Lots are kept per hour, battery and rate, so a later shift at a new fee is its own lot.
    for (const s of entry.shifted_backing ?? []) {
      const key = `${s.period}|${s.storage_id}|${s.fee_milli_spk_per_kwh}`;
      const prev = shifted.get(key);
      shifted.set(key, prev ? { ...prev, wh: prev.wh + s.wh } : { ...s });
    }
    lossMilli += entry.storage_loss_milli_spk ?? 0;
    for (const h of entry.holdbacks ?? []) holdbacks.set(h.readiness_id, h);
    // The deadline window counts statements and deadlines, not claims, exactly as the pipeline does:
    // one 'reconciled' per binding statement, one 'missed' per site and deadline.
    const seen = new Set();
    for (const r of entry.releases ?? []) {
      const held = holdbacks.get(r.readiness_id);
      const key = `stmt|${normSite(held?.site_key)}|${r.statement_digest ?? r.readiness_id}`;
      if (held?.site_key && !seen.has(key)) { seen.add(key); pushDeadline(held.site_key, 'reconciled'); }
      holdbacks.delete(r.readiness_id);
      released += r.released_spk;
    }
    for (const f of entry.forfeits ?? []) {
      const held = holdbacks.get(f.readiness_id);
      if (held?.site_key) {
        const expired = f.reason === 'no reconciliation by the deadline';
        const quarter = `${normSite(held.site_key)}|${quarterOf(held.period_end)}`;
        const key = expired ? `miss|${quarter}` : `stmt|${normSite(held.site_key)}|${f.statement_digest ?? f.readiness_id}`;
        // A quarter counts as one miss across entries, as in the pipeline.
        if (!(expired && missedQuarters.has(quarter)) && !seen.has(key)) { seen.add(key); pushDeadline(held.site_key, expired ? 'missed' : 'reconciled'); }
        if (expired) missedQuarters.add(quarter);
      }
      holdbacks.delete(f.readiness_id);
    }
    for (const r of entry.reconciled ?? []) {
      const key = normSite(r.site_key);
      reconciledClaims.set(key, [...(reconciledClaims.get(key) ?? []), { liquid_spk: r.liquid_spk, verified_kwh: r.verified_kwh }].slice(-12));
    }
    for (const f of entry.flags ?? []) flagged.push(f);
    for (const { period, wh } of entry.pools_released ?? []) pool(period).backed_wh += wh;
    for (const d of entry.shifted_draws ?? []) {
      const key = `${d.period}|${d.storage_id}|${d.fee_milli_spk_per_kwh}`;
      if (shifted.has(key)) shifted.get(key).wh -= d.wh;
    }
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
    shifted_backing: [...shifted.values()].filter((s) => s.wh > 0).sort((a, b) => `${a.period}|${a.storage_id}|${a.fee_milli_spk_per_kwh}`.localeCompare(`${b.period}|${b.storage_id}|${b.fee_milli_spk_per_kwh}`)),
    storage_loss_milli_spk: lossMilli,
    holdbacks: [...holdbacks.values()].sort((a, b) => a.readiness_id.localeCompare(b.readiness_id)),
    released_spk: released,
    flagged_sites: flagged,
    missed_quarters: [...missedQuarters].sort(),
    deadline_history: Object.fromEntries([...deadlineHistory].sort(([a], [b]) => a.localeCompare(b))),
    reconciled_claims: Object.fromEntries([...reconciledClaims].sort(([a], [b]) => a.localeCompare(b))),
    record_covered: Object.fromEntries([...recordCovered].sort(([a], [b]) => a.localeCompare(b))),
    minted_spk: mints.reduce((sum, m) => sum + m.spk, 0),
    retired_spk: retired,
    redeemed_spk: redeemed,
    redeemed_by_retailer: Object.fromEntries([...redeemedBy].sort(([a], [b]) => a.localeCompare(b))),
    // Whole SPK, rounded down for the milli-SPK of storage losses.
    circulating_spk: Math.floor(((mints.reduce((sum, m) => sum + m.spk, 0) + released - retired - redeemed) * 1000 - lossMilli) / 1000),
  };
}

export function appendBundle(ledger, bundle) {
  return { ...ledger, entries: [...ledger.entries, entryFromBundle(bundle, ledger.entries.length + 1)] };
}

/**
 * Fold the entries in order and check structural invariants after each entry.
 * @param {object} ledger
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function ledgerInvariants(ledger) {
  if (ledger?.schema !== LEDGER_SCHEMA) throw new Error(`ledger must use ${LEDGER_SCHEMA}`);
  const problems = [];
  const pools = new Map();
  const pool = (period) => pools.get(period) ?? pools.set(period, { period, backed_wh: 0, covered_wh: 0 }).get(period);
  const shifted = new Map();
  const openHoldbacks = new Map();
  const closedHoldbacks = new Set();
  const flaggedSites = new Set();
  let minted = 0;
  let released = 0;
  let retired = 0;
  let redeemed = 0;
  let lossMilli = 0;

  for (let i = 0; i < (ledger.entries ?? []).length; i++) {
    const entry = ledger.entries[i];
    const label = `entry ${entry.seq ?? i + 1}`;

    for (const m of entry.mints ?? []) minted += m.spk;
    for (const h of entry.holdbacks ?? []) openHoldbacks.set(h.readiness_id, h);
    for (const r of entry.releases ?? []) {
      const held = openHoldbacks.get(r.readiness_id);
      if (!held) {
        problems.push(closedHoldbacks.has(r.readiness_id)
          ? `${label}: holdback ${r.readiness_id} already closed`
          : `${label}: release references unknown holdback ${r.readiness_id}`);
      } else {
        if ((r.released_spk ?? 0) + (r.forfeited_spk ?? 0) !== held.held_spk) {
          problems.push(`${label}: release for ${r.readiness_id} does not equal held_spk (${held.held_spk})`);
        }
        openHoldbacks.delete(r.readiness_id);
        closedHoldbacks.add(r.readiness_id);
      }
      released += r.released_spk ?? 0;
    }
    for (const f of entry.forfeits ?? []) {
      const held = openHoldbacks.get(f.readiness_id);
      if (!held) {
        problems.push(closedHoldbacks.has(f.readiness_id)
          ? `${label}: holdback ${f.readiness_id} already closed`
          : `${label}: forfeit references unknown holdback ${f.readiness_id}`);
      } else {
        if (f.held_spk !== held.held_spk) {
          problems.push(`${label}: forfeit for ${f.readiness_id} does not equal held_spk (${held.held_spk})`);
        }
        openHoldbacks.delete(f.readiness_id);
        closedHoldbacks.add(f.readiness_id);
      }
    }

    retired += entry.retired_spk ?? 0;
    for (const r of entry.redemptions ?? []) redeemed += r.spk;
    lossMilli += entry.storage_loss_milli_spk ?? 0;
    const balanceMilli = (minted + released - retired - redeemed) * 1000 - lossMilli;
    if (balanceMilli < 0) {
      problems.push(`${label}: SPK conservation violated (${balanceMilli} milli-SPK)`);
    }

    for (const { period, wh } of entry.pools_released ?? []) pool(period).backed_wh += wh;
    for (const { period, wh } of entry.pools_backed ?? []) pool(period).backed_wh += wh;
    for (const { period, wh } of entry.pool_shifts ?? []) pool(period).backed_wh += wh;
    for (const { period, wh } of entry.pool_draws ?? []) pool(period).covered_wh += wh;
    for (const p of pools.values()) {
      if (p.backed_wh < 0) problems.push(`${label}: pool ${p.period} has negative backed_wh (${p.backed_wh})`);
      if (p.covered_wh > p.backed_wh) problems.push(`${label}: pool ${p.period} covers more than it backs`);
    }

    for (const s of entry.shifted_backing ?? []) {
      const key = `${s.period}|${s.storage_id}|${s.fee_milli_spk_per_kwh}`;
      const prev = shifted.get(key);
      shifted.set(key, prev ? { ...prev, wh: prev.wh + s.wh } : { ...s });
    }
    for (const d of entry.shifted_draws ?? []) {
      const key = `${d.period}|${d.storage_id}|${d.fee_milli_spk_per_kwh}`;
      const lot = shifted.get(key);
      const remaining = lot ? lot.wh : 0;
      if (d.wh > remaining) {
        problems.push(`${label}: shifted draw on ${key} (${d.wh} Wh) exceeds remaining ${remaining} Wh`);
      }
      if (lot) lot.wh -= d.wh;
    }

    for (const { record_id, wh } of entry.coverage ?? []) {
      if (wh < 0) problems.push(`${label}: coverage for ${record_id} decreased (${wh} Wh)`);
    }

    for (const f of entry.flags ?? []) {
      const key = String(f.site_key ?? '').trim().toUpperCase();
      if (flaggedSites.has(key)) problems.push(`${label}: site ${key} flagged more than once`);
      flaggedSites.add(key);
    }
  }

  return { ok: problems.length === 0, problems };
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
  if ((state.retired_spk + state.redeemed_spk) * 1000 + state.storage_loss_milli_spk > (state.minted_spk + state.released_spk) * 1000) problems.push('more SPK retired and redeemed than minted');
  const values = state.claims.filter((c) => c.layer === 'value');
  values.forEach((claim, i) => {
    if (findConflicts(claim, values.slice(0, i)).length) problems.push(`two value claims on the same energy at ${claim.site_key} ${claim.start_day}`);
  });
  problems.push(...ledgerInvariants(ledger).problems);
  return { ok: problems.length === 0, problems };
}
