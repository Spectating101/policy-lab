/**
 * Energy-claim applications on the Policy Lab foundation.
 *
 * generation-proof  Turns a passed readiness result into proven kWh. A proof makes no
 *                   environmental claim and issues nothing, so it can coexist with a T-REC,
 *                   a feed-in tariff or any other scheme on the same energy.
 * spk-issuance      Decides how much SPK a proof may mint: proven kWh times the mint factor of
 *                   the evidence level, only if no other value scheme already issued against the
 *                   same energy, and never asserting a green claim that a certificate scheme holds.
 *
 * clean-compute-retirement  Burns SPK against the SPK-backed generation of the matching hour.
 *
 * All use declared facts. The foundation records and replays the decision; it does not
 * authenticate meters, registries or certificate holdings.
 */
import { APPLICATION_EVIDENCE_SCHEMA, APPLICATION_POLICY_SCHEMA, createApplicationRegistry, verifyApplicationAssessment,
  wholeQuantity } from '../../packages/policy-foundation/src/index.js';
import { attributeHolders, findConflicts } from './layers.mjs';
import { measureAgainstGroup, measureExtra, MIN_HOMES, needsComparison } from './surplus.mjs';

// The measurement itself lives in surplus.mjs, which the web page also runs.
export { USUAL_DAYS, USUAL_LOOKBACK_DAYS, usualUse } from './surplus.mjs';

const READINESS_ID = /^[a-f0-9]{64}$/;

// Malformed declared claims block the decision (with a receipt) instead of aborting it.
function declaredClaims(read) {
  try { return { ok: true, value: read() }; } catch (error) { return { ok: false, error: error.message }; }
}

// Mint factors from the SPK mint v4 specification (claim-readiness benchmark v2), in ppm.
// Level 1 is screening only (2026-11-28): a fabricated site passes every free check, so it mints nothing.
export const DEFAULT_MINT_FACTOR_PPM = Object.freeze({ 0: 0, 1: 0, 2: 952380, 3: 952380 });

// Readiness whose only gap is a missing independent record: everything else passed.
export function onlyRecordMissing(readiness) {
  const open = (readiness?.checks ?? []).filter((check) => check.status !== 'PASS');
  return readiness?.status === 'MISSING_EVIDENCE' && open.length === 1
    && open[0].id === 'MATCHES_INDEPENDENT_RECORD' && open[0].status === 'MISSING_EVIDENCE';
}

const generationProof = {
  id: 'generation-proof',
  version: '1.1.0',
  assess({ policy, evidence }) {
    const facts = evidence.facts;
    const readiness = facts.readiness ?? {};
    const claim = readiness.claim ?? {};
    const acceptWarning = policy.parameters.accept_warning === true;
    // record_optional: evidence level 1 is priced for having no independent record (an 80% factor),
    // so a policy may accept a file whose only gap is that record. Off by default.
    const recordOptional = policy.parameters.record_optional === true;
    const accepted = readiness.status === 'PASS' || (acceptWarning && readiness.status === 'WARNING')
      || (recordOptional && onlyRecordMissing(readiness));
    const kwh = Number(claim.kwh);
    const entitlement = Number.isFinite(kwh) && kwh >= 0 ? wholeQuantity(Math.floor(kwh), 'proven kWh', { zero: true }) : 0;
    const proofClaim = { scheme: 'policy-lab-proof', layer: 'proof', site_key: facts.site_key, basis: claim.basis,
      start_day: facts.start_day, end_day: facts.end_day };
    const declared = declaredClaims(() => attributeHolders(proofClaim, facts.existing_claims ?? []));
    const holders = declared.ok ? declared.value : [];
    return {
      entitlement,
      checks: [
        { id: 'claims-well-formed', pass: declared.ok,
          explanation: declared.ok ? 'The proof period and the declared other claims are well formed.' : `Malformed claim: ${declared.error}.` },
        { id: 'readiness-passed', pass: accepted,
          explanation: accepted
            ? `The readiness result is ${readiness.status}; the file supports the claimed energy.`
            : `The readiness result is ${readiness.status ?? 'missing'}; only ${[ 'PASS', acceptWarning && 'WARNING', recordOptional && 'a result missing only the independent record'].filter(Boolean).join(' or ')} can become a proof.` },
        { id: 'readiness-identified', pass: READINESS_ID.test(String(readiness.readiness_id ?? '')),
          explanation: 'The proof must name the exact readiness result (its SHA-256 readiness ID).' },
        { id: 'no-environmental-claim', pass: true,
          explanation: holders.length
            ? `The proof records generation only; the environmental attribute stays with ${[...new Set(holders)].join(', ')}.`
            : 'The proof records generation only and makes no environmental claim.' },
      ],
    };
  },
};

