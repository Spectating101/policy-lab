/**
 * The SolarPunk pipeline: a fleet of meter files to minted, pooled and retired SPK, as one replayable
 * bundle, run against the shared ledger.
 *
 *   fleet screen (the free checks) → per site: readiness → evidence level → generation-proof →
 *   spk-issuance (against the ledger) → hour pools (summed across sites and runs) →
 *   clean-compute retirements → product-standard conformance → one mint permit per site
 *
 * This is the off-chain attestor of the SPK mint v4 specification (section 3). It runs the readiness
 * checks and the context checks (fleet screen), decides the evidence level from what was supplied,
 * and produces the permits that MintController verifies.
 *
 * The evidence levels follow what the mint factors were measured on (claim-readiness benchmark v2):
 * - level 1 (80%): the file checks, the free public-data checks (the fleet screen) and the shared
 *   registry (the ledger);
 * - level 2 (95.238%): level 1 plus a matching independent record;
 * - level 3 (95.238% until measured): level 2 plus a signed meter the claimant does not control,
 *   covering the claim period and matching the file, with a site verification record;
 * - level 0, not mintable: a site the fleet screen holds, including one it could not check, such as a
 *   site with too few neighbours. A lone site never passes the screen, so it never mints.
 *
 * Every decision is made by a registered module and replays from its inputs. Each permit's energy is
 * set so the chain can never mint more than the issuance decision admitted. Declared facts (meter
 * files, other claims, records, workloads) are recorded as declared, not authenticated.
 */
import { createHash } from 'node:crypto';
import { inspectSignedEvidence } from '../../packages/constraint-core/src/attestation.js';
import { assessClaimReadiness } from '../../packages/constraint-core/src/claimReadiness.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, screenFleet } from '../../packages/constraint-core/src/fleetScreen.js';
import { importScreenCsv } from '../../packages/constraint-core/src/screenCsv.js';
import { stableStringify } from '../../packages/constraint-core/src/stable.js';
import { checkProductManifest, evaluateApplication, verifyApplicationAssessment } from '../../packages/policy-foundation/src/index.js';
import { emptyLedger, ledgerState } from './ledger.mjs';
import { DEFAULT_MINT_FACTOR_PPM, energyClaimRegistry, evidenceFor, hourPools, issuancePolicy, isUtcHour,
  matchingPeriod, onlyRecordMissing, proofPolicy, redemptionPolicy, retirementPolicy, storagePolicy } from './modules.mjs';

export const PIPELINE_SCHEMA = 'policylab.spk_pipeline_bundle.v2';
// Matches scripts/lib/spk_mint_v4.js BASIS and MintController.
export const PERMIT_BASIS = Object.freeze({ generation: 1, export: 2, self_consumption: 4 });
export const SPK_PER_WH_UNITS = 10n ** 15n;
export const FACTOR_ONE = 1_000_000n;

/**
 * Weather thresholds of the claim-readiness benchmark v2 (RESULTS.json thresholds.weather): the 99.5th
 * percentile of honest monthly output per kW against NASA POWER sunshine, by season, on Ausgrid homes
 * in Sydney. They hold near that climate; a fleet elsewhere should calibrate its own (calibrateFleet).
 */
export const BENCHMARK_WEATHER_RATIOS = Object.freeze({ DJF: 1.052407738708181, MAM: 1.2586541388223236, JJA: 1.3246656298042823, SON: 1.0103395273526503 });
const SEASON_OF_MONTH = ['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'];

