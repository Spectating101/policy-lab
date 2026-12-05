import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLedger, ledgerInvariants } from '../ledger.mjs';

function makeLedger(entries) {
  return { ...emptyLedger(), entries };
}

test('valid multi-entry ledger passes all invariants even with omitted optional fields', () => {
  const ledger = makeLedger([
    {
      seq: 1,
      mints: [{ site_key: 'SITE-1', readiness_id: 'R-0', spk: 10 }],
      pools_backed: [{ period: '2026-11-27T12:00Z', wh: 10000 }],
      pool_shifts: [
        { period: '2026-11-27T12:00Z', wh: -3000 },
        { period: '2026-11-27T13:00Z', wh: 3000 },
      ],
      shifted_backing: [
        { period: '2026-11-27T13:00Z', storage_id: 'BAT-1', fee_milli_spk_per_kwh: 50, wh: 3000 },
      ],
      holdbacks: [{ readiness_id: 'R-1', held_spk: 2 }],
      flags: [{ site_key: 'SITE-1' }],
    },
    {
      seq: 2,
      releases: [{ readiness_id: 'R-1', released_spk: 2, forfeited_spk: 0 }],
      pool_draws: [{ period: '2026-11-27T12:00Z', wh: 4000 }],
      coverage: [{ record_id: 'REC-1', wh: 4000 }],
      retired_spk: 4,
      shifted_draws: [
        { period: '2026-11-27T13:00Z', storage_id: 'BAT-1', fee_milli_spk_per_kwh: 50, wh: 2000 },
      ],
      storage_loss_milli_spk: 100,
    },
  ]);

  assert.deepEqual(ledgerInvariants(ledger), { ok: true, problems: [] });
});

test('invariant 1: detects SPK conservation violation in milli-SPK and names the entry', () => {
  const ledger = makeLedger([
    { seq: 1, mints: [{ site_key: 'S1', readiness_id: 'R1', spk: 5 }] },
    { seq: 2, retired_spk: 5, storage_loss_milli_spk: 1 },
  ]);

  const result = ledgerInvariants(ledger);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('entry 2')));
});

test('invariant 2: detects pool over-coverage and negative backed_wh and names the entry', () => {
  const overCovered = makeLedger([
    { seq: 1, pools_backed: [{ period: '2026-11-27T12:00Z', wh: 1000 }] },
    { seq: 2, pool_draws: [{ period: '2026-11-27T12:00Z', wh: 1500 }] },
  ]);
  const res1 = ledgerInvariants(overCovered);
  assert.equal(res1.ok, false);
  assert.ok(res1.problems.some((p) => p.includes('entry 2')));

  const negativeBacked = makeLedger([
    { seq: 1, pools_backed: [{ period: '2026-11-27T12:00Z', wh: 1000 }] },
    { seq: 2, pool_shifts: [{ period: '2026-11-27T12:00Z', wh: -1500 }] },
  ]);
  const res2 = ledgerInvariants(negativeBacked);
  assert.equal(res2.ok, false);
  assert.ok(res2.problems.some((p) => p.includes('entry 2')));
});

test('invariant 3: detects holdback lifecycle violations and names the entry', () => {
  const doubleClose = makeLedger([
    { seq: 1, holdbacks: [{ readiness_id: 'H1', held_spk: 5 }] },
    { seq: 2, releases: [{ readiness_id: 'H1', released_spk: 5, forfeited_spk: 0 }] },
    { seq: 3, forfeits: [{ readiness_id: 'H1', held_spk: 5 }] },
  ]);
  const resDouble = ledgerInvariants(doubleClose);
  assert.equal(resDouble.ok, false);
  assert.ok(resDouble.problems.some((p) => p.includes('entry 3')));

  const badReleaseSum = makeLedger([
    { seq: 1, holdbacks: [{ readiness_id: 'H1', held_spk: 5 }] },
    { seq: 2, releases: [{ readiness_id: 'H1', released_spk: 4, forfeited_spk: 0 }] },
  ]);
  const resSum = ledgerInvariants(badReleaseSum);
  assert.equal(resSum.ok, false);
  assert.ok(resSum.problems.some((p) => p.includes('entry 2')));

  const unknownForfeit = makeLedger([
    { seq: 1, forfeits: [{ readiness_id: 'MISSING', held_spk: 5 }] },
  ]);
  const resUnknown = ledgerInvariants(unknownForfeit);
  assert.equal(resUnknown.ok, false);
  assert.ok(resUnknown.problems.some((p) => p.includes('entry 1')));
});

test('invariant 4: detects shifted lot draw exceeding remaining Wh and names the entry', () => {
  const ledger = makeLedger([
    {
      seq: 1,
      shifted_backing: [
        { period: '2026-11-27T13:00Z', storage_id: 'BAT-1', fee_milli_spk_per_kwh: 50, wh: 1000 },
      ],
    },
    {
      seq: 2,
      shifted_draws: [
        { period: '2026-11-27T13:00Z', storage_id: 'BAT-1', fee_milli_spk_per_kwh: 50, wh: 1200 },
      ],
    },
  ]);

  const result = ledgerInvariants(ledger);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('entry 2')));
});

test('invariant 6: detects duplicate site flag (trimmed, upper-cased) and names the entry', () => {
  const ledger = makeLedger([
    { seq: 1, flags: [{ site_key: 'site-a' }] },
    { seq: 2, flags: [{ site_key: ' SITE-A ' }] },
  ]);

  const result = ledgerInvariants(ledger);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('entry 2')));
});
