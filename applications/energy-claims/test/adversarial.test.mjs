import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet, getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { appendBundle, bundleDigest, emptyLedger, ledgerInvariants, ledgerState, verifyLedger } from '../ledger.mjs';
import { loadFleetCsv, runPipeline, statementDigest, verifyBundle } from '../pipeline.mjs';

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

test('1. replay of earlier bundle mints via the ledger mints 0 and verifyLedger stays ok', async () => {
  // Attack: replay a whole earlier bundle's mints into a new run on the same claims.
  let ledger = emptyLedger();
  const first = await run({ ledger });
  ledger = appendBundle(ledger, first);
  const second = await run({ ledger, evaluatedAt: '2026-11-27T01:00:00Z' });
  assert.equal(second.balance.minted_spk, 0);
  for (const s of second.sites) assert.equal(s.minted_spk, 0);
  ledger = appendBundle(ledger, second);
  const store = new Map([[bundleDigest(first), first], [bundleDigest(second), second]]);
  assert.deepEqual(await verifyLedger(ledger, async (sha) => store.get(sha), (b) => verifyBundle(b)), { ok: true, problems: [] });
});

test('2. holdback deadline edge: exact deadline does not forfeit, 1 ms later forfeits without flagging on first miss', async () => {
  // Attack: exploit off-by-one boundary at the holdback reconciliation deadline.
  const first = await run();
  const ledger = appendBundle(emptyLedger(), first);
  const deadline = first.holdbacks[0].deadline;
  const atDeadline = await run({ ledger, claims: {}, workloads: [], evaluatedAt: deadline });
  assert.equal(atDeadline.forfeits.length, 0);
  assert.equal(atDeadline.flags.length, 0);
  const pastDeadline = await run({ ledger, claims: {}, workloads: [], evaluatedAt: new Date(Date.parse(deadline) + 1).toISOString() });
  assert.equal(pastDeadline.forfeits.length, 5);
  assert.equal(pastDeadline.flags.length, 0);
  assert.ok(pastDeadline.forfeits.every((f) => f.reason === 'no reconciliation by the deadline' && f.flagged === false));
});

test('3. duplicate reconciliation statement in the same run releases only once', async () => {
  // Attack: present the same valid reconciliation statement twice in one run to double-release.
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const st05 = structuredClone(reconciliations[0]);
  const bundle = await run({ reconciliations: [st05, structuredClone(st05)] });
  assert.equal(bundle.releases.length, 1);
  assert.equal(bundle.reconciliations[0].released_spk, 2);
  assert.equal(bundle.reconciliations[1].released_spk, 0);
  assert.equal(bundle.balance.released_spk, site(bundle, 'SYNTH-05').holdback.held_spk);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), reconciliations: [st05, structuredClone(st05)], ledger: emptyLedger() }), { ok: true, problems: [] });
});

test('4. reconciliation statement presented again in a later run releases nothing', async () => {
  // Attack: replay a previously settled reconciliation statement against a subsequent ledger run.
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const st05 = structuredClone(reconciliations[0]);
  const first = await run({ reconciliations: [st05] });
  const ledger = appendBundle(emptyLedger(), first);
  const second = await run({ ledger, claims: {}, workloads: [], reconciliations: [structuredClone(st05)], evaluatedAt: '2026-11-27T01:00:00Z' });
  assert.deepEqual(second.releases, []);
  assert.deepEqual(second.forfeits, []);
  assert.equal(second.balance.released_spk, 0);
});

test('5. statement mixing readings from two sites neither releases nor forfeits', async () => {
  // Attack: bundle one valid claim of the site with another site's claim in a signed statement.
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
  const mixed = structuredClone(reconciliations[0]);
  mixed.readings = [...mixed.readings, ...reconciliations[1].readings];
  delete mixed.signature;
  mixed.signature = await operator.signMessage(getBytes(statementDigest(mixed)));
  const bundle = await run({ reconciliations: [mixed] });
  assert.equal(bundle.reconciliations[0].authenticated, true);
  assert.deepEqual(bundle.releases, []);
  assert.deepEqual(bundle.forfeits, []);
  assert.deepEqual(bundle.flags, []);
  assert.ok(bundle.reconciliations[0].assessment.decision.admission.blocking_rules.includes('holdback-reconciliation:names-held-claims'));
});

test('6. statement signed by an issuer revoked before evaluation changes nothing', async () => {
  // Attack: submit a reconciliation statement signed by a key revoked prior to evaluation.
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const first = await run();
  const ledger = appendBundle(emptyLedger(), first);
  const revoked = fleet().recordIssuers.map((i) => (i.issuer_id === 'DEMO-DNSP' ? { ...i, revoked_at: '2026-11-26T00:00:00Z' } : i));
  const second = await run({ ledger, claims: {}, workloads: [], recordIssuers: revoked, reconciliations: [structuredClone(reconciliations[0])], evaluatedAt: AT });
  assert.equal(second.reconciliations[0].authenticated, false);
  assert.deepEqual(second.releases, []);
  assert.deepEqual(second.forfeits, []);
  assert.deepEqual(second.flags, []);
  assert.equal(second.balance.released_spk, 0);
});