/** The season most of the fleet's readings fall in (by each site's local month). */
export function fleetSeason(sites) {
  const counts = {};
  for (const site of sites) {
    const offset = (site.utc_offset_hours ?? 0) * 3_600_000;
    for (const iv of site.intervals) {
      const season = SEASON_OF_MONTH[new Date((typeof iv.window_start === 'number' ? iv.window_start : Date.parse(iv.window_start)) + offset).getUTCMonth()];
      counts[season] = (counts[season] ?? 0) + 1;
    }
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

const sha256 = (value) => createHash('sha256').update(typeof value === 'string' ? value : stableStringify(value)).digest('hex');
const DAY_MS = 86_400_000;
const toMs = (value) => (typeof value === 'number' ? value : Date.parse(value));
const toIso = (value) => new Date(toMs(value)).toISOString().replace('.000Z', 'Z');
const utcDay = (instant) => new Date(Math.floor(toMs(instant) / DAY_MS) * DAY_MS).toISOString().slice(0, 10);
const utcDayAfter = (instant) => new Date(Math.ceil(toMs(instant) / DAY_MS) * DAY_MS).toISOString().slice(0, 10);
const dayIndex = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** Parse one site's meter CSV: one row per interval; columns ending in _kwh become numbers (blank is null). */
export function parseIntervalsCsv(text) {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  const keys = header.split(',').map((k) => k.trim());
  return rows.filter((r) => r.trim()).map((row) => {
    const values = row.split(',');
    const item = Object.fromEntries(keys.map((key, i) => [key, (values[i] ?? '').trim()]));
    for (const key of keys) if (key.endsWith('_kwh')) item[key] = item[key] === '' ? null : Number(item[key]);
    return item;
  });
}

/** A fleet from a long or wide screening CSV (timestamp, site, kWh, lat, lon, capacity_kw, utc_offset_hours). */
export function loadFleetCsv(text, options = {}) {
  return importScreenCsv(text, options).map((site) => ({ ...site, intervals: site.intervals.map((iv) => ({ ...iv })) }));
}

/** Evidence level from what was supplied: see the header of this file. */
export function decideEvidenceLevel(readiness, screen, meter = null) {
  if (screen?.status !== 'PASS') return 0;
  if (readiness?.status === 'PASS') {
    const independent = (readiness.checks ?? []).find((check) => check.id === 'MATCHES_INDEPENDENT_RECORD');
    if (independent?.status !== 'PASS') return 1;
    return meter?.qualifies ? 3 : 2;
  }
  return onlyRecordMissing(readiness) ? 1 : 0;
}

// Custodians that are the claimant: a meter they hold cannot lift the level.
const CLAIMANT_CUSTODIANS = new Set(['site owner', 'owner', 'claimant', 'self', 'operator of the site']);

/**
 * Inspect a site's signed-meter evidence for evidence level 3: every reading signed by a registered
 * meter key (constraint-core attestation inspector, generation mode), a custodian that is not the
 * claimant, the whole claim period covered, signed generation matching the claim within 2%, and a
 * site verification record dated before the run. The clock is the run's evaluatedAt, so it replays.
 */
export async function inspectMeterEvidence({ attestation, siteId, readiness, evaluatedAt }) {
  const inspection = await inspectSignedEvidence(attestation?.payload, attestation?.registry,
    { now: Math.floor(Date.parse(evaluatedAt) / 1000), require_surplus: false, min_quality: 0.9 });
  const accepted = inspection.accepted_attestations.filter((row) => row.site_id === siteId);
  const meters = new Map((attestation?.registry?.meters ?? []).map((m) => [String(m.meter_id), m]));
  const custodians = [...new Set(accepted.map((row) => String(meters.get(row.meter_id)?.custodian ?? '').trim().toLowerCase()))];
  const signedKwh = Math.round(accepted.reduce((sum, row) => sum + (row.generation_kwh ?? 0), 0) * 1000) / 1000;
  const claimed = Number(readiness?.claim?.kwh ?? 0);
  const starts = accepted.map((row) => Date.parse(row.window_start));
  const ends = accepted.map((row) => Date.parse(row.window_end));
  const verification = attestation?.site_verification ?? null;
  const checks = [
    { id: 'all-readings-verified', pass: accepted.length > 0 && inspection.summary.rejected_records === 0 && accepted.length === inspection.summary.input_records,
      explanation: `${accepted.length} of ${inspection.summary.input_records} readings verified against registered meter keys; ${inspection.summary.rejected_records} rejected.` },
    { id: 'meter-independent', pass: custodians.length > 0 && custodians.every((c) => c && !CLAIMANT_CUSTODIANS.has(c)),
      explanation: custodians.length ? `Meter custodian: ${custodians.join(', ')}.` : 'No meter custodian declared.' },
    { id: 'covers-claim-period', pass: accepted.length > 0 && Math.min(...starts) <= Date.parse(readiness?.claim?.period_start) && Math.max(...ends) >= Date.parse(readiness?.claim?.period_end),
      explanation: 'The signed readings must cover the whole claim period.' },
    { id: 'matches-file', pass: claimed > 0 && signedKwh >= claimed && signedKwh <= claimed * 1.02,
      explanation: `Signed generation ${signedKwh} kWh against the claimed ${claimed} kWh (must match within 2%).` },
    { id: 'site-verified', pass: Boolean(verification?.reference && verification?.inspector && verification?.date && verification.date <= String(evaluatedAt).slice(0, 10)),
      explanation: verification?.reference ? `Site verification: ${verification.reference} (${verification.date}).` : 'No site verification record.' },
  ];
  return { qualifies: checks.every((c) => c.pass), checks, signed_generation_kwh: signedKwh, inspection_evidence_hash: inspection.evidence_hash };
}

/**
 * Other claims declared in a readiness request, as layer claims. A claim that does not say its layer
 * is treated as a payment that also carries the green attribute, the conservative reading.
 */
export function declaredLayerClaims(request, siteKey) {
  return (request.other_claims ?? []).map((claim, index) => {
    const layer = claim.layer ?? 'value';
    if (!['attribute', 'value', 'proof'].includes(layer)) throw new Error(`other_claims[${index}].layer must be attribute, value or proof`);
    return {
      scheme: String(claim.scheme ?? `declared claim ${index + 1}`),
      layer,
      site_key: siteKey,
      basis: claim.covers ?? claim.basis,
      start_day: utcDay(claim.period_start),
      end_day: utcDayAfter(claim.period_end),
      ...(layer === 'value' ? { carries_attribute: claim.carries_attribute ?? true } : {}),
      reference: claim.reference ?? null,
    };
  });
}

/** The largest permit energy whose on-chain mint stays at or below the admitted whole SPK. */
export function permitEnergyWh(admittedSpk, factorPpm) {
  if (!Number.isInteger(admittedSpk) || admittedSpk < 0) throw new Error('admittedSpk must be whole');
  if (!Number.isInteger(factorPpm) || factorPpm <= 0) return 0;
  return Number((BigInt(admittedSpk) * 10n ** 9n) / BigInt(factorPpm));
}

/** What MintController.quote returns for a permit, in token units (18 decimals). */
export function chainQuote(energyWh, factorPpm) {
  return (BigInt(energyWh) * SPK_PER_WH_UNITS * BigInt(factorPpm)) / FACTOR_ONE;
}

async function decide(applicationId, policy, eventId, subject, facts, quantity, evaluatedAt) {
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy,
    evidence: evidenceFor(applicationId, { eventId, subject, facts }),
    request: { subject, quantity: Math.max(1, quantity) },
    evaluated_at: evaluatedAt,
  });
}