const spkIssuance = {
  id: 'spk-issuance',
  version: '2.0.0',
  async assess({ policy, evidence }) {
    const facts = evidence.facts;
    // The proof is the whole generation-proof assessment. It must replay, and the site, basis,
    // period and proven kWh are read from it, so an issuance cannot cite one site's proof while
    // declaring another site's energy.
    const assessment = facts.proof_assessment ?? null;
    let replays = false;
    try {
      replays = assessment?.evidence?.application_id === 'generation-proof'
        && await verifyApplicationAssessment(assessment, energyClaimRegistry);
    } catch { replays = false; }
    const proofFacts = replays ? assessment.evidence.facts : {};
    const proof = replays
      ? { decision: assessment.decision.decision, admitted_kwh: assessment.decision.capacity.admitted_maximum,
          readiness_id: proofFacts.readiness?.readiness_id }
      : {};
    const scope = { site_key: proofFacts.site_key ?? 'unproven', basis: proofFacts.readiness?.claim?.basis ?? 'generation',
      start_day: proofFacts.start_day ?? '1970-01-01', end_day: proofFacts.end_day ?? '1970-01-02' };
    const level = facts.evidence_level;
    const factors = { ...DEFAULT_MINT_FACTOR_PPM, ...(policy.parameters.mint_factor_ppm ?? {}) };
    const factor = Number.isInteger(level) ? Number(factors[level] ?? 0) : 0;
    if (!Number.isInteger(factor) || factor < 0 || factor > 1_000_000) throw new Error('mint factors must be whole ppm from 0 to 1,000,000');
    const proven = Number.isInteger(proof.admitted_kwh) ? proof.admitted_kwh : 0;
    // Round down so rounding can never mint more than the evidence supports.
    const entitlement = wholeQuantity(Math.floor((proven * factor) / 1_000_000), 'mintable SPK', { zero: true });
    const valueClaim = { scheme: 'spk', layer: 'value', ...scope, carries_attribute: facts.carries_attribute === true };
    const declared = declaredClaims(() => ({
      conflicts: findConflicts(valueClaim, facts.existing_claims ?? []),
      holders: attributeHolders(valueClaim, facts.existing_claims ?? []),
    }));
    const conflicts = declared.ok ? declared.value.conflicts : [];
    const valueConflicts = conflicts.filter((item) => item.layer === 'value');
    const attributeConflicts = conflicts.filter((item) => item.layer === 'attribute');
    const holders = declared.ok ? declared.value.holders : [];
    return {
      entitlement,
      checks: [
        { id: 'claims-well-formed', pass: declared.ok,
          explanation: declared.ok ? 'The declared other claims are well formed.' : `Malformed claim: ${declared.error}.` },
        { id: 'proof-replays', pass: replays,
          explanation: replays
            ? `The generation proof replays: ${scope.site_key}, ${scope.basis}, ${scope.start_day} to ${scope.end_day}.`
            : 'The generation proof is missing or does not replay from its own inputs.' },
        { id: 'proof-admitted', pass: proof.decision === 'ADMIT_WITH_LIMIT' && proven >= 1 && READINESS_ID.test(String(proof.readiness_id ?? '')),
          explanation: 'SPK is minted only against an admitted generation proof that names its readiness result.' },
        { id: 'evidence-mintable', pass: factor > 0,
          explanation: factor > 0
            ? `Evidence level ${level} mints ${(factor / 10_000).toFixed(4)}% of proven kWh.`
            : `Evidence level ${level ?? 'missing'} is not mintable: without an authenticated record or a signed meter, a fabricated site could make the same claim.` },
        { id: 'no-other-value-issuance', pass: valueConflicts.length === 0,
          explanation: valueConflicts.length
            ? `Already issued against by ${valueConflicts.map((item) => item.scheme).join(', ')} for overlapping energy.`
            : 'No other token or payment has been declared against this energy.' },
        { id: 'attribute-not-double-claimed', pass: attributeConflicts.length === 0,
          explanation: attributeConflicts.length
            ? `This SPK would assert the green claim that ${attributeConflicts.map((item) => item.scheme).join(', ')} already holds.`
            : holders.length
              ? `SPK carries no green claim here; the attribute stays with ${[...new Set(holders)].join(', ')}.`
              : valueClaim.carries_attribute
                ? 'No certificate scheme holds the attribute for this energy, so SPK may carry it.'
                : 'SPK carries no green claim for this energy.' },
      ],
    };
  },
};

const HOUR_RE = /^\d{4}-\d{2}-\d{2}T\d{2}$/;
const OFFSET_RE = /(?:Z|[+-]\d{2}:\d{2})$/;
const HOUR_MS = 3_600_000;

// Energy of the claimed basis in an interval, in whole Wh (integer arithmetic avoids 0.3 - 0.1 - 0.2 < 0).
const BASIS_WH = {
  generation: (row) => Math.round(Number(row.generation_kwh) * 1000),
  export: (row) => Math.round(Number(row.export_kwh) * 1000),
  self_consumption: (row) => Math.round(Number(row.generation_kwh) * 1000) - Math.round(Number(row.export_kwh) * 1000),
};

/** True for a real UTC calendar hour written YYYY-MM-DDTHH. */
export function isUtcHour(hour) {
  if (!HOUR_RE.test(String(hour ?? ''))) return false;
  const parsed = Date.parse(`${hour}:00:00Z`);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 13) === hour;
}

// The window a consumption hour may draw on: the same hour, day or calendar year (UTC).
export function matchingPeriod(hour, matching) {
  if (!isUtcHour(hour)) throw new Error('hour must be a real UTC hour written YYYY-MM-DDTHH');
  if (matching === 'hourly') return hour;
  if (matching === 'daily') return hour.slice(0, 10);
  if (matching === 'annual') return hour.slice(0, 4);
  throw new Error('parameters.matching must be hourly, daily or annual');
}

/**
 * Hour pools: how much SPK-backed clean generation each UTC hour holds, in whole Wh, from the
 * intervals of a passed readiness file. SPK stays fungible; the pools carry the time provenance.
 * Pools are always hourly; daily or annual matching draws on several hourly pools, so the same
 * generation is never counted at two granularities.
 *
 * An interval that crosses a UTC hour boundary (an hourly meter in a +05:30 zone, say) is split
 * between the hours in proportion to time. Each hour's energy is multiplied by the mint factor and
 * rounded down, then all pools are scaled to back no more than the SPK actually minted. Intervals
 * need explicit UTC offsets and may not overlap.
 */
