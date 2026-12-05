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
  recordIssuers: json('examples/fleet/record_issuers.json').issuers,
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
  // A second-meter statement signed by a registered operator earns level 2 (95.238%). Level 1 is
  // screening only: no record, or one the owner typed in (SYNTH-08), mints nothing, because a
  // fabricated site could pass the same checks.
  for (const id of ['SYNTH-03', 'SYNTH-05', 'SYNTH-06', 'SYNTH-07']) assert.deepEqual([site(bundle, id).evidence_level, site(bundle, id).minted_spk], [2, 56], id);
  for (const id of ['SYNTH-08', 'SYNTH-09', 'SYNTH-10', 'SYNTH-11']) assert.deepEqual([site(bundle, id).evidence_level, site(bundle, id).minted_spk], [1, 0], id);
  assert.equal(site(bundle, 'SYNTH-08').record_authentication.records[0].authenticated, false);
  assert.equal(bundle.balance.minted_spk, 280);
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
  assert.equal(bundle.balance.circulating_spk_after, 244);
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
  assert.deepEqual([state.minted_spk, state.retired_spk, state.claims.length, Object.keys(state.record_covered).length], [280, 36, 5, 4]);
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
  // A matching record lifts the level only when it is authenticated.
  assert.equal(decideEvidenceLevel(passed, { status: 'PASS' }), 1);
  assert.equal(decideEvidenceLevel(passed, { status: 'PASS' }, null, { authenticated: false }), 1);
  assert.equal(decideEvidenceLevel(passed, { status: 'PASS' }, null, { authenticated: true }), 2);
  assert.equal(decideEvidenceLevel(passed, { status: 'PASS' }, { qualifies: true }, { authenticated: true }), 3);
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
  assert.equal(bundle.balance.minted_spk, 280);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), irradiance, ledger: emptyLedger() }), { ok: true, problems: [] });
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
  assert.equal(bundle.balance.redeemable_share_before_redemption, Math.round((224 / 244) * 10_000) / 10_000);
  assert.equal(bundle.balance.circulating_spk_after, 280 - 36 - 224);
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
  assert.equal(ledgerState(ledger).circulating_spk, 280 - 36 - 224);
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
  assert.deepEqual(bundle.pool_shifts, [{ period: '2026-06-02T04', wh: -6_000 }, { period: '2026-06-02T05', wh: -4_000 }, { period: '2026-06-02T12', wh: 9_000 }]);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), storage, ledger: emptyLedger() }), { ok: true, problems: [] });
  const shiftOf = async (unit) => (await run({ storage: [unit] })).storage[0];
  const base = storage[0];
  // More out than the losses allow, a charge the hour cannot back, or a battery overfilled: refused.
  const lossy = await shiftOf({ ...base, flows: [...base.flows.slice(0, 2), { ...base.flows[2], discharge_wh: 9_001 }] });
  assert.ok(lossy.assessment.decision.admission.blocking_rules.includes('storage-shift:discharge-within-efficiency'));
  const unbacked = await shiftOf({ ...base, flows: [{ ...base.flows[0], hour: '2026-06-02T08' }, ...base.flows.slice(1)] });
  assert.ok(unbacked.assessment.decision.admission.blocking_rules.includes('storage-shift:charge-from-backed-pools'));
  const overfull = await shiftOf({ ...base, capacity_wh: 8_000 });
  assert.ok(overfull.assessment.decision.admission.blocking_rules.includes('storage-shift:state-of-charge-within-capacity'));
  assert.equal(overfull.shifted_wh, 0);
  // The ledger carries the shift, so a later run sees the moved backing.
  const ledger = appendBundle(emptyLedger(), bundle);
  const night = ledgerState(ledger).pools.find((p) => p.period === '2026-06-02T12');
  assert.deepEqual([night.backed_wh, night.covered_wh], [9_000, 9_000]);
});

test('a fabricated rooftop passes every free check, and still mints nothing without an authenticated record', async () => {
  // The attack Gemini raised on 2026-11-28: invent a site whose readings follow real sunshine and
  // real neighbours (here: SYNTH-09's curve, scaled 0.97 with small noise), under a new meter key.
  const { sites: real, claims: realClaims } = fleet();
  const donor = real.find((s) => s.id === 'SYNTH-09');
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return 1 + ((seed / 2 ** 31) - 0.5) * 0.02; };
  const fake = { ...donor, id: 'FAKE-ROOF', intervals: donor.intervals.map((iv) => ({ ...iv, generation_kwh: Math.round(iv.generation_kwh * 0.97 * noise() * 10_000) / 10_000 })) };
  const kwh = Math.floor(fake.intervals.reduce((sum, iv) => sum + iv.generation_kwh, 0) * 1000) / 1000;
  const request = { ...structuredClone(realClaims['SYNTH-09']), site_key: 'AU-NSW-FAKE-ROOF', claim: { ...realClaims['SYNTH-09'].claim, kwh } };
  const irradiance = json('examples/fleet/irradiance.json');
  const typedBill = { kind: 'self_declared_bill', period_start: '2026-05-31T14:00:00Z', period_end: '2026-06-04T14:00:00Z', generation_kwh: kwh, reference: 'bill the attacker typed' };
  // Even a forged signature claiming to be the registered operator does not authenticate.
  const forged = { ...typedBill, issuer_id: 'DEMO-DNSP', signature: `0x${'11'.repeat(65)}` };
  for (const records of [[], [typedBill], [forged]]) {
    const bundle = await run({ sites: [...real, fake], claims: { ...realClaims, 'FAKE-ROOF': { ...request, independent_records: records } }, irradiance });
    const s = site(bundle, 'FAKE-ROOF');
    assert.equal(s.screen_status, 'PASS', 'the fake passes the free checks');
    assert.equal(s.evidence_level, 1);
    assert.equal(s.minted_spk, 0);
  }
});

