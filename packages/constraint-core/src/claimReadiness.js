/**
 * Claim readiness: "before you claim or mint" checks.
 *
 * Given normalized interval evidence and a proposed energy claim, answer five
 * plain questions an inspector, registry or token minter would ask:
 *
 *   1. CLAIM_WITHIN_FILE        Does the file actually show the claimed energy?
 *   2. NOT_CLAIMED_ELSEWHERE    Is that energy already counted by another
 *                               certificate, tariff, credit or token?
 *   3. MATCHES_INDEPENDENT_RECORD  Do the file totals agree with an independent
 *                               record such as a utility bill, and does that record
 *                               cover the whole claim period and state the claimed
 *                               quantity? (A swapped import/export channel shows up
 *                               here, and only when the record states export.)
 *   4. PHYSICALLY_POSSIBLE      Is every reading within what the declared
 *                               equipment can produce?
 *   5. SITE_RECORDS             Are installation, grid-connection and permit
 *                               records present, and do readings start after them?
 *
 * Boundary: every input other than the interval file is a declaration made by the
 * claimant. This module checks declarations for presence and internal consistency;
 * it does not authenticate meters, bills, permits or registries, and a PASS is not
 * a certificate, a verification or a right to issue anything.
 */
import { E10_PHYSICAL_MARGIN } from './evidence-integrity.js';
import { canonicalTimestamp, round, sha256Hex, stableStringify } from './stable.js';

export const CLAIM_READINESS_SCHEMA = 'policylab.claim_readiness.v1';
export const READINESS_STATUSES = Object.freeze(['PASS', 'WARNING', 'MISSING_EVIDENCE', 'BLOCK']);
export const CLAIM_BASES = Object.freeze(['export', 'generation', 'self_consumption']);
export const DEFAULT_RECORD_TOLERANCE = 0.05;
// The tolerance allows for meter-reading timing, not for a different amount of energy.
// Above this the comparison stops constraining the file, so a larger value is refused.
export const MAX_RECORD_TOLERANCE = 0.1;

const EPSILON = 1e-6;
const BOUNDARY = 'Readiness screening of declared inputs. Not a certificate, verification, audit or issuance right; '
  + 'bills, permits and other claims are recorded as declared, not authenticated.';

// Which other claims consume the same energy as a claim on each basis.
// Exported energy is part of generation, and so is self-consumed energy.
const OVERLAPS = {
  export: new Set(['export', 'generation']),
  self_consumption: new Set(['self_consumption', 'generation']),
  generation: new Set(['export', 'self_consumption', 'generation']),
};