export function hourPools(intervals, { basis, factorPpm, mintedSpk, capWh }) {
  const pick = BASIS_WH[basis];
  if (!pick) throw new Error('basis must be generation, export or self_consumption');
  if (!Number.isInteger(factorPpm) || factorPpm < 0 || factorPpm > 1_000_000) throw new Error('factorPpm must be whole ppm from 0 to 1,000,000');
  if (!Number.isInteger(mintedSpk) || mintedSpk < 0) throw new Error('mintedSpk must be the whole SPK actually minted for these intervals');
  const whByHour = new Map();
  const ordered = [...intervals].sort((a, b) => Date.parse(a.window_start) - Date.parse(b.window_start));
  let previousEnd = -Infinity;
  for (const row of ordered) {
    // Times without an offset would be read in the local zone of whoever replays them.
    if (!OFFSET_RE.test(String(row.window_start)) || !OFFSET_RE.test(String(row.window_end))) {
      throw new Error(`interval ${row.window_start}..${row.window_end} needs an explicit UTC offset`);
    }
    const start = Date.parse(row.window_start);
    const end = Date.parse(row.window_end);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) throw new Error(`invalid interval ${row.window_start}..${row.window_end}`);
    if (start < previousEnd) throw new Error(`interval ${row.window_start} overlaps the one before it`);
    previousEnd = end;
    const wh = pick(row);
    if (!Number.isInteger(wh) || wh < 0) throw new Error(`interval ${row.window_start} has no valid ${basis} energy`);
    // Split across UTC hours in proportion to time; the last piece takes the remainder so no Wh is lost.
    let assigned = 0;
    for (let cursor = start; cursor < end;) {
      const hourStart = Math.floor(cursor / HOUR_MS) * HOUR_MS;
      const pieceEnd = Math.min(end, hourStart + HOUR_MS);
      const share = pieceEnd === end ? wh - assigned : Math.floor((wh * (pieceEnd - cursor)) / (end - start));
      assigned += share;
      const hour = new Date(hourStart).toISOString().slice(0, 13);
      whByHour.set(hour, (whByHour.get(hour) ?? 0) + share);
      cursor = pieceEnd;
    }
  }
  const raw = [...whByHour].sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, wh]) => [hour, Math.floor((wh * factorPpm) / 1_000_000)]);
  // Issuance rounds down to whole SPK, so the pools are scaled down to back no more than was minted.
  const total = raw.reduce((sum, [, wh]) => sum + wh, 0);
  // Never more than was minted; with capWh (the on-chain mint, which rounds below whole SPK), never more than that.
  const cap = Number.isInteger(capWh) && capWh >= 0 ? Math.min(capWh, mintedSpk * 1000) : mintedSpk * 1000;
  return raw.map(([hour, wh]) => ({ period: hour, backed_wh: total > cap ? Math.floor((wh * cap) / total) : wh }));
}

/**
 * clean-compute-retirement  The sink. A compute workload's metered energy for one hour is covered
 * by burning fungible SPK against the hourly pools of SPK-backed generation inside the matching
 * window (the same hour, day or year). The burn must equal the coverage requested, and coverage
 * never exceeds the workload's uncovered whole kWh or the pools' remaining Wh. A consumption
 * record can be covered in several retirements, but never beyond the energy it recorded.
 */
const cleanComputeRetirement = {
  id: 'clean-compute-retirement',
  version: '3.0.0',
  assess({ policy, evidence, request }) {
    const facts = evidence.facts;
    const matching = policy.parameters.matching ?? 'hourly';
    if (!['hourly', 'daily', 'annual'].includes(matching)) throw new Error('parameters.matching must be hourly, daily or annual');
    const workload = facts.workload ?? {};
    const hourValid = isUtcHour(workload.hour);
    const window = hourValid ? matchingPeriod(workload.hour, matching) : null;
    const pools = Array.isArray(facts.pools) ? facts.pools : [];
    const energyWh = workload.energy_wh;
    const alreadyWh = facts.record_covered_wh ?? 0;
    const metered = hourValid && Number.isInteger(energyWh) && energyWh > 0
      && typeof workload.record_id === 'string' && workload.record_id.length > 0
      && Number.isInteger(alreadyWh) && alreadyWh >= 0 && alreadyWh <= energyWh;
    const coverable = metered ? Math.floor((energyWh - alreadyWh) / 1000) : 0;
    const burned = Number.isInteger(facts.spk_burned) && facts.spk_burned > 0 ? facts.spk_burned : 0;
    const periods = pools.map((pool) => pool?.period);
    const poolsValid = pools.length > 0 && window !== null
      && pools.every((pool) => isUtcHour(pool?.period) && pool.period.startsWith(window)
        && Number.isInteger(pool.backed_wh) && Number.isInteger(pool.covered_wh)
        && pool.backed_wh >= 0 && pool.covered_wh >= 0 && pool.covered_wh <= pool.backed_wh)
      && new Set(periods).size === periods.length;
    const remainingWh = poolsValid ? pools.reduce((sum, pool) => sum + pool.backed_wh - pool.covered_wh, 0) : 0;
    const remainingKwh = Math.floor(remainingWh / 1000);
    const entitlement = wholeQuantity(Math.min(burned, coverable, remainingKwh), 'matched kWh', { zero: true });
    const label = matching === 'hourly' ? 'hour' : matching === 'daily' ? 'day' : 'year';
    return {
      entitlement,
      checks: [
        { id: 'workload-metered', pass: metered,
          explanation: metered
            ? `Consumption record ${workload.record_id}: ${energyWh} Wh in ${workload.hour}, ${alreadyWh} Wh already covered.`
            : 'The workload must name its consumption record, a real UTC hour and the whole Wh used, with earlier coverage not above that.' },
        { id: 'pools-in-window', pass: poolsValid,
          explanation: poolsValid
            ? `Drawing on ${pools.length} hourly pool(s) in the same ${label} (${window}), ${remainingWh} Wh remaining.`
            : `Pools must be distinct hourly pools inside the same ${label} as the workload, with covered Wh not above backed Wh.` },
        { id: 'burn-equals-coverage', pass: burned > 0 && request?.quantity === burned,
          explanation: 'The SPK burned must equal the coverage requested, so no SPK is destroyed without coverage.' },
        { id: 'burn-within-use', pass: burned > 0 && burned <= coverable,
          explanation: `The record has ${coverable} whole kWh left to cover. Workloads under 1 kWh in an hour can use daily matching.` },
        { id: 'burn-within-pools', pass: burned > 0 && burned <= remainingKwh,
          explanation: `The ${label}'s pools have ${remainingKwh} kWh of SPK-backed generation left to cover.` },
      ],
    };
  },
};