test('a record authenticates only if a registered, independent issuer signed exactly this record for this period', async () => {
  const { inspectRecordAuthentication } = await import('../pipeline.mjs');
  const { claims, recordIssuers } = fleet();
  const request = claims['SYNTH-03'];
  const readiness = { claim: { period_start: '2026-05-31T14:00:00Z', period_end: '2026-06-04T14:00:00Z' } };
  const check = (req, issuers = recordIssuers) => inspectRecordAuthentication({ request: req, siteKey: req.site_key, issuers, readiness });
  assert.equal(check(request).authenticated, true);
  const edit = (patch) => ({ ...request, independent_records: [{ ...request.independent_records[0], ...patch }] });
  assert.equal(check(claims['SYNTH-06']).authenticated, true, 'a P-256 retailer signature verifies');
  // Changing the signed figure, moving it to another site, or shortening its period breaks it.
  assert.equal(check(edit({ generation_kwh: 70 })).records[0].signed_by_registered_key, false);
  assert.equal(check({ ...request, site_key: 'AU-NSW-SYNTH-05' }).authenticated, false);
  const short = check(edit({ period_end: '2026-06-03T14:00:00Z' }));
  assert.equal(short.authenticated, false);
  // An unregistered key, a key held by the site owner, or an issuer kind that is not accepted: refused.
  assert.equal(check(request, []).authenticated, false);
  assert.equal(check(request, recordIssuers.map((i) => ({ ...i, custodian: 'site owner' }))).records[0].issuer_not_claimant, false);
  assert.equal(check(request, recordIssuers.map((i) => ({ ...i, kind: 'installer' }))).records[0].issuer_kind_accepted, false);
});

test('S3: the screen clears only the period it examined, so a claim reaching past it is held', async () => {
  // SYNTH-05 reports one more day than the rest of the fleet. The screen's period is the fleet's
  // common period, so that day was never compared with neighbours or sunshine.
  const base = fleet();
  const extend = (s) => {
    const last = s.intervals.slice(-48);
    return { ...s, intervals: [...s.intervals, ...last.map((iv) => ({ ...iv, window_start: iv.window_start + 86_400_000, window_end: iv.window_end + 86_400_000, generation_kwh: Math.round(iv.generation_kwh * 0.9 * 10_000) / 10_000 }))] };
  };
  const sites = base.sites.map((s) => (s.id === 'SYNTH-05' ? extend(s) : s));
  const claims = structuredClone(base.claims);
  const extra = sites.find((s) => s.id === 'SYNTH-05').intervals.reduce((sum, iv) => sum + iv.generation_kwh, 0);
  claims['SYNTH-05'].claim.kwh = Math.floor(extra * 1000) / 1000;
  const bundle = await run({ sites, claims });
  const s = site(bundle, 'SYNTH-05');
  assert.equal(s.screen_status, 'HOLD');
  assert.ok(s.screen_findings.some((f) => f.startsWith('SCREENED_PERIOD')), s.screen_findings.join(' | '));
  assert.equal(s.minted_spk, 0);
  // The rest of the fleet is unaffected.
  assert.equal(site(bundle, 'SYNTH-06').minted_spk, 56);
});

test('a signed record cannot vouch for a typed one', async () => {
  // Two independent defences: every record must be authenticated, and readiness blocks on any record
  // that contradicts the claim. Here the operator signs the real, lower figure and the owner adds a
  // typed bill that matches the inflated claim.
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const { recordDigest } = await import('../pipeline.mjs');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
  const claims = structuredClone(fleet().claims);
  const request = claims['SYNTH-03'];
  const { signature: _s, issuer_id: _i, ...unsigned } = request.independent_records[0];
  const real = { ...unsigned, issuer_id: 'DEMO-DNSP', read_quality: 'actual', generation_kwh: Math.round(unsigned.generation_kwh * 0.9 * 1000) / 1000 };
  real.signature = await operator.signMessage(getBytes(recordDigest(real, request.site_key)));
  request.independent_records = [real, { ...unsigned, kind: 'self_declared_bill' }];
  const s = site(await run({ claims }), 'SYNTH-03');
  assert.equal(s.record_authentication.authenticated, false);
  assert.equal(s.readiness.status, 'BLOCK');
  assert.equal(s.minted_spk, 0);
});