const admitted = (assessment) => (assessment.decision.decision === 'ADMIT_WITH_LIMIT' ? assessment.decision.capacity.admitted_maximum : 0);

async function runSite({ site, request, screen, attestation, priorClaims, evaluatedAt }) {
  const siteKey = request.site_key ?? site.id;
  const intervals = site.intervals.map((iv) => ({ ...iv, window_start: toIso(iv.window_start), window_end: toIso(iv.window_end) }));
  const declared = declaredLayerClaims(request, siteKey);
  // The readiness check treats every overlapping claim as a double claim. A claim that holds only the
  // green attribute (a T-REC) does not compete with a proof or with SPK, which carries no green claim,
  // so it is left out of readiness and checked by spk-issuance under the layer rules instead.
  const competing = (request.other_claims ?? []).filter((claim) => (claim.layer ?? 'value') !== 'attribute');
  const { site_key: _ignored, ...readinessRequest } = request;
  const readiness = await assessClaimReadiness({ intervals, ...readinessRequest, other_claims: competing });
  const meter = attestation ? await inspectMeterEvidence({ attestation, siteId: site.id, readiness, evaluatedAt }) : null;
  const level = decideEvidenceLevel(readiness, screen, meter);
  const factorPpm = DEFAULT_MINT_FACTOR_PPM[level] ?? 0;
  const basis = readiness.claim.basis;
  const period = { start_day: utcDay(readiness.claim.period_start), end_day: utcDayAfter(readiness.claim.period_end) };
  // Earlier mints, in the ledger and in this run, compete like any other declared claim.
  const existing = [...declared, ...priorClaims];

  const proof = await decide('generation-proof', proofPolicy({ recordOptional: true }), `proof:${readiness.readiness_id}`, `site:${siteKey}`,
    { readiness, site_key: siteKey, ...period, existing_claims: existing }, Math.floor(readiness.claim.kwh), evaluatedAt);
  const proven = admitted(proof);
  const issuance = await decide('spk-issuance', issuancePolicy(), `mint:${readiness.readiness_id}`, `site-owner:${siteKey}`,
    { proof_assessment: JSON.parse(JSON.stringify(proof)), evidence_level: level, carries_attribute: false, existing_claims: existing },
    Math.floor((proven * factorPpm) / 1_000_000), evaluatedAt);
  const minted = admitted(issuance);
  const energyWh = permitEnergyWh(minted, factorPpm);
  // Pools are capped at what the chain will actually mint, so SpkHourPools accepts the backing.
  const chainWh = Number(chainQuote(energyWh, factorPpm) / SPK_PER_WH_UNITS);
  const pools = minted > 0 ? hourPools(intervals, { basis, factorPpm, mintedSpk: minted, capWh: chainWh }) : [];
  return {
    site_id: site.id,
    site_key: siteKey,
    site: {
      capacity_w: Number.isFinite(request.site?.capacity_kw) ? Math.round(request.site.capacity_kw * 1000) : null,
      commissioned_day: request.site?.commissioning_date ? dayIndex(utcDay(request.site.commissioning_date)) : null,
    },
    screen_status: screen?.status ?? 'NOT_SCREENED',
    screen_findings: screen?.findings ?? [],
    // Screen checks this run could not perform (the weather check needs calibrated sunshine data).
    screen_not_run: (screen?.not_run ?? []).map((note) => note.split(':')[0]),
    readiness,
    meter_evidence: meter,
    evidence_level: level,
    mint_factor_ppm: factorPpm,
    proof,
    issuance,
    minted_spk: minted,
    pools,
    recorded_claim: minted > 0 ? { scheme: 'spk', layer: 'value', carries_attribute: false, site_key: siteKey, basis, ...period, reference: readiness.readiness_id } : null,
    permit: minted > 0 ? {
      siteId: `0x${sha256(`spk-site:${siteKey}`)}`,
      siteKey: `0x${sha256(`spk-site-key:${siteKey}`)}`,
      startDay: dayIndex(period.start_day),
      endDay: dayIndex(period.end_day),
      basis: PERMIT_BASIS[basis],
      energyWh,
      evidenceLevel: level,
      readinessId: `0x${readiness.readiness_id}`,
      policyVersion: 1,
      nonce: `0x${sha256(`spk-permit:${readiness.readiness_id}`)}`,
      expected_chain_units: chainQuote(energyWh, factorPpm).toString(),
    } : null,
  };
}

