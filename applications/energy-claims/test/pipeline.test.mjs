import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendBundle, bundleDigest, emptyLedger, ledgerState, verifyLedger } from '../ledger.mjs';
import { chainQuote, decideEvidenceLevel, loadFleetCsv, parseIntervalsCsv, permitEnergyWh, runPipeline, verifyBundle } from '../pipeline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
const json = (relative) => JSON.parse(read(relative));
const fleet = () => ({
  sites: loadFleetCsv(read('packages/policy-lab/demo/example.csv')),
  claims: json('examples/fleet/claims.json').claims,
  workloads: json('examples/fleet/workloads.json').workloads,
  manifest: json('products/solarpunk/product.json'),
  readJson: (relative) => json(relative),
});
const AT = '2026-11-27T00:00:00Z';
const run = (overrides = {}) => runPipeline({ ...fleet(), evaluatedAt: AT, ...overrides });
const site = (bundle, id) => bundle.sites.find((s) => s.site_id === id);

test('the fleet screen gates minting: held sites mint nothing, passing sites mint at their evidence level', async () => {
  const bundle = await run();
  assert.deepEqual(Object.values(bundle.summary.screen).filter((s) => s === 'PASS').length, 10);
  for (const held of ['COPY-DAY', 'NIGHT-OUTPUT']) {
    assert.equal(site(bundle, held).screen_status, 'HOLD');
    assert.equal(site(bundle, held).evidence_level, 0);
    assert.equal(site(bundle, held).minted_spk, 0);
  }
  // A matching second-meter statement earns level 2 (95.238%); none, level 1 (80%).
  for (const id of ['SYNTH-03', 'SYNTH-05', 'SYNTH-06', 'SYNTH-07']) assert.deepEqual([site(bundle, id).evidence_level, site(bundle, id).minted_spk], [2, 56], id);
  for (const id of ['SYNTH-08', 'SYNTH-09', 'SYNTH-10', 'SYNTH-11']) assert.deepEqual([site(bundle, id).evidence_level, site(bundle, id).minted_spk], [1, 47], id);
  assert.equal(bundle.balance.minted_spk, 468);
  assert.equal(bundle.summary.product_conforms, true);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), ledger: emptyLedger() }), { ok: true, problems: [] });
});

test('a T-REC on the same energy coexists with SPK; another token already issued on it blocks', async () => {
  const bundle = await run();
  const trec = site(bundle, 'SYNTH-04');
  assert.equal(trec.minted_spk, 56);
  const note = trec.issuance.decision.admission.evaluations.find((e) => e.calculator_id === 'spk-issuance:attribute-not-double-claimed');
  assert.match(note.explanation, /attribute stays with T-REC/);
  const token = site(bundle, 'SYNTH-12');
  assert.equal(token.minted_spk, 0);
  assert.ok(token.issuance.decision.admission.blocking_rules.includes('spk-issuance:no-other-value-issuance'));
});

test('hour pools add up across the fleet, so midday compute is covered and the night hour is not', async () => {
  const bundle = await run();
  assert.deepEqual(bundle.retirements.map((r) => r.burned_spk), [9, 9, 9, 9, 0]);
  const backed = bundle.pools_after.reduce((sum, p) => sum + p.backed_wh, 0);
  assert.ok(backed <= bundle.balance.minted_spk * 1000);
  for (const pool of bundle.pools_after) assert.ok(pool.covered_wh <= pool.backed_wh);
  assert.equal(bundle.balance.circulating_spk_after, 432);
});