/**
 * retailer-redemption  The price anchor (tier 3 of the economic framework). A licensed renewable
 * retailer redeems SPK for kWh it delivers, and the redeemed SPK is burned. It can redeem only SPK
 * backed by energy that flows through it under a delivery contract: exported or sold generation.
 * Self-consumed energy is delivered nowhere, so SPK minted from it never counts. Capacity is the SPK
 * minted from contracted energy, less what this retailer has already redeemed.
 */
const retailerRedemption = {
  id: 'retailer-redemption',
  version: '1.0.0',
  assess({ evidence, request }) {
    const facts = evidence.facts;
    const retailer = facts.retailer ?? {};
    const contracts = Array.isArray(retailer.delivery_contracts) ? retailer.delivery_contracts : [];
    const mints = Array.isArray(facts.mints) ? facts.mints : [];
    const redeemed = Number.isInteger(facts.already_redeemed_spk) && facts.already_redeemed_spk >= 0 ? facts.already_redeemed_spk : null;
    const held = Number.isInteger(facts.holder_spk) && facts.holder_spk >= 0 ? facts.holder_spk : 0;
    const licensed = typeof retailer.id === 'string' && retailer.id.length > 0 && typeof retailer.licence_reference === 'string' && retailer.licence_reference.length > 0;
    const delivered = contracts.filter((c) => c && ['export', 'generation'].includes(c.covers));
    const covering = (mint) => delivered.some((c) => String(c.site_key).trim().toUpperCase() === String(mint.site_key).trim().toUpperCase()
      && (c.covers === mint.basis || c.covers === 'generation') && c.start_day <= mint.start_day && mint.end_day <= c.end_day);
    const backing = mints.filter((m) => Number.isInteger(m.spk) && m.spk > 0 && m.basis !== 'self_consumption' && covering(m))
      .reduce((sum, m) => sum + m.spk, 0);
    const remaining = redeemed == null ? 0 : Math.max(0, backing - redeemed);
    const entitlement = wholeQuantity(Math.min(remaining, held), 'redeemable SPK', { zero: true });
    return {
      entitlement,
      checks: [
        { id: 'retailer-licensed', pass: licensed,
          explanation: licensed ? `Retailer ${retailer.id} declares licence ${retailer.licence_reference}.` : 'The retailer must name itself and its renewable-retailer licence.' },
        { id: 'delivery-contracted', pass: delivered.length > 0 && delivered.length === contracts.length,
          explanation: delivered.length === contracts.length && delivered.length
            ? `${delivered.length} delivery contract(s) for exported or sold generation.`
            : 'Delivery contracts must cover exported or sold generation; self-consumed energy is delivered nowhere.' },
        { id: 'within-redemption-capacity', pass: redeemed != null && (request?.quantity ?? 0) <= remaining,
          explanation: `Contracted energy backs ${backing} SPK; ${redeemed ?? 'an unknown amount'} already redeemed; ${remaining} SPK can still be redeemed for delivered kWh.` },
        { id: 'holder-holds-spk', pass: (request?.quantity ?? 0) <= held,
          explanation: `The holder declares ${held} SPK.` },
      ],
    };
  },
};

/**
 * storage-shift  Night-time compute. A battery that charges from SPK-backed generation and discharges
 * later moves part of that backing in time. The shift may draw only on uncovered backing in the hours
 * it charges, may deliver no more than the charge times the declared round-trip efficiency, and its
 * state of charge must stay between empty and the declared capacity, hour by hour. The operator must
 * burn SPK for every Wh it took and did not return (exactly: 1 Wh = 1 milli-SPK), so circulating SPK
 * never exceeds backed generation, and any declared shift fee per kWh must stay within the policy bound.
 * It may charge only from an hour's own generation, never from another battery's shifted backing
 * (the pipeline passes it native backing only).
 */