/**
 * Run the whole pipeline over a fleet.
 * @param {object} input
 * @param {Array} input.sites [{ id, lat, lon, capacity_kw, utc_offset_hours?, intervals }]; interval times are ISO strings or epoch ms
 * @param {object} input.claims readiness request per site id ({ site_key?, claim, site, other_claims, independent_records }); sites without one are screened only
 * @param {Array} [input.workloads] compute consumption records: { facility, hour, energy_wh, record_id }
 * @param {string} [input.matching] retirement matching: hourly (default), daily or annual
 * @param {object} [input.ledger] the ledger to run against (defaults to an empty one)
 * @param {object} [input.thresholds] fleet-screen thresholds (defaults to the benchmark calibration)
 * @param {object} [input.irradiance] daily sunshine per cell ({ '<cell>': { YYYYMMDD: kWh/m2 } }, scripts/fetch_irradiance.mjs);
 *   with it, the weather check runs at the benchmark's seasonal threshold unless thresholds set one
 * @param {object} [input.attestations] signed-meter evidence per site id: { registry, payload, site_verification }
 * @param {Array} [input.storage] batteries that shift backing in time: { storage_id, site_key, capacity_wh, round_trip_ppm, reference, flows: [{ hour, charge_wh, discharge_wh }] }
 * @param {Array} [input.retailers] licensed retailers: { id, licence_reference, delivery_contracts: [{ site_key, covers, period_start, period_end }] }
 * @param {Array} [input.redemptions] redemption requests, in order: { request_id, retailer_id, spk, holder_spk }
 * @param {string} input.evaluatedAt ISO timestamp recorded in every receipt
 * @param {object} [input.manifest] product manifest to check against the standard, with input.readJson
 */