test('review fixes (Gemini Neon, 2026-11-28): keys, read quality, periods, custodians and the verifier', async () => {
  const { inspectRecordAuthentication } = await import('../pipeline.mjs');
  const { claims, recordIssuers } = fleet();
  const readiness = { claim: { period_start: '2026-05-31T14:00:00Z', period_end: '2026-06-04T14:00:00Z' } };
  const check = (req, issuers = recordIssuers) => inspectRecordAuthentication({ request: req, siteKey: req.site_key, issuers, readiness });
  const s03 = claims['SYNTH-03'];
  const edit0 = (req, patch) => ({ ...req, independent_records: [{ ...req.independent_records[0], ...patch }] });
  const withIssuer = (patch) => recordIssuers.map((i) => (i.issuer_id === 'DEMO-DNSP' ? { ...i, ...patch } : i));
  // A key retired, expired or not yet in service during the record's period does not authenticate.
  assert.equal(check(s03, withIssuer({ retired_at: '2026-06-01T00:00:00Z' })).records[0].key_valid_for_period, false);
  // A key revoked for compromise authenticates nothing evaluated after the revocation, even a record
  // whose period ended before it: a thief can backdate.
  const at = (evaluatedAt, patch) => inspectRecordAuthentication({ request: s03, siteKey: s03.site_key, issuers: withIssuer(patch), readiness, evaluatedAt });
  assert.equal(at('2026-11-27T00:00:00Z', { revoked_at: '2026-07-01T00:00:00Z' }).records[0].key_not_revoked, false);
  assert.equal(at('2026-06-20T00:00:00Z', { revoked_at: '2026-07-01T00:00:00Z' }).authenticated, true);
  // A rotated-in second key under the same issuer is found; the record names its key.
  const rotated = [...recordIssuers, { ...recordIssuers[0], key_id: 'dnsp-2027', address: '0x0000000000000000000000000000000000000002' }];
  assert.equal(check(s03, rotated).authenticated, true);
  // The record must name the meter.
  assert.equal(check(edit0(s03, { meter_id: '' })).records[0].meter_named, false);
  assert.equal(check(s03, withIssuer({ valid_until: '2026-06-02T00:00:00Z' })).records[0].key_valid_for_period, false);
  assert.equal(check(s03, withIssuer({ valid_from: '2026-06-01T00:00:00Z' })).records[0].key_valid_for_period, false);
  // An issuer with no named custodian, or one named as the site's operator, is not independent.
  assert.equal(check(s03, withIssuer({ custodian: '' })).records[0].issuer_not_claimant, false);
  assert.equal(check(s03, withIssuer({ custodian: 'operator of the site' })).records[0].issuer_not_claimant, false);
  // A record over a longer period than the claim cannot back it, even if signed.
  const longer = { claim: { period_start: '2026-06-01T14:00:00Z', period_end: '2026-06-04T14:00:00Z' } };
  assert.equal(inspectRecordAuthentication({ request: s03, siteKey: s03.site_key, issuers: recordIssuers, readiness: longer }).records[0].matches_claim_period, false);
  // An estimated read, or an unknown signature scheme, does not authenticate (both break the signature too).
  const edit = (patch) => ({ ...s03, independent_records: [{ ...s03.independent_records[0], ...patch }] });
  assert.equal(check(edit({ read_quality: 'estimated' })).records[0].actual_read, false);
  assert.equal(check(edit({ signature_scheme: 'rsa-made-up' })).records[0].signed_by_registered_key, false);
  // A tampered P-256 record fails.
  const s06 = claims['SYNTH-06'];
  assert.equal(check({ ...s06, independent_records: [{ ...s06.independent_records[0], generation_kwh: 99 }] }).authenticated, false);
  // A signed record with an irrelevant figure next to a typed matching one: not authenticated.
  const { signature: _s, issuer_id: _i, ...unsigned } = s03.independent_records[0];
  assert.equal(check({ ...s03, independent_records: [s03.independent_records[0], { ...unsigned, kind: 'self_declared_bill' }] }).authenticated, false);

  // The verifier checks a bundle against the trusted issuer registry, not against the bundle's own.
  const bundle = await run();
  const forged = structuredClone(bundle);
  forged.record_issuers = [...forged.record_issuers, { issuer_id: 'ATTACKER', kind: 'utility', address: '0x0000000000000000000000000000000000000001', custodian: 'utility' }];
  const result = await verifyBundle(forged, { ...fleet(), ledger: emptyLedger() });
  assert.ok(result.problems.includes('the bundle names record issuers other than the trusted registry'), result.problems.join(' | '));
  const sunny = structuredClone(await run({ irradiance: json('examples/fleet/irradiance.json') }));
  const fake = structuredClone(sunny);
  for (const cell of Object.values(fake.irradiance)) if (cell && typeof cell === 'object') for (const day of Object.keys(cell)) if (typeof cell[day] === 'number') cell[day] *= 3;
  const r2 = await verifyBundle(fake, { ...fleet(), irradiance: json('examples/fleet/irradiance.json'), ledger: emptyLedger() });
  assert.ok(r2.problems.includes('the bundle carries sunshine data other than the trusted source'), r2.problems.join(' | '));
  const r3 = await verifyBundle(sunny, { ...fleet(), ledger: emptyLedger() });
  assert.ok(r3.problems.some((p) => p.startsWith('the bundle carries sunshine data but no trusted sunshine source')), r3.problems.join(' | '));
  const r4 = await verifyBundle(bundle, { ...fleet(), matching: 'annual', ledger: emptyLedger() });
  assert.ok(r4.problems.includes('the bundle was matched hourly, not annual as the trusted inputs say'), r4.problems.join(' | '));
  // An EC key on another curve does not verify as P-256.
  const { generateKeyPairSync } = await import('node:crypto');
  const k1 = generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).publicKey.export({ type: 'spki', format: 'pem' });
  const otherCurve = recordIssuers.map((i) => (i.issuer_id === 'DEMO-RETAILER' ? { ...i, public_key_pem: k1 } : i));
  assert.equal(check(claims['SYNTH-06'], otherCurve).records[0].signed_by_registered_key, false);
});