test('the ledger makes runs see each other: no second mint, no second coverage, and it verifies', async () => {
  let ledger = emptyLedger();
  const first = await run({ ledger });
  ledger = appendBundle(ledger, first);
  const second = await run({ ledger, evaluatedAt: '2026-11-27T01:00:00Z' });
  assert.equal(second.balance.minted_spk, 0);
  assert.ok(site(second, 'SYNTH-03').issuance.decision.admission.blocking_rules.includes('spk-issuance:no-other-value-issuance'));
  assert.equal(second.balance.retired_spk, 0);
  assert.deepEqual(await verifyBundle(second, { ...fleet(), ledger }), { ok: true, problems: [] });
  ledger = appendBundle(ledger, second);
  const state = ledgerState(ledger);
  assert.deepEqual([state.minted_spk, state.retired_spk, state.claims.length, Object.keys(state.record_covered).length], [468, 36, 9, 4]);
  const store = new Map([[bundleDigest(first), first], [bundleDigest(second), second]]);
  assert.deepEqual(await verifyLedger(ledger, async (sha) => store.get(sha), (b) => verifyBundle(b)), { ok: true, problems: [] });
  // A ledger whose entry was edited no longer matches its bundle.
  const edited = structuredClone(ledger);
  edited.entries[0].mints[0].spk = 560;
  assert.ok((await verifyLedger(edited, async (sha) => store.get(sha), (b) => verifyBundle(b))).problems.some((p) => p.includes('does not match its bundle')));
});

test('a lone site never mints: the fleet screen cannot compare it with neighbours', async () => {
  const request = json('examples/readiness/request-self-use-ready.json');
  const intervals = parseIntervalsCsv(read('examples/readiness/fictional-rooftop-2026-03-01.csv'));
  const bundle = await runPipeline({ sites: [{ id: 'TW-DEMO-0001', lat: 25.03, lon: 121.56, capacity_kw: 5, intervals }],
    claims: { 'TW-DEMO-0001': request }, evaluatedAt: AT });
  const only = bundle.sites[0];
  assert.equal(only.readiness.status, 'PASS');
  assert.equal(only.screen_status, 'HOLD');
  assert.equal(only.evidence_level, 0);
  assert.equal(only.minted_spk, 0);
  assert.equal(only.permit, null);
});

test('the evidence level follows exactly what was checked, and level 3 is never assigned', () => {
  const passed = { status: 'PASS', checks: [{ id: 'MATCHES_INDEPENDENT_RECORD', status: 'PASS' }] };
  const noRecord = { status: 'MISSING_EVIDENCE', checks: [{ id: 'MATCHES_INDEPENDENT_RECORD', status: 'MISSING_EVIDENCE' }] };
  const blocked = { status: 'BLOCK', checks: [{ id: 'CLAIM_WITHIN_FILE', status: 'BLOCK' }] };
  assert.equal(decideEvidenceLevel(passed, { status: 'PASS' }), 2);
  assert.equal(decideEvidenceLevel(noRecord, { status: 'PASS' }), 1);
  assert.equal(decideEvidenceLevel(blocked, { status: 'PASS' }), 0);
  assert.equal(decideEvidenceLevel(passed, { status: 'HOLD' }), 0);
  assert.equal(decideEvidenceLevel(passed, undefined), 0);
});

test('a permit can never let the chain mint more than the issuance decision admitted', () => {
  for (const factor of [800000, 952380]) {
    for (let admittedSpk = 0; admittedSpk <= 2000; admittedSpk += 7) {
      const wh = permitEnergyWh(admittedSpk, factor);
      assert.ok(chainQuote(wh, factor) <= BigInt(admittedSpk) * 10n ** 18n, `${admittedSpk} at ${factor}`);
      assert.ok(admittedSpk === 0 || chainQuote(wh + 1, factor) > BigInt(admittedSpk) * 10n ** 18n, `not the largest for ${admittedSpk}`);
    }
  }
});

test('tampering with a bundle is caught', async () => {
  const bundle = await run();
  const minted = structuredClone(bundle);
  site(minted, 'COPY-DAY').minted_spk = 50;
  assert.ok((await verifyBundle(minted)).problems.some((p) => p.includes('COPY-DAY')));
  const edited = structuredClone(bundle);
  edited.retirements[0].assessment.evidence.facts.workload.energy_wh = 90_000;
  assert.ok((await verifyBundle(edited)).problems.some((p) => p.startsWith('retirement') && p.includes('does not replay')));
  const permit = structuredClone(bundle);
  site(permit, 'SYNTH-03').permit.expected_chain_units = (57n * 10n ** 18n).toString();
  assert.ok((await verifyBundle(permit)).problems.some((p) => p.includes('more than the issuance decision admitted')));
  const pooled = structuredClone(bundle);
  pooled.pools_after[30].covered_wh = pooled.pools_after[30].backed_wh + 1;
  assert.ok((await verifyBundle(pooled)).problems.some((p) => p.includes('covers more than it backs')));
});

