import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessClaimReadiness } from '../../../packages/constraint-core/src/claimReadiness.js';
import { evaluateApplication, verifyApplicationAssessment } from '../../../packages/policy-foundation/src/index.js';
import { findConflicts, attributeHolders } from '../layers.mjs';
import { energyClaimRegistry, evidenceFor, holdbackPolicy, issuancePolicy, proofPolicy, storagePolicy } from '../modules.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const AT = '2026-11-24T00:00:00Z';
const SITE = 'TW-DEMO-0001';
const DAY = { start_day: '2026-03-01', end_day: '2026-03-02' };

// The fictional 5 kW Taiwan rooftop: self-use claimed, surplus sold to the utility.
async function readinessForExample() {
  const csv = await readFile(path.join(root, 'examples/readiness/fictional-rooftop-2026-03-01.csv'), 'utf8');
  const [header, ...rows] = csv.trim().split('\n');
  const keys = header.split(',');
  const intervals = rows.map((row) => {
    const values = row.split(',');
    const item = Object.fromEntries(keys.map((key, i) => [key, values[i]]));
    for (const key of ['generation_kwh', 'site_load_kwh', 'export_kwh']) item[key] = Number(item[key]);
    return item;
  });
  const request = JSON.parse(await readFile(path.join(root, 'examples/readiness/request-self-use-ready.json'), 'utf8'));
  return assessClaimReadiness({ intervals, ...request });
}

// Taiwan's two other claims on the same day: a self-use T-REC holds the green attribute of the
// self-used energy; the surplus sold under the feed-in tariff is paid for, and its attribute goes with it.
const TREC_SELF_USE = { scheme: 'T-REC', layer: 'attribute', site_key: SITE, basis: 'self_consumption', ...DAY };
const FIT_SURPLUS = { scheme: 'Taipower feed-in tariff', layer: 'value', carries_attribute: true, site_key: SITE, basis: 'export', ...DAY };

async function prove(readiness, existing = []) {
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy: proofPolicy(),
    evidence: evidenceFor('generation-proof', { eventId: `proof:${readiness.readiness_id}`, subject: `site:${SITE}`,
      facts: { readiness, site_key: SITE, ...DAY, existing_claims: existing } }),
    request: { subject: `site:${SITE}`, quantity: Math.max(1, Math.floor(readiness.claim.kwh)) },
    evaluated_at: AT,
  });
}

async function issue({ proof, level = 2, carries = false, existing = [], quantity }) {
  const facts = { proof_assessment: JSON.parse(JSON.stringify(proof)), evidence_level: level,
    carries_attribute: carries, existing_claims: existing };
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy: issuancePolicy(),
    evidence: evidenceFor('spk-issuance', { eventId: `mint:${proof.evidence.facts.readiness.readiness_id}`, subject: 'wallet:demo', facts }),
    request: { subject: 'wallet:demo', quantity },
    evaluated_at: AT,
  });
}

test('a passed readiness result becomes proven kWh that makes no green claim and coexists with T-REC', async () => {
  const readiness = await readinessForExample();
  assert.equal(readiness.status, 'PASS');
  const proof = await prove(readiness, [TREC_SELF_USE, FIT_SURPLUS]);
  assert.equal(proof.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(proof.decision.capacity.admitted_maximum, 11);
  assert.equal(proof.decision.capacity.unit, 'proven_kWh');
  const note = proof.decision.admission.evaluations.find((e) => e.calculator_id === 'generation-proof:no-environmental-claim');
  assert.match(note.explanation, /attribute stays with T-REC/);
  assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(proof)), energyClaimRegistry), true);
});

test('readiness that is not a PASS cannot become a proof', async () => {
  const readiness = { ...(await readinessForExample()), status: 'MISSING_EVIDENCE' };
  const proof = await prove(readiness);
  assert.equal(proof.decision.decision, 'BLOCKED');
  assert.ok(proof.decision.admission.blocking_rules.includes('generation-proof:readiness-passed'));
});