test('a battery burns SPK for the energy it did not return, and night retirement pays its fee', async () => {
  const { storage } = json('examples/fleet/storage.json');
  const bundle = await run({ storage });
  // 10 kWh in, 9 kWh out: 1,000 milli-SPK of losses burned, so circulating SPK never exceeds backing.
  assert.equal(bundle.storage[0].loss_burned_milli_spk, 1000);
  assert.equal(bundle.balance.storage_loss_milli_spk, 1000);
  assert.equal(bundle.balance.retired_spk, 45);
  assert.equal(bundle.balance.circulating_milli_spk_after, (280 - 45) * 1000 - 1000);
  const night = bundle.retirements.find((r) => r.hour === '2026-06-02T12');
  assert.deepEqual(night.fees, [{ period: '2026-06-02T12', storage_id: 'demo-battery-SYNTH-04', operator: 'demo-battery-operator-SYNTH-04', fee_milli_spk_per_kwh: 400, wh: 9_000, milli_spk: 3_600 }]);
  for (const r of bundle.retirements.filter((x) => x.hour !== '2026-06-02T12')) assert.deepEqual(r.fees, []);
  assert.equal(bundle.balance.storage_fees_milli_spk, 3_600);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), storage, ledger: emptyLedger() }), { ok: true, problems: [] });
  const refused = await run({ storage: [{ ...storage[0], loss_retirement_milli_spk: 0 }] });
  assert.equal(refused.storage[0].shifted_wh, 0);
  assert.ok(refused.storage[0].assessment.decision.admission.blocking_rules.includes('storage-shift:losses-retired'));
  // Tampering caught without rerunning: the burn, a fee on solar, an inflated fee, a fee total.
  const t1 = structuredClone(bundle); t1.balance.storage_loss_milli_spk = 0;
  assert.ok((await verifyBundle(t1)).problems.includes('storage losses burned do not equal the backing the batteries did not return'));
  const t2 = structuredClone(bundle); t2.retirements[0].fees = [{ ...night.fees[0], period: t2.retirements[0].hour, wh: 1000, milli_spk: 400 }];
  assert.ok((await verifyBundle(t2)).problems.some((p) => p.includes('names no shifted backing')));
  const t3 = structuredClone(bundle); t3.retirements.find((r) => r.hour === '2026-06-02T12').fees[0].milli_spk = 9_000;
  assert.ok((await verifyBundle(t3)).problems.some((p) => p.includes('does not follow from its rate')));
});

test('review fixes (Gemini Neon, round 5): exact small losses, no charging from shifted backing, cheapest and solar first', async () => {
  const { storage } = json('examples/fleet/storage.json');
  const base = storage[0];
  // A small battery losing 100 Wh burns 100 milli-SPK, not a whole SPK.
  const small = await run({ storage: [{ ...base, storage_id: 'small', flows: [{ hour: '2026-06-02T04', charge_wh: 1_000, discharge_wh: 0 }, { hour: '2026-06-02T12', charge_wh: 0, discharge_wh: 900 }], loss_retirement_milli_spk: 100 }] });
  assert.equal(small.balance.storage_loss_milli_spk, 100);
  // A second battery cannot charge from the first battery's discharge hour: only native generation is offered.
  const chained = await run({ storage: [base, { ...base, storage_id: 'second', flows: [{ hour: '2026-06-02T12', charge_wh: 5_000, discharge_wh: 0 }, { hour: '2026-06-02T13', charge_wh: 0, discharge_wh: 4_500 }], loss_retirement_milli_spk: 500 }] });
  assert.equal(chained.storage[1].shifted_wh, 0);
  assert.ok(chained.storage[1].assessment.decision.admission.blocking_rules.includes('storage-shift:charge-from-backed-pools'));
  // Daily matching: a night workload first takes the day's leftover solar, and pays no fee while solar is left.
  const daily = await run({ storage, matching: 'daily', workloads: [{ facility: 'x', hour: '2026-06-02T12', energy_wh: 2_000, record_id: 'n1' }] });
  assert.deepEqual(daily.retirements[0].fees, []);
  // Two batteries in one hour: the cheaper lot is drawn first.
  const cheap = { ...base, storage_id: 'cheap', fee_milli_spk_per_kwh: 100, flows: [{ hour: '2026-06-02T05', charge_wh: 4_000, discharge_wh: 0 }, { hour: '2026-06-02T12', charge_wh: 0, discharge_wh: 3_600 }], loss_retirement_milli_spk: 400 };
  const pricey = { ...base, storage_id: 'pricey', fee_milli_spk_per_kwh: 1_500, flows: [{ hour: '2026-06-02T04', charge_wh: 4_000, discharge_wh: 0 }, { hour: '2026-06-02T12', charge_wh: 0, discharge_wh: 3_600 }], loss_retirement_milli_spk: 400 };
  const both = await run({ storage: [pricey, cheap], workloads: [{ facility: 'x', hour: '2026-06-02T12', energy_wh: 3_000, record_id: 'n2' }] });
  assert.deepEqual(both.retirements[0].fees.map((f) => [f.storage_id, f.wh]), [['cheap', 3_000]]);
  assert.deepEqual(await verifyBundle(both, { ...fleet(), storage: [pricey, cheap], workloads: [{ facility: 'x', hour: '2026-06-02T12', energy_wh: 3_000, record_id: 'n2' }], ledger: emptyLedger() }), { ok: true, problems: [] });
});

test('the ledger carries shifted backing, so a later run still pays the battery that backs the hour', async () => {
  const { storage } = json('examples/fleet/storage.json');
  const first = await run({ storage, workloads: [] });
  let ledger = appendBundle(emptyLedger(), first);
  assert.deepEqual(ledgerState(ledger).shifted_backing.map((s) => [s.period, s.storage_id, s.wh]), [['2026-06-02T12', 'demo-battery-SYNTH-04', 9_000]]);
  const later = await run({ ledger, claims: {}, workloads: [{ facility: 'demo-ai-cluster', hour: '2026-06-02T12', energy_wh: 5_000, record_id: 'later-night' }], evaluatedAt: '2026-11-27T05:00:00Z' });
  assert.deepEqual(later.retirements[0].fees.map((f) => [f.storage_id, f.wh, f.milli_spk]), [['demo-battery-SYNTH-04', 5_000, 2_000]]);
  ledger = appendBundle(ledger, later);
  assert.deepEqual(ledgerState(ledger).shifted_backing.map((s) => s.wh), [4_000]);
});