test('with sunshine data all four free checks run, at the benchmark seasonal thresholds, and an inflated site is held', async () => {
  const { BENCHMARK_WEATHER_RATIOS } = await import('../pipeline.mjs');
  // The pinned thresholds are exactly the benchmark's calibration.
  assert.deepEqual({ ...BENCHMARK_WEATHER_RATIOS }, json('docs/research/claim_readiness_benchmark_v2/RESULTS.json').thresholds.weather);
  const irradiance = json('examples/fleet/irradiance.json');
  const bundle = await run({ irradiance });
  assert.deepEqual(bundle.summary.screen_checks_not_run, []);
  assert.equal(bundle.thresholds.weather_ratio, BENCHMARK_WEATHER_RATIOS.JJA);
  assert.equal(bundle.balance.minted_spk, 468);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), ledger: emptyLedger() }), { ok: true, problems: [] });
  // Scale one site's readings by 1.5: more than the sunshine and its neighbours allow.
  const sites = fleet().sites.map((s) => (s.id === 'SYNTH-09' ? { ...s, intervals: s.intervals.map((iv) => ({ ...iv, generation_kwh: iv.generation_kwh * 1.5 })) } : s));
  const claims = structuredClone(fleet().claims);
  claims['SYNTH-09'].claim.kwh = Math.floor(claims['SYNTH-09'].claim.kwh * 1.5 * 1000) / 1000;
  const inflated = await runPipeline({ ...fleet(), sites, claims, irradiance, evaluatedAt: AT });
  const held = site(inflated, 'SYNTH-09');
  assert.equal(held.screen_status, 'HOLD');
  assert.ok(held.screen_findings.some((f) => f.startsWith('WEATHER_YIELD')));
  assert.equal(held.minted_spk, 0);
});

test('licensed retailers redeem SPK only up to the SPK backed by energy delivered through them', async () => {
  const { retailers, redemptions } = json('examples/fleet/retailers.json');
  const bundle = await run({ retailers, redemptions });
  assert.deepEqual(bundle.redemptions.map((r) => r.redeemed_spk), [120, 104, 0]);
  // Four contracted sites minted 56 SPK each: 224 SPK of redemption capacity.
  assert.deepEqual(bundle.redemption_capacity, [{ retailer_id: 'demo-green-retailer-nsw', backing_spk: 224, redeemed_spk: 224, remaining_spk: 0 }]);
  assert.ok(bundle.redemptions[2].assessment.decision.admission.blocking_rules.includes('retailer-redemption:retailer-licensed'));
  assert.equal(bundle.balance.redeemable_share_before_redemption, Math.round((224 / 432) * 10_000) / 10_000);
  assert.equal(bundle.balance.circulating_spk_after, 468 - 36 - 224);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), retailers, redemptions, ledger: emptyLedger() }), { ok: true, problems: [] });
});

test('self-consumed energy is delivered nowhere, so a contract on it backs no redemption', async () => {
  const { retailers } = json('examples/fleet/retailers.json');
  const selfUse = [{ ...retailers[0], delivery_contracts: retailers[0].delivery_contracts.map((c) => ({ ...c, covers: 'self_consumption' })) }];
  const bundle = await run({ retailers: selfUse, redemptions: [{ request_id: 'r', retailer_id: retailers[0].id, spk: 10, holder_spk: 10 }] });
  assert.equal(bundle.redemptions[0].redeemed_spk, 0);
  assert.ok(bundle.redemptions[0].assessment.decision.admission.blocking_rules.includes('retailer-redemption:delivery-contracted'));
});

