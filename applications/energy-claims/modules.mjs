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

const READINESS_ID = /^[a-f0-9]{64}$/;

// Malformed declared claims block the decision (with a receipt) instead of aborting it.
function declaredClaims(read) {
  try { return { ok: true, value: read() }; } catch (error) { return { ok: false, error: error.message }; }
}

// Mint factors from the SPK mint v4 specification (claim-readiness benchmark v2), in ppm.
export const DEFAULT_MINT_FACTOR_PPM = Object.freeze({ 0: 0, 1: 800000, 2: 952380, 3: 952380 });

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
            : `Evidence level ${level ?? 'missing'} is not mintable: the claimant's file alone does not back issuance.` },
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
 * state of charge must stay between empty and the declared capacity, hour by hour.
 */
const storageShift = {
  id: 'storage-shift',
  version: '1.0.0',
  assess({ evidence }) {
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
      ],
    };
  },
};

export const energyClaimRegistry = createApplicationRegistry([generationProof, spkIssuance, cleanComputeRetirement, retailerRedemption, storageShift]);

export function storagePolicy({ id = 'storage-shift-default', maxPerAction = 100_000_000 } = {}) {
  return { schema: APPLICATION_POLICY_SCHEMA, id, version: '1', application_id: 'storage-shift',
    adapter_version: storageShift.version, output_unit: 'shifted_Wh', max_per_action: maxPerAction,
    enabled: true, parameters: {} };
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