test('holdback: an authenticated statement releases held SPK up to verified energy; one showing over-issuance flags the site', async () => {
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const bundle = await run({ reconciliations });
  // Every level-2 mint holds what the factor withheld, in whole SPK, with its hours fixed at mint.
  assert.deepEqual(bundle.holdbacks.map((h) => [h.site_key, h.liquid_spk, h.held_spk]), ['03', '04', '05', '06', '07'].map((n) => [`AU-NSW-SYNTH-${n}`, 56, 2]));
  for (const h of bundle.holdbacks) assert.equal(h.pools.reduce((a, p) => a + p.backed_wh, 0), h.held_spk * 1000);
  assert.deepEqual(bundle.releases.map((r) => [r.site_key, r.released_spk, r.forfeited_spk]), [['AU-NSW-SYNTH-05', 2, 0]]);
  assert.deepEqual(bundle.forfeits.map((f) => [f.site_key, f.held_spk]), [['AU-NSW-SYNTH-06', 2]]);
  assert.deepEqual(bundle.flags.map((f) => f.site_key), ['AU-NSW-SYNTH-06']);
  assert.equal(bundle.balance.released_spk, 2);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), reconciliations, ledger: emptyLedger() }), { ok: true, problems: [] });
  // The ledger carries it: the flagged site mints nothing in a later run, the released SPK circulates.
  const ledger = appendBundle(emptyLedger(), bundle);
  const state = ledgerState(ledger);
  assert.equal(state.released_spk, 2);
  assert.deepEqual(state.holdbacks.map((h) => h.site_key).sort(), ['AU-NSW-SYNTH-03', 'AU-NSW-SYNTH-04', 'AU-NSW-SYNTH-07']);
  assert.deepEqual(state.flagged_sites.map((f) => f.site_key), ['AU-NSW-SYNTH-06']);
  // A tampered release (more than was held) is caught without a rerun.
  const tampered = structuredClone(bundle);
  tampered.releases[0].released_spk = 3;
  assert.ok((await verifyBundle(tampered)).problems.some((p) => p.includes('does not close exactly what was held')));
});

test('holdback: a forged or misdirected statement neither releases nor forfeits, and an unreconciled holdback expires', async () => {
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  // Edited after signing (claims more energy): not authenticated, nothing changes.
  const forged = [{ ...reconciliations[1], readings: [{ ...reconciliations[1].readings[0], generation_kwh: 500 }] }];
  const a = await run({ reconciliations: forged });
  assert.deepEqual([a.releases, a.forfeits, a.flags], [[], [], []]);
  // Signed for SYNTH-06 but naming SYNTH-07's claim: the statement's site does not match; nothing changes.
  const site07 = (await run()).sites.find((s) => s.site_id === 'SYNTH-07').readiness.readiness_id;
  const misdirected = [{ ...reconciliations[1], readings: [{ ...reconciliations[1].readings[0], readiness_id: site07 }] }];
  const b = await run({ reconciliations: misdirected });
  assert.deepEqual([b.releases, b.forfeits], [[], []]);
  // 400 days after the claim period with no statement: the first missed deadline forfeits without flagging.
  const first = await run();
  const later = await run({ ledger: appendBundle(emptyLedger(), first), claims: {}, workloads: [], evaluatedAt: '2027-07-15T00:00:00Z' });
  assert.equal(later.forfeits.length, 5);
  assert.ok(later.forfeits.every((f) => f.reason === 'no reconciliation by the deadline' && f.flagged === false));
  assert.equal(later.flags.length, 0);
});

test('a flagged site mints nothing until reviewed', async () => {
  const ledger = { ...emptyLedger(), entries: [{ seq: 1, bundle_sha256: 'review-flag', claims: [], mints: [], pools_backed: [], pool_draws: [], coverage: [], retired_spk: 0,
    flags: [{ site_key: 'AU-NSW-SYNTH-05', reason: 'reconciliation showed over-issuance' }] }] };
  const bundle = await run({ ledger });
  const s = site(bundle, 'SYNTH-05');
  assert.equal(s.minted_spk, 0);
  assert.ok(s.screen_findings.some((f) => f.startsWith('SITE_FLAGGED')));
  assert.equal(site(bundle, 'SYNTH-06').minted_spk, 56);
});