test('the ledger carries redemptions, so a retailer cannot redeem past its capacity across runs', async () => {
  const { retailers, redemptions } = json('examples/fleet/retailers.json');
  let ledger = emptyLedger();
  const first = await run({ retailers, redemptions: redemptions.slice(0, 1), ledger });
  ledger = appendBundle(ledger, first);
  assert.deepEqual(ledgerState(ledger).redeemed_by_retailer, { 'demo-green-retailer-nsw': 120 });
  const second = await run({ retailers, redemptions: [{ request_id: 'redeem-later', retailer_id: 'demo-green-retailer-nsw', spk: 200, holder_spk: 200 }],
    ledger, evaluatedAt: '2026-11-27T02:00:00Z' });
  assert.equal(second.redemptions[0].redeemed_spk, 104);
  ledger = appendBundle(ledger, second);
  assert.equal(ledgerState(ledger).circulating_spk, 468 - 36 - 224);
  const tampered = structuredClone(first);
  tampered.redemption_capacity[0].redeemed_spk = 500;
  assert.ok((await verifyBundle(tampered)).problems.some((p) => p.includes('redeemed more than its contracted energy backs')));
});

test('evidence level 3: a signed meter the claimant does not control, covering the claim and matching the file, with a site verification', async () => {
  const { attestations } = json('examples/fleet/attestations.json');
  const bundle = await run({ attestations });
  assert.equal(site(bundle, 'SYNTH-03').evidence_level, 3);
  assert.ok(site(bundle, 'SYNTH-03').meter_evidence.qualifies);
  // The owner's own meter verifies but cannot lift the level.
  assert.equal(site(bundle, 'SYNTH-07').evidence_level, 2);
  const owner = site(bundle, 'SYNTH-07').meter_evidence.checks.find((c) => c.id === 'meter-independent');
  assert.equal(owner.pass, false);
  assert.equal(site(bundle, 'SYNTH-03').permit.evidenceLevel, 3);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), attestations, ledger: emptyLedger() }), { ok: true, problems: [] });

  const forged = structuredClone(attestations);
  forged['SYNTH-03'].payload.readings[40].generation_kwh += 0.5; // changes the payload, not its signature
  const levelOf = async (a) => site(await run({ attestations: a }), 'SYNTH-03').evidence_level;
  assert.equal(await levelOf(forged), 2);
  const partial = structuredClone(attestations);
  partial['SYNTH-03'].payload.readings = partial['SYNTH-03'].payload.readings.slice(0, 96);
  assert.equal(await levelOf(partial), 2);
  const unverified = structuredClone(attestations);
  delete unverified['SYNTH-03'].site_verification;
  assert.equal(await levelOf(unverified), 2);
});

test('a battery moves backing in time, so night-time compute can be matched, and it never creates energy', async () => {
  const { storage } = json('examples/fleet/storage.json');
  const bundle = await run({ storage });
  assert.equal(bundle.storage[0].shifted_wh, 9_000);
  assert.deepEqual(bundle.retirements.map((r) => r.burned_spk), [9, 9, 9, 9, 9]);
  assert.deepEqual(bundle.pool_shifts, [{ period: '2026-06-02T04', wh: -10_000 }, { period: '2026-06-02T12', wh: 9_000 }]);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), storage, ledger: emptyLedger() }), { ok: true, problems: [] });
  const shiftOf = async (unit) => (await run({ storage: [unit] })).storage[0];
  const base = storage[0];
  // More out than the losses allow, a charge the hour cannot back, or a battery overfilled: refused.
  const lossy = await shiftOf({ ...base, flows: [base.flows[0], { ...base.flows[1], discharge_wh: 9_001 }] });
  assert.ok(lossy.assessment.decision.admission.blocking_rules.includes('storage-shift:discharge-within-efficiency'));
  const unbacked = await shiftOf({ ...base, flows: [{ ...base.flows[0], hour: '2026-06-02T08' }, base.flows[1]] });
  assert.ok(unbacked.assessment.decision.admission.blocking_rules.includes('storage-shift:charge-from-backed-pools'));
  const overfull = await shiftOf({ ...base, capacity_wh: 8_000 });
  assert.ok(overfull.assessment.decision.admission.blocking_rules.includes('storage-shift:state-of-charge-within-capacity'));
  assert.equal(overfull.shifted_wh, 0);
  // The ledger carries the shift, so a later run sees the moved backing.
  const ledger = appendBundle(emptyLedger(), bundle);
  const night = ledgerState(ledger).pools.find((p) => p.period === '2026-06-02T12');
  assert.deepEqual([night.backed_wh, night.covered_wh], [9_000, 9_000]);
});
