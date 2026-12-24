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
 * The evidence levels follow what the mint factors were measured on (claim-readiness benchmark v2), with
 * one rule added after review (2026-11-28): a fabricated site built from public sunshine data and a PV
 * model passes every free check, so nothing below an authenticated record can mint.
 * - level 1 (screening only, mints nothing): the file checks, the free public-data checks (the fleet
 *   screen) and the shared registry (the ledger), with no record or only a declared one;
 * - level 2 (95.238%): level 1 plus a matching independent record that is authenticated: signed by a
 *   registered utility, grid operator, licensed retailer or metering authority the claimant is not;
 * - level 3 (95.238% until measured): level 2 plus a signed meter the claimant does not control,
 *   covering the claim period and matching the file, with a site verification record;
 * - level 0, not mintable: a site the fleet screen holds, including one it could not check, such as a
 *   site with too few neighbours. A lone site never passes the screen, so it never mints.
 *
 * Every decision is made by a registered module and replays from its inputs. Each permit's energy is
 * set so the chain can never mint more than the issuance decision admitted. Declared facts (meter
 * files, other claims, records, workloads) are recorded as declared, not authenticated.
 */
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { getBytes, keccak256, toUtf8Bytes, verifyMessage } from 'ethers';
import { inspectSignedEvidence } from '../../packages/constraint-core/src/attestation.js';
import { assessClaimReadiness } from '../../packages/constraint-core/src/claimReadiness.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, screenFleet } from '../../packages/constraint-core/src/fleetScreen.js';
import { importScreenCsv } from '../../packages/constraint-core/src/screenCsv.js';
import { stableStringify } from '../../packages/constraint-core/src/stable.js';
import { checkProductManifest, evaluateApplication, verifyApplicationAssessment } from '../../packages/policy-foundation/src/index.js';
import { emptyLedger, ledgerState } from './ledger.mjs';
import { DEFAULT_MINT_FACTOR_PPM, energyClaimRegistry, evidenceFor, hourPools, issuancePolicy, isUtcHour,
  holdbackPolicy, matchingPeriod, onlyRecordMissing, proofPolicy, redemptionPolicy, retirementPolicy, storagePolicy } from './modules.mjs';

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
export function decideEvidenceLevel(readiness, screen, meter = null, recordAuth = null) {
  if (screen?.status !== 'PASS') return 0;
  if (readiness?.status === 'PASS') {
    const independent = (readiness.checks ?? []).find((check) => check.id === 'MATCHES_INDEPENDENT_RECORD');
    if (independent?.status !== 'PASS' || !recordAuth?.authenticated) return 1;
    return meter?.qualifies ? 3 : 2;
  }
  return onlyRecordMissing(readiness) ? 1 : 0;
}

// Issuers whose signed records can authenticate a claim. The claimant can never be one.
export const RECORD_ISSUER_KINDS = Object.freeze(['utility', 'grid_operator', 'licensed_retailer', 'metering_authority']);

// The signature schemes a record issuer may use. Utilities and registries sign with PKI keys (P-256),
// meters and demo issuers with secp256k1 (EIP-191). Anything else does not authenticate.
// 'p256-sha256' is an ECDSA P-256 / SHA-256 signature (raw r||s, base64url) over the 32-byte record
// digest. It is the ES256 primitive, but not a JWS envelope: a JWS signs its own header and payload.
export const RECORD_SIGNATURE_SCHEMES = Object.freeze(['eip191-secp256k1', 'p256-sha256']);
export const RECORD_SCHEMA = 'policylab.independent_record.v1';

/**
 * The fields of an independent record an issuer signs. The schema and domain separate it from any
 * other signed message; the issuer id, site and period bind it to one issuer, one site and one claim
 * period; meter_id and read_quality carry what real meter data feeds carry.
 */
export function recordPayload(record, siteKey) {
  const iso = (v) => new Date(v).toISOString();
  return { schema: RECORD_SCHEMA, domain: 'policylab.energy-claims', issuer_id: record.issuer_id ?? null,
    signature_scheme: record.signature_scheme ?? 'eip191-secp256k1', key_id: record.key_id ?? null, site_key: siteKey, meter_id: record.meter_id ?? null,
    kind: String(record.kind), period_start: iso(record.period_start), period_end: iso(record.period_end),
    generation_kwh: record.generation_kwh ?? null, export_kwh: record.export_kwh ?? null, import_kwh: record.import_kwh ?? null,
    read_quality: record.read_quality ?? null, interval_export_sha256: record.interval_export_sha256 ?? null,
    reference: record.reference ?? null };
}
export const recordDigest = (record, siteKey) => keccak256(toUtf8Bytes(stableStringify(recordPayload(record, siteKey))));

function signatureValid(record, issuer, siteKey, digest = recordDigest(record, siteKey)) {
  if (!issuer || !record.signature) return false;
  try {
    const scheme = record.signature_scheme ?? 'eip191-secp256k1';
    if (scheme === 'eip191-secp256k1') {
      return Boolean(issuer.address) && verifyMessage(getBytes(digest), String(record.signature)).toLowerCase() === String(issuer.address).toLowerCase();
    }
    if (scheme === 'p256-sha256') {
      const key = createPublicKey(String(issuer.public_key_pem));
      // Only a P-256 key: another curve must not verify under this scheme.
      if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return false;
      return verifySignature('sha256', Buffer.from(getBytes(digest)), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(String(record.signature), 'base64url'));
    }
  } catch { return false; }
  return false;
}