test('review fixes (Gemini Neon, round 6): duplicates, moved pools, flag before minting, statements after key rotation', async () => {
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const { authenticateStatement, statementDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const bundle = await run({ reconciliations });
  // A forged bundle that lists one release twice, or moves released backing to other hours, is caught.
  const twice = structuredClone(bundle); twice.releases.push(structuredClone(twice.releases[0])); twice.balance.released_spk += 2;
  assert.ok((await verifyBundle(twice)).problems.some((p) => p.includes('closed twice')));
  const moved = structuredClone(bundle); moved.releases[0].pools = [{ period: '2026-06-02T12', backed_wh: 2000 }];
  assert.ok((await verifyBundle(moved)).problems.some((p) => p.includes('do not follow the hours fixed at mint')));
  // A statement about an earlier run's claim is settled before this run mints: the site it flags is held now.
  const first = await run();
  const later = await run({ ledger: appendBundle(emptyLedger(), first), reconciliations: [reconciliations[1]], evaluatedAt: '2026-11-27T06:00:00Z' });
  assert.deepEqual(later.flags.map((f) => f.site_key), ['AU-NSW-SYNTH-06']);
  assert.ok(site(later, 'SYNTH-06').screen_findings.some((f) => f.startsWith('SITE_FLAGGED')));
  // The issuer rotated its key after the quarter: a statement signed with the new key on the issue date authenticates.
  const fresh = new Wallet(keccak256(toUtf8Bytes('rotated demo key')));
  const issuers = [...fleet().recordIssuers, { ...fleet().recordIssuers[0], key_id: 'dnsp-2026b', address: fresh.address, valid_from: '2026-08-01T00:00:00Z' }];
  const { signature: _s, ...unsigned } = reconciliations[0];
  const st = { ...unsigned, key_id: 'dnsp-2026b' };
  st.signature = await fresh.signMessage(getBytes(statementDigest(st)));
  assert.equal(authenticateStatement(st, issuers, '2026-11-27T00:00:00Z').authenticated, true);
  // A statement claiming to be issued before its period ended does not authenticate.
  const early = { ...unsigned, key_id: 'dnsp-2026b', issued_at: '2026-06-15T00:00:00Z' };
  early.signature = await fresh.signMessage(getBytes(statementDigest(early)));
  assert.equal(authenticateStatement(early, issuers, '2026-11-27T00:00:00Z').issued_after_period, false);
});

test('tolerant flag policy: 1% below liquid forfeits without flagging; 1,800 kWh releases only held', async () => {
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const { statementDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
  const { signature: _s, ...base } = reconciliations[0];

  // (i) 1% below liquid (55.5 kWh vs 56 liquid_spk): forfeits held_spk but does not flag.
  const slight = { ...base, readings: [{ ...base.readings[0], generation_kwh: 55.5 }] };
  slight.signature = await operator.signMessage(getBytes(statementDigest(slight)));
  const b1 = await run({ reconciliations: [slight] });
  assert.deepEqual(b1.releases, []);
  assert.equal(b1.forfeits.length, 1);
  assert.equal(b1.forfeits[0].held_spk, 2);
  assert.equal(b1.forfeits[0].flagged, false);
  assert.deepEqual(b1.flags, []);
  assert.deepEqual(await verifyBundle(b1, { ...fleet(), reconciliations: [slight], ledger: emptyLedger() }), { ok: true, problems: [] });

  // (iii) 1,800 kWh reading on the 4-day claim releases only the held amount (2 SPK).
  const huge = { ...base, readings: [{ ...base.readings[0], generation_kwh: 1800 }] };
  huge.signature = await operator.signMessage(getBytes(statementDigest(huge)));
  const b2 = await run({ reconciliations: [huge] });
  assert.deepEqual(b2.releases.map((r) => [r.site_key, r.released_spk, r.forfeited_spk]), [['AU-NSW-SYNTH-05', 2, 0]]);
  assert.equal(b2.balance.released_spk, 2);
  assert.deepEqual(await verifyBundle(b2, { ...fleet(), reconciliations: [huge], ledger: emptyLedger() }), { ok: true, problems: [] });
});

test('tolerant flag policy: first expiry forfeits without flagging, second expiry for the same site flags', async () => {
  const { recordDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));

  let ledger = emptyLedger();
  const run1 = await run();
  ledger = appendBundle(ledger, run1);

  // First expiry: all 5 holdbacks forfeit without flagging.
  const past1 = new Date(Date.parse(run1.holdbacks[0].deadline) + 1).toISOString();
  const run2 = await run({ ledger, claims: {}, workloads: [], evaluatedAt: past1 });
  assert.equal(run2.forfeits.length, 5);
  assert.ok(run2.forfeits.every((f) => f.flagged === false));
  assert.deepEqual(run2.flags, []);
  assert.deepEqual(await verifyBundle(run2, { ...fleet(), claims: {}, workloads: [], ledger }), { ok: true, problems: [] });
  ledger = appendBundle(ledger, run2);
  assert.deepEqual(ledgerState(ledger).deadline_history['AU-NSW-SYNTH-05'], ['missed']);

  // Mint again for SYNTH-05 in a later 4-day period (shifted +10 days across the fleet so the screen passes).
  const shiftMs = 100 * 86_400_000; // a later quarter: a missing quarterly statement counts once per quarter
  const shiftedSites = fleet().sites.map((s) => ({
    ...s,
    intervals: s.intervals.map((iv) => ({ ...iv, window_start: iv.window_start + shiftMs, window_end: iv.window_end + shiftMs })),
  }));
  const req05 = structuredClone(fleet().claims['SYNTH-05']);
  const rec = { ...req05.independent_records[0] };
  delete rec.signature;
  rec.period_start = new Date(Date.parse(rec.period_start) + shiftMs).toISOString();
  rec.period_end = new Date(Date.parse(rec.period_end) + shiftMs).toISOString();
  rec.signature = await operator.signMessage(getBytes(recordDigest(rec, req05.site_key)));
  req05.independent_records = [rec];
  const run3 = await run({ sites: shiftedSites, claims: { 'SYNTH-05': req05 }, workloads: [], ledger, evaluatedAt: past1 });
  const h3 = run3.holdbacks.find((h) => h.site_key === 'AU-NSW-SYNTH-05');
  assert.ok(h3, 'SYNTH-05 was not flagged on first miss, so it can mint again');
  ledger = appendBundle(ledger, run3);

  // Second expiry for SYNTH-05: forfeits AND flags with 'repeated missed reconciliation deadlines'.
  const past2 = new Date(Date.parse(h3.deadline) + 1).toISOString();
  const run4 = await run({ ledger, claims: {}, workloads: [], evaluatedAt: past2 });
  assert.equal(run4.forfeits.length, 1);
  assert.equal(run4.forfeits[0].flagged, true);
  assert.deepEqual(run4.flags, [{ site_key: 'AU-NSW-SYNTH-05', reason: 'repeated missed reconciliation deadlines' }]);
  assert.deepEqual(await verifyBundle(run4, { ...fleet(), claims: {}, workloads: [], ledger }), { ok: true, problems: [] });
});

test('per-claim release allocation: surplus on claim B does not release SPK from claim A or touch A pools', async () => {
  const { recordDigest, statementDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));

  const mintShifted05 = async (ledger, daysShift) => {
    const shiftMs = daysShift * 86_400_000;
    const shiftedSites = fleet().sites.map((s) => ({
      ...s,
      intervals: s.intervals.map((iv) => ({ ...iv, window_start: iv.window_start + shiftMs, window_end: iv.window_end + shiftMs })),
    }));
    const req05 = structuredClone(fleet().claims['SYNTH-05']);
    const rec = { ...req05.independent_records[0] };
    delete rec.signature;
    rec.period_start = new Date(Date.parse(rec.period_start) + shiftMs).toISOString();
    rec.period_end = new Date(Date.parse(rec.period_end) + shiftMs).toISOString();
    rec.signature = await operator.signMessage(getBytes(recordDigest(rec, req05.site_key)));
    req05.independent_records = [rec];
    return run({ sites: shiftedSites, claims: { 'SYNTH-05': req05 }, workloads: [], ledger });
  };

  let ledger = emptyLedger();
  const run1 = await run();
  const hA = run1.holdbacks.find((h) => h.site_key === 'AU-NSW-SYNTH-05');
  ledger = appendBundle(ledger, run1);

  const run2 = await mintShifted05(ledger, 10);
  const hB = run2.holdbacks.find((h) => h.site_key === 'AU-NSW-SYNTH-05');
  ledger = appendBundle(ledger, run2);

  const st = {
    issuer_id: 'DEMO-DNSP',
    site_key: 'AU-NSW-SYNTH-05',
    meter_id: 'NMI-SYNTH-05',
    period_start: hA.period_start,
    period_end: hB.period_end,
    issued_at: '2026-08-15T00:00:00Z',
    read_quality: 'actual',
    readings: [
      { readiness_id: hA.readiness_id, period_start: hA.period_start, period_end: hA.period_end, generation_kwh: hA.liquid_spk },
      { readiness_id: hB.readiness_id, period_start: hB.period_start, period_end: hB.period_end, generation_kwh: hB.liquid_spk + hB.held_spk + 10 },
    ],
  };
  st.signature = await operator.signMessage(getBytes(statementDigest(st)));

  const run3 = await run({ ledger, claims: {}, workloads: [], reconciliations: [st] });
  const relA = run3.releases.find((r) => r.readiness_id === hA.readiness_id);
  const relB = run3.releases.find((r) => r.readiness_id === hB.readiness_id);
  assert.equal(relA.released_spk, 0);
  assert.equal(relA.forfeited_spk, hA.held_spk);
  assert.deepEqual(relA.pools, []);
  assert.equal(relB.released_spk, hB.held_spk);
  assert.equal(relB.forfeited_spk, 0);
  const aPeriods = new Set(hA.pools.map((p) => p.period));
  assert.ok(run3.pools_released.every((p) => !aPeriods.has(p.period)));
  assert.deepEqual(await verifyBundle(run3, { ...fleet(), claims: {}, workloads: [], reconciliations: [st], ledger }), { ok: true, problems: [] });
});

