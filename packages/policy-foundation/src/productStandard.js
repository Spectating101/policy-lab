/**
 * The Policy Lab product standard: the principles a product built on Policy Lab must meet,
 * checked against the product's manifest. docs/standard/POLICY_LAB_PRODUCT_STANDARD.md explains each.
 *
 * A manifest describes the product: what its unit stands for, how units are issued and removed,
 * which claim layers it writes, what limits and human gates apply, and how it is classified.
 * The validator checks the manifest and the registered modules it names. It does not check that
 * a deployed system matches its manifest; that is what the product's own tests and audits are for.
 */

export const PRODUCT_MANIFEST_SCHEMA = 'policylab.product_manifest.v1';
export const PRODUCT_CONFORMANCE_SCHEMA = 'policylab.product_conformance.v1';
export const CLAIM_LAYER_RULE = 'policylab.claim_layers.v1';

export const PRINCIPLES = Object.freeze([
  ['P1', 'EVIDENCE_BEFORE_VALUE', 'Value is issued only against an admitted proof decision.'],
  ['P2', 'BOUNDED_ISSUANCE', 'Issuance never exceeds proven quantity times a factor of at most 1, rounded down; larger requests are blocked, not clipped.'],
  ['P3', 'MEASURED_FACTORS', 'Issuance factors come from a published measurement of what the checks catch and miss.'],
  ['P4', 'ONE_CLAIM_PER_LAYER', 'Every claim names its layer, and exclusive layers refuse overlapping energy.'],
  ['P5', 'REAL_ANCHOR', 'A unit of value stands for a physical quantity and is issued from anchored production, not scarcity or work.'],
  ['P6', 'REAL_SINK', 'Units leave circulation through a declared sink, run by a registered module.'],
  ['P7', 'REPLAYABLE_DECISIONS', 'Every decision is made by a registered module whose receipts replay from their inputs.'],
  ['P8', 'BOUNDED_BLAST_RADIUS', 'Per-epoch caps, more than one attestor, a pause and timelocked governance limit the damage of a failure.'],
  ['P9', 'HUMAN_GATES', 'Deployment needs a human decision; distribution needs a legal sign-off the code itself checks.'],
  ['P10', 'DECLARED_CLASSIFICATION', 'The product declares its legal classification per jurisdiction; a fiat-linked unit names the licence it needs.'],
  ['P11', 'STATED_LIMITS', 'The product states what it does not prove, including that declared facts are not authenticated.'],
].map(([number, id, rule]) => Object.freeze({ number, id, rule })));

const LAYERS = new Set(['proof', 'attribute', 'value']);
// Physical quantities a unit may stand for. Hashes, compute work or "utility" are not on the list.
export const PHYSICAL_UNITS = Object.freeze(['Wh', 'kWh', 'MWh', 'GWh', 'kg', 't', 'm3', 'L']);
const NO_LICENCE = /^\s*(?:none|n\/?a|no|nil|-+)\b/i;
const NOT_AUTHENTICATED = /\bnot\s+(?:been\s+|be\s+)?authenticated\b/i;

const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isWholePpm = (value) => Number.isInteger(value) && value >= 0 && value <= 1_000_000;

function registered(registry, id) {
  if (!registry || !isText(id)) return false;
  try { registry.get(id); return true; } catch { return false; }
}

/**
 * Check a product manifest against the standard.
 * @param {object} manifest the product's manifest (schema policylab.product_manifest.v1)
 * @param {object} options
 * @param {object} options.registry application registry holding the product's modules
 * @param {(path: string) => unknown} options.readJson reads a cited measurement as JSON (throws if missing)
 */