test('7. two batteries in the same hour: smaller retirement pays only the cheaper lot', async () => {
  // Attack: force a retirement smaller than total stored energy to pay a higher-fee storage lot.
  const { storage } = json('examples/fleet/storage.json');
  const base = storage[0];
  const cheap = { ...structuredClone(base), storage_id: 'bat-cheap', fee_milli_spk_per_kwh: 150,
    flows: [{ hour: '2026-06-02T05', charge_wh: 4_000, discharge_wh: 0 }, { hour: '2026-06-02T12', charge_wh: 0, discharge_wh: 3_600 }], loss_retirement_milli_spk: 400 };
  const pricey = { ...structuredClone(base), storage_id: 'bat-pricey', fee_milli_spk_per_kwh: 900,
    flows: [{ hour: '2026-06-02T04', charge_wh: 4_000, discharge_wh: 0 }, { hour: '2026-06-02T12', charge_wh: 0, discharge_wh: 3_600 }], loss_retirement_milli_spk: 400 };
  const workloads = [{ facility: 'demo-ai-cluster', hour: '2026-06-02T12', energy_wh: 3_000, record_id: 'night-small' }];
  const bundle = await run({ storage: [pricey, cheap], workloads });
  assert.deepEqual(bundle.retirements[0].fees, [{ period: '2026-06-02T12', storage_id: 'bat-cheap', operator: base.operator, fee_milli_spk_per_kwh: 150, wh: 3_000, milli_spk: 450 }]);
  assert.equal(bundle.balance.storage_fees_milli_spk, 450);
  assert.deepEqual(await verifyBundle(bundle, { ...fleet(), storage: [pricey, cheap], workloads, ledger: emptyLedger() }), { ok: true, problems: [] });
});

test('8. battery declaring loss_retirement_milli_spk one Wh short is refused and moves no backing', async () => {
  // Attack: under-burn storage losses by 1 milli-SPK (1 Wh) to create unbacked circulating SPK.
  const { storage } = json('examples/fleet/storage.json');
  const short = { ...structuredClone(storage[0]), loss_retirement_milli_spk: 999 };
  const bundle = await run({ storage: [short] });
  assert.equal(bundle.storage[0].shifted_wh, 0);
  assert.equal(bundle.storage[0].loss_burned_milli_spk, 0);
  assert.ok(bundle.storage[0].assessment.decision.admission.blocking_rules.includes('storage-shift:losses-retired'));
  assert.deepEqual(bundle.pool_shifts, []);
  assert.deepEqual(bundle.shifted_backing, []);
  assert.equal(bundle.balance.storage_loss_milli_spk, 0);
});

test('9. post-run bundle tampering is caught by verifyBundle without inputs', async () => {
  // Attack: tamper with minted_spk, retirement fees, release amount, or forfeits after bundle creation.
  const { storage } = json('examples/fleet/storage.json');
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const bundle = await run({ storage, reconciliations });

  const a = structuredClone(bundle);
  site(a, 'SYNTH-03').minted_spk += 1;
  assert.ok((await verifyBundle(a)).problems.length > 0);

  const b = structuredClone(bundle);
  b.retirements.find((r) => r.hour === '2026-06-02T12').fees = [];
  assert.ok((await verifyBundle(b)).problems.length > 0);

  const c = structuredClone(bundle);
  c.releases[0].released_spk = c.holdbacks.find((h) => h.readiness_id === c.releases[0].readiness_id).held_spk + 1;
  assert.ok((await verifyBundle(c)).problems.length > 0);

  const d = structuredClone(bundle);
  d.forfeits = [];
  assert.ok((await verifyBundle(d)).problems.length > 0);
});

test('10. ledgerInvariants accepts a real three-run ledger (mint+storage, reconciliation, expiry sweep)', async () => {
  // Attack: verify structural invariants hold across a multi-run lifecycle without false positives.
  const { storage } = json('examples/fleet/storage.json');
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  let ledger = emptyLedger();

  const run1 = await run({ ledger, storage });
  ledger = appendBundle(ledger, run1);

  const run2 = await run({ ledger, claims: {}, workloads: [], reconciliations, evaluatedAt: '2026-11-27T01:00:00Z' });
  ledger = appendBundle(ledger, run2);

  const pastDeadline = new Date(Date.parse(run1.holdbacks[0].deadline) + 1).toISOString();
  const run3 = await run({ ledger, claims: {}, workloads: [], evaluatedAt: pastDeadline });
  ledger = appendBundle(ledger, run3);

  assert.deepEqual(ledgerInvariants(ledger), { ok: true, problems: [] });
  assert.equal(ledgerState(ledger).holdbacks.length, 0);
  assert.equal(ledgerState(ledger).flagged_sites.length, 1);
});

test('11. verifyBundle catches deleted unflagged forfeits from a 1% below liquid statement', async () => {
  const { reconciliations } = json('examples/fleet/reconciliations.json');
  const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
  const { signature: _s, ...base } = reconciliations[0];
  const slight = { ...base, readings: [{ ...base.readings[0], generation_kwh: 55.5 }] };
  slight.signature = await operator.signMessage(getBytes(statementDigest(slight)));

  const bundle = await run({ reconciliations: [slight] });
  assert.equal(bundle.forfeits.length, 1);
  assert.equal(bundle.forfeits[0].flagged, false);

  const tampered = structuredClone(bundle);
  tampered.forfeits = [];
  const res = await verifyBundle(tampered);
  assert.ok(res.problems.some((p) => p.includes(`reconciliation ${bundle.reconciliations[0].statement_digest} does not match its releases and forfeits`)));
});