test('cumulative over-issuance: four reconciliations 1.5% over (unflagged individually) flag the site', async () => {
  const { recordDigest, statementDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));

  let ledger = emptyLedger();
  const heldEntries = [];
  for (let i = 0; i < 4; i += 1) {
    const shiftMs = i * 10 * 86_400_000;
    const shiftedSites = fleet().sites.map((s) => ({
      ...s,
      intervals: s.intervals.map((iv) => ({ ...iv, window_start: iv.window_start + shiftMs, window_end: iv.window_end + shiftMs })),
    }));
    const req05 = structuredClone(fleet().claims['SYNTH-05']);
    const rec = { ...req05.independent_records[0] };
    delete rec.signature;
    rec.period_start = new Date(Date.parse(rec.period_start) + shiftMs).toISOString();
    rec.period_end = new Date(Date.parse(rec.period_end) + shiftMs).toISOString();
    rec.signature = await operator.signMessage(getBytes(recordDigest(rec, req05.site_key)));
    req05.independent_records = [rec];
    const b = await run({ sites: shiftedSites, claims: { 'SYNTH-05': req05 }, workloads: [], ledger });
    heldEntries.push(b.holdbacks.find((h) => h.site_key === 'AU-NSW-SYNTH-05'));
    ledger = appendBundle(ledger, b);
  }

  for (let i = 0; i < 4; i += 1) {
    const h = heldEntries[i];
    const st = {
      issuer_id: 'DEMO-DNSP',
      site_key: 'AU-NSW-SYNTH-05',
      meter_id: 'NMI-SYNTH-05',
      period_start: h.period_start,
      period_end: h.period_end,
      issued_at: '2026-08-15T00:00:00Z',
      read_quality: 'actual',
      readings: [{ readiness_id: h.readiness_id, period_start: h.period_start, period_end: h.period_end, generation_kwh: Math.round((h.liquid_spk / 1.015) * 1000) / 1000 }],
    };
    st.signature = await operator.signMessage(getBytes(statementDigest(st)));
    const recRun = await run({ ledger, claims: {}, workloads: [], reconciliations: [st] });
    assert.equal(recRun.forfeits[0].flagged, false);
    assert.deepEqual(await verifyBundle(recRun, { ...fleet(), claims: {}, workloads: [], reconciliations: [st], ledger }), { ok: true, problems: [] });
    ledger = appendBundle(ledger, recRun);
  }

  const state = ledgerState(ledger);
  assert.equal(state.reconciled_claims['AU-NSW-SYNTH-05'].length, 4);
  assert.deepEqual(state.flagged_sites, [{ site_key: 'AU-NSW-SYNTH-05', reason: 'cumulative over-issuance' }]);
});