test('SPK mints proven kWh times the evidence factor, rounded down, with the green claim left to T-REC', async () => {
  const proof = await prove(await readinessForExample(), [TREC_SELF_USE, FIT_SURPLUS]);
  // 11 proven kWh at level 2 (952,380 ppm) = 10.476 -> 10 SPK
  const minted = await issue({ proof, level: 2, existing: [TREC_SELF_USE, FIT_SURPLUS], quantity: 10 });
  assert.equal(minted.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(minted.entitlement, 10);
  assert.equal(minted.decision.capacity.unit, 'SPK');
  const attribute = minted.decision.admission.evaluations.find((e) => e.calculator_id === 'spk-issuance:attribute-not-double-claimed');
  assert.match(attribute.explanation, /carries no green claim here; the attribute stays with T-REC/);
  const over = await issue({ proof, level: 2, existing: [TREC_SELF_USE], quantity: 11 });
  assert.equal(over.decision.decision, 'BLOCKED');
  assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(minted)), energyClaimRegistry), true);
});

test('SPK that asserts the green claim is blocked while T-REC holds it, and allowed where no certificate does', async () => {
  const proof = await prove(await readinessForExample());
  const blocked = await issue({ proof, carries: true, existing: [TREC_SELF_USE], quantity: 5 });
  assert.equal(blocked.decision.decision, 'BLOCKED');
  assert.ok(blocked.decision.admission.blocking_rules.includes('spk-issuance:attribute-not-double-claimed'));
  // The feed-in tariff covers the exported part only; it does not overlap self-used energy.
  const allowed = await issue({ proof, carries: true, existing: [FIT_SURPLUS], quantity: 5 });
  assert.equal(allowed.decision.decision, 'ADMIT_WITH_LIMIT');
});

test('a second token or payment against the same energy blocks SPK; the evidence level gates issuance', async () => {
  const proof = await prove(await readinessForExample());
  const otherToken = { scheme: 'another energy token', layer: 'value', site_key: SITE, basis: 'generation', ...DAY };
  const doubled = await issue({ proof, existing: [otherToken], quantity: 5 });
  assert.equal(doubled.decision.decision, 'BLOCKED');
  assert.ok(doubled.decision.admission.blocking_rules.includes('spk-issuance:no-other-value-issuance'));
  const fileOnly = await issue({ proof, level: 0, quantity: 1 });
  assert.equal(fileOnly.decision.decision, 'BLOCKED');
  assert.ok(fileOnly.decision.admission.blocking_rules.includes('spk-issuance:evidence-mintable'));
  // Level 1 is screening only: a fabricated site passes the same checks, so it mints nothing.
  const level1 = await issue({ proof, level: 1, quantity: 1 });
  assert.equal(level1.decision.decision, 'BLOCKED');
  assert.ok(level1.decision.admission.blocking_rules.includes('spk-issuance:evidence-mintable'));
  // Level 2 (an authenticated record) mints 95.238%: 11 -> 10 SPK.
  const level2 = await issue({ proof, level: 2, quantity: 10 });
  assert.equal(level2.entitlement, 10);
});

test('malformed declared claims block the decision with a receipt instead of crashing', async () => {
  const readiness = await readinessForExample();
  const proof = await prove(readiness, [{ scheme: 'T-REC', layer: 'attribute', site_key: SITE, basis: 'self_consumption', start_day: '2026-03-01' }]);
  assert.equal(proof.decision.decision, 'BLOCKED');
  assert.ok(proof.decision.admission.blocking_rules.includes('generation-proof:claims-well-formed'));
  const good = await prove(readiness);
  const minted = await issue({ proof: good, existing: [{ scheme: 42, layer: 'value' }], quantity: 1 });
  assert.equal(minted.decision.decision, 'BLOCKED');
  assert.ok(minted.decision.admission.blocking_rules.includes('spk-issuance:claims-well-formed'));
});