/**
 * Authenticate a claim's independent records. A record counts only if:
 * - its signature, in a supported scheme, recovers to the key registered for its issuer;
 * - the issuer is a utility, grid operator, licensed retailer or metering authority, with a named
 *   custodian that is not the claimant;
 * - the issuer's key was in service over the record's period (valid_from, valid_until, retired_at for
 *   a normal rotation), and has not been revoked: a key revoked for compromise authenticates nothing
 *   evaluated after the revocation, whatever period a record names, since a thief can backdate;
 * - the issuer names the meter (meter_id);
 * - the reading is actual, not estimated;
 * - its period is exactly the claim period, so one signed record cannot back a different period.
 * The claim is authenticated only if every record it supplies is: an unsigned record next to a
 * signed one could otherwise carry the matching figure while the signed one carried the signature.
 */
export function inspectRecordAuthentication({ request, siteKey, issuers = [], readiness, evaluatedAt = null }) {
  const claimStart = Date.parse(readiness?.claim?.period_start);
  const claimEnd = Date.parse(readiness?.claim?.period_end);
  const now = evaluatedAt == null ? Infinity : Date.parse(evaluatedAt);
  const at = (v, fallback) => (v == null ? fallback : Date.parse(v));
  const assess = (record, issuer) => {
    const start = Date.parse(record.period_start);
    const end = Date.parse(record.period_end);
    const custodian = String(issuer?.custodian ?? '').trim().toLowerCase();
    return {
      signed_by_registered_key: RECORD_SIGNATURE_SCHEMES.includes(record.signature_scheme ?? 'eip191-secp256k1') && signatureValid(record, issuer, siteKey),
      issuer_kind_accepted: Boolean(issuer && RECORD_ISSUER_KINDS.includes(issuer.kind)),
      issuer_not_claimant: Boolean(issuer && custodian && !CLAIMANT_CUSTODIANS.has(custodian)),
      key_valid_for_period: Boolean(issuer) && at(issuer.valid_from, -Infinity) <= start
        && end <= Math.min(at(issuer.valid_until, Infinity), at(issuer.retired_at, Infinity)),
      // Without an evaluation time a revoked key is treated as revoked.
      key_not_revoked: Boolean(issuer) && (issuer.revoked_at == null || (evaluatedAt != null && Date.parse(issuer.revoked_at) > now)),
      meter_named: typeof record.meter_id === 'string' && record.meter_id.trim() !== '',
      actual_read: record.read_quality === 'actual',
      matches_claim_period: start === claimStart && end === claimEnd,
    };
  };
  const results = (request.independent_records ?? []).map((record) => {
    // An issuer may hold several keys (rotation): every registered key with this issuer_id, and the
    // record's key_id if it names one, is tried; the record counts if one of them passes every check.
    const keys = issuers.filter((i) => String(i.issuer_id) === String(record.issuer_id ?? '') && (record.key_id == null || i.key_id === record.key_id));
    const tried = (keys.length ? keys : [null]).map((issuer) => assess(record, issuer));
    const checks = tried.find((c) => Object.values(c).every(Boolean)) ?? tried[0];
    return { reference: record.reference ?? null, issuer_id: record.issuer_id ?? null, key_id: record.key_id ?? null, ...checks, authenticated: Object.values(checks).every(Boolean) };
  });
  return { authenticated: results.length > 0 && results.every((r) => r.authenticated), records: results };
}

// Custodians that are the claimant: a meter they hold cannot lift the level.
// ---------------------------------------------------------------- holdback reconciliation

export const STATEMENT_SCHEMA = 'policylab.reconciliation_statement.v1';
/** UTC calendar quarter of the last instant of a period, e.g. 2026-Q2 for a period ending 2026-06-04. */
export function calendarQuarter(periodEnd) {
  const d = new Date(Date.parse(periodEnd) - 1);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}
const HOLDBACK_WINDOW_MS = 400 * 86_400_000;

/** The fields of a reconciliation statement its issuer signs: it names exactly the claims it reconciles. */
export function statementPayload(st) {
  const iso = (v) => new Date(v).toISOString();
  return { schema: STATEMENT_SCHEMA, domain: 'policylab.energy-claims', issuer_id: st.issuer_id ?? null, key_id: st.key_id ?? null,
    signature_scheme: st.signature_scheme ?? 'eip191-secp256k1', site_key: st.site_key ?? null, meter_id: st.meter_id ?? null,
    period_start: iso(st.period_start), period_end: iso(st.period_end), generation_kwh: st.generation_kwh ?? null,
    read_quality: st.read_quality ?? null,
    readings: [...(st.readings ?? [])].map((r) => ({
      readiness_id: String(r?.readiness_id ?? ''),
      period_start: iso(r?.period_start),
      period_end: iso(r?.period_end),
      generation_kwh: r?.generation_kwh ?? null,
    })).sort((a, b) => a.readiness_id.localeCompare(b.readiness_id)),
    issued_at: st.issued_at == null ? null : iso(st.issued_at),
    reference: st.reference ?? null };
}
export const statementDigest = (st) => keccak256(toUtf8Bytes(stableStringify(statementPayload(st))));

/**
 * Authenticate a reconciliation statement with the same issuer rules as an independent record, except
 * that its period may span many claims (the holdback module checks it covers each one).
 */