function requiredText(value, field) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${field} is required`);
  return text;
}

function nonNegative(value, field) {
  const number = Number(value);
  if (value === '' || value == null || !Number.isFinite(number) || number < 0) {
    throw new Error(`${field} must be a non-negative number`);
  }
  return number;
}

function optionalTimestamp(value, field) {
  return value == null || value === '' ? null : canonicalTimestamp(value, field);
}

function period(value, field) {
  const start = canonicalTimestamp(value?.period_start, `${field}.period_start`);
  const end = canonicalTimestamp(value?.period_end, `${field}.period_end`);
  if (Date.parse(end) <= Date.parse(start)) throw new Error(`${field}.period_end must be after period_start`);
  return { start, end };
}

function check(id, title, status, explanation, extra = {}) {
  return { id, title, status, explanation, evidence_needed: [], ...extra };
}

function num(value) {
  return value == null || value === '' ? null : Number(value);
}

/** Energy on one basis for one interval, or null if the file cannot show it. */
function basisValue(interval, basis) {
  const generation = num(interval.generation_kwh);
  const exported = num(interval.export_kwh);
  const load = num(interval.site_load_kwh);
  if (basis === 'export') return exported;
  if (basis === 'generation') return generation;
  if (generation == null) return null;
  if (exported != null) return Math.max(0, generation - exported);
  if (load != null) return Math.min(generation, load);
  return null;
}

/**
 * Intervals fully inside [start, end]; intervals only partly inside are reported, not
 * counted. `touching` holds both kinds: every interval that shares any time with the window.
 */
function windowed(intervals, start, end) {
  const from = Date.parse(start);
  const to = Date.parse(end);
  const inside = [];
  const touching = [];
  let partial = 0;
  for (const interval of intervals) {
    const s = Date.parse(interval.window_start);
    const e = Date.parse(interval.window_end);
    if (s >= from && e <= to) { inside.push(interval); touching.push(interval); }
    else if (s < to && e > from) { partial += 1; touching.push(interval); }
  }
  return { inside, partial, touching };
}

/** Total on a basis over intervals; null if any interval lacks the basis. */
function total(intervals, basis) {
  let sum = 0;
  for (const interval of intervals) {
    const value = basisValue(interval, basis);
    if (value == null || !Number.isFinite(value)) return null;
    sum += value;
  }
  return round(sum);
}

function overlapWindow(a, b) {
  const start = Math.max(Date.parse(a.start), Date.parse(b.start));
  const end = Math.min(Date.parse(a.end), Date.parse(b.end));
  if (end <= start) return null;
  const toIso = (millis) => new Date(millis).toISOString().replace('.000Z', 'Z');
  return { start: toIso(start), end: toIso(end) };
}

function normalizeClaim(claim) {
  if (!claim || typeof claim !== 'object') throw new Error('claim is required');
  const basis = requiredText(claim.basis, 'claim.basis');
  if (!CLAIM_BASES.includes(basis)) throw new Error(`claim.basis must be one of ${CLAIM_BASES.join(', ')}`);
  return {
    basis,
    kwh: nonNegative(claim.kwh, 'claim.kwh'),
    purpose: claim.purpose == null ? null : String(claim.purpose),
    period_start: optionalTimestamp(claim.period_start, 'claim.period_start'),
    period_end: optionalTimestamp(claim.period_end, 'claim.period_end'),
  };
}

function normalizeOtherClaims(value) {
  if (value == null) return null;
  if (!Array.isArray(value)) throw new Error('other_claims must be an array (use [] to declare none)');
  return value.map((item, index) => {
    const field = `other_claims[${index}]`;
    const covers = requiredText(item?.covers, `${field}.covers`);
    if (!CLAIM_BASES.includes(covers)) throw new Error(`${field}.covers must be one of ${CLAIM_BASES.join(', ')}`);
    const { start, end } = period(item, field);
    return {
      scheme: requiredText(item.scheme, `${field}.scheme`),
      covers,
      kwh: nonNegative(item.kwh, `${field}.kwh`),
      period_start: start,
      period_end: end,
      reference: item.reference == null ? null : String(item.reference),
    };
  });
}

function normalizeRecords(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error('independent_records must be an array');
  return value.map((item, index) => {
    const field = `independent_records[${index}]`;
    const { start, end } = period(item, field);
    const record = {
      kind: requiredText(item.kind, `${field}.kind`),
      period_start: start,
      period_end: end,
      export_kwh: item.export_kwh == null ? null : nonNegative(item.export_kwh, `${field}.export_kwh`),
      import_kwh: item.import_kwh == null ? null : nonNegative(item.import_kwh, `${field}.import_kwh`),
      generation_kwh: item.generation_kwh == null ? null : nonNegative(item.generation_kwh, `${field}.generation_kwh`),
      reference: item.reference == null ? null : String(item.reference),
    };
    // Do not add a new null property to legacy records: their frozen
    // canonical readiness hashes must remain byte-identical.
    if (item.interval_export_sha256 != null) {
      record.interval_export_sha256 = String(item.interval_export_sha256);
      if (!/^[a-f0-9]{64}$/.test(record.interval_export_sha256)) {
        throw new Error(`${field}.interval_export_sha256 must be a lowercase SHA-256 hex digest`);
      }
    }
    if (record.export_kwh == null && record.generation_kwh == null) {
      throw new Error(`${field} needs export_kwh or generation_kwh to compare against`);
    }
    return record;
  });
}

function normalizeSite(site = {}) {
  return {
    capacity_kw: site.capacity_kw == null || site.capacity_kw === '' ? null : Number(site.capacity_kw),
    commissioning_date: optionalTimestamp(site.commissioning_date, 'site.commissioning_date'),
    grid_connection_date: optionalTimestamp(site.grid_connection_date, 'site.grid_connection_date'),
    permit_reference: site.permit_reference ? String(site.permit_reference) : null,
    capacity_evidence_reference: site.capacity_evidence_reference ? String(site.capacity_evidence_reference) : null,
  };
}

function checkClaimWithinFile(claim, observed, partial) {
  const title = 'The claimed amount is in the file';
  const extra = { observed_kwh: observed, claimed_kwh: round(claim.kwh), basis: claim.basis, partial_intervals_excluded: partial };
  if (observed == null) {
    return check('CLAIM_WITHIN_FILE', title, 'BLOCK',
      `The file has no ${claim.basis.replace('_', '-')} readings for every interval in the claim period, so it cannot support this claim.`,
      { ...extra, evidence_needed: [`Interval readings that show ${claim.basis.replace('_', '-')} energy for the whole claim period`] });
  }
  if (claim.kwh > observed + EPSILON) {
    return check('CLAIM_WITHIN_FILE', title, 'BLOCK',
      `The claim is ${round(claim.kwh)} kWh but the file shows only ${observed} kWh of ${claim.basis.replace('_', '-')} energy in the claim period.`, extra);
  }
  const note = partial ? ` ${partial} interval(s) only partly inside the claim period were not counted.` : '';
  return check('CLAIM_WITHIN_FILE', title, partial ? 'WARNING' : 'PASS',
    `The file shows ${observed} kWh of ${claim.basis.replace('_', '-')} energy, which covers the ${round(claim.kwh)} kWh claim.${note}`, extra);
}

/**
 * Worst-case energy another claim may share with this one. Energy is not spread
 * evenly over time (solar output is all daytime), so an overlapping claim is assumed
 * to cover all shared-basis energy in the overlap window, up to its own size.
 * An interval the overlap window only partly covers counts at its full energy: the
 * file cannot show which part of a long reading fell inside the other claim's period.
 * Claimants avoid this by declaring other claims with periods that do not overlap.
 */
function sharedEnergy(intervals, claim, claimPeriod, other) {
  const window = overlapWindow({ start: other.period_start, end: other.period_end }, claimPeriod);
  if (!window) return { window: null, basis: null, kwh: 0 };
  const basis = claim.basis === 'generation' ? other.covers : claim.basis;
  const { touching } = windowed(intervals, window.start, window.end);
  const available = touching.length ? total(touching, basis) : 0;
  const kwh = available == null ? other.kwh : Math.min(other.kwh, available);
  return { window, basis, kwh: round(kwh) };
}

function checkNotClaimedElsewhere(intervals, claim, claimPeriod, observed, otherClaims) {
  const id = 'NOT_CLAIMED_ELSEWHERE';
  const title = 'Not already claimed somewhere else';
  if (otherClaims == null) {
    return check(id, title, 'MISSING_EVIDENCE',
      'There is no statement of other claims on this energy, so double counting cannot be ruled out.', {
        evidence_needed: ['A declaration of every other certificate, tariff, credit or token on this output '
          + '(for example T-REC, I-REC, a feed-in tariff or surplus-sale contract, net metering, or a token mint); declare none explicitly'],
      });
  }
  const overlapping = otherClaims
    .filter((item) => OVERLAPS[claim.basis].has(item.covers))
    .map((item) => {
      const shared = sharedEnergy(intervals, claim, claimPeriod, item);
      return { ...item, overlap_window: shared.window, overlap_basis: shared.basis, overlapping_kwh: shared.kwh };
    })
    .filter((item) => item.overlapping_kwh > 0);
  const alreadyClaimed = round(overlapping.reduce((sumKwh, item) => sumKwh + item.overlapping_kwh, 0));
  const extra = { declared_other_claims: otherClaims.length, overlapping_claims: overlapping, already_claimed_kwh: alreadyClaimed };
  if (observed != null && claim.kwh + alreadyClaimed > observed + EPSILON) {
    const schemes = [...new Set(overlapping.map((item) => item.scheme))].join(', ');
    return check(id, title, 'BLOCK',
      `Up to ${alreadyClaimed} kWh of this energy may already be claimed (${schemes}). Adding this ${round(claim.kwh)} kWh claim could count `
      + `${round(claim.kwh + alreadyClaimed)} kWh against ${observed} kWh in the file, so some energy may be counted twice. `
      + 'If the other claim covers a different part of the period, declare it with its exact period.', extra);
  }
  if (!otherClaims.length) {
    return check(id, title, 'PASS',
      'The claimant declares no other claims on this energy. This is a declaration, not a registry search.', extra);
  }
  if (!overlapping.length) {
    return check(id, title, 'PASS',
      `The ${otherClaims.length} declared other claim(s) cover a different part of the energy or a different period, so they do not overlap this claim. `
      + 'Declared claims are recorded, not confirmed with the registries.', extra);
  }
  return check(id, title, 'PASS',
    `At most ${alreadyClaimed} kWh may be claimed elsewhere, which still leaves room for this claim within the ${observed} kWh in the file. `
    + 'Declared claims are recorded, not confirmed with the registries.', extra);
}

function recordComparisons(record, fileTotals, tolerance) {
  const results = [];
  for (const field of ['export', 'generation']) {
    const stated = record[`${field}_kwh`];
    if (stated == null) continue;
    const inFile = fileTotals[field];
    if (inFile == null) {
      results.push({ field, stated_kwh: stated, file_kwh: null, status: 'WARNING',
        detail: `the record states ${field} ${stated} kWh but the file has no ${field} readings to compare` });
      continue;
    }
    const base = Math.max(stated, EPSILON);
    const difference = Math.abs(inFile - stated) / base;
    const matches = difference <= tolerance + EPSILON;
    const looksSwapped = field === 'export' && !matches && record.import_kwh != null
      && Math.abs(inFile - record.import_kwh) / Math.max(record.import_kwh, EPSILON) <= tolerance + EPSILON;
    results.push({
      field,
      stated_kwh: stated,
      file_kwh: inFile,
      relative_difference: round(difference, 4),
      status: matches ? 'PASS' : 'BLOCK',
      looks_swapped_with_import: looksSwapped,
      detail: matches
        ? `file ${field} ${inFile} kWh agrees with the record's ${stated} kWh`
        : `file ${field} ${inFile} kWh differs from the record's ${stated} kWh by ${round(difference * 100, 1)}%`
          + (looksSwapped ? `, but matches the record's import of ${record.import_kwh} kWh: the import and export channels look swapped` : ''),
    });
  }
  return results;
}