export async function runPipeline({ sites, claims = {}, workloads = [], matching = 'hourly', ledger = emptyLedger(), thresholds: given = BENCHMARK_DEFAULT_THRESHOLDS,
  irradiance = null, attestations = {}, storage = [], retailers = [], redemptions = [], evaluatedAt, manifest, readJson }) {
  if (!Array.isArray(sites) || !sites.length) throw new Error('sites must list at least one site');
  if (!evaluatedAt) throw new Error('evaluatedAt is required so the bundle replays');
  const before = ledgerState(ledger);
  const screenSites = sites.map((site) => ({ ...site, intervals: site.intervals.map((iv) => ({ ...iv, window_start: toMs(iv.window_start), window_end: toMs(iv.window_end) })) }));
  // With sunshine data, the weather check runs: at the given ratio, or the benchmark's for the fleet's season.
  const season = irradiance ? fleetSeason(sites) : null;
  const thresholds = irradiance && given.weather_ratio == null
    ? { ...given, weather_ratio: BENCHMARK_WEATHER_RATIOS[season], weather_source: `claim-readiness benchmark v2, ${season} (Sydney calibration)` }
    : given;
  const screen = screenFleet({ sites: screenSites, irradiance, thresholds });
  const screenById = new Map(screen.map((result) => [result.site_id, result]));

  const siteResults = [];
  // Mints inside this run compete with each other too: the same energy listed twice cannot mint twice.
  const priorClaims = [...before.claims];
  for (const site of sites) {
    const request = claims[site.id];
    if (!request) continue;
    const result = await runSite({ site, request, screen: screenById.get(site.id), attestation: attestations[site.id], priorClaims: [...priorClaims], evaluatedAt });
    if (result.recorded_claim) priorClaims.push(result.recorded_claim);
    siteResults.push(result);
  }

  // Hour pools: the ledger's, plus what this run's mints back, summed across sites.
  const added = new Map();
  for (const result of siteResults) for (const pool of result.pools) added.set(pool.period, (added.get(pool.period) ?? 0) + pool.backed_wh);
  const pools = new Map(before.pools.map((p) => [p.period, { ...p }]));
  for (const [period, wh] of added) {
    const pool = pools.get(period) ?? { period, backed_wh: 0, covered_wh: 0 };
    pools.set(period, { ...pool, backed_wh: pool.backed_wh + wh });
  }
  // Storage: a battery that charged from backed hours and discharged later moves that backing in time.
  const storageResults = [];
  const shifts = new Map();
  for (const unit of storage) {
    const hoursInvolved = new Set((unit.flows ?? []).map((f) => f.hour));
    const facts = { storage: unit, pools: [...pools.values()].filter((p) => hoursInvolved.has(p.period)).map((p) => ({ ...p })) };
    const total = (unit.flows ?? []).reduce((sum, f) => sum + (Number.isInteger(f.discharge_wh) ? f.discharge_wh : 0), 0);
    const assessment = await decide('storage-shift', storagePolicy(), `storage:${unit.storage_id}`, `storage:${unit.storage_id}`, facts, total, evaluatedAt);
    const shifted = admitted(assessment);
    if (shifted > 0) {
      for (const f of unit.flows) {
        const delta = (f.discharge_wh ?? 0) - (f.charge_wh ?? 0);
        if (!delta) continue;
        const pool = pools.get(f.hour) ?? { period: f.hour, backed_wh: 0, covered_wh: 0 };
        pools.set(f.hour, { ...pool, backed_wh: pool.backed_wh + delta });
        shifts.set(f.hour, (shifts.get(f.hour) ?? 0) + delta);
      }
    }
    storageResults.push({ storage_id: unit.storage_id, site_key: unit.site_key, shifted_wh: shifted, assessment });
  }
  const poolsBefore = [...pools.values()].sort((a, b) => a.period.localeCompare(b.period)).map((p) => ({ ...p }));

  const minted = siteResults.reduce((sum, s) => sum + s.minted_spk, 0);
  let balance = before.minted_spk - before.retired_spk + minted;
  const coveredByRecord = new Map(Object.entries(before.record_covered));
  const retirements = [];
  const ordered = [...workloads].sort((a, b) => String(a.hour).localeCompare(String(b.hour)) || String(a.record_id).localeCompare(String(b.record_id)));
  for (const workload of ordered) {
    const window = isUtcHour(workload.hour) ? matchingPeriod(workload.hour, matching) : null;
    const inWindow = window ? [...pools.values()].filter((p) => p.period.startsWith(window)).sort((a, b) => a.period.localeCompare(b.period)) : [];
    const already = coveredByRecord.get(workload.record_id) ?? 0;
    const uncoveredKwh = Number.isInteger(workload.energy_wh) ? Math.floor(Math.max(0, workload.energy_wh - already) / 1000) : 0;
    const remainingKwh = Math.floor(inWindow.reduce((sum, p) => sum + p.backed_wh - p.covered_wh, 0) / 1000);
    const burn = Math.min(uncoveredKwh, remainingKwh, balance);
    const assessment = await decide('clean-compute-retirement', retirementPolicy({ matching }),
      `retire:${workload.record_id}:${already}`, `compute:${workload.facility}`,
      { workload, spk_burned: burn, pools: inWindow.map((p) => ({ ...p })), record_covered_wh: already }, burn, evaluatedAt);
    const covered = admitted(assessment);
    const draws = [];
    if (covered > 0) {
      let need = covered * 1000;
      for (const pool of inWindow) {
        const take = Math.min(need, pool.backed_wh - pool.covered_wh);
        if (take > 0) { pools.get(pool.period).covered_wh += take; draws.push({ period: pool.period, wh: take }); }
        need -= take;
        if (!need) break;
      }
      balance -= covered;
      coveredByRecord.set(workload.record_id, already + covered * 1000);
    }
    retirements.push({ record_id: workload.record_id, hour: workload.hour, energy_wh: workload.energy_wh, burned_spk: covered, draws, assessment });
  }

  const retired = retirements.reduce((sum, r) => sum + r.burned_spk, 0);

  // Redemption by licensed retailers: capacity is SPK minted from energy delivered through them.
  const claimByReference = new Map(priorClaims.map((c) => [c.reference, c]));
  const allMints = [...before.mints, ...siteResults.filter((s) => s.minted_spk > 0).map((s) => ({ site_key: s.site_key, readiness_id: s.readiness.readiness_id, spk: s.minted_spk }))]
    .map((m) => { const c = claimByReference.get(m.readiness_id) ?? {}; return { ...m, basis: c.basis, start_day: c.start_day, end_day: c.end_day }; });
  const contractsOf = (retailer) => (retailer?.delivery_contracts ?? []).map((c) => ({ site_key: c.site_key, covers: c.covers,
    start_day: utcDay(c.period_start), end_day: utcDayAfter(c.period_end) }));
  const redeemedBy = new Map(Object.entries(before.redeemed_by_retailer ?? {}));
  let circulating = before.minted_spk - before.retired_spk - (before.redeemed_spk ?? 0) + minted - retired;
  const circulatingBeforeRedemption = circulating;
  const redeemableBefore = (retailer) => {
    const contracts = contractsOf(retailer).filter((c) => ['export', 'generation'].includes(c.covers));
    const backing = allMints.filter((m) => m.basis !== 'self_consumption' && contracts.some((c) => c.site_key.trim().toUpperCase() === m.site_key.trim().toUpperCase()
      && (c.covers === m.basis || c.covers === 'generation') && c.start_day <= m.start_day && m.end_day <= c.end_day)).reduce((sum, m) => sum + m.spk, 0);
    return Math.max(0, backing - (redeemedBy.get(retailer.id) ?? 0));
  };
  const capacityBefore = retailers.reduce((sum, r) => sum + redeemableBefore(r), 0);
  const redemptionResults = [];
  for (const request of redemptions) {
    const retailer = retailers.find((r) => r.id === request.retailer_id);
    const already = redeemedBy.get(request.retailer_id) ?? 0;
    const facts = { retailer: retailer ? { id: retailer.id, licence_reference: retailer.licence_reference, delivery_contracts: contractsOf(retailer) } : {},
      mints: allMints, already_redeemed_spk: already, holder_spk: Math.min(Number.isInteger(request.holder_spk) ? request.holder_spk : 0, circulating) };
    const probe = await decide('retailer-redemption', redemptionPolicy(), `redeem-probe:${request.request_id}`, `holder:${request.request_id}`, facts, 1, evaluatedAt);
    // Fill what capacity and holdings allow, first come first served.
    const fill = Math.min(Number.isInteger(request.spk) ? request.spk : 0, probe.entitlement);
    const assessment = await decide('retailer-redemption', redemptionPolicy(), `redeem:${request.request_id}`, `holder:${request.request_id}`, facts, fill, evaluatedAt);
    const redeemedSpk = admitted(assessment);
    if (redeemedSpk > 0) { redeemedBy.set(request.retailer_id, already + redeemedSpk); circulating -= redeemedSpk; }
    redemptionResults.push({ request_id: request.request_id, retailer_id: request.retailer_id, requested_spk: request.spk, redeemed_spk: redeemedSpk, assessment });
  }
  const redeemed = redemptionResults.reduce((sum, r) => sum + r.redeemed_spk, 0);
  const capacity = retailers.map((retailer) => {
    const contracts = contractsOf(retailer).filter((c) => ['export', 'generation'].includes(c.covers));
    const backing = allMints.filter((m) => m.basis !== 'self_consumption' && contracts.some((c) => c.site_key.trim().toUpperCase() === m.site_key.trim().toUpperCase()
      && (c.covers === m.basis || c.covers === 'generation') && c.start_day <= m.start_day && m.end_day <= c.end_day)).reduce((sum, m) => sum + m.spk, 0);
    const done = redeemedBy.get(retailer.id) ?? 0;
    return { retailer_id: retailer.id, backing_spk: backing, redeemed_spk: done, remaining_spk: Math.max(0, backing - done) };
  });
  const remainingCapacity = capacity.reduce((sum, c) => sum + c.remaining_spk, 0);

  const bundle = {
    schema: PIPELINE_SCHEMA,
    evaluated_at: evaluatedAt,
    matching,
    thresholds,
    irradiance,
    inputs_sha256: { sites: sha256(sites), claims: sha256(claims), workloads: sha256(workloads), attestations: sha256(attestations) },
    ledger_before: before,
    screen,
    sites: siteResults,
    pools_added: [...added].sort(([a], [b]) => a.localeCompare(b)).map(([period, wh]) => ({ period, wh })),
    storage: storageResults,
    pool_shifts: [...shifts].sort(([a], [b]) => a.localeCompare(b)).map(([period, wh]) => ({ period, wh })),
    pools_before_retirement: poolsBefore,
    retirements,
    pools_after: [...pools.values()].sort((a, b) => a.period.localeCompare(b.period)),
    retailers,
    redemptions: redemptionResults,
    redemption_capacity: capacity,
    balance: { minted_spk: minted, retired_spk: retired, redeemed_spk: redeemed, circulating_spk_after: circulating,
      // Published like a reserve ratio: the share of circulating SPK a retailer stands ready to redeem for delivered kWh.
      redeemable_share_before_redemption: circulatingBeforeRedemption > 0 ? Math.round((Math.min(capacityBefore, circulatingBeforeRedemption) / circulatingBeforeRedemption) * 10_000) / 10_000 : 0,
      redeemable_share: circulating > 0 ? Math.round((Math.min(remainingCapacity, circulating) / circulating) * 10_000) / 10_000 : 0 },
    conformance: manifest ? checkProductManifest(manifest, { registry: energyClaimRegistry, readJson }) : null,
  };
  bundle.summary = summarize(bundle);
  return bundle;
}