export function checkProductManifest(manifest, { registry, readJson } = {}) {
  if (!manifest || manifest.schema !== PRODUCT_MANIFEST_SCHEMA) throw new Error(`manifest must use ${PRODUCT_MANIFEST_SCHEMA}`);
  if (typeof readJson !== 'function') throw new Error('readJson is required to check cited measurements');
  const m = manifest;
  const issuance = m.issuance ?? {};
  const layers = m.layers ?? {};
  const unit = m.unit ?? {};
  const limits = m.limits ?? {};
  const gates = m.gates ?? {};
  const regulatory = m.regulatory ?? {};
  const sinks = Array.isArray(m.sinks) ? m.sinks : [];
  // A product issues value if it says so, or if it names an issuance module or a sink. Leaving
  // "value" out of layers.writes does not exempt a product that issues or burns units.
  const declaresValue = Array.isArray(layers.writes) && layers.writes.includes('value');
  const issuesValue = declaresValue || isText(issuance.module) || sinks.length > 0;
  const results = new Map(PRINCIPLES.map((p) => [p.id, []]));
  const fail = (id, reason) => results.get(id).push(reason);

  // P1: value only against an admitted proof.
  if (issuesValue) {
    if (issuance.requires_proof !== true) fail('EVIDENCE_BEFORE_VALUE', 'issuance.requires_proof must be true');
    if (!registered(registry, issuance.proof_module)) fail('EVIDENCE_BEFORE_VALUE', `proof module ${issuance.proof_module ?? '(none)'} is not registered`);
  }

  // P2: bounded issuance.
  if (issuesValue) {
    if (!isWholePpm(issuance.factor_max_ppm)) fail('BOUNDED_ISSUANCE', 'issuance.factor_max_ppm must be a whole ppm from 0 to 1,000,000');
    if (issuance.rounding !== 'down') fail('BOUNDED_ISSUANCE', 'issuance.rounding must be "down"');
    if (issuance.over_request !== 'block') fail('BOUNDED_ISSUANCE', 'issuance.over_request must be "block" (never clip silently)');
  }

  // P3: factors from measurement.
  if (issuesValue) {
    const cited = Array.isArray(m.measurement?.artifacts) ? m.measurement.artifacts : [];
    if (!cited.length) fail('MEASURED_FACTORS', 'measurement.artifacts must cite at least one published measurement');
    for (const artifact of cited) {
      // A measurement is a published JSON result, not any file that happens to exist.
      let parsed = null;
      try { parsed = isText(artifact) && artifact.endsWith('.json') ? readJson(artifact) : null; } catch { parsed = null; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.keys(parsed).length) {
        fail('MEASURED_FACTORS', `cited measurement is not a readable JSON result: ${artifact}`);
      }
    }
  }

  // P4: layers declared and exclusive layers checked.
  const writes = Array.isArray(layers.writes) ? layers.writes : [];
  if (!writes.length || writes.some((layer) => !LAYERS.has(layer))) fail('ONE_CLAIM_PER_LAYER', 'layers.writes must list proof, attribute and/or value');
  if (writes.some((layer) => layer !== 'proof') && layers.conflict_rule !== CLAIM_LAYER_RULE) {
    fail('ONE_CLAIM_PER_LAYER', `exclusive layers must be checked with ${CLAIM_LAYER_RULE}`);
  }
  if (issuesValue && !declaresValue) fail('ONE_CLAIM_PER_LAYER', 'a product with an issuance module or a sink writes the value layer and must list it');
  if (issuesValue && !['not_carried', 'carried_where_unheld', 'bridged_with_registry'].includes(layers.attribute)) {
    fail('ONE_CLAIM_PER_LAYER', 'layers.attribute must say whether the unit carries the environmental attribute');
  }

  // P5: a real anchor, issued from anchored production.
  if (issuesValue) {
    if (!PHYSICAL_UNITS.includes(unit.anchor?.quantity)) fail('REAL_ANCHOR', `unit.anchor.quantity must be one of ${PHYSICAL_UNITS.join(', ')}`);
    if (!(Number.isFinite(unit.anchor?.per_unit) && unit.anchor.per_unit > 0)) fail('REAL_ANCHOR', 'unit.anchor.per_unit must be a finite amount above 0');
    if (issuance.basis !== 'anchored_production') fail('REAL_ANCHOR', `issuance.basis must be "anchored_production", not ${issuance.basis ?? 'missing'}`);
  }

  // P6: a real sink, run by a registered module.
  if (issuesValue) {
    if (!sinks.length) fail('REAL_SINK', 'at least one sink must remove units from circulation');
    for (const sink of sinks) {
      if (!['retirement', 'redemption', 'burn'].includes(sink?.kind)) fail('REAL_SINK', `sink kind ${sink?.kind ?? 'missing'} is not retirement, redemption or burn`);
      if (!registered(registry, sink?.module)) fail('REAL_SINK', `sink module ${sink?.module ?? '(none)'} is not registered`);
      if (sink?.module && [issuance.module, issuance.proof_module].includes(sink.module)) {
        fail('REAL_SINK', `sink module ${sink.module} is the issuance or proof module, not a sink`);
      }
    }
  }

  // P7: every named module is registered (registered modules replay through the foundation).
  const modules = [issuance.module, issuance.proof_module, ...sinks.map((sink) => sink?.module)].filter(Boolean);
  if (!modules.length) fail('REPLAYABLE_DECISIONS', 'the product must name the modules that make its decisions');
  for (const id of new Set(modules)) if (!registered(registry, id)) fail('REPLAYABLE_DECISIONS', `module ${id} is not registered`);

  // P8: blast radius.
  if (issuesValue) {
    if (limits.epoch_cap !== true) fail('BOUNDED_BLAST_RADIUS', 'limits.epoch_cap must be true');
    if (!(Number.isInteger(limits.attestor_threshold) && limits.attestor_threshold >= 2)) fail('BOUNDED_BLAST_RADIUS', 'limits.attestor_threshold must be at least 2');
    if (limits.pause !== true) fail('BOUNDED_BLAST_RADIUS', 'limits.pause must be true');
    if (limits.timelock !== true) fail('BOUNDED_BLAST_RADIUS', 'limits.timelock must be true');
    if (!isText(limits.source)) fail('BOUNDED_BLAST_RADIUS', 'limits.source must name the code that enforces the limits');
  }

  // P9: human gates.
  if (gates.deploy !== 'human') fail('HUMAN_GATES', 'gates.deploy must be "human"');
  if (issuesValue && gates.distribution !== 'legal_signoff') fail('HUMAN_GATES', 'gates.distribution must be "legal_signoff"');
  if (issuesValue && !isText(gates.source)) fail('HUMAN_GATES', 'gates.source must name the code that enforces the legal gate');

  // P10: classification declared; a fiat-linked unit names its licence.
  const jurisdictions = Array.isArray(regulatory.jurisdictions) ? regulatory.jurisdictions : [];
  if (!jurisdictions.length) fail('DECLARED_CLASSIFICATION', 'regulatory.jurisdictions must list where the product operates');
  for (const entry of jurisdictions) {
    if (!isText(entry?.code) || !isText(entry?.classification)) fail('DECLARED_CLASSIFICATION', 'each jurisdiction needs a code and a classification');
  }
  if (typeof unit.fiat_linked !== 'boolean') fail('DECLARED_CLASSIFICATION', 'unit.fiat_linked must be declared true or false');
  if (unit.fiat_linked === true && !jurisdictions.every((entry) => isText(entry?.licence) && !NO_LICENCE.test(entry.licence))) {
    fail('DECLARED_CLASSIFICATION', 'a fiat-linked unit must name the licence it needs in every jurisdiction');
  }

  // P11: stated limits.
  const nonClaims = Array.isArray(m.non_claims) ? m.non_claims.filter(isText) : [];
  if (!nonClaims.length) fail('STATED_LIMITS', 'non_claims must state what the product does not prove');
  if (!nonClaims.some((text) => /declared/i.test(text) && NOT_AUTHENTICATED.test(text))) {
    fail('STATED_LIMITS', 'non_claims must say that declared facts are not authenticated');
  }

  const principles = PRINCIPLES.map(({ number, id, rule }) => ({
    number, id, rule, status: results.get(id).length ? 'FAIL' : 'PASS', reasons: results.get(id),
  }));
  return {
    schema: PRODUCT_CONFORMANCE_SCHEMA,
    product: isText(m.id) ? m.id : null,
    conforms: principles.every((p) => p.status === 'PASS'),
    principles,
  };
}