/** The record quantities needed to corroborate a claim on each basis. */
function requiredRecordFields(basis) {
  if (basis === 'self_consumption') return ['generation', 'export'];
  return [basis === 'generation' ? 'generation' : 'export'];
}

function checkIndependentRecords(intervals, records, tolerance, claim, claimPeriod) {
  const id = 'MATCHES_INDEPENDENT_RECORD';
  const title = 'Matches an independent record (such as a utility bill)';
  if (!records.length) {
    return check(id, title, 'MISSING_EVIDENCE',
      'No independent record was supplied, so a mislabeled or swapped channel cannot be detected: the numbers in one file cannot check their own labels.', {
        evidence_needed: ['An independent record for the same period, such as a Taipower surplus-sale bill or a utility net-metering statement, with its export (and ideally import) kWh'],
      });
  }
  const comparisons = records.map((record) => {
    const { inside, partial } = windowed(intervals, record.period_start, record.period_end);
    const fileTotals = { export: total(inside, 'export'), generation: total(inside, 'generation') };
    const covered = inside.length > 0;
    return {
      covers_claim_period: Date.parse(record.period_start) <= Date.parse(claimPeriod.start)
        && Date.parse(record.period_end) >= Date.parse(claimPeriod.end),
      kind: record.kind,
      reference: record.reference,
      period_start: record.period_start,
      period_end: record.period_end,
      intervals_in_period: inside.length,
      partial_intervals_excluded: partial,
      comparisons: covered ? recordComparisons(record, fileTotals, tolerance) : [],
      covered,
    };
  });
  const all = comparisons.flatMap((item) => item.comparisons);
  const extra = { tolerance, records: comparisons };
  if (all.some((item) => item.status === 'BLOCK')) {
    const swapped = all.some((item) => item.looks_swapped_with_import);
    return check(id, title, 'BLOCK',
      swapped
        ? 'The file disagrees with the independent record, and its export total matches the record\'s import: the import and export channels look swapped.'
        : 'The file\'s totals disagree with the independent record beyond the allowed tolerance.', extra);
  }
  // A record corroborates the claim only where it covers the whole claim period and
  // states the claimed quantity. A bill for another month, or a generation-only figure
  // beside an export claim, agrees with the file without saying anything about the claim.
  const required = requiredRecordFields(claim.basis);
  const uncorroborated = required.filter((field) => !comparisons.some((item) => item.covers_claim_period
    && item.comparisons.some((comparison) => comparison.field === field && comparison.status === 'PASS')));
  if (uncorroborated.length) {
    const wanted = uncorroborated.map((field) => `${field}_kwh`).join(' and ');
    return check(id, title, 'MISSING_EVIDENCE',
      `No independent record that covers the whole claim period (${claimPeriod.start} to ${claimPeriod.end}) states and confirms ${uncorroborated.join(' and ')} energy, `
      + `which a ${claim.basis.replace('_', '-')} claim depends on. A record for another period or another quantity cannot support this claim.`, {
        ...extra,
        required_record_fields: required.map((field) => `${field}_kwh`),
        uncorroborated_record_fields: uncorroborated.map((field) => `${field}_kwh`),
        evidence_needed: [`An independent record with ${wanted} for the full claim period ${claimPeriod.start} to ${claimPeriod.end}`],
      });
  }
  if (comparisons.some((item) => !item.covered) || all.some((item) => item.status === 'WARNING') || !all.length) {
    return check(id, title, 'WARNING',
      'At least one independent record could not be compared, because the file does not cover its period or lacks the matching readings.', extra);
  }
  const partial = comparisons.some((item) => item.partial_intervals_excluded > 0);
  return check(id, title, partial ? 'WARNING' : 'PASS',
    `The file agrees with ${comparisons.length} independent record(s) within ${round(tolerance * 100, 1)}%.`
    + (partial ? ' Some intervals only partly inside a record period were not counted.' : ''), extra);
}