export function summarize(bundle) {
  return {
    screened_sites: bundle.screen.length,
    screen: Object.fromEntries(bundle.screen.map((s) => [s.site_id, s.status])),
    sites: Object.fromEntries(bundle.sites.map((s) => [s.site_id, s.minted_spk > 0
      ? `level ${s.evidence_level}: ${admitted(s.proof)} proven kWh -> ${s.minted_spk} SPK`
      : `not minted (${[s.screen_status !== 'PASS' && `screen ${s.screen_status}`, `readiness ${s.readiness.status}`,
        `issuance ${s.issuance.decision.admission.blocking_rules.map((id) => id.split(':')[1]).join(', ') || s.issuance.decision.decision}`].filter(Boolean).join('; ')})`])),
    screen_checks_not_run: [...new Set(bundle.sites.flatMap((s) => s.screen_not_run))],
    minted_spk: bundle.balance.minted_spk,
    pool_hours: bundle.pools_after.length,
    retirements: bundle.retirements.map((r) => `${r.hour}: ${r.burned_spk ? `${r.burned_spk} SPK retired` : `blocked (${r.assessment.decision.admission.blocking_rules.map((id) => id.split(':')[1]).join(', ')})`}`),
    retired_spk: bundle.balance.retired_spk,
    storage: (bundle.storage ?? []).map((s) => `${s.storage_id}: ${s.shifted_wh ? `${s.shifted_wh} Wh shifted` : `refused (${s.assessment.decision.admission.blocking_rules.map((id) => id.split(':')[1]).join(', ')})`}`),
    redemptions: (bundle.redemptions ?? []).map((r) => `${r.request_id} at ${r.retailer_id}: ${r.redeemed_spk} of ${r.requested_spk} SPK redeemed`),
    redeemed_spk: bundle.balance.redeemed_spk,
    circulating_spk_after: bundle.balance.circulating_spk_after,
    redeemable_share_before_redemption: bundle.balance.redeemable_share_before_redemption,
    redeemable_share: bundle.balance.redeemable_share,
    product_conforms: bundle.conformance ? bundle.conformance.conforms : null,
  };
}