const storageShift = {
  id: 'storage-shift',
  version: '1.1.0',
  assess({ policy, evidence }) {
    const facts = evidence.facts;
    const storage = facts.storage ?? {};
    const flows = Array.isArray(storage.flows) ? [...storage.flows].sort((a, b) => String(a.hour).localeCompare(String(b.hour))) : [];
    const pools = new Map((Array.isArray(facts.pools) ? facts.pools : []).map((p) => [p.period, p]));
    const capacity = storage.capacity_wh;
    const efficiency = storage.round_trip_ppm;
    const declared = Number.isInteger(capacity) && capacity > 0 && Number.isInteger(efficiency) && efficiency > 0 && efficiency <= 1_000_000
      && typeof storage.reference === 'string' && storage.reference.length > 0;
    const wellFormed = flows.length > 0 && flows.every((f) => isUtcHour(f.hour) && Number.isInteger(f.charge_wh ?? 0) && (f.charge_wh ?? 0) >= 0
      && Number.isInteger(f.discharge_wh ?? 0) && (f.discharge_wh ?? 0) >= 0);
    const charged = flows.reduce((sum, f) => sum + (f.charge_wh ?? 0), 0);
    const discharged = flows.reduce((sum, f) => sum + (f.discharge_wh ?? 0), 0);
    // State of charge: charging stores energy; discharging draws discharge / efficiency from storage.
    let soc = 0;
    let socOk = declared && wellFormed;
    for (const f of flows) {
      soc += f.charge_wh ?? 0;
      soc -= declared ? Math.ceil(((f.discharge_wh ?? 0) * 1_000_000) / efficiency) : 0;
      if (soc < 0 || soc > capacity) socOk = false;
    }
    const fromBacking = wellFormed && flows.filter((f) => (f.charge_wh ?? 0) > 0).every((f) => {
      const pool = pools.get(f.hour);
      return pool && pool.backed_wh - pool.covered_wh >= f.charge_wh;
    });
    const withinEfficiency = declared && discharged <= Math.floor((charged * efficiency) / 1_000_000);
    // Losses are burned exactly: 1 Wh of unreturned backing is 1 milli-SPK, so a small battery is not
    // charged a whole SPK for a fraction of a kWh.
    const unreturnedWh = wellFormed ? charged - discharged : 0;
    const lossRetirementRequired = wellFormed ? Math.max(0, unreturnedWh) : 0;
    const lossRetirementMilli = storage.loss_retirement_milli_spk;
    const lossesRetired = declared && wellFormed
      && Number.isInteger(lossRetirementMilli) && lossRetirementMilli === lossRetirementRequired;
    const maxFee = policy?.parameters?.max_fee_milli_spk_per_kwh ?? 2000;
    if (!Number.isInteger(maxFee) || maxFee < 0) {
      throw new Error('parameters.max_fee_milli_spk_per_kwh must be a non-negative integer');
    }
    const fee = storage.fee_milli_spk_per_kwh ?? 0;
    const feeWithinBound = Number.isInteger(fee) && fee >= 0 && fee <= maxFee;
    return {
      entitlement: wholeQuantity(wellFormed ? discharged : 0, 'shifted Wh', { zero: true }),
      checks: [
        { id: 'storage-declared', pass: declared,
          explanation: declared ? `Storage ${storage.reference}: ${capacity} Wh, round trip ${(efficiency / 10_000).toFixed(2)}%.` : 'Storage must declare its capacity (Wh), round-trip efficiency (ppm) and a reference.' },
        { id: 'flows-well-formed', pass: wellFormed, explanation: 'Each flow names a UTC hour and whole Wh charged and discharged.' },
        { id: 'charge-from-backed-pools', pass: fromBacking,
          explanation: 'Each charging hour must hold at least that much uncovered SPK-backed generation.' },
        { id: 'discharge-within-efficiency', pass: withinEfficiency,
          explanation: `${discharged} Wh discharged from ${charged} Wh charged; at most ${declared ? Math.floor((charged * efficiency) / 1_000_000) : 0} Wh after losses.` },
        { id: 'state-of-charge-within-capacity', pass: socOk,
          explanation: 'The battery can never hold less than nothing or more than its capacity, hour by hour.' },
        { id: 'losses-retired', pass: lossesRetired,
          unreturned_wh: unreturnedWh, loss_retirement_milli_spk_required: lossRetirementRequired,
          explanation: `${unreturnedWh} Wh of backing was not returned, so ${lossRetirementRequired} milli-SPK must be burned; the operator declared ${Number.isInteger(lossRetirementMilli) ? `${lossRetirementMilli} milli-SPK` : 'no burn'}.` },
        { id: 'fee-within-bound', pass: feeWithinBound,
          fee_milli_spk_per_kwh: fee, max_fee_milli_spk_per_kwh: maxFee,
          explanation: Number.isInteger(fee) && fee >= 0
            ? `Storage shift fee is ${fee} milli-SPK/kWh (policy maximum ${maxFee} milli-SPK/kWh).`
            : `Storage shift fee must be a non-negative whole number of milli-SPK/kWh (policy maximum ${maxFee}).` },
      ],
    };
  },
};

/**
 * holdback-reconciliation  Releases held SPK when a later authenticated utility or registry
 * statement confirms the generation. At evidence levels 2 and 3, SPK mints pay the producer
 * liquid_spk (95.238% of proven kWh) and hold back the rest as held_spk. Each reading in the
 * statement reconciles one held claim for its exact period so total SPK (liquid plus released)
 * per claim never exceeds that claim's verified whole kWh, forfeiting any excess holdback and
 * blocking if any claim's liquid SPK already exceeded its verified energy. One claim's slack
 * never funds or hides another.
 */
