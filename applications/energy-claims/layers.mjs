/**
 * Claim layers: what a claim on a kWh asserts, separately from which energy it covers.
 *
 * The same kWh can carry three different kinds of claim, and they compete only within a layer:
 *
 * - proof      "This energy was generated, and the evidence passed Policy Lab's checks."
 *              Informational. Any number of proofs can describe the same kWh.
 * - attribute  "This energy is renewable, and the holder may claim its environmental benefit."
 *              Exclusive across every scheme: one kWh, one green claim. In Taiwan a T-REC holds it.
 * - value      "A token or payment was issued against this energy."
 *              Exclusive among value schemes, so the same kWh never backs two issuances.
 *
 * A value claim may also assert the attribute (carries_attribute: true). It then competes in the
 * attribute layer too, so it cannot be issued while a certificate scheme holds that attribute.
 *
 * Energy overlap follows the readiness check: export and self-consumption are both parts of
 * generation, so a generation claim overlaps both, and export does not overlap self-consumption.
 */

export const CLAIM_LAYERS = Object.freeze(['proof', 'attribute', 'value']);
export const ENERGY_BASES = Object.freeze(['generation', 'export', 'self_consumption']);

const BASIS_OVERLAPS = Object.freeze({
  generation: new Set(['generation', 'export', 'self_consumption']),
  export: new Set(['generation', 'export']),
  self_consumption: new Set(['generation', 'self_consumption']),
});

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validate one claim. Periods are whole UTC days, start inclusive, end exclusive. */
export function normalizeClaim(claim, field = 'claim') {
  if (!claim || typeof claim !== 'object') throw new Error(`${field} must be an object`);
  for (const key of ['scheme', 'site_key']) {
    if (typeof claim[key] !== 'string') throw new Error(`${field}.${key} must be text`);
  }
  const out = {
    scheme: claim.scheme.trim(),
    layer: claim.layer,
    // Site identifiers compare without regard to case or surrounding space: tw-demo-0001 is TW-DEMO-0001.
    site_key: claim.site_key.trim().toUpperCase(),
    basis: claim.basis,
    start_day: claim.start_day,
    end_day: claim.end_day,
    carries_attribute: claim.carries_attribute === true,
    reference: claim.reference == null ? null : String(claim.reference),
  };
  if (!out.scheme) throw new Error(`${field}.scheme is required`);
  if (!CLAIM_LAYERS.includes(out.layer)) throw new Error(`${field}.layer must be one of ${CLAIM_LAYERS.join(', ')}`);
  if (!out.site_key) throw new Error(`${field}.site_key is required`);
  if (!ENERGY_BASES.includes(out.basis)) throw new Error(`${field}.basis must be one of ${ENERGY_BASES.join(', ')}`);
  for (const key of ['start_day', 'end_day']) {
    // Date.parse accepts 2026-02-30 and rolls it into March, so require an exact round trip.
    const parsed = Date.parse(`${out[key]}T00:00:00Z`);
    if (!DAY_RE.test(String(out[key])) || Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== out[key]) {
      throw new Error(`${field}.${key} must be a YYYY-MM-DD day`);
    }
  }
  if (out.end_day <= out.start_day) throw new Error(`${field}.end_day must be after start_day`);
  if (out.carries_attribute && out.layer !== 'value') throw new Error(`${field}.carries_attribute applies only to value claims`);
  return out;
}

/** True when two claims cover some of the same energy: same site, overlapping days and bases. */
export function energyOverlaps(a, b) {
  return a.site_key === b.site_key
    && a.start_day < b.end_day && b.start_day < a.end_day
    && BASIS_OVERLAPS[a.basis].has(b.basis);
}

/** The layers a claim competes in. Proofs compete in none. */
function exclusiveLayers(claim) {
  if (claim.layer === 'attribute') return ['attribute'];
  if (claim.layer === 'value') return claim.carries_attribute ? ['value', 'attribute'] : ['value'];
  return [];
}

/**
 * Existing claims that a new claim would double count against, each with the layer they collide in.
 * An empty result means the new claim can coexist with everything declared.
 */
export function findConflicts(rawClaim, rawExisting = []) {
  const claim = normalizeClaim(rawClaim);
  const existing = rawExisting.map((item, index) => normalizeClaim(item, `existing_claims[${index}]`));
  const mine = exclusiveLayers(claim);
  const conflicts = [];
  for (const other of existing) {
    if (!energyOverlaps(claim, other)) continue;
    const shared = exclusiveLayers(other).filter((layer) => mine.includes(layer));
    if (shared.length) conflicts.push({ scheme: other.scheme, layer: shared[0], reference: other.reference });
  }
  return conflicts;
}

/** Schemes in the existing claims that hold the environmental attribute for overlapping energy. */
export function attributeHolders(rawClaim, rawExisting = []) {
  const claim = normalizeClaim(rawClaim);
  return rawExisting
    .map((item, index) => normalizeClaim(item, `existing_claims[${index}]`))
    .filter((other) => energyOverlaps(claim, other) && exclusiveLayers(other).includes('attribute'))
    .map((other) => other.scheme);
}