test('an issuance must carry a proof that replays; an edited proof cannot move the mint to other energy', async () => {
  const proof = await prove(await readinessForExample(), [TREC_SELF_USE]);
  const edited = JSON.parse(JSON.stringify(proof));
  edited.evidence.facts.site_key = 'TW-OTHER-SITE';
  const moved = await evaluateApplication({
    registry: energyClaimRegistry,
    policy: issuancePolicy(),
    evidence: evidenceFor('spk-issuance', { eventId: 'mint:edited', subject: 'wallet:demo',
      facts: { proof_assessment: edited, evidence_level: 2, carries_attribute: false, existing_claims: [] } }),
    request: { subject: 'wallet:demo', quantity: 5 },
    evaluated_at: AT,
  });
  assert.equal(moved.decision.decision, 'BLOCKED');
  assert.ok(moved.decision.admission.blocking_rules.includes('spk-issuance:proof-replays'));
  const missing = await evaluateApplication({
    registry: energyClaimRegistry,
    policy: issuancePolicy(),
    evidence: evidenceFor('spk-issuance', { eventId: 'mint:none', subject: 'wallet:demo',
      facts: { evidence_level: 2, existing_claims: [] } }),
    request: { subject: 'wallet:demo', quantity: 1 },
    evaluated_at: AT,
  });
  assert.equal(missing.decision.decision, 'BLOCKED');
});

test('layer rules: proofs never conflict; attributes and value compete only within their layer and overlapping energy', () => {
  const proofClaim = { scheme: 'p', layer: 'proof', site_key: SITE, basis: 'generation', ...DAY };
  assert.deepEqual(findConflicts(proofClaim, [TREC_SELF_USE, FIT_SURPLUS]), []);
  const secondCert = { scheme: 'I-REC', layer: 'attribute', site_key: SITE, basis: 'generation', ...DAY };
  assert.deepEqual(findConflicts(secondCert, [TREC_SELF_USE]).map((c) => c.layer), ['attribute']);
  const nextDay = { ...secondCert, start_day: '2026-03-02', end_day: '2026-03-03' };
  assert.deepEqual(findConflicts(nextDay, [TREC_SELF_USE]), []);
  const otherSite = { ...secondCert, site_key: 'TW-OTHER' };
  assert.deepEqual(findConflicts(otherSite, [TREC_SELF_USE]), []);
  const exportCert = { ...secondCert, basis: 'export' };
  assert.deepEqual(findConflicts(exportCert, [TREC_SELF_USE]), []);
  assert.deepEqual(attributeHolders(proofClaim, [TREC_SELF_USE, FIT_SURPLUS]), ['T-REC', 'Taipower feed-in tariff']);
  assert.throws(() => findConflicts({ ...proofClaim, carries_attribute: true }, []), /applies only to value claims/);
  assert.throws(() => findConflicts({ ...proofClaim, end_day: '2026-03-01' }, []), /end_day must be after/);
  assert.throws(() => findConflicts({ ...proofClaim, start_day: '2026-02-30' }, []), /must be a YYYY-MM-DD day/);
  assert.throws(() => findConflicts({ ...proofClaim, site_key: {} }, []), /site_key must be text/);
  // Case and spacing do not hide an overlap.
  const lowerCert = { ...secondCert, site_key: ' tw-demo-0001 ' };
  assert.deepEqual(findConflicts(lowerCert, [TREC_SELF_USE]).map((c) => c.scheme), ['T-REC']);
});

// The sink: fungible SPK burned against the SPK-backed generation of the same hour.
import { hourPools, matchingPeriod, retirementPolicy } from '../modules.mjs';

async function exampleIntervals() {
  const csv = await readFile(path.join(root, 'examples/readiness/fictional-rooftop-2026-03-01.csv'), 'utf8');
  const [header, ...rows] = csv.trim().split('\n');
  const keys = header.split(',');
  return rows.map((row) => {
    const values = row.split(',');
    const item = Object.fromEntries(keys.map((key, i) => [key, values[i]]));
    for (const key of ['generation_kwh', 'site_load_kwh', 'export_kwh']) item[key] = Number(item[key]);
    return item;
  });
}

async function retire({ hour = '2026-03-01T04', energyWh = 3_400, burned, pools, alreadyWh = 0, matching = 'hourly', quantity = burned, record = 'meter-7:2026-03-01T04' }) {
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy: retirementPolicy({ matching }),
    evidence: evidenceFor('clean-compute-retirement', { eventId: `compute:${record}:${alreadyWh}`, subject: 'compute:demo-ai',
      facts: { workload: { facility: 'demo-ai-cluster', hour, energy_wh: energyWh, record_id: record }, spk_burned: burned, pools, record_covered_wh: alreadyWh } }),
    request: { subject: 'compute:demo-ai', quantity },
    evaluated_at: AT,
  });
}
const blocks = (result, rule) => result.decision.admission.blocking_rules.includes(`clean-compute-retirement:${rule}`);