const holdbackReconciliation = {
  id: 'holdback-reconciliation',
  version: '1.1.0',
  assess({ evidence }) {
    const facts = evidence?.facts ?? {};
    const statement = facts.statement && typeof facts.statement === 'object' && !Array.isArray(facts.statement)
      ? facts.statement
      : {};
    const heldEntries = Array.isArray(facts.held) ? facts.held : [];
    const authenticated = statement.authenticated === true;

    const rawReadings = statement.readings;
    const readingsShapeValid = Array.isArray(rawReadings) && rawReadings.length > 0
      && rawReadings.every((r) => r && typeof r === 'object' && !Array.isArray(r)
        && typeof r.readiness_id === 'string' && r.readiness_id.length > 0)
      && new Set(rawReadings.map((r) => r.readiness_id)).size === rawReadings.length;
    const stmtSite = typeof statement.site_key === 'string' ? statement.site_key.trim().toLowerCase() : '';

    const pairs = [];
    let allMatched = readingsShapeValid && Array.isArray(facts.held) && stmtSite.length > 0;
    if (allMatched) {
      for (const reading of rawReadings) {
        const matches = heldEntries.filter((e) => e && typeof e === 'object' && !Array.isArray(e) && e.readiness_id === reading.readiness_id);
        if (matches.length !== 1) {
          allMatched = false;
          break;
        }
        const entry = matches[0];
        const entrySite = typeof entry.site_key === 'string' ? entry.site_key.trim().toLowerCase() : '';
        if (!entrySite || entrySite !== stmtSite) {
          allMatched = false;
          break;
        }
        pairs.push({ reading, entry });
      }
    }

    const amountsValid = allMatched && pairs.every(({ entry }) => Number.isSafeInteger(entry.liquid_spk) && entry.liquid_spk >= 0
      && Number.isSafeInteger(entry.held_spk) && entry.held_spk >= 0);
    const namesHeldClaims = allMatched && amountsValid;

    const stmtStart = typeof statement.period_start === 'string' ? Date.parse(statement.period_start) : NaN;
    const stmtEnd = typeof statement.period_end === 'string' ? Date.parse(statement.period_end) : NaN;
    const readingsMatchClaimPeriods = allMatched && Number.isFinite(stmtStart) && Number.isFinite(stmtEnd) && stmtStart <= stmtEnd
      && pairs.every(({ reading, entry }) => {
        const rStart = typeof reading.period_start === 'string' ? Date.parse(reading.period_start) : NaN;
        const rEnd = typeof reading.period_end === 'string' ? Date.parse(reading.period_end) : NaN;
        const eStart = typeof entry.period_start === 'string' ? Date.parse(entry.period_start) : NaN;
        const eEnd = typeof entry.period_end === 'string' ? Date.parse(entry.period_end) : NaN;
        return Number.isFinite(rStart) && Number.isFinite(rEnd) && rStart <= rEnd
          && Number.isFinite(eStart) && Number.isFinite(eEnd) && eStart <= eEnd
          && rStart === eStart && rEnd === eEnd
          && stmtStart <= rStart && rEnd <= stmtEnd;
      });

    const evalAt = typeof facts.evaluated_at === 'string' ? Date.parse(facts.evaluated_at) : NaN;
    const withinDeadline = allMatched && Number.isFinite(evalAt)
      && pairs.every(({ entry }) => {
        const deadline = typeof entry.deadline === 'string' ? Date.parse(entry.deadline) : NaN;
        return Number.isFinite(deadline) && evalAt <= deadline;
      });

    const isValidKwh = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && Math.floor(v) <= 1_000_000_000;
    const allKwhValid = namesHeldClaims && pairs.every(({ reading }) => isValidKwh(reading.generation_kwh));
    const totalLiquid = amountsValid ? pairs.reduce((sum, { entry }) => sum + entry.liquid_spk, 0) : 0;
    const totalHeld = amountsValid ? pairs.reduce((sum, { entry }) => sum + entry.held_spk, 0) : 0;
    const safeSums = amountsValid && Number.isSafeInteger(totalLiquid) && Number.isSafeInteger(totalHeld) && totalHeld <= 1_000_000_000;

    const notOverissued = allKwhValid && safeSums
      && pairs.every(({ reading, entry }) => Math.floor(reading.generation_kwh) >= entry.liquid_spk);
    const allChecksPass = authenticated && namesHeldClaims && readingsMatchClaimPeriods && withinDeadline && notOverissued;

    const perClaim = allKwhValid && safeSums
      ? pairs.map(({ reading, entry }) => {
          const verified_kwh = Math.floor(reading.generation_kwh);
          const liquid_spk = entry.liquid_spk;
          const held_spk = entry.held_spk;
          const release_spk = allChecksPass ? Math.min(held_spk, Math.max(0, verified_kwh - liquid_spk)) : 0;
          const forfeited_spk = allChecksPass ? held_spk - release_spk : 0;
          const overissued_spk = Math.max(0, liquid_spk - verified_kwh);
          return {
            readiness_id: entry.readiness_id,
            verified_kwh,
            liquid_spk,
            held_spk,
            release_spk,
            forfeited_spk,
            overissued_spk,
          };
        })
      : [];

    const totalRelease = perClaim.reduce((sum, c) => sum + c.release_spk, 0);
    const totalForfeited = perClaim.reduce((sum, c) => sum + c.forfeited_spk, 0);
    const totalOverissued = perClaim.reduce((sum, c) => sum + c.overissued_spk, 0);

    return {
      entitlement: wholeQuantity(totalRelease, 'SPK', { zero: true }),
      checks: [
        { id: 'statement-authenticated', pass: authenticated,
          explanation: authenticated
            ? `Reconciliation statement from ${statement.issuer_id ?? 'issuer'} is authenticated.`
            : 'The reconciliation statement is not authenticated.' },
        { id: 'names-held-claims', pass: namesHeldClaims,
          explanation: namesHeldClaims
            ? `Statement includes ${pairs.length} unique held claim reading(s) for site ${statement.site_key}.`
            : 'Statement readings must be non-empty with unique readiness IDs, one matching held entry per ID at the same site.' },
        { id: 'readings-match-claim-periods', pass: readingsMatchClaimPeriods,
          explanation: readingsMatchClaimPeriods
            ? 'Every reading period matches its held claim period and lies within the statement period.'
            : 'Each reading period must match its held claim period exactly and lie within a valid statement period.' },
        { id: 'within-deadline', pass: withinDeadline,
          explanation: withinDeadline
            ? 'Reconciliation evaluated on or before every claim deadline.'
            : 'Reconciliation evaluated after a claim deadline or with an invalid timestamp.' },
        { id: 'not-overissued', pass: notOverissued,
          per_claim: perClaim,
          release_spk: totalRelease, forfeited_spk: totalForfeited, overissued_spk: totalOverissued,
          explanation: notOverissued
            ? `All ${perClaim.length} claim(s) verified: release_spk ${totalRelease}, forfeited_spk ${totalForfeited}, overissued_spk ${totalOverissued}.`
            : allKwhValid && safeSums
              ? `One or more claims have liquid SPK exceeding verified energy; overissued_spk ${totalOverissued}.`
              : 'Statement readings must have valid non-negative generation_kwh for every claim.' },
      ],
    };
  },
};