export function authenticateStatement(st, issuers = [], evaluatedAt = null) {
  let digest = null;
  try { digest = statementDigest(st); } catch { return { authenticated: false, reason: 'malformed statement' }; }
  const now = evaluatedAt == null ? Infinity : Date.parse(evaluatedAt);
  const at = (v, fallback) => (v == null ? fallback : Date.parse(v));
  const end = Date.parse(st.period_end);
  const issued = st.issued_at == null ? NaN : Date.parse(st.issued_at);
  const keys = issuers.filter((i) => String(i.issuer_id) === String(st.issuer_id ?? '') && (st.key_id == null || i.key_id === st.key_id));
  const assess = (issuer) => {
    const custodian = String(issuer?.custodian ?? '').trim().toLowerCase();
    return {
      signed_by_registered_key: RECORD_SIGNATURE_SCHEMES.includes(st.signature_scheme ?? 'eip191-secp256k1') && signatureValid(st, issuer, st.site_key, digest),
      issuer_kind_accepted: Boolean(issuer && RECORD_ISSUER_KINDS.includes(issuer.kind)),
      issuer_not_claimant: Boolean(issuer && custodian && !CLAIMANT_CUSTODIANS.has(custodian)),
      // A statement is issued after its period (often after an annual key rotation): the key must have
      // been in service when it was issued, and the issue date must lie between the period's end and now.
      issued_after_period: Number.isFinite(issued) && issued >= end && issued <= now,
      key_valid_when_issued: Boolean(issuer) && Number.isFinite(issued) && at(issuer.valid_from, -Infinity) <= issued && issued <= Math.min(at(issuer.valid_until, Infinity), at(issuer.retired_at, Infinity)),
      key_not_revoked: Boolean(issuer) && (issuer.revoked_at == null || (evaluatedAt != null && Date.parse(issuer.revoked_at) > now)),
      meter_named: typeof st.meter_id === 'string' && st.meter_id.trim() !== '',
      actual_read: st.read_quality === 'actual',
    };
  };
  const tried = (keys.length ? keys : [null]).map(assess);
  const checks = tried.find((c) => Object.values(c).every(Boolean)) ?? tried[0];
  return { authenticated: Object.values(checks).every(Boolean), digest, ...checks };
}

/** Spread `totalWh` over pools in proportion to their backing, rounding down, remainder to the earliest. */
export function proRataPools(pools, totalWh) {
  const base = pools.reduce((sum, p) => sum + p.backed_wh, 0);
  if (!base || totalWh <= 0) return [];
  const out = pools.map((p) => ({ period: p.period, backed_wh: Math.floor((p.backed_wh * totalWh) / base) }));
  let left = totalWh - out.reduce((sum, p) => sum + p.backed_wh, 0);
  for (let i = 0; left > 0 && i < out.length; i += 1) { out[i].backed_wh += 1; left -= 1; }
  return out.filter((p) => p.backed_wh > 0);
}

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

/**
 * The mint permit for an admitted surplus-spend decision, and the claim to record against the same energy.
 * The decision is replayed first, so an edited one gives no permit. It uses the generation basis: the same
 * days of the same site cannot also be minted as ordinary generation, on chain or in the ledger.
 */