test('deadline history rolling window: miss, reconcile, miss within 4 outcomes flags the site', async () => {
  const { recordDigest, statementDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));

  const mintShifted05 = async (ledger, daysShift, evaluatedAt) => {
    const shiftMs = daysShift * 86_400_000;
    const shiftedSites = fleet().sites.map((s) => ({
      ...s,
      intervals: s.intervals.map((iv) => ({ ...iv, window_start: iv.window_start + shiftMs, window_end: iv.window_end + shiftMs })),
    }));
    const req05 = structuredClone(fleet().claims['SYNTH-05']);
    const rec = { ...req05.independent_records[0] };
    delete rec.signature;
    rec.period_start = new Date(Date.parse(rec.period_start) + shiftMs).toISOString();
    rec.period_end = new Date(Date.parse(rec.period_end) + shiftMs).toISOString();
    rec.signature = await operator.signMessage(getBytes(recordDigest(rec, req05.site_key)));
    req05.independent_records = [rec];
    return run({ sites: shiftedSites, claims: { 'SYNTH-05': req05 }, workloads: [], ledger, evaluatedAt });
  };

  let ledger = emptyLedger();
  const run1 = await run();
  ledger = appendBundle(ledger, run1);

  // 1st miss
  const past1 = new Date(Date.parse(run1.holdbacks[0].deadline) + 1).toISOString();
  const miss1 = await run({ ledger, claims: {}, workloads: [], evaluatedAt: past1 });
  assert.deepEqual(miss1.flags, []);
  ledger = appendBundle(ledger, miss1);

  // Reconcile in between
  const mint2 = await mintShifted05(ledger, 100, past1);
  const h2 = mint2.holdbacks.find((h) => h.site_key === 'AU-NSW-SYNTH-05');
  ledger = appendBundle(ledger, mint2);
  const st2 = {
    issuer_id: 'DEMO-DNSP',
    site_key: 'AU-NSW-SYNTH-05',
    meter_id: 'NMI-SYNTH-05',
    period_start: h2.period_start,
    period_end: h2.period_end,
    issued_at: new Date(Date.parse(h2.period_end) + 86_400_000).toISOString(), // issued after its period
    read_quality: 'actual',
    readings: [{ readiness_id: h2.readiness_id, period_start: h2.period_start, period_end: h2.period_end, generation_kwh: h2.liquid_spk + h2.held_spk }],
  };
  st2.signature = await operator.signMessage(getBytes(statementDigest(st2)));
  const rec2 = await run({ ledger, claims: {}, workloads: [], reconciliations: [st2], evaluatedAt: past1 });
  assert.equal(rec2.releases.length, 1);
  assert.deepEqual(rec2.flags, []);
  ledger = appendBundle(ledger, rec2);
  assert.deepEqual(ledgerState(ledger).deadline_history['AU-NSW-SYNTH-05'], ['missed', 'reconciled']);

  // 2nd miss within the 4-outcome window flags the site
  const mint3 = await mintShifted05(ledger, 200, past1);
  const h3 = mint3.holdbacks.find((h) => h.site_key === 'AU-NSW-SYNTH-05');
  ledger = appendBundle(ledger, mint3);
  const past2 = new Date(Date.parse(h3.deadline) + 1).toISOString();
  const miss2 = await run({ ledger, claims: {}, workloads: [], evaluatedAt: past2 });
  assert.equal(miss2.forfeits.length, 1);
  assert.equal(miss2.forfeits[0].flagged, true);
  assert.deepEqual(miss2.flags, [{ site_key: 'AU-NSW-SYNTH-05', reason: 'repeated missed reconciliation deadlines' }]);
  assert.deepEqual(await verifyBundle(miss2, { ...fleet(), claims: {}, workloads: [], ledger }), { ok: true, problems: [] });
  ledger = appendBundle(ledger, miss2);
  assert.deepEqual(ledgerState(ledger).deadline_history['AU-NSW-SYNTH-05'], ['missed', 'reconciled', 'missed']);
});

test('a missing quarterly statement counts as one miss, however many monthly claims it covered', async () => {
  const { recordDigest } = await import('../pipeline.mjs');
  const { Wallet, getBytes, keccak256, toUtf8Bytes } = await import('ethers');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
  // Two SYNTH-05 claims in the same quarter (June, and ten days later), each with its own deadline.
  let ledger = appendBundle(emptyLedger(), await run());
  const shiftMs = 10 * 86_400_000;
  const sites = fleet().sites.map((s) => ({ ...s, intervals: s.intervals.map((iv) => ({ ...iv, window_start: iv.window_start + shiftMs, window_end: iv.window_end + shiftMs })) }));
  const req = structuredClone(fleet().claims['SYNTH-05']);
  const { signature: _s, ...rec } = req.independent_records[0];
  rec.period_start = new Date(Date.parse(rec.period_start) + shiftMs).toISOString();
  rec.period_end = new Date(Date.parse(rec.period_end) + shiftMs).toISOString();
  rec.signature = await operator.signMessage(getBytes(recordDigest(rec, req.site_key)));
  req.independent_records = [rec];
  const second = await run({ sites, claims: { 'SYNTH-05': req }, workloads: [], ledger, evaluatedAt: '2026-11-27T02:00:00Z' });
  ledger = appendBundle(ledger, second);
  const latest = second.holdbacks[0].deadline;
  const swept = await run({ ledger, claims: {}, workloads: [], evaluatedAt: new Date(Date.parse(latest) + 1).toISOString() });
  assert.equal(swept.forfeits.filter((f) => f.site_key === 'AU-NSW-SYNTH-05').length, 2);
  assert.deepEqual(swept.flags, []);
  const state = ledgerState(appendBundle(ledger, swept));
  assert.deepEqual(state.deadline_history['AU-NSW-SYNTH-05'], ['missed']);
});