/**
 * surplus-spend  Issues SPK for energy that had nowhere to go and was used on the spot.
 * A kWh counts only where it was spare AND spent in the same UTC hour, so generating power that is
 * wasted issues nothing, and neither does spending power that someone would have bought. Energy put
 * into storage is deferred, not spent, and is refused. Only EXTRA use counts: what the same meter
 * usually records at that hour is taken off first. Usual is the average (rounded up) of the ten most
 * recent days on which that hour had no spare energy, looking back at most 60 days. The engine works it
 * out from the record itself, and a missing hour is refused, so high-use days cannot be left out.
 * Extra and shortfall are added up over each calendar month, and a month below zero counts as zero. Use goes
 * up and down by chance, so counting only the hours above usual would pay a meter whose owner did nothing
 * (22% of ordinary use on 299 real homes, against 4 to 5% netted). A claim must therefore be whole calendar
 * months with every hour present, so the low hours cannot be left out either.
 * People's ordinary use can fall once they join a scheme, which makes their spare hours look better: 914 London
 * homes came out at 7.2% extra where a comparison with other homes gave 2.9%. So where usual is more than 1% of
 * use, the claim must bring a comparison group that got no offer, with at least 28 days from before the first
 * offer, and each month counts the smaller of the two answers. A machine that is normally off needs none.
 * Limits: load moved onto the meter from another device looks extra. How the comparison group was picked is not checked.
 * Both sides need an outside record (evidence level 2 or 3); the issued amount uses the lower of the two mint factors. A use record can be drawn
 * on more than once, but never beyond the energy it recorded, and an hour's spare energy never beyond
 * what is left of it (already_wh).
 */
export const SPENDING_KINDS = Object.freeze(['heat', 'compute', 'mining', 'fuel', 'other']);
const surplusSpend = {
  id: 'surplus-spend',
  version: '4.0.0',
  assess({ policy, evidence }) {
    const facts = evidence.facts;
    const rows = Array.isArray(facts.hours) ? facts.hours : [];
    const whole = (value) => Number.isSafeInteger(value) && value >= 0;
    const valid = rows.length > 0 && rows.every((row) => isUtcHour(row?.period) && whole(row.spare_wh) && whole(row.used_wh)
      && whole(row.spare_already_wh ?? 0) && whole(row.used_already_wh ?? 0)
      && (row.spare_already_wh ?? 0) <= row.spare_wh && (row.used_already_wh ?? 0) <= row.used_wh)
      && new Set(rows.map((row) => row.period)).size === rows.length;
    const past = Array.isArray(facts.history) ? facts.history : [];
    const pastValid = valid && past.every((row) => isUtcHour(row?.period) && whole(row.spare_wh) && whole(row.used_wh))
      && new Set([...rows, ...past].map((row) => row.period)).size === rows.length + past.length;
    const inPeriod = valid && rows.every((row) => row.period.slice(0, 10) >= facts.start_day && row.period.slice(0, 10) < facts.end_day);
    // Distinct hours inside the period, as many as the period has: none is missing.
    const wholeMonths = inPeriod && /^\d{4}-\d{2}-01$/.test(facts.start_day) && /^\d{4}-\d{2}-01$/.test(facts.end_day)
      && rows.length === (Date.parse(facts.end_day) - Date.parse(facts.start_day)) / 3_600_000;
    const startKnown = isUtcHour(`${facts.record_start_day}T00`);
    const record = new Map(pastValid ? [...past, ...rows].map((row) => [row.period, row]) : []);
    const alone = pastValid && startKnown && wholeMonths ? measureExtra(rows, record, facts.record_start_day) : null;
    const missing = alone?.missing ?? null;
    const compare = alone !== null && missing === null && needsComparison(alone.months);
    const group = facts.comparison ?? {};
    const groupHours = Array.isArray(group.hours) ? group.hours : [];
    const groupProblem = !compare ? null
      : !groupHours.length ? 'This use has a usual level, so the claim needs a comparison group that got no offer.'
        : !(Number.isSafeInteger(group.homes) && group.homes >= MIN_HOMES.comparison) || typeof group.record_id !== 'string' || !group.record_id ? `The comparison group must name its record and have at least ${MIN_HOMES.comparison} homes.`
          : !groupHours.every((row) => isUtcHour(row?.period) && whole(row.used_wh)) || new Set(groupHours.map((row) => row.period)).size !== groupHours.length ? 'The comparison record must be distinct real UTC hours with whole Wh.' : null;
    const against = compare && groupProblem === null ? measureAgainstGroup(rows, record, facts.record_start_day, new Map(groupHours.map((row) => [row.period, row.used_wh]))) : null;
    const comparisonProblem = groupProblem ?? against?.problem ?? null;
    const measured = compare ? (comparisonProblem === null ? against : null) : alone;
    const usualWh = measured?.usualWh ?? 0;
    const unknownHours = measured?.unknownHours ?? 0;
    const recordComplete = pastValid && startKnown && missing === null;
    const matchedWh = recordComplete ? measured?.matchedWh ?? 0 : 0;
    const factors = { ...DEFAULT_MINT_FACTOR_PPM, ...(policy.parameters.mint_factor_ppm ?? {}) };
    const factorOf = (level) => (Number.isInteger(level) ? Number(factors[level] ?? 0) : 0);
    const spareFactor = factorOf(facts.spare_evidence_level);
    const useFactor = factorOf(facts.use_evidence_level);
    const groupFactor = compare ? factorOf(group.evidence_level) : 1_000_000;
    const factor = Math.min(spareFactor, useFactor, groupFactor);
    if (!Number.isInteger(factor) || factor < 0 || factor > 1_000_000) throw new Error('mint factors must be whole ppm from 0 to 1,000,000');
    const entitlement = wholeQuantity(Number((BigInt(matchedWh) * BigInt(factor)) / 1_000_000_000n), 'spent surplus SPK', { zero: true });
    const spent = SPENDING_KINDS.includes(facts.spending?.kind);
    const named = typeof facts.spending?.record_id === 'string' && facts.spending.record_id.length > 0;
    const scope = { site_key: facts.site_key, basis: 'generation', start_day: facts.start_day, end_day: facts.end_day };
    const declared = declaredClaims(() => findConflicts({ scheme: 'spk', layer: 'value', ...scope, carries_attribute: false }, facts.existing_claims ?? [])
      .filter((item) => item.layer === 'value'));
    return {
      entitlement,
      checks: [
        { id: 'hours-valid', pass: valid,
          explanation: valid ? `${rows.length} distinct UTC hour(s) with whole Wh.` : 'Each row must be a distinct real UTC hour with whole Wh, and nothing drawn beyond what it holds.' },
        { id: 'claims-well-formed', pass: declared.ok,
          explanation: declared.ok ? 'The site, period and declared other claims are well formed.' : `Malformed claim: ${declared.error}.` },
        { id: 'hours-in-period', pass: inPeriod, explanation: inPeriod ? 'Every hour lies inside the claimed period.' : 'An hour lies outside the claimed period.' },
        { id: 'whole-months', pass: wholeMonths,
          explanation: wholeMonths ? 'The claim covers whole calendar months, with every hour present.' : 'A claim must cover whole calendar months (UTC), with every hour present.' },
        { id: 'usual-use-known', pass: recordComplete,
          explanation: !pastValid ? 'The earlier record must be distinct real UTC hours with whole Wh.' : !startKnown ? 'The day the meter record starts is needed.'
            : missing ? `The meter record has no reading for ${missing}.` : `Usual use taken off: ${usualWh} Wh. ${unknownHours} hour(s) had too little record to judge and count for nothing.` },
        { id: 'compared-with-others', pass: comparisonProblem === null,
          explanation: comparisonProblem ?? (compare ? `Held to ${group.homes} homes that got no offer.` : 'No comparison group is needed: this meter is normally off.') },
        { id: 'comparison-evidenced', pass: groupFactor > 0, explanation: !compare ? 'No comparison group is needed.' : groupFactor > 0 ? 'An outside record supports the comparison group.' : 'The comparison group rests only on the claimant\'s own file.' },
        { id: 'spent-not-stored', pass: spent,
          explanation: spent ? `The energy was used for ${facts.spending.kind}.`
            : facts.spending?.kind === 'storage' ? 'Stored energy is deferred, not spent. It can count when it is used.' : `The use must be one of ${SPENDING_KINDS.join(', ')}.` },
        { id: 'use-record-named', pass: named, explanation: 'The use must name its consumption record.' },
        { id: 'surplus-evidenced', pass: spareFactor > 0, explanation: spareFactor > 0 ? 'An outside record supports the spare energy.' : 'The spare energy rests only on the claimant\'s own file.' },
        { id: 'spending-evidenced', pass: useFactor > 0, explanation: useFactor > 0 ? 'An outside record supports the use.' : 'The use rests only on the claimant\'s own file.' },
        { id: 'spare-and-spent-together', pass: matchedWh > 0, explanation: `${matchedWh} Wh was spare, spent in the same hour, and more than usual, net over each month.` },
        { id: 'no-other-value-issuance', pass: declared.ok && declared.value.length === 0,
          explanation: declared.ok && declared.value.length ? `Already issued against by ${declared.value.map((item) => item.scheme).join(', ')}.` : 'No other token or payment has been declared against this energy.' },
      ],
    };
  },
};