/**
 * Strict signed-document scope: a cryptographic signature over export totals
 * does not corroborate a generation or self-consumption claim, and records
 * for a shorter period cannot vouch for a larger claim window.
 * This is additional *measurement scope* validation, not custody authority.
 */
function checkSignedRecordScope(claim, claimPeriod, records) {
  const id = 'SIGNED_RECORD_SCOPE';
  const title = 'Signed record measures the claimed quantity and period';
  const required = claim.basis === 'self_consumption'
    ? ['generation_kwh', 'export_kwh']
    : [claim.basis === 'generation' ? 'generation_kwh' : 'export_kwh'];
  const sufficient = records.filter((r) =>
    Date.parse(r.period_start) <= Date.parse(claimPeriod.start)
      && Date.parse(r.period_end) >= Date.parse(claimPeriod.end)
      && required.every((field) => r[field] != null));
  const extra = { required_signed_fields: required, sufficient_records: sufficient.length,
    claim_period_start: claimPeriod.start, claim_period_end: claimPeriod.end };
  if (!sufficient.length) {
    return check(id, title, 'MISSING_EVIDENCE',
      `None of the signed records covers the full claim period with ${required.join(' and ')}. `
      + 'A signed export-only statement does not corroborate solar generation or self-consumption. '
      + 'Obtain a signed record covering the actual claim basis and period.', {
        ...extra, evidence_needed: [
          `An independently sourced signed record containing ${required.join(' and ')} `
            + `for the full claim period ${claimPeriod.start} to ${claimPeriod.end}`,
        ],
      });
  }
  return check(id, title, 'PASS',
    `The signed reviewer's measurement document declares ${required.join(' and ')} over the entire claim period. `
    + 'The numerical comparisons run separately; source identity and legal rights remain unverified.', extra);
}