test('hour pools carry time provenance for fungible SPK and never back more than issuance', async () => {
  const intervals = await exampleIntervals();
  const uncapped = hourPools(intervals, { basis: 'self_consumption', factorPpm: 952380, mintedSpk: 1_000 });
  // Local 06:00-18:00 +08:00 is 22:00 UTC on 28 Feb to 10:00 UTC on 1 March.
  assert.equal(uncapped[0].period, '2026-02-28T22');
  const raw = uncapped.reduce((sum, pool) => sum + pool.backed_wh, 0);
  // 11.2 kWh of self-use at 95.238% is 10,666.6 Wh; per-hour rounding down can only lose, never add.
  assert.ok(raw <= 10_666 && raw >= 10_666 - uncapped.length, String(raw));
  // Issuance minted 10 whole SPK, so the pools are scaled to back at most 10,000 Wh.
  const pools = hourPools(intervals, { basis: 'self_consumption', factorPpm: 952380, mintedSpk: 10 });
  const backed = pools.reduce((sum, pool) => sum + pool.backed_wh, 0);
  assert.ok(backed <= 10_000 && backed >= 10_000 - pools.length, String(backed));
  const one = (start, end, extra = {}) => ({ window_start: start, window_end: end, generation_kwh: 1, export_kwh: 0, ...extra });
  const opts = { basis: 'generation', factorPpm: 1_000_000, mintedSpk: 10 };
  // An hourly meter in a +05:30 zone spans two UTC hours: its energy is split by time, none lost.
  const india = hourPools([one('2026-03-01T06:00:00+05:30', '2026-03-01T07:00:00+05:30', { generation_kwh: 1 })], opts);
  assert.deepEqual(india, [{ period: '2026-03-01T00', backed_wh: 500 }, { period: '2026-03-01T01', backed_wh: 500 }]);
  // 0.3 - (0.1 + 0.2) is slightly negative in floating point; whole-Wh arithmetic reads it as 0.
  assert.deepEqual(hourPools([one('2026-03-01T06:00:00+08:00', '2026-03-01T07:00:00+08:00', { generation_kwh: 0.3, export_kwh: 0.1 + 0.2 })], { ...opts, basis: 'self_consumption' }), [{ period: '2026-02-28T22', backed_wh: 0 }]);
  assert.throws(() => hourPools([one('2026-03-01T06:00:00+08:00', '2026-03-01T07:00:00+08:00', { export_kwh: 2 })], { ...opts, basis: 'self_consumption' }), /no valid self_consumption/);
  assert.throws(() => hourPools([one('2026-03-01T06:00:00', '2026-03-01T07:00:00')], opts), /explicit UTC offset/);
  assert.throws(() => hourPools([one('2026-03-01T06:00:00+08:00', '2026-03-01T07:00:00+08:00'), one('2026-03-01T06:00:00+08:00', '2026-03-01T07:00:00+08:00')], opts), /overlaps/);
  assert.throws(() => hourPools([one('2026-03-01T06:00:00+08:00', '2026-03-01T07:00:00+08:00')], { ...opts, mintedSpk: undefined }), /mintedSpk/);
  assert.equal(matchingPeriod('2026-03-01T04', 'daily'), '2026-03-01');
});

test('AI compute is covered by burning SPK against the same hour, in whole kWh, up to what is left', async () => {
  const pools = [{ period: '2026-03-01T04', backed_wh: 4_500, covered_wh: 0 }];
  // 3.4 kWh used, 3 SPK burned, 4.5 kWh backed in the hour: 3 kWh covered.
  const covered = await retire({ burned: 3, pools });
  assert.equal(covered.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(covered.entitlement, 3);
  assert.equal(covered.decision.capacity.unit, 'matched_kWh');
  assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(covered)), energyClaimRegistry), true);
  assert.ok(blocks(await retire({ burned: 4, pools }), 'burn-within-use'));
  // Burning 3 SPK but asking for 2 kWh of coverage would destroy 1 SPK for nothing.
  assert.ok(blocks(await retire({ burned: 3, pools, quantity: 2 }), 'burn-equals-coverage'));
  // Earlier buyers already covered 2 kWh of the hour: only 2 kWh is left.
  assert.ok(blocks(await retire({ burned: 3, pools: [{ ...pools[0], covered_wh: 2_000 }] }), 'burn-within-pools'));
});

