import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRINCIPLES, checkProductManifest } from '../src/productStandard.js';
import { energyClaimRegistry } from '../../../applications/energy-claims/modules.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readJson = (relative) => JSON.parse(readFileSync(path.join(root, relative), 'utf8'));
const spk = () => JSON.parse(readFileSync(path.join(root, 'products/solarpunk/product.json'), 'utf8'));
const check = (manifest) => checkProductManifest(manifest, { registry: energyClaimRegistry, readJson });
const failed = (result) => result.principles.filter((p) => p.status === 'FAIL').map((p) => p.id);

test('the standard has eleven named principles', () => {
  assert.equal(PRINCIPLES.length, 11);
  assert.deepEqual(PRINCIPLES.map((p) => p.number), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11']);
});

test('SolarPunk SPK v2 conforms to every principle', () => {
  const result = check(spk());
  assert.deepEqual(failed(result), [], JSON.stringify(result.principles.filter((p) => p.reasons.length), null, 2));
  assert.equal(result.conforms, true);
  assert.equal(result.product, 'solarpunk-spk-v2');
});

test('a Bitcoin-style coin fails: no proof, no anchor, issuance by work, no sink', () => {
  const bitcoinLike = {
    ...spk(),
    id: 'work-coin',
    unit: { symbol: 'WRK', fiat_linked: false },
    issuance: { module: 'spk-issuance', requires_proof: false, basis: 'proof_of_work', factor_max_ppm: 1_000_000, rounding: 'down', over_request: 'block' },
    sinks: [],
  };
  const ids = failed(check(bitcoinLike));
  for (const id of ['EVIDENCE_BEFORE_VALUE', 'REAL_ANCHOR', 'REAL_SINK']) assert.ok(ids.includes(id), id);
});

test('a fiat-pegged reward coin must name its licence in every jurisdiction', () => {
  const usdPeg = spk();
  usdPeg.unit = { ...usdPeg.unit, stable_in: 'USD', fiat_linked: true };
  usdPeg.regulatory.jurisdictions = [{ code: 'TW', classification: 'stablecoin' }];
  assert.ok(failed(check(usdPeg)).includes('DECLARED_CLASSIFICATION'));
  usdPeg.regulatory.jurisdictions[0].licence = 'stablecoin issuer licence (FSC, with central bank consent)';
  assert.ok(!failed(check(usdPeg)).includes('DECLARED_CLASSIFICATION'));
});

test('clipping requests, rounding up, missing measurements and missing gates each fail their principle', () => {
  const clip = spk(); clip.issuance.over_request = 'clip';
  assert.ok(failed(check(clip)).includes('BOUNDED_ISSUANCE'));
  const roundUp = spk(); roundUp.issuance.rounding = 'nearest';
  assert.ok(failed(check(roundUp)).includes('BOUNDED_ISSUANCE'));
  const overFactor = spk(); overFactor.issuance.factor_max_ppm = 1_200_000;
  assert.ok(failed(check(overFactor)).includes('BOUNDED_ISSUANCE'));
  const unmeasured = spk(); unmeasured.measurement.artifacts = ['docs/research/does-not-exist.json'];
  assert.ok(failed(check(unmeasured)).includes('MEASURED_FACTORS'));
  const notAResult = spk(); notAResult.measurement.artifacts = ['README.md'];
  assert.ok(failed(check(notAResult)).includes('MEASURED_FACTORS'));
  const oneSigner = spk(); oneSigner.limits.attestor_threshold = 1;
  assert.ok(failed(check(oneSigner)).includes('BOUNDED_BLAST_RADIUS'));
  const noSignoff = spk(); noSignoff.gates.distribution = 'owner';
  assert.ok(failed(check(noSignoff)).includes('HUMAN_GATES'));
});

test('exclusive layers need the layer rule; limits must admit declared facts are not authenticated', () => {
  const noRule = spk(); delete noRule.layers.conflict_rule;
  assert.ok(failed(check(noRule)).includes('ONE_CLAIM_PER_LAYER'));
  const unstated = spk(); delete unstated.layers.attribute;
  assert.ok(failed(check(unstated)).includes('ONE_CLAIM_PER_LAYER'));
  const overclaim = spk(); overclaim.non_claims = ['SPK is not legal tender.'];
  assert.ok(failed(check(overclaim)).includes('STATED_LIMITS'));
});

test('loopholes from review: leaving out the value layer, fake anchors, fake sinks, "no licence" and negated limits', () => {
  // Omitting "value" from layers.writes does not skip the value checks for a product that issues.
  const hidden = { ...spk(), layers: { writes: ['proof'] },
    issuance: { module: 'spk-issuance', requires_proof: false, basis: 'proof_of_work', factor_max_ppm: 999_999_999, rounding: 'up', over_request: 'clip' },
    sinks: [], limits: {}, gates: { deploy: 'human', distribution: 'anyone' } };
  const hiddenFails = failed(check(hidden));
  for (const id of ['EVIDENCE_BEFORE_VALUE', 'BOUNDED_ISSUANCE', 'ONE_CLAIM_PER_LAYER', 'REAL_ANCHOR', 'REAL_SINK', 'BOUNDED_BLAST_RADIUS', 'HUMAN_GATES']) {
    assert.ok(hiddenFails.includes(id), id);
  }
  const hashes = spk(); hashes.unit.anchor = { quantity: 'SHA-256 hashes', per_unit: 1 };
  assert.ok(failed(check(hashes)).includes('REAL_ANCHOR'));
  const infinite = spk(); infinite.unit.anchor = { quantity: 'kWh', per_unit: Infinity };
  assert.ok(failed(check(infinite)).includes('REAL_ANCHOR'));
  const proofAsSink = spk(); proofAsSink.sinks = [{ kind: 'burn', module: 'generation-proof' }];
  assert.ok(failed(check(proofAsSink)).includes('REAL_SINK'));
  const noLicence = spk(); noLicence.unit.fiat_linked = true; noLicence.regulatory.jurisdictions[0].licence = 'None';
  assert.ok(failed(check(noLicence)).includes('DECLARED_CLASSIFICATION'));
  const negated = spk(); negated.non_claims = ['Declared facts are fully authenticated by trusted oracles.'];
  assert.ok(failed(check(negated)).includes('STATED_LIMITS'));
  const unsourced = spk(); delete unsourced.limits.source; delete unsourced.gates.source;
  const unsourcedFails = failed(check(unsourced));
  assert.ok(unsourcedFails.includes('BOUNDED_BLAST_RADIUS') && unsourcedFails.includes('HUMAN_GATES'));
});

test('a product naming an unregistered module fails replayability', () => {
  const ghost = spk(); ghost.sinks = [{ kind: 'retirement', module: 'not-a-module' }];
  const ids = failed(check(ghost));
  assert.ok(ids.includes('REAL_SINK'));
  assert.ok(ids.includes('REPLAYABLE_DECISIONS'));
});