/**
 * Check a bundle: every assessment replays, the accounting holds, and, when the original inputs are
 * supplied, rerunning the pipeline against the same ledger reproduces the bundle byte for byte.
 */
export async function verifyBundle(bundle, inputs) {
  const problems = [];
  if (bundle?.schema !== PIPELINE_SCHEMA) return { ok: false, problems: [`schema must be ${PIPELINE_SCHEMA}`] };
  const assessments = [
    ...bundle.sites.flatMap((s) => [[`${s.site_id} proof`, s.proof], [`${s.site_id} issuance`, s.issuance]]),
    ...bundle.retirements.map((r) => [`retirement ${r.record_id}`, r.assessment]),
    ...(bundle.redemptions ?? []).map((r) => [`redemption ${r.request_id}`, r.assessment]),
    ...(bundle.storage ?? []).map((s) => [`storage ${s.storage_id}`, s.assessment]),
  ];
  for (const [name, assessment] of assessments) {
    try { await verifyApplicationAssessment(assessment, energyClaimRegistry); } catch (error) { problems.push(`${name} does not replay: ${error.message}`); }
  }
  for (const site of bundle.sites) {
    const backed = site.pools.reduce((sum, p) => sum + p.backed_wh, 0);
    if (backed > site.minted_spk * 1000) problems.push(`${site.site_id}: pools back more than was minted`);
    if (site.permit && BigInt(backed) * SPK_PER_WH_UNITS > BigInt(site.permit.expected_chain_units)) problems.push(`${site.site_id}: pools back more than the chain will mint`);
    if (site.minted_spk !== admitted(site.issuance)) problems.push(`${site.site_id}: minted SPK differs from the issuance decision`);
    if (site.permit && BigInt(site.permit.expected_chain_units) > BigInt(site.minted_spk) * 10n ** 18n) {
      problems.push(`${site.site_id}: the permit would let the chain mint more than the issuance decision admitted`);
    }
    if (site.minted_spk > 0 && site.screen_status !== 'PASS') problems.push(`${site.site_id}: minted although the fleet screen did not pass`);
  }
  for (const pool of bundle.pools_after) if (pool.covered_wh > pool.backed_wh) problems.push(`pool ${pool.period} covers more than it backs`);
  if (bundle.balance.minted_spk !== bundle.sites.reduce((sum, s) => sum + s.minted_spk, 0)) problems.push('minted SPK does not add up across sites');
  if (bundle.balance.retired_spk !== bundle.retirements.reduce((sum, r) => sum + r.burned_spk, 0)) problems.push('retired SPK does not add up');
  const shiftNet = (bundle.pool_shifts ?? []).reduce((sum, s) => sum + s.wh, 0);
  if (shiftNet > 0) problems.push('storage created backing: discharge exceeds charge');
  if ((bundle.balance.redeemed_spk ?? 0) !== (bundle.redemptions ?? []).reduce((sum, r) => sum + r.redeemed_spk, 0)) problems.push('redeemed SPK does not add up');
  for (const c of bundle.redemption_capacity ?? []) if (c.redeemed_spk > c.backing_spk) problems.push(`${c.retailer_id} redeemed more than its contracted energy backs`);
  if (bundle.balance.circulating_spk_after < 0) problems.push('more SPK retired and redeemed than exists');
  if (inputs) {
    const { weather_source: _derived, ...given } = bundle.thresholds;
    const thresholds = _derived ? { ...given, weather_ratio: null } : bundle.thresholds;
    const rerun = await runPipeline({ ...inputs, matching: bundle.matching, thresholds, irradiance: bundle.irradiance, evaluatedAt: bundle.evaluated_at });
    if (stableStringify(rerun) !== stableStringify(bundle)) problems.push('rerunning the pipeline on the inputs does not reproduce the bundle');
  }
  return { ok: problems.length === 0, problems };
}