test('daily matching draws on the hourly pools of the day, so one hour of generation is never counted twice', async () => {
  const day = [{ period: '2026-03-01T04', backed_wh: 2_000, covered_wh: 0 }, { period: '2026-03-01T05', backed_wh: 2_500, covered_wh: 0 }];
  const daily = await retire({ burned: 3, pools: day, matching: 'daily' });
  assert.equal(daily.decision.decision, 'ADMIT_WITH_LIMIT');
  // Hourly matching cannot use another hour's pool, and daily matching cannot use another day's.
  assert.ok(blocks(await retire({ burned: 2, pools: [day[1]] }), 'pools-in-window'));
  assert.ok(blocks(await retire({ burned: 2, pools: [{ period: '2026-03-02T04', backed_wh: 9_000, covered_wh: 0 }], matching: 'daily' }), 'pools-in-window'));
  // A pool listed twice, or a day-level pool, is refused: pools are hourly and distinct.
  assert.ok(blocks(await retire({ burned: 3, pools: [day[0], day[0]], matching: 'daily' }), 'pools-in-window'));
  assert.ok(blocks(await retire({ burned: 3, pools: [{ period: '2026-03-01', backed_wh: 9_000, covered_wh: 0 }], matching: 'daily' }), 'pools-in-window'));
  const inconsistent = await retire({ burned: 3, pools: [{ period: '2026-03-01T04', backed_wh: 1_000, covered_wh: 2_000 }] });
  assert.equal(inconsistent.decision.decision, 'BLOCKED');
});

test('a consumption record can be covered in parts but never beyond the energy it recorded', async () => {
  const pools = [{ period: '2026-03-01T04', backed_wh: 20_000, covered_wh: 0 }];
  const second = await retire({ energyWh: 10_000, alreadyWh: 3_000, burned: 7, pools });
  assert.equal(second.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.ok(blocks(await retire({ energyWh: 10_000, alreadyWh: 10_000, burned: 1, pools }), 'burn-within-use'));
  assert.ok(blocks(await retire({ energyWh: 10_000, alreadyWh: 12_000, burned: 1, pools }), 'workload-metered'));
});

test('malformed hours become blocked decisions with a receipt, not crashes', async () => {
  const pools = [{ period: '2026-03-01T04', backed_wh: 9_000, covered_wh: 0 }];
  for (const hour of ['2026-03-01', '2026-02-30T04', '2026-03-01T24', null]) {
    const result = await retire({ hour, burned: 1, pools });
    assert.equal(result.decision.decision, 'BLOCKED', String(hour));
    assert.ok(blocks(result, 'workload-metered'), String(hour));
  }
});


async function shiftStorage({
  capacityWh = 20_000,
  roundTripPpm = 900_000,
  flows = [{ hour: '2026-03-01T04', charge_wh: 10_000 }, { hour: '2026-03-01T14', discharge_wh: 9_000 }],
  pools = [{ period: '2026-03-01T04', backed_wh: 12_000, covered_wh: 0 }],
  lossRetirementMilli = 1000,
  feeMilliSpkPerKwh = 400,
  maxFeeMilliSpkPerKwh,
  quantity = 9_000,
} = {}) {
  const storage = {
    reference: 'battery-demo-1',
    capacity_wh: capacityWh,
    round_trip_ppm: roundTripPpm,
    flows,
  };
  if (lossRetirementMilli !== undefined) storage.loss_retirement_milli_spk = lossRetirementMilli;
  if (feeMilliSpkPerKwh !== undefined) storage.fee_milli_spk_per_kwh = feeMilliSpkPerKwh;
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy: storagePolicy(maxFeeMilliSpkPerKwh === undefined ? {} : { maxFeeMilliSpkPerKwh }),
    evidence: evidenceFor('storage-shift', {
      eventId: 'shift:demo-1',
      subject: 'storage:battery-demo-1',
      facts: { storage, pools },
    }),
    request: { subject: 'storage:battery-demo-1', quantity },
    evaluated_at: AT,
  });
}