/**
 * Canonical interval hash. This is a source-identity digest, not a claim that
 * the source is a utility or that the physical meter was authenticated.
 * Timestamp offsets are normalized; numeric kWh remains exact as parsed.
 */
export async function fingerprintExportIntervals(intervals) {
  const rows = intervals.map((iv, i) => {
    const start = canonicalTimestamp(iv.window_start, `intervals[${i}].window_start`);
    const end = canonicalTimestamp(iv.window_end, `intervals[${i}].window_end`);
    const kwh = Number(iv.export_kwh);
    if (!Number.isFinite(kwh) || kwh < 0) throw new Error(`intervals[${i}].export_kwh is missing or invalid`);
    if (Date.parse(start) >= Date.parse(end)) throw new Error(`intervals[${i}] has invalid range`);
    return [start, end, kwh];
  });
  return sha256Hex(stableStringify(rows));
}

/** Compare source-pinned time series to an optional signed reviewer's digest. */
async function checkSignedExportIntervals(intervals, records) {
  const id = 'SIGNED_EXPORT_INTERVALS';
  const title = 'Signed reviewer interval fingerprint matches the export data';
  let checked = 0;
  for (const rec of records.filter((x) => x.interval_export_sha256 != null)) {
    const { inside, partial } = windowed(intervals, rec.period_start, rec.period_end);
    if (partial || !inside.length) {
      return check(id, title, 'MISSING_EVIDENCE',
        'The signed interval fingerprint covers a period not fully represented by the claimant file.', {
          evidence_needed:['Complete interval readings for the signed record period'],
        });
    }
    const digest = await fingerprintExportIntervals(inside);
    checked++;
    if (digest !== rec.interval_export_sha256) {
      return check(id, title, 'BLOCK',
        'The claimant export readings differ from the separately signed interval fingerprint, even if their aggregate totals agree.', {
          matching_interval_records:checked-1, declared_interval_digest:rec.interval_export_sha256,
          claimant_interval_digest:digest,
        });
    }
  }
  return check(id, title, 'PASS',
    `${checked} signed interval export fingerprint(s) exactly match the canonical claimant data. `
    + 'This proves only agreement with signed data controlled by the reviewer, not independent utility custody.',
    {matching_interval_records:checked});
}