export async function surplusPermit(assessment, { policyVersion = 1 } = {}) {
  if (assessment?.evidence?.application_id !== 'surplus-spend') throw new Error('surplusPermit needs a surplus-spend decision');
  await verifyApplicationAssessment(assessment, energyClaimRegistry);
  if (assessment.decision.decision !== 'ADMIT_WITH_LIMIT') return null;
  const { facts } = assessment.evidence;
  // The chain applies its own factor for the level, whatever factor the policy used, so the energy is worked
  // back from the admitted amount with the chain's factor: the mint can never pass what was admitted.
  const factors = DEFAULT_MINT_FACTOR_PPM;
  const level = factors[facts.spare_evidence_level] <= factors[facts.use_evidence_level] ? facts.spare_evidence_level : facts.use_evidence_level;
  const energyWh = permitEnergyWh(admitted(assessment), factors[level]);
  const reference = sha256(stableStringify(assessment));
  return {
    permit: { siteId: `0x${sha256(`spk-site:${facts.site_key}`)}`, siteKey: `0x${sha256(`spk-site-key:${facts.site_key}`)}`,
      startDay: dayIndex(facts.start_day), endDay: dayIndex(facts.end_day), basis: PERMIT_BASIS.generation, energyWh,
      evidenceLevel: level, readinessId: `0x${reference}`, policyVersion, nonce: `0x${sha256(`spk-permit:${reference}`)}`,
      expected_chain_units: chainQuote(energyWh, factors[level]).toString() },
    recorded_claim: { scheme: 'spk', layer: 'value', carries_attribute: false, site_key: facts.site_key, basis: 'generation',
      start_day: facts.start_day, end_day: facts.end_day, reference },
  };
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

async function runSite({ site, request, screen, attestation, recordIssuers, priorClaims, flaggedSites = new Set(), evaluatedAt }) {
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
  const recordAuth = inspectRecordAuthentication({ request, siteKey, issuers: recordIssuers, readiness, evaluatedAt });
  // S3: the fleet screen clears only the period it examined (the fleet's common period). A claim that
  // reaches outside it, for example into a last day most files lack, is held, not cleared.
  const screened = screen?.screened_period;
  const outside = screen?.status === 'PASS' && (!screened
    || Date.parse(readiness.claim.period_start) < Date.parse(screened.start) || Date.parse(readiness.claim.period_end) > Date.parse(screened.end));
  if (outside) {
    screen = { ...screen, status: 'HOLD', findings: [...(screen.findings ?? []),
      `SCREENED_PERIOD: the claim (${readiness.claim.period_start} to ${readiness.claim.period_end}) reaches outside the period the fleet screen examined${screened ? ` (${screened.start} to ${screened.end})` : ''}.`] };
  }
  // A site whose reconciliation showed over-issuance, or never came, mints nothing until it is reviewed.
  if (screen?.status === 'PASS' && flaggedSites.has(String(siteKey).trim().toUpperCase())) {
    screen = { ...screen, status: 'HOLD', findings: [...(screen.findings ?? []), 'SITE_FLAGGED: an earlier reconciliation showed over-issuance or never arrived; the site mints nothing until reviewed.'] };
  }
  const level = decideEvidenceLevel(readiness, screen, meter, recordAuth);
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
  // The holdback: what the chain holds (full energy minus the evidence-scaled mint), in whole SPK, with
  // its hourly backing fixed now in the same shape as the mint, so a release cannot pick its hours later.
  const heldUnits = minted > 0 ? BigInt(energyWh) * SPK_PER_WH_UNITS - chainQuote(energyWh, factorPpm) : 0n;
  const heldSpk = Number(heldUnits / 10n ** 18n);
  const holdback = heldSpk > 0 ? { readiness_id: readiness.readiness_id, site_key: siteKey, period_start: readiness.claim.period_start, period_end: readiness.claim.period_end,
    liquid_spk: minted, held_spk: heldSpk, deadline: new Date(dayIndex(period.end_day) * 86_400_000 + HOLDBACK_WINDOW_MS).toISOString(),
    pools: proRataPools(pools, heldSpk * 1000) } : null;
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
    record_authentication: recordAuth,
    evidence_level: level,
    mint_factor_ppm: factorPpm,
    proof,
    issuance,
    minted_spk: minted,
    pools,
    holdback,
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
 * @param {Array} [input.recordIssuers] registered record issuers: { issuer_id, kind, address, custodian }
 * @param {Array} [input.reconciliations] signed reconciliation statements: { issuer_id, site_key, period_start, period_end, generation_kwh, readiness_ids, read_quality, meter_id, signature }
 * @param {Array} [input.storage] batteries that shift backing in time: { storage_id, site_key, capacity_wh, round_trip_ppm, reference, flows: [{ hour, charge_wh, discharge_wh }] }
 * @param {Array} [input.retailers] licensed retailers: { id, licence_reference, delivery_contracts: [{ site_key, covers, period_start, period_end }] }
 * @param {Array} [input.redemptions] redemption requests, in order: { request_id, retailer_id, spk, holder_spk }
 * @param {string} input.evaluatedAt ISO timestamp recorded in every receipt
 * @param {object} [input.manifest] product manifest to check against the standard, with input.readJson
 */
export async function runPipeline({ sites, claims = {}, workloads = [], matching = 'hourly', ledger = emptyLedger(), thresholds: given = BENCHMARK_DEFAULT_THRESHOLDS,
  irradiance = null, attestations = {}, recordIssuers = [], reconciliations = [], storage = [], retailers = [], redemptions = [], evaluatedAt, manifest, readJson }) {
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

  const flaggedSites = new Set((before.flagged_sites ?? []).map((f) => String(f.site_key).trim().toUpperCase()));
  // Holdback reconciliation: an authenticated statement releases held SPK up to the energy it confirms;
  // one that shows over-issuance forfeits the holdbacks it names and flags the site; a holdback whose
  // deadline passes is forfeited and its site flagged. An unauthenticated or malformed statement changes
  // nothing: it can neither release nor forfeit. Statements about earlier runs' claims, and expiries, are
  // settled before this run mints, so a site they flag mints nothing in this run either.
  const open = new Map((before.holdbacks ?? []).map((h) => [h.readiness_id, h]));
  const deadlineHistory = new Map(Object.entries(before.deadline_history ?? {}).map(([k, v]) => [k, [...v]]));
  // Quarters already counted as missed for a site (from the ledger), so a quarter is one miss across runs.
  const missedQuarters = new Set(before.missed_quarters ?? []);
  const reconciledBySite = new Map(Object.entries(before.reconciled_claims ?? {}).map(([k, v]) => [k, [...v]]));
  const recordDeadline = (siteKey, outcome) => {
    const key = String(siteKey).trim().toUpperCase();
    const hist = [...(deadlineHistory.get(key) ?? []), outcome].slice(-4);
    deadlineHistory.set(key, hist);
    return hist;
  };
  const reconciliationResults = [];
  const releases = [];
  const forfeits = [];
  const reconciledClaims = [];
  const flags = [];
  const releasedPools = new Map();
  const flag = (siteKey, reason) => {
    const key = String(siteKey).trim().toUpperCase();
    if (!flaggedSites.has(key)) { flaggedSites.add(key); flags.push({ site_key: siteKey, reason }); }
  };
  const readingIds = (st) => (Array.isArray(st?.readings) ? st.readings : [])
    .map((r) => (r && typeof r === 'object' ? String(r.readiness_id ?? '') : ''))
    .filter(Boolean);
  const reconcile = async (st) => {
    const auth = authenticateStatement(st, recordIssuers, evaluatedAt);
    const named = [...new Set(readingIds(st))].map((id) => open.get(id)).filter(Boolean);
    const held = named.map(({ pools: _p, ...h }) => h);
    const statement = { authenticated: auth.authenticated, issuer_id: st.issuer_id ?? null, site_key: st.site_key ?? null, period_start: st.period_start ?? null,
      period_end: st.period_end ?? null, readings: st.readings };
    const eventId = `reconcile:${auth.digest ?? 'malformed'}`;
    const subject = `site:${st.site_key ?? 'unknown'}`;
    const facts = { statement, held, evaluated_at: evaluatedAt };
    // Ask the module for its per-claim figures first, and request exactly the release it entitles:
    // requesting the whole held amount would block a statement that confirms less than all of it.
    const moduleResult = await energyClaimRegistry.get('holdback-reconciliation').assess({
      policy: holdbackPolicy(),
      evidence: evidenceFor('holdback-reconciliation', { eventId, subject, facts }),
      request: { subject, quantity: 0 },
    });
    const notOver = moduleResult.checks.find((c) => c.id === 'not-overissued');
    const quantity = Number.isSafeInteger(notOver?.release_spk) ? notOver.release_spk : 0;
    const assessment = await decide('holdback-reconciliation', holdbackPolicy(), eventId, subject, facts, quantity, evaluatedAt);
    const passed = (rule) => !assessment.decision.admission.blocking_rules.includes(`holdback-reconciliation:${rule}`);
    const binding = auth.authenticated && passed('statement-authenticated') && passed('names-held-claims') && passed('readings-match-claim-periods') && passed('within-deadline');
    let released = admitted(assessment);
    const outcome = { statement_digest: auth.digest, authenticated: auth.authenticated, released_spk: 0, forfeited_spk: 0, flagged: false, assessment };
    if (binding) {
      // The window counts statements and deadlines, not claims: one statement is one 'reconciled'.
      recordDeadline(st.site_key, 'reconciled');
      const perClaim = notOver?.per_claim ?? [];
      const perClaimById = new Map(perClaim.map((c) => [c.readiness_id, c]));
      if (passed('not-overissued')) {
        for (const h of named) {
          const claimRelease = perClaimById.get(h.readiness_id)?.release_spk ?? 0;
          const r = Math.min(h.held_spk, claimRelease, released);
          released -= r;
          open.delete(h.readiness_id);
          const rp = proRataPools(h.pools, r * 1000);
          for (const p of rp) releasedPools.set(p.period, (releasedPools.get(p.period) ?? 0) + p.backed_wh);
          releases.push({ readiness_id: h.readiness_id, site_key: h.site_key, released_spk: r, forfeited_spk: h.held_spk - r, statement_digest: auth.digest, pools: rp,
            // What the attestors sign on chain: MintController.release, then SpkHourPools part 1.
            release_permit: { readinessId: `0x${h.readiness_id}`, units: (BigInt(r) * 10n ** 18n).toString(), statementId: auth.digest,
              nonce: `0x${sha256(`spk-release:${h.readiness_id}`)}` } });
          outcome.released_spk += r;
          outcome.forfeited_spk += h.held_spk - r;
        }
      } else {
        // The statement shows more SPK already liquid than the energy it confirms.
        const overTwoPercent = perClaim.some((c) => c.liquid_spk > c.verified_kwh * 1.02);
        const reason = overTwoPercent ? 'reconciliation showed over-issuance above 2%' : 'reconciliation showed over-issuance';
        for (const h of named) {
          open.delete(h.readiness_id);
          forfeits.push({ readiness_id: h.readiness_id, site_key: h.site_key, held_spk: h.held_spk, statement_digest: auth.digest, reason, flagged: overTwoPercent });
          outcome.forfeited_spk += h.held_spk;
        }
        if (overTwoPercent) {
          flag(st.site_key, reason);
          outcome.flagged = true;
        }
      }
      const siteClaims = named.map((h) => ({
        site_key: h.site_key,
        readiness_id: h.readiness_id,
        liquid_spk: h.liquid_spk,
        verified_kwh: perClaimById.get(h.readiness_id)?.verified_kwh ?? 0,
      }));
      reconciledClaims.push(...siteClaims);
      const key = String(st.site_key).trim().toUpperCase();
      const hist = [...(reconciledBySite.get(key) ?? []), ...siteClaims.map(({ liquid_spk, verified_kwh }) => ({ liquid_spk, verified_kwh }))].slice(-12);
      reconciledBySite.set(key, hist);
      if (hist.length >= 3) {
        const sumLiquid = hist.reduce((s, c) => s + c.liquid_spk, 0);
        const sumVerified = hist.reduce((s, c) => s + c.verified_kwh, 0);
        if (sumLiquid > sumVerified * 1.005) {
          flag(st.site_key, 'cumulative over-issuance');
          outcome.flagged = true;
        }
      }
    }
    reconciliationResults.push(outcome);
  };
  const expire = () => {
    // One 'missed' per site and calendar quarter of the claims (statements are quarterly), however many
    // monthly claims, each with its own deadline, the missing statement would have covered.
    const missedNow = new Map();
    for (const h of [...open.values()]) {
      if (Date.parse(h.deadline) < Date.parse(evaluatedAt)) {
        open.delete(h.readiness_id);
        const groupKey = `${String(h.site_key).trim().toUpperCase()}|${calendarQuarter(h.period_end)}|${missedQuarters.has(`${String(h.site_key).trim().toUpperCase()}|${calendarQuarter(h.period_end)}`) ? 'seen' : 'new'}`;
        if (!missedNow.has(groupKey)) missedNow.set(groupKey, groupKey.endsWith('|seen') ? (deadlineHistory.get(String(h.site_key).trim().toUpperCase()) ?? []) : recordDeadline(h.site_key, 'missed'));
        missedQuarters.add(`${String(h.site_key).trim().toUpperCase()}|${calendarQuarter(h.period_end)}`);
        const hist = missedNow.get(groupKey);
        const flagged = hist.filter((o) => o === 'missed').length >= 2;
        forfeits.push({ readiness_id: h.readiness_id, site_key: h.site_key, held_spk: h.held_spk, statement_digest: null,
          reason: 'no reconciliation by the deadline', flagged });
        if (flagged) flag(h.site_key, 'repeated missed reconciliation deadlines');
      }
    }
  };
  const fromLedger = (st) => {
    const ids = readingIds(st);
    return ids.length > 0 && ids.every((id) => (before.holdbacks ?? []).some((h) => h.readiness_id === id));
  };
  const sameRun = [];
  for (const st of reconciliations) { if (fromLedger(st)) await reconcile(st); else sameRun.push(st); }
  expire();

  const siteResults = [];
  // Mints inside this run compete with each other too: the same energy listed twice cannot mint twice.
  const priorClaims = [...before.claims];
  for (const site of sites) {
    const request = claims[site.id];
    if (!request) continue;
    const result = await runSite({ site, request, screen: screenById.get(site.id), attestation: attestations[site.id], recordIssuers, priorClaims: [...priorClaims], flaggedSites, evaluatedAt });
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

  for (const s of siteResults) if (s.holdback) open.set(s.holdback.readiness_id, s.holdback);
  for (const st of sameRun) await reconcile(st);
  const releasedSpk = releases.reduce((sum, r) => sum + r.released_spk, 0);
  for (const [period, wh] of releasedPools) {
    const pool = pools.get(period) ?? { period, backed_wh: 0, covered_wh: 0 };
    pools.set(period, { ...pool, backed_wh: pool.backed_wh + wh });
  }

  // Storage: a battery that charged from backed hours and discharged later moves that backing in time.
  const storageResults = [];
  const shifts = new Map();
  // Shifted backing still undrawn, per hour and battery, from earlier runs and this one: draws on it pay
  // the battery's declared fee.
  const shiftedLeft = new Map();
  for (const s of before.shifted_backing ?? []) {
    if (!shiftedLeft.has(s.period)) shiftedLeft.set(s.period, []);
    shiftedLeft.get(s.period).push({ ...s });
  }
  const shiftedAdded = [];
  let storageLossMilli = 0;
  for (const unit of storage) {
    const hoursInvolved = new Set((unit.flows ?? []).map((f) => f.hour));
    // A battery charges only from an hour's own generation: another battery's shifted backing is not
    // offered, so a lot can never be drained without its owner being accounted.
    const storedIn = (period) => (shiftedLeft.get(period) ?? []).reduce((sum, s) => sum + s.wh, 0);
    const facts = { storage: unit, pools: [...pools.values()].filter((p) => hoursInvolved.has(p.period))
      .map((p) => ({ ...p, backed_wh: p.backed_wh - storedIn(p.period) })) };
    const total = (unit.flows ?? []).reduce((sum, f) => sum + (Number.isInteger(f.discharge_wh) ? f.discharge_wh : 0), 0);
    const assessment = await decide('storage-shift', storagePolicy(), `storage:${unit.storage_id}`, `storage:${unit.storage_id}`, facts, total, evaluatedAt);
    const shifted = admitted(assessment);
    let lossBurned = 0;
    if (shifted > 0) {
      // What the battery did not return was consumed: the operator burns that SPK, to the Wh (the module checked it).
      lossBurned = unit.loss_retirement_milli_spk;
      storageLossMilli += lossBurned;
      for (const f of unit.flows) {
        if ((f.discharge_wh ?? 0) > 0) {
          const s = { period: f.hour, storage_id: unit.storage_id, operator: unit.operator ?? null, wh: f.discharge_wh, fee_milli_spk_per_kwh: unit.fee_milli_spk_per_kwh ?? 0 };
          shiftedAdded.push({ ...s });
          if (!shiftedLeft.has(f.hour)) shiftedLeft.set(f.hour, []);
          shiftedLeft.get(f.hour).push(s);
        }
      }
      for (const f of unit.flows) {
        const delta = (f.discharge_wh ?? 0) - (f.charge_wh ?? 0);
        if (!delta) continue;
        const pool = pools.get(f.hour) ?? { period: f.hour, backed_wh: 0, covered_wh: 0 };
        pools.set(f.hour, { ...pool, backed_wh: pool.backed_wh + delta });
        shifts.set(f.hour, (shifts.get(f.hour) ?? 0) + delta);
      }
    }
    storageResults.push({ storage_id: unit.storage_id, site_key: unit.site_key, shifted_wh: shifted, loss_burned_milli_spk: lossBurned,
      fee_milli_spk_per_kwh: shifted > 0 ? (unit.fee_milli_spk_per_kwh ?? 0) : null, assessment });
  }
  const poolsBefore = [...pools.values()].sort((a, b) => a.period.localeCompare(b.period)).map((p) => ({ ...p }));

  const minted = siteResults.reduce((sum, s) => sum + s.minted_spk, 0);
  // Whole SPK available to burn: storage losses are milli-SPK, so round the balance down.
  let balance = Math.floor(((before.minted_spk + (before.released_spk ?? 0) - before.retired_spk - (before.redeemed_spk ?? 0) + minted + releasedSpk) * 1000 - (before.storage_loss_milli_spk ?? 0) - storageLossMilli) / 1000);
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
    const fees = [];
    if (covered > 0) {
      let need = covered * 1000;
      const drawn = new Map();
      const add = (period, wh) => drawn.set(period, (drawn.get(period) ?? 0) + wh);
      // First the generation of every hour in the window, then batteries' shifted backing, cheapest fee
      // first: a buyer never pays a storage fee while free generation in the window is left.
      for (const pool of inWindow) {
        if (!need) break;
        const live = pools.get(pool.period);
        const stored = (shiftedLeft.get(pool.period) ?? []).reduce((sum, s) => sum + s.wh, 0);
        const take = Math.min(need, Math.max(0, live.backed_wh - live.covered_wh - stored));
        if (take > 0) { live.covered_wh += take; add(pool.period, take); need -= take; }
      }
      const lots = inWindow.flatMap((pool) => (shiftedLeft.get(pool.period) ?? []).map((s) => ({ pool, s })))
        .sort((x, y) => x.s.fee_milli_spk_per_kwh - y.s.fee_milli_spk_per_kwh || x.pool.period.localeCompare(y.pool.period) || x.s.storage_id.localeCompare(y.s.storage_id));
      for (const { pool, s } of lots) {
        if (!need) break;
        const live = pools.get(pool.period);
        const take = Math.min(need, s.wh, live.backed_wh - live.covered_wh);
        if (take <= 0) continue;
        s.wh -= take;
        live.covered_wh += take;
        add(pool.period, take);
        need -= take;
        fees.push({ period: pool.period, storage_id: s.storage_id, operator: s.operator, fee_milli_spk_per_kwh: s.fee_milli_spk_per_kwh, wh: take,
          milli_spk: Math.floor((take * s.fee_milli_spk_per_kwh) / 1000) });
      }
      for (const pool of inWindow) if (drawn.has(pool.period)) draws.push({ period: pool.period, wh: drawn.get(pool.period) });
      balance -= covered;
      coveredByRecord.set(workload.record_id, already + covered * 1000);
    }
    retirements.push({ record_id: workload.record_id, hour: workload.hour, energy_wh: workload.energy_wh, burned_spk: covered, draws, fees, assessment });
  }

  // Retired SPK for compute; storage losses (consumption by the batteries) are kept apart, in milli-SPK.
  const retired = retirements.reduce((sum, r) => sum + r.burned_spk, 0);
  const storageFeesMilli = retirements.reduce((sum, r) => sum + r.fees.reduce((a, f) => a + f.milli_spk, 0), 0);

  // Redemption by licensed retailers: capacity is SPK minted from energy delivered through them.
  const claimByReference = new Map(priorClaims.map((c) => [c.reference, c]));
  const allMints = [...before.mints, ...siteResults.filter((s) => s.minted_spk > 0).map((s) => ({ site_key: s.site_key, readiness_id: s.readiness.readiness_id, spk: s.minted_spk }))]
    .map((m) => { const c = claimByReference.get(m.readiness_id) ?? {}; return { ...m, basis: c.basis, start_day: c.start_day, end_day: c.end_day }; });
  const contractsOf = (retailer) => (retailer?.delivery_contracts ?? []).map((c) => ({ site_key: c.site_key, covers: c.covers,
    start_day: utcDay(c.period_start), end_day: utcDayAfter(c.period_end) }));
  const redeemedBy = new Map(Object.entries(before.redeemed_by_retailer ?? {}));
  // Circulating SPK, exact to the milli-SPK of storage losses.
  const lossMilliTotal = (before.storage_loss_milli_spk ?? 0) + storageLossMilli;
  const circulatingMilli = (before.minted_spk + (before.released_spk ?? 0) - before.retired_spk - (before.redeemed_spk ?? 0) + minted + releasedSpk - retired) * 1000 - lossMilliTotal;
  let circulating = Math.floor(circulatingMilli / 1000);
  const shiftedBacking = shiftedAdded;
  const circulatingBeforeRedemption = circulating;
  let redeemedMilli = 0;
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
    if (redeemedSpk > 0) { redeemedBy.set(request.retailer_id, already + redeemedSpk); circulating -= redeemedSpk; redeemedMilli += redeemedSpk * 1000; }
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
    record_issuers: recordIssuers,
    ledger_before: before,
    screen,
    sites: siteResults,
    pools_added: [...added].sort(([a], [b]) => a.localeCompare(b)).map(([period, wh]) => ({ period, wh })),
    holdbacks: siteResults.filter((s) => s.holdback).map((s) => s.holdback),
    reconciliations: reconciliationResults,
    releases,
    forfeits,
    reconciled: reconciledClaims,
    flags,
    pools_released: [...releasedPools].sort(([a], [b]) => a.localeCompare(b)).map(([period, wh]) => ({ period, wh })),
    storage: storageResults,
    pool_shifts: [...shifts].sort(([a], [b]) => a.localeCompare(b)).map(([period, wh]) => ({ period, wh })),
    shifted_backing: shiftedBacking,
    pools_before_retirement: poolsBefore,
    retirements,
    pools_after: [...pools.values()].sort((a, b) => a.period.localeCompare(b.period)),
    retailers,
    redemptions: redemptionResults,
    redemption_capacity: capacity,
    balance: { minted_spk: minted, released_spk: releasedSpk, retired_spk: retired, storage_loss_milli_spk: storageLossMilli, storage_fees_milli_spk: storageFeesMilli, redeemed_spk: redeemed,
      circulating_spk_after: circulating, circulating_milli_spk_after: circulatingMilli - redeemedMilli,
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
    holdbacks: (bundle.releases ?? []).map((r) => `${r.site_key}: ${r.released_spk} held SPK released, ${r.forfeited_spk} forfeited`)
      .concat((bundle.forfeits ?? []).map((f) => `${f.site_key}: ${f.held_spk} held SPK forfeited (${f.reason})`)),
    released_spk: bundle.balance.released_spk ?? 0,
    flagged_sites: (bundle.flags ?? []).map((f) => `${f.site_key}: ${f.reason}`),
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
    if (site.minted_spk > 0 && site.evidence_level < 2) problems.push(`${site.site_id}: minted below evidence level 2`);
  }
  for (const pool of bundle.pools_after) if (pool.covered_wh > pool.backed_wh) problems.push(`pool ${pool.period} covers more than it backs`);
  if (bundle.balance.minted_spk !== bundle.sites.reduce((sum, s) => sum + s.minted_spk, 0)) problems.push('minted SPK does not add up across sites');
  if (bundle.balance.retired_spk !== bundle.retirements.reduce((sum, r) => sum + r.burned_spk, 0)) problems.push('retired SPK does not add up');
  // Holdback: no release beyond what was held, the totals add up, and released pools back exactly the release.
  const heldBy = new Map([...(bundle.ledger_before?.holdbacks ?? []), ...(bundle.holdbacks ?? [])].map((h) => [h.readiness_id, h]));
  const closed = new Set();
  for (const r of [...(bundle.releases ?? []), ...(bundle.forfeits ?? [])]) {
    if (closed.has(r.readiness_id)) problems.push(`holdback ${r.readiness_id} is closed twice`);
    closed.add(r.readiness_id);
  }
  for (const r of bundle.releases ?? []) {
    const h = heldBy.get(r.readiness_id);
    if (!h) { problems.push(`release for ${r.readiness_id}, which holds nothing`); continue; }
    if (r.released_spk + r.forfeited_spk !== h.held_spk) problems.push(`release for ${r.readiness_id} does not close exactly what was held`);
    // Released backing follows the hours fixed at mint, pro rata: it cannot be moved to other hours.
    if (stableStringify(r.pools ?? []) !== stableStringify(proRataPools(h.pools ?? [], r.released_spk * 1000))) problems.push(`release for ${r.readiness_id}: its pools do not follow the hours fixed at mint`);
  }
  if ((bundle.balance.released_spk ?? 0) !== (bundle.releases ?? []).reduce((a, r) => a + r.released_spk, 0)) problems.push('released SPK does not add up');
  const evalMs = Date.parse(bundle.evaluated_at);
  for (const [id, h] of heldBy) {
    if (Date.parse(h.deadline) < evalMs && !closed.has(id)) problems.push(`holdback ${id} is past its deadline but was left open`);
  }
  const recsByDigest = new Map();
  for (const rec of bundle.reconciliations ?? []) {
    const entry = recsByDigest.get(rec.statement_digest) ?? { total: 0 };
    entry.total += (rec.released_spk ?? 0) + (rec.forfeited_spk ?? 0);
    recsByDigest.set(rec.statement_digest, entry);
  }
  for (const [digest, rec] of recsByDigest) {
    const relSum = (bundle.releases ?? []).filter((r) => r.statement_digest === digest).reduce((a, r) => a + r.released_spk + r.forfeited_spk, 0);
    const forfSum = (bundle.forfeits ?? []).filter((f) => f.statement_digest === digest).reduce((a, f) => a + f.held_spk, 0);
    if (relSum + forfSum !== rec.total) {
      problems.push(`reconciliation ${digest} does not match its releases and forfeits`);
    }
  }
  const flaggedSites = new Set([...(bundle.ledger_before?.flagged_sites ?? []), ...(bundle.flags ?? [])].map((f) => String(f.site_key).trim().toUpperCase()));
  for (const f of bundle.forfeits ?? []) {
    if (f.flagged && !flaggedSites.has(String(f.site_key).trim().toUpperCase())) problems.push(`forfeit for ${f.readiness_id} without a flag on its site`);
  }
  const lossDue = (bundle.storage ?? []).filter((s) => s.shifted_wh > 0).reduce((sum, s) => {
    const flows = s.assessment.evidence.facts.storage.flows;
    return sum + flows.reduce((a, f) => a + (f.charge_wh ?? 0) - (f.discharge_wh ?? 0), 0);
  }, 0);
  if ((bundle.balance.storage_loss_milli_spk ?? 0) !== lossDue) problems.push('storage losses burned do not equal the backing the batteries did not return');
  // Storage fees: each lot's rate is the battery's declared, admitted rate; the amount follows from it;
  // fees only on energy covered, and the total adds up.
  const rateOf = new Map([...(bundle.ledger_before?.shifted_backing ?? []), ...(bundle.shifted_backing ?? [])].map((s) => [`${s.period}|${s.storage_id}|${s.fee_milli_spk_per_kwh}`, true]));
  let feeTotal = 0;
  for (const r of bundle.retirements) {
    const feeWh = (r.fees ?? []).reduce((a, f) => a + f.wh, 0);
    if (feeWh > r.burned_spk * 1000) problems.push(`${r.record_id}: storage fees charged on more energy than was covered`);
    for (const f of r.fees ?? []) {
      if (!rateOf.has(`${f.period}|${f.storage_id}|${f.fee_milli_spk_per_kwh}`)) problems.push(`${r.record_id}: a storage fee names no shifted backing at that hour and rate`);
      if (f.milli_spk !== Math.floor((f.wh * f.fee_milli_spk_per_kwh) / 1000)) problems.push(`${r.record_id}: a storage fee amount does not follow from its rate`);
      feeTotal += f.milli_spk;
    }
  }
  if ((bundle.balance.storage_fees_milli_spk ?? 0) !== feeTotal) problems.push('storage fees do not add up');
  const shiftNet = (bundle.pool_shifts ?? []).reduce((sum, s) => sum + s.wh, 0);
  if (shiftNet > 0) problems.push('storage created backing: discharge exceeds charge');
  if ((bundle.balance.redeemed_spk ?? 0) !== (bundle.redemptions ?? []).reduce((sum, r) => sum + r.redeemed_spk, 0)) problems.push('redeemed SPK does not add up');
  for (const c of bundle.redemption_capacity ?? []) if (c.redeemed_spk > c.backing_spk) problems.push(`${c.retailer_id} redeemed more than its contracted energy backs`);
  if (bundle.balance.circulating_spk_after < 0) problems.push('more SPK retired and redeemed than exists');
  if (inputs) {
    const { weather_source: _derived, ...given } = bundle.thresholds;
    const thresholds = _derived ? { ...given, weather_ratio: null } : bundle.thresholds;
    // Who may sign records, and what the sunshine was, are trusted inputs: a bundle that carries its
    // own issuer key or its own sunshine must not be checked against itself.
    const issuers = inputs.recordIssuers ?? [];
    if (stableStringify(issuers) !== stableStringify(bundle.record_issuers ?? [])) problems.push('the bundle names record issuers other than the trusted registry');
    if (inputs.irradiance === undefined && bundle.irradiance != null) problems.push('the bundle carries sunshine data but no trusted sunshine source was supplied to check it against');
    if (inputs.irradiance !== undefined && stableStringify(inputs.irradiance ?? null) !== stableStringify(bundle.irradiance ?? null)) problems.push('the bundle carries sunshine data other than the trusted source');
    if (inputs.matching !== undefined && inputs.matching !== bundle.matching) problems.push(`the bundle was matched ${bundle.matching}, not ${inputs.matching} as the trusted inputs say`);
    const rerun = await runPipeline({ ...inputs, matching: bundle.matching, thresholds, irradiance: inputs.irradiance !== undefined ? inputs.irradiance : bundle.irradiance,
      recordIssuers: issuers, evaluatedAt: bundle.evaluated_at });
    if (stableStringify(rerun) !== stableStringify(bundle)) problems.push('rerunning the pipeline on the inputs does not reproduce the bundle');
  }
  return { ok: problems.length === 0, problems };
}