test('storage-shift v1.1.0 admits when unreturned Wh are retired and fee is within bound', async () => {
  const admitted = await shiftStorage();
  assert.equal(admitted.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(admitted.entitlement, 9_000);
  assert.equal(admitted.decision.capacity.unit, 'shifted_Wh');
  assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(admitted)), energyClaimRegistry), true);
});

test('storage-shift v1.1.0 blocks unless the unreturned Wh are burned exactly (1 Wh = 1 milli-SPK)', async () => {
  const unretired = await shiftStorage({ lossRetirementMilli: 0 });
  assert.equal(unretired.decision.decision, 'BLOCKED');
  assert.ok(unretired.decision.admission.blocking_rules.includes('storage-shift:losses-retired'));

  const fractionalFlows = [{ hour: '2026-03-01T04', charge_wh: 10_500 }, { hour: '2026-03-01T14', discharge_wh: 9_000 }];
  const tooLow = await shiftStorage({ flows: fractionalFlows, lossRetirementMilli: 2000 });
  assert.equal(tooLow.decision.decision, 'BLOCKED');
  assert.ok(tooLow.decision.admission.blocking_rules.includes('storage-shift:losses-retired'));

  const roundedUp = await shiftStorage({ flows: fractionalFlows, lossRetirementMilli: 1500 });
  assert.equal(roundedUp.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(roundedUp.entitlement, 9_000);
});

test('storage-shift v1.1.0 enforces bounded storage fee and defaults missing fee to 0', async () => {
  const overBound = await shiftStorage({ feeMilliSpkPerKwh: 2001 });
  assert.equal(overBound.decision.decision, 'BLOCKED');
  assert.ok(overBound.decision.admission.blocking_rules.includes('storage-shift:fee-within-bound'));

  const missingFee = await shiftStorage({ feeMilliSpkPerKwh: undefined });
  assert.equal(missingFee.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(missingFee.entitlement, 9_000);
});

const holdbackBlocks = (result, rule) => result.decision.admission.blocking_rules.includes(`holdback-reconciliation:${rule}`);

function makeHeldEntry(overrides = {}) {
  return {
    readiness_id: 'claim-1',
    site_key: SITE,
    period_start: '2026-03-01T00:00:00Z',
    period_end: '2026-03-31T23:59:59Z',
    liquid_spk: 95,
    held_spk: 5,
    deadline: '2026-06-01T00:00:00Z',
    ...overrides,
  };
}

function makeReading(overrides = {}) {
  return {
    readiness_id: 'claim-1',
    period_start: '2026-03-01T00:00:00Z',
    period_end: '2026-03-31T23:59:59Z',
    generation_kwh: 100,
    ...overrides,
  };
}

async function reconcileHoldback(options = {}) {
  const {
    authenticated = true,
    issuerId = 'utility-demo',
    siteKey = SITE,
    periodStart = '2026-01-01T00:00:00Z',
    periodEnd = '2026-12-31T23:59:59Z',
    readings = [makeReading()],
    held = [makeHeldEntry()],
    evaluatedAt = '2026-04-01T00:00:00Z',
    quantity = 5,
  } = options;
  const statement = {
    authenticated,
    issuer_id: issuerId,
    site_key: siteKey,
    period_start: periodStart,
    period_end: periodEnd,
    readings,
  };
  const policy = holdbackPolicy();
  const evidence = evidenceFor('holdback-reconciliation', {
    eventId: 'reconcile:demo-1',
    subject: `site:${SITE}`,
    facts: { statement, held, evaluated_at: evaluatedAt },
  });
  const result = await evaluateApplication({
    registry: energyClaimRegistry,
    policy,
    evidence,
    request: { subject: `site:${SITE}`, quantity },
    evaluated_at: evaluatedAt,
  });
  const moduleCheck = await energyClaimRegistry.get('holdback-reconciliation').assess({ policy, evidence, request: { subject: `site:${SITE}`, quantity } });
  return { result, moduleCheck };
}

test('holdback-reconciliation releases held SPK up to verified kWh and reports forfeited/overissued', async () => {
  // (a) reading 100 kWh, one entry liquid 95 held 5 -> admitted, entitlement 5
  const { result: full } = await reconcileHoldback({ readings: [makeReading({ generation_kwh: 100 })], quantity: 5 });
  assert.equal(full.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(full.entitlement, 5);
  assert.equal(full.decision.capacity.unit, 'SPK');
  assert.equal(await verifyApplicationAssessment(JSON.parse(JSON.stringify(full)), energyClaimRegistry), true);

  // (b) reading 97.4 -> entitlement 2 and the not-overissued check reports forfeited_spk 3
  const { result: partial, moduleCheck: partialRaw } = await reconcileHoldback({ readings: [makeReading({ generation_kwh: 97.4 })], quantity: 2 });
  assert.equal(partial.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(partial.entitlement, 2);
  const partialCheck = partialRaw.checks.find((c) => c.id === 'not-overissued');
  assert.equal(partialCheck.forfeited_spk, 3);
  assert.deepEqual(partialCheck.per_claim, [{
    readiness_id: 'claim-1', verified_kwh: 97, liquid_spk: 95, held_spk: 5,
    release_spk: 2, forfeited_spk: 3, overissued_spk: 0,
  }]);
  assert.match(partial.decision.admission.evaluations.find((e) => e.calculator_id === 'holdback-reconciliation:not-overissued').explanation, /forfeited_spk 3/);

  // (c) reading 90 -> blocked by 'holdback-reconciliation:not-overissued' with overissued_spk 5
  const { result: over, moduleCheck: overRaw } = await reconcileHoldback({ readings: [makeReading({ generation_kwh: 90 })], quantity: 1 });
  assert.equal(over.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(over, 'not-overissued'));
  const overCheck = overRaw.checks.find((c) => c.id === 'not-overissued');
  assert.equal(overCheck.overissued_spk, 5);

  // (h) two entries (liquid 95+47, held 5+2), readings 100 and 50 -> entitlement 7
  const { result: twoEntries } = await reconcileHoldback({
    readings: [
      makeReading({ readiness_id: 'claim-1', generation_kwh: 100 }),
      makeReading({ readiness_id: 'claim-2', generation_kwh: 50 }),
    ],
    held: [
      makeHeldEntry({ readiness_id: 'claim-1', liquid_spk: 95, held_spk: 5 }),
      makeHeldEntry({ readiness_id: 'claim-2', liquid_spk: 47, held_spk: 2 }),
    ],
    quantity: 7,
  });
  assert.equal(twoEntries.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(twoEntries.entitlement, 7);
});

test('holdback-reconciliation blocks unauthenticated, mismatched, expired, uncovered or malformed claims', async () => {
  // (d) authenticated false -> blocked by statement-authenticated
  const { result: unauth } = await reconcileHoldback({ authenticated: false, quantity: 1 });
  assert.equal(unauth.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(unauth, 'statement-authenticated'));

  // (e) named id with no held entry -> blocked by names-held-claims; duplicate ids -> blocked by names-held-claims
  const { result: missingEntry } = await reconcileHoldback({
    readings: [makeReading(), makeReading({ readiness_id: 'claim-missing' })],
    quantity: 1,
  });
  assert.equal(missingEntry.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(missingEntry, 'names-held-claims'));

  const { result: dupIds } = await reconcileHoldback({
    readings: [makeReading(), makeReading()],
    quantity: 1,
  });
  assert.equal(dupIds.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(dupIds, 'names-held-claims'));

  // (f) evaluated_at after the deadline -> blocked by within-deadline
  const { result: expired } = await reconcileHoldback({ evaluatedAt: '2026-06-02T00:00:00Z', quantity: 1 });
  assert.equal(expired.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(expired, 'within-deadline'));

  // (g) statement period ending before the claim ends -> blocked by readings-match-claim-periods
  const { result: uncovered } = await reconcileHoldback({ periodEnd: '2026-03-15T00:00:00Z', quantity: 1 });
  assert.equal(uncovered.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(uncovered, 'readings-match-claim-periods'));

  // (i) malformed reading (missing generation_kwh) -> BLOCKED, no throw
  const { generation_kwh: _omitted, ...readingWithoutKwh } = makeReading();
  const { result: malformed } = await reconcileHoldback({
    readings: [readingWithoutKwh],
    quantity: 1,
  });
  assert.equal(malformed.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(malformed, 'not-overissued'));
});

test('holdback-reconciliation v1.1.0 bounds release per claim, rejects cross-claim slack, and requires exact period match', async () => {
  // (1) 1,800 kWh reading on a 59 kWh claim (liquid 56, held 3) cannot release more than 3;
  // its slack cannot fund a second claim whose reading only covers 1 of its 3 held SPK.
  const { result: singleBounded, moduleCheck: singleRaw } = await reconcileHoldback({
    readings: [makeReading({ readiness_id: 'claim-1', generation_kwh: 1800 })],
    held: [makeHeldEntry({ readiness_id: 'claim-1', liquid_spk: 56, held_spk: 3 })],
    quantity: 3,
  });
  assert.equal(singleBounded.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(singleBounded.entitlement, 3);
  assert.equal(singleRaw.checks.find((c) => c.id === 'not-overissued').release_spk, 3);

  const { result: perClaimBounded, moduleCheck: perClaimRaw } = await reconcileHoldback({
    readings: [
      makeReading({ readiness_id: 'claim-1', generation_kwh: 1800 }),
      makeReading({ readiness_id: 'claim-2', generation_kwh: 57 }),
    ],
    held: [
      makeHeldEntry({ readiness_id: 'claim-1', liquid_spk: 56, held_spk: 3 }),
      makeHeldEntry({ readiness_id: 'claim-2', liquid_spk: 56, held_spk: 3 }),
    ],
    quantity: 4,
  });
  assert.equal(perClaimBounded.decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(perClaimBounded.entitlement, 4);
  const boundedCheck = perClaimRaw.checks.find((c) => c.id === 'not-overissued');
  assert.equal(boundedCheck.release_spk, 4);
  assert.equal(boundedCheck.forfeited_spk, 2);
  assert.deepEqual(boundedCheck.per_claim.map((c) => c.release_spk), [3, 1]);

  // (2) Claim A over-issued (reading 90 < liquid 95) and Claim B has slack (reading 100 > liquid 50):
  // BLOCKED by not-overissued; B's slack does not hide A.
  const { result: crossOverissued, moduleCheck: crossRaw } = await reconcileHoldback({
    readings: [
      makeReading({ readiness_id: 'claim-a', generation_kwh: 90 }),
      makeReading({ readiness_id: 'claim-b', generation_kwh: 100 }),
    ],
    held: [
      makeHeldEntry({ readiness_id: 'claim-a', liquid_spk: 95, held_spk: 5 }),
      makeHeldEntry({ readiness_id: 'claim-b', liquid_spk: 50, held_spk: 5 }),
    ],
    quantity: 1,
  });
  assert.equal(crossOverissued.decision.decision, 'BLOCKED');
  assert.equal(crossOverissued.entitlement, 0);
  assert.ok(holdbackBlocks(crossOverissued, 'not-overissued'));
  const crossCheck = crossRaw.checks.find((c) => c.id === 'not-overissued');
  assert.equal(crossCheck.overissued_spk, 5);
  assert.equal(crossCheck.release_spk, 0);
  assert.equal(crossCheck.per_claim[0].overissued_spk, 5);
  assert.equal(crossCheck.per_claim[1].overissued_spk, 0);

  // (3) A reading whose period differs from its claim by one day is BLOCKED by readings-match-claim-periods.
  const { result: offByOneDay } = await reconcileHoldback({
    readings: [makeReading({ period_end: '2026-03-30T23:59:59Z' })],
    quantity: 1,
  });
  assert.equal(offByOneDay.decision.decision, 'BLOCKED');
  assert.ok(holdbackBlocks(offByOneDay, 'readings-match-claim-periods'));
});