function checkPhysicallyPossible(intervals, site) {
  const id = 'PHYSICALLY_POSSIBLE';
  const title = 'Within what the equipment can produce';
  if (!Number.isFinite(site.capacity_kw) || site.capacity_kw <= 0) {
    return check(id, title, 'MISSING_EVIDENCE',
      'No positive installed capacity was declared, so readings cannot be compared with what the equipment can produce.', {
        evidence_needed: ['The installed capacity in kW, ideally with a document that states it'],
      });
  }
  // Same screening tolerance as the E10 file screen, applied to any interval shape
  // (generation-only inverter files as well as export or generation+load meter files).
  const margin = E10_PHYSICAL_MARGIN;
  const problems = [];
  let checked = 0;
  // A negative energy value would cancel energy elsewhere: a negative curtailed_kwh
  // lowers generation plus curtailed under the capacity bound, and a negative export
  // or load inflates the self-consumption derived from them.
  intervals.forEach((interval, index) => {
    for (const field of ['generation_kwh', 'export_kwh', 'site_load_kwh', 'curtailed_kwh', 'import_kwh']) {
      const value = num(interval[field]);
      // A present value that does not read as a finite number ('n/a', 'NaN', a Unicode
      // minus, an object, 1e400) would make NaN or Infinity, and NaN fails every
      // comparison, which silently switched off the capacity bound below (N2.f).
      if (value != null && !Number.isFinite(value)) {
        problems.push(`interval ${index + 1}: ${field} is not a finite number (${JSON.stringify(interval[field]) ?? String(interval[field])}), so the reading cannot be checked`);
      } else if (value != null && value < 0) problems.push(`interval ${index + 1}: ${field} is negative (${value}), which no meter reading can be`);
    }
  });
  // Each reading is bounded by capacity on its own, so readings that share time could
  // carry the same hours twice (a duplicated row, or hourly rows plus one long row
  // over the same hours). Readings may touch end to start but not overlap.
  const timed = intervals
    .map((interval, index) => ({ index, start: Date.parse(interval.window_start), end: Date.parse(interval.window_end) }))
    .filter((iv) => iv.end > iv.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  let reach = null;
  for (const iv of timed) {
    if (reach && iv.start < reach.end) {
      problems.push(`interval ${iv.index + 1}: overlaps interval ${reach.index + 1} (${new Date(Math.max(iv.start, reach.start)).toISOString()} to ${new Date(Math.min(iv.end, reach.end)).toISOString()}), so the same hours would be counted twice`);
    }
    if (!reach || iv.end > reach.end) reach = iv;
  }
  intervals.forEach((interval, index) => {
    const hours = (Date.parse(interval.window_end) - Date.parse(interval.window_start)) / 3_600_000;
    if (!(hours > 0)) {
      // A reading with no duration has no capacity bound, so it may not carry energy:
      // otherwise one start = end row could add any amount to the claim unchecked.
      const carried = ['generation_kwh', 'export_kwh', 'curtailed_kwh'].map((field) => num(interval[field])).filter((value) => value != null && value !== 0);
      if (carried.length) {
        problems.push(`interval ${index + 1}: reports ${round(Math.max(...carried.map(Math.abs)))} kWh over no duration (its end is not after its start), so the energy cannot be compared with the equipment`);
      }
      return;
    }
    checked += 1;
    const upper = site.capacity_kw * hours * margin;
    const generation = num(interval.generation_kwh);
    const exported = num(interval.export_kwh);
    const curtailed = num(interval.curtailed_kwh) ?? 0;
    for (const [field, value] of [['generation', generation], ['export', exported]]) {
      if (value != null && value + curtailed > upper + 1e-9) {
        problems.push(`interval ${index + 1}: ${field}${curtailed ? ' plus curtailed' : ''} ${round(value + curtailed)} kWh exceeds the declared ${site.capacity_kw} kW capacity over ${round(hours)} h`);
      }
    }
    if (generation != null && exported != null && exported > generation + 1e-9) {
      problems.push(`interval ${index + 1}: export ${exported} kWh exceeds generation ${generation} kWh, which a solar-only site cannot do`);
    }
  });
  const tolerance = round((margin - 1) * 100, 1);
  const extra = { capacity_kw: site.capacity_kw, intervals_checked: checked, screening_tolerance_percent: tolerance };
  if (problems.length) {
    const shown = problems.slice(0, 3).join('; ');
    const more = problems.length > 3 ? `; and ${problems.length - 3} more` : '';
    return check(id, title, 'BLOCK', `${problems.length} reading(s) are impossible for this equipment: ${shown}${more}.`,
      { ...extra, problem_count: problems.length });
  }
  if (!checked) {
    return check(id, title, 'WARNING', 'The file has no timed intervals, so readings cannot be compared with capacity.', extra);
  }
  return check(id, title, 'PASS',
    `Every reading is within the declared ${site.capacity_kw} kW capacity (with a ${tolerance}% screening tolerance).`, extra);
}

function checkSiteRecords(intervals, claim, claimPeriod, site) {
  const id = 'SITE_RECORDS';
  const title = 'Installation and permit records';
  const missing = [];
  if (!site.commissioning_date) missing.push('The date the system was installed and started operating (commissioning date)');
  if (claim.basis === 'export' && !site.grid_connection_date) missing.push('The date the system was connected to the grid');
  if (!site.permit_reference) missing.push('A permit, registration or utility contract reference for the site');
  if (!site.capacity_evidence_reference) missing.push('A document reference that states the installed capacity');

  const problems = [];
  const firstReading = intervals.reduce((min, iv) => Math.min(min, Date.parse(iv.window_start)), Infinity);
  if (site.commissioning_date) {
    const commissioned = Date.parse(site.commissioning_date);
    if (firstReading < commissioned) {
      problems.push(`readings start ${new Date(firstReading).toISOString().replace('.000Z', 'Z')}, before the declared commissioning date ${site.commissioning_date}; equipment cannot produce energy before it is installed`);
    }
    if (Date.parse(claimPeriod.start) < commissioned) {
      problems.push(`the claim period starts before the declared commissioning date ${site.commissioning_date}`);
    }
  }
  if (site.grid_connection_date) {
    const connected = Date.parse(site.grid_connection_date);
    const early = intervals.filter((iv) => Date.parse(iv.window_start) < connected && (num(iv.export_kwh) ?? 0) > 0);
    if (early.length) {
      problems.push(`${early.length} interval(s) show export before the declared grid-connection date ${site.grid_connection_date}`);
    }
  }
  const extra = {
    commissioning_date: site.commissioning_date,
    grid_connection_date: site.grid_connection_date,
    permit_reference: site.permit_reference,
    capacity_evidence_reference: site.capacity_evidence_reference,
  };
  if (problems.length) {
    return check(id, title, 'BLOCK', `The dates do not fit: ${problems.join('; ')}.`, { ...extra, evidence_needed: missing });
  }
  if (missing.length) {
    return check(id, title, 'MISSING_EVIDENCE',
      `${missing.length} site record(s) are missing, so the claim cannot be tied to a real, permitted installation.`,
      { ...extra, evidence_needed: missing });
  }
  return check(id, title, 'PASS',
    'Installation, grid-connection and permit records are present and the readings start after them. References are recorded as declared, not authenticated.',
    extra);
}

function overallStatus(checks) {
  const rank = { PASS: 0, WARNING: 1, MISSING_EVIDENCE: 2, BLOCK: 3 };
  return checks.reduce((worst, item) => (rank[item.status] > rank[worst] ? item.status : worst), 'PASS');
}

const SUMMARY = {
  PASS: 'Ready: the file and the declared records support this claim, as far as these checks can tell.',
  WARNING: 'Probably ready, but check the warnings before relying on it.',
  MISSING_EVIDENCE: 'Not ready yet: some evidence is missing. See what to collect next.',
  BLOCK: 'Not supported: at least one check found a contradiction. Fix it before claiming or minting.',
};

/**
 * Assess whether interval evidence is ready to support a claim or a token mint.
 * @param {object} input
 * @param {Array} input.intervals normalized intervals (or pass `evidence` with `.intervals`)
 * @param {object} input.claim { basis: 'export'|'generation'|'self_consumption', kwh, period_start?, period_end?, purpose? }
 * @param {object} [input.site] { capacity_kw, commissioning_date, grid_connection_date, permit_reference, capacity_evidence_reference }
 * @param {Array|null} [input.other_claims] other claims on the same output; null = not declared, [] = declared none
 * @param {Array} [input.independent_records] e.g. utility bills with export_kwh / import_kwh / generation_kwh
 * @param {number} [input.record_tolerance] relative tolerance for record comparison (default 0.05, at most 0.1)
 * @param {boolean} [input.strict_signed_record_scope] require signed-record measurements to cover the claim basis and full window
 * @param {object} [input.espi_source_provenance] validated, hash-bound ESPI import report with an explicitly unverified source authority
 */
export async function assessClaimReadiness(input) {
  const intervals = Array.isArray(input?.intervals) ? input.intervals : input?.evidence?.intervals;
  if (!Array.isArray(intervals) || !intervals.length) throw new Error('interval evidence is required');
  // Every reading time needs a zone: Date.parse reads a zoneless time in the machine's
  // own zone, so the same file would give different answers on different machines.
  intervals.forEach((iv, i) => {
    canonicalTimestamp(iv?.window_start, `intervals[${i}].window_start`);
    canonicalTimestamp(iv?.window_end, `intervals[${i}].window_end`);
  });
  const claim = normalizeClaim(input.claim);
  const site = normalizeSite(input.site);
  const otherClaims = normalizeOtherClaims(input.other_claims);
  const records = normalizeRecords(input.independent_records);
  const tolerance = input.record_tolerance == null ? DEFAULT_RECORD_TOLERANCE : nonNegative(input.record_tolerance, 'record_tolerance');
  if (tolerance > MAX_RECORD_TOLERANCE) {
    throw new Error(`record_tolerance must be at most ${MAX_RECORD_TOLERANCE} (${MAX_RECORD_TOLERANCE * 100}%); a wider tolerance would let the file differ from the record by any amount`);
  }

  const fileStart = intervals.reduce((min, iv) => Math.min(min, Date.parse(iv.window_start)), Infinity);
  const fileEnd = intervals.reduce((max, iv) => Math.max(max, Date.parse(iv.window_end)), -Infinity);
  const toIso = (millis) => new Date(millis).toISOString().replace('.000Z', 'Z');
  const claimPeriod = {
    start: claim.period_start ?? toIso(fileStart),
    end: claim.period_end ?? toIso(fileEnd),
  };
  if (Date.parse(claimPeriod.end) <= Date.parse(claimPeriod.start)) throw new Error('claim period_end must be after period_start');

  const { inside, partial } = windowed(intervals, claimPeriod.start, claimPeriod.end);
  const observed = inside.length ? total(inside, claim.basis) : null;

  const checks = [
    checkClaimWithinFile(claim, observed, partial),
    checkNotClaimedElsewhere(intervals, claim, claimPeriod, observed, otherClaims),
    checkIndependentRecords(intervals, records, tolerance, claim, claimPeriod),
    checkPhysicallyPossible(intervals, site),
    checkSiteRecords(intervals, claim, claimPeriod, site),
  ];
  if (input.strict_signed_record_scope === true) {
    checks.push(checkSignedRecordScope(claim, claimPeriod, records));
    if (records.some((r) => r.interval_export_sha256 != null)) {
      checks.push(await checkSignedExportIntervals(intervals, records));
    }
  }
  // ESPI source manifests prove traceability to the exact import bytes,
  // NOT the utility's authorization, meter custody or renewable rights.
  if (input.espi_source_provenance != null) {
    const source = input.espi_source_provenance;
    if (source.schema !== 'policylab.green_button_espi_offline.v1'
        || source.direction !== 'grid_export'
        || source.source_authenticated_by_original_utility !== false
        || source.certificate_or_grid_export_right_verified !== false
        || !/^[a-f0-9]{64}$/.test(source.source_file_sha256)
        || !/^[a-f0-9]{64}$/.test(source.derived_csv_sha256)) {
      throw new Error('ESPI provenance must be an unverified, hash-bound grid-export source');
    }
    checks.push(check('ESPI_SOURCE_AUTHORITY', 'Utility source and certificate authority',
      'MISSING_EVIDENCE',
      'The declared ESPI XML source and derived CSV are byte-hash-bound, but the originating utility, customer consent, site identity and certificate rights have not been independently authenticated.',
      {source_file_sha256: source.source_file_sha256,
        derived_csv_sha256: source.derived_csv_sha256,
        evidence_needed:['Evidence of authorized acquisition and utility custody, site identity, and renewable attribute ownership or retirement for the claimed period']}));
  }
  const status = overallStatus(checks);
  const body = {
    schema: CLAIM_READINESS_SCHEMA,
    claim: { ...claim, period_start: claimPeriod.start, period_end: claimPeriod.end },
    status,
    summary: SUMMARY[status],
    checks,
    evidence_needed: checks.flatMap((item) => item.evidence_needed),
    boundary: BOUNDARY,
  };
  return { ...body, readiness_id: await sha256Hex(stableStringify(body)) };
}

/** Plain-language Markdown rendering of a readiness result. */
export function renderClaimReadinessMarkdown(result) {
  const label = { PASS: 'Pass', WARNING: 'Warning', MISSING_EVIDENCE: 'Missing evidence', BLOCK: 'Blocked' };
  const lines = [
    '# Claim readiness check',
    '',
    `**Result: ${label[result.status]}.** ${result.summary}`,
    '',
    `Claim: ${result.claim.kwh} kWh of ${result.claim.basis.replace('_', '-')} energy, ${result.claim.period_start} to ${result.claim.period_end}.`,
    '',
    '| Check | Result | Why |',
    '|---|---|---|',
    ...result.checks.map((item) => `| ${item.title} | ${label[item.status]} | ${item.explanation.replace(/\|/g, '/')} |`),
  ];
  if (result.evidence_needed.length) {
    lines.push('', '## What to collect next', '', ...result.evidence_needed.map((item) => `- ${item}`));
  }
  lines.push('', '---', '', `${result.boundary}`, '', `Readiness ID: \`${result.readiness_id}\``, '');
  return lines.join('\n');
}