export const energyClaimRegistry = createApplicationRegistry([generationProof, spkIssuance, cleanComputeRetirement, retailerRedemption, storageShift, holdbackReconciliation, surplusSpend]);

export function surplusSpendPolicy({ id = 'surplus-spend-default', mintFactorPpm = {}, maxPerAction = 1_000_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'surplus-spend',
    adapter_version: surplusSpend.version, output_unit: 'SPK', max_per_action: maxPerAction,
    enabled: true, parameters: { mint_factor_ppm: mintFactorPpm } };
}

export function holdbackPolicy({ id = 'holdback-reconciliation-default', maxPerAction = 1_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'holdback-reconciliation',
    adapter_version: holdbackReconciliation.version, output_unit: 'SPK', max_per_action: maxPerAction,
    enabled: true, parameters: {} };
}

export function storagePolicy({ id = 'storage-shift-default', maxPerAction = 100_000_000, maxFeeMilliSpkPerKwh = 2000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'storage-shift',
    adapter_version: storageShift.version, output_unit: 'shifted_Wh', max_per_action: maxPerAction,
    enabled: true, parameters: { max_fee_milli_spk_per_kwh: maxFeeMilliSpkPerKwh } };
}

export function redemptionPolicy({ id = 'retailer-redemption-default', maxPerAction = 1_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'retailer-redemption',
    adapter_version: retailerRedemption.version, output_unit: 'redeemed_SPK', max_per_action: maxPerAction,
    enabled: true, parameters: {} };
}

export function retirementPolicy({ id = 'clean-compute-hourly', matching = 'hourly', maxPerAction = 1_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'clean-compute-retirement',
    adapter_version: cleanComputeRetirement.version, output_unit: 'matched_kWh', max_per_action: maxPerAction,
    enabled: true, parameters: { matching } };
}

export function proofPolicy({ id = 'generation-proof-default', acceptWarning = false, recordOptional = false, maxPerAction = 1_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'generation-proof',
    adapter_version: generationProof.version, output_unit: 'proven_kWh', max_per_action: maxPerAction,
    enabled: true, parameters: { accept_warning: acceptWarning, record_optional: recordOptional } };
}

export function issuancePolicy({ id = 'spk-issuance-default', mintFactorPpm = {}, maxPerAction = 1_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'spk-issuance',
    adapter_version: spkIssuance.version, output_unit: 'SPK', max_per_action: maxPerAction,
    enabled: true, parameters: { mint_factor_ppm: mintFactorPpm } };
}

export function evidenceFor(applicationId, { eventId, subject, facts }) {
  return { schema: APPLICATION_EVIDENCE_SCHEMA, application_id: applicationId, event_id: eventId,
    subject, source_kind: 'declared', facts };
}
