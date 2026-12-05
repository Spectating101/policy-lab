import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateApplication, verifyApplicationAssessment } from '../../../packages/policy-foundation/src/index.js';
import {
  energyClaimRegistry,
  evidenceFor,
  holdbackPolicy,
  retirementPolicy,
  storagePolicy,
} from '../modules.mjs';

const CASES = 300;
const AT = '2026-04-01T00:00:00Z';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function randBool(rng, p = 0.5) {
  return rng() < p;
}

function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}

function utcHour(dayOffset, hour) {
  const day = 1 + dayOffset;
  return `2026-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}`;
}

async function sampleVerify(assessment, index) {
  if (index % 30 === 0) {
    const roundTripped = JSON.parse(JSON.stringify(assessment));
    assert.equal(await verifyApplicationAssessment(roundTripped, energyClaimRegistry), true);
  }
}

function generateStorageCase(rng) {
  const nHours = randInt(rng, 1, 6);
  const startHour = randInt(rng, 0, 23 - nHours + 1);
  const capacity = randInt(rng, 1_000, 50_000);
  const roundTripPpm = randInt(rng, 500_000, 1_000_000);
  const plausibleFlows = randBool(rng, 0.75);

  const flows = [];
  let simSoc = 0;
  for (let i = 0; i < nHours; i++) {
    const hour = utcHour(0, startHour + i);
    let chargeWh = 0;
    let dischargeWh = 0;
    if (plausibleFlows) {
      const maxCharge = Math.max(0, capacity - simSoc);
      if (maxCharge > 0 && (i === 0 || randBool(rng, 0.6))) {
        chargeWh = randInt(rng, 0, Math.min(maxCharge, 20_000));
        simSoc += chargeWh;
      }
      const maxDischarge = Math.floor((simSoc * roundTripPpm) / 1_000_000);
      if (maxDischarge > 0 && (i === nHours - 1 || randBool(rng, 0.5))) {
        dischargeWh = randInt(rng, 0, maxDischarge);
        simSoc -= Math.ceil((dischargeWh * 1_000_000) / roundTripPpm);
      }
    } else {
      chargeWh = randInt(rng, 0, 20_000);
      dischargeWh = randInt(rng, 0, 20_000);
    }
    flows.push({ hour, charge_wh: chargeWh, discharge_wh: dischargeWh });
  }

  const pools = [];
  for (const flow of flows) {
    const coveredWh = randInt(rng, 0, 5_000);
    const sufficient = randBool(rng, 0.9);
    const backedWh = sufficient
      ? coveredWh + flow.charge_wh + randInt(rng, 0, 10_000)
      : coveredWh + randInt(rng, 0, Math.max(0, flow.charge_wh - 1));
    if (randBool(rng, 0.95) || flow.charge_wh === 0) {
      pools.push({ period: flow.hour, backed_wh: backedWh, covered_wh: coveredWh });
    }
  }

  const totalCharged = flows.reduce((sum, f) => sum + f.charge_wh, 0);
  const totalDischarged = flows.reduce((sum, f) => sum + f.discharge_wh, 0);
  const exactLoss = Math.max(0, totalCharged - totalDischarged);
  const lossRetirement = randBool(rng, 0.75)
    ? exactLoss
    : Math.max(0, exactLoss + randInt(rng, -500, 500));
  const fee = randInt(rng, 0, 2500);
  const quantity = totalDischarged >= 1
    ? (randBool(rng, 0.7) ? totalDischarged : randInt(rng, 1, totalDischarged + 1000))
    : 1;

  return {
    capacity,
    roundTripPpm,
    flows,
    pools,
    totalCharged,
    totalDischarged,
    lossRetirement,
    fee,
    quantity,
  };
}

async function runStorageCase(c, index) {
  const storage = {
    reference: `battery-prop-${index}`,
    capacity_wh: c.capacity,
    round_trip_ppm: c.roundTripPpm,
    flows: c.flows,
    loss_retirement_milli_spk: c.lossRetirement,
    fee_milli_spk_per_kwh: c.fee,
  };
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy: storagePolicy(),
    evidence: evidenceFor('storage-shift', {
      eventId: `prop:storage:${index}`,
      subject: `storage:${storage.reference}`,
      facts: { storage, pools: c.pools },
    }),
    request: { subject: `storage:${storage.reference}`, quantity: c.quantity },
    evaluated_at: AT,
  });
}

test('storage-shift P1: when ADMITTED, entitlement equals total discharged Wh and discharged <= floor(charged * ppm / 1e6)', async () => {
  const rng = mulberry32(0x1001);
  let admitted = 0;
  for (let i = 0; i < CASES; i++) {
    const c = generateStorageCase(rng);
    const res = await runStorageCase(c, i);
    await sampleVerify(res, i);
    if (res.decision.decision === 'ADMIT_WITH_LIMIT') {
      admitted++;
      assert.equal(res.entitlement, c.totalDischarged);
      assert.ok(c.totalDischarged <= Math.floor((c.totalCharged * c.roundTripPpm) / 1_000_000));
    }
  }
  assert.ok(admitted > 0, 'expected at least one admitted storage-shift case');
});

test('storage-shift P2: when ADMITTED, loss_retirement_milli_spk === charged - discharged', async () => {
  const rng = mulberry32(0x1002);
  let admitted = 0;
  for (let i = 0; i < CASES; i++) {
    const c = generateStorageCase(rng);
    const res = await runStorageCase(c, i);
    await sampleVerify(res, i);
    if (res.decision.decision === 'ADMIT_WITH_LIMIT') {
      admitted++;
      assert.equal(c.lossRetirement, c.totalCharged - c.totalDischarged);
    }
  }
  assert.ok(admitted > 0, 'expected at least one admitted storage-shift case');
});

test('storage-shift P3: when ADMITTED, every charging hour had backed_wh - covered_wh >= charge_wh and fee is within policy bound', async () => {
  const rng = mulberry32(0x1003);
  let admitted = 0;
  for (let i = 0; i < CASES; i++) {
    const c = generateStorageCase(rng);
    const res = await runStorageCase(c, i);
    await sampleVerify(res, i);
    if (res.decision.decision === 'ADMIT_WITH_LIMIT') {
      admitted++;
      const poolMap = new Map(c.pools.map((p) => [p.period, p]));
      for (const f of c.flows) {
        if (f.charge_wh > 0) {
          const pool = poolMap.get(f.hour);
          assert.ok(pool, `missing pool for charging hour ${f.hour}`);
          assert.ok(pool.backed_wh - pool.covered_wh >= f.charge_wh);
        }
      }
      assert.ok(c.fee >= 0 && c.fee <= 2000);
    }
  }
  assert.ok(admitted > 0, 'expected at least one admitted storage-shift case');
});

test('storage-shift P4: never ADMITTED with entitlement > requested quantity; BLOCKED always has entitlement 0', async () => {
  const rng = mulberry32(0x1004);
  let admitted = 0;
  let blocked = 0;
  for (let i = 0; i < CASES; i++) {
    const c = generateStorageCase(rng);
    const res = await runStorageCase(c, i);
    await sampleVerify(res, i);
    if (res.decision.decision === 'ADMIT_WITH_LIMIT') {
      admitted++;
      assert.ok(res.decision.capacity.admitted_maximum <= c.quantity);
    } else {
      blocked++;
      assert.equal(res.decision.decision, 'BLOCKED');
      assert.equal(res.decision.capacity.admitted_maximum, 0);
    }
  }
  assert.ok(admitted > 0 && blocked > 0, 'expected both admitted and blocked storage-shift cases');
});

function generateHoldbackCase(rng, { forceFault = false } = {}) {
  const siteKey = 'SITE-PROP-1';
  const nEntries = randInt(rng, 1, 3);
  const held = [];
  for (let j = 0; j < nEntries; j++) {
    held.push({
      readiness_id: `claim-${j + 1}`,
      site_key: siteKey,
      period_start: '2026-03-01T00:00:00Z',
      period_end: '2026-03-31T23:59:59Z',
      liquid_spk: randInt(rng, 0, 500),
      held_spk: randInt(rng, 1, 100),
      deadline: randBool(rng, 0.85) ? '2026-06-01T00:00:00Z' : '2026-03-15T00:00:00Z',
    });
  }
  const liquidSum = held.reduce((sum, e) => sum + e.liquid_spk, 0);
  const heldSum = held.reduce((sum, e) => sum + e.held_spk, 0);
  let readings = held.map((e) => {
    const frac = randBool(rng, 0.3) ? 0.5 : 0;
    return {
      readiness_id: e.readiness_id,
      period_start: e.period_start,
      period_end: e.period_end,
      generation_kwh: Math.max(0, e.liquid_spk + e.held_spk + randInt(rng, -50, 50) + frac),
    };
  });
  let authenticated = randBool(rng, 0.85);
  let stmtSite = siteKey;
  const periodEnd = randBool(rng, 0.85) ? '2026-12-31T23:59:59Z' : '2026-03-15T00:00:00Z';

  if (forceFault) {
    authenticated = true;
    const faultMode = randInt(rng, 0, 3);
    if (faultMode === 0) authenticated = false;
    else if (faultMode === 1) readings = [...readings, { readiness_id: 'claim-missing', period_start: '2026-03-01T00:00:00Z', period_end: '2026-03-31T23:59:59Z', generation_kwh: 100 }];
    else if (faultMode === 2) readings = [...readings, { ...readings[0] }];
    else stmtSite = 'OTHER-SITE';
  }

  const quantity = Math.max(1, randInt(rng, 1, Math.max(1, heldSum + 10)));
  return {
    siteKey,
    stmtSite,
    held,
    liquidSum,
    heldSum,
    readings,
    authenticated,
    periodEnd,
    quantity,
  };
}

async function runHoldbackCase(c, index) {
  return evaluateApplication({
    registry: energyClaimRegistry,
    policy: holdbackPolicy(),
    evidence: evidenceFor('holdback-reconciliation', {
      eventId: `prop:holdback:${index}`,
      subject: `site:${c.siteKey}`,
      facts: {
        statement: {
          authenticated: c.authenticated,
          issuer_id: 'utility-prop',
          site_key: c.stmtSite,
          period_start: '2026-01-01T00:00:00Z',
          period_end: c.periodEnd,
          readings: c.readings,
        },
        held: c.held,
        evaluated_at: AT,
      },
    }),
    request: { subject: `site:${c.siteKey}`, quantity: c.quantity },
    evaluated_at: AT,
  });
}

test('holdback-reconciliation P5: when ADMITTED, each claim has liquid <= floor(reading) and entitlement <= per-claim release cap', async () => {
  const rng = mulberry32(0x2005);
  let admitted = 0;
  for (let i = 0; i < CASES; i++) {
    const c = generateHoldbackCase(rng);
    const res = await runHoldbackCase(c, i);
    await sampleVerify(res, i);
    if (res.decision.decision === 'ADMIT_WITH_LIMIT') {
      admitted++;
      let maxRelease = 0;
      for (let j = 0; j < c.held.length; j++) {
        const verified = Math.floor(c.readings[j].generation_kwh);
        assert.ok(c.held[j].liquid_spk <= verified);
        maxRelease += Math.min(c.held[j].held_spk, verified - c.held[j].liquid_spk);
      }
      assert.ok(res.entitlement <= maxRelease);
      assert.ok(res.decision.capacity.admitted_maximum <= maxRelease);
    }
  }
  assert.ok(admitted > 0, 'expected at least one admitted holdback-reconciliation case');
});

test('holdback-reconciliation P6: entitlement <= sum of held', async () => {
  const rng = mulberry32(0x2006);
  for (let i = 0; i < CASES; i++) {
    const c = generateHoldbackCase(rng);
    const res = await runHoldbackCase(c, i);
    await sampleVerify(res, i);
    assert.ok(res.entitlement <= c.heldSum);
    assert.ok(res.decision.capacity.admitted_maximum <= c.heldSum);
  }
});

test('holdback-reconciliation P7: unauthenticated, missing id, duplicate id, or wrong site is BLOCKED', async () => {
  const rng = mulberry32(0x2007);
  for (let i = 0; i < CASES; i++) {
    const c = generateHoldbackCase(rng, { forceFault: true });
    const res = await runHoldbackCase(c, i);
    await sampleVerify(res, i);
    assert.equal(res.decision.decision, 'BLOCKED');
  }
});

function generateRetirementCase(rng) {
  const matching = pick(rng, ['hourly', 'daily', 'annual']);
  const workloadHour = '2026-03-01T12';
  const energyWh = randInt(rng, 1_000, 30_000);
  const alreadyWh = randBool(rng, 0.85) ? randInt(rng, 0, energyWh) : randInt(rng, energyWh + 1, energyWh + 5_000);
  const nPools = matching === 'hourly' ? 1 : randInt(rng, 1, 4);
  const pools = [];
  const usedPeriods = new Set();

  for (let j = 0; j < nPools; j++) {
    let period;
    if (matching === 'hourly') {
      period = randBool(rng, 0.9) ? workloadHour : '2026-03-01T13';
    } else if (matching === 'daily') {
      do {
        period = randBool(rng, 0.9) ? utcHour(0, randInt(rng, 0, 23)) : utcHour(1, randInt(rng, 0, 23));
      } while (usedPeriods.has(period));
    } else {
      do {
        const month = randBool(rng, 0.9) ? 3 : 4;
        const day = randInt(rng, 1, 28);
        const hour = randInt(rng, 0, 23);
        const year = randBool(rng, 0.92) ? 2026 : 2025;
        period = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}`;
      } while (usedPeriods.has(period));
    }
    usedPeriods.add(period);
    const backedWh = randInt(rng, 500, 20_000);
    const coveredWh = randBool(rng, 0.88) ? randInt(rng, 0, backedWh) : backedWh + randInt(rng, 1, 2_000);
    pools.push({ period, backed_wh: backedWh, covered_wh: coveredWh });
  }

  const spkBurned = randInt(rng, 1, 25);
  const quantity = randBool(rng, 0.85) ? spkBurned : randInt(rng, 1, 25);

  return {
    matching,
    workloadHour,
    energyWh,
    alreadyWh,
    pools,
    spkBurned,
    quantity,
  };
}

test('clean-compute-retirement P8: ADMITTED never covers more Wh than pools have uncovered or workload remaining energy', async () => {
  const rng = mulberry32(0x3008);
  let admitted = 0;
  for (let i = 0; i < CASES; i++) {
    const c = generateRetirementCase(rng);
    const res = await evaluateApplication({
      registry: energyClaimRegistry,
      policy: retirementPolicy({ matching: c.matching }),
      evidence: evidenceFor('clean-compute-retirement', {
        eventId: `prop:retire:${i}`,
        subject: 'compute:prop-cluster',
        facts: {
          workload: {
            facility: 'prop-cluster',
            hour: c.workloadHour,
            energy_wh: c.energyWh,
            record_id: `rec-${i}`,
          },
          spk_burned: c.spkBurned,
          pools: c.pools,
          record_covered_wh: c.alreadyWh,
        },
      }),
      request: { subject: 'compute:prop-cluster', quantity: c.quantity },
      evaluated_at: AT,
    });
    await sampleVerify(res, i);

    if (res.decision.decision === 'ADMIT_WITH_LIMIT') {
      admitted++;
      const uncoveredPoolWh = c.pools.reduce((sum, p) => sum + (p.backed_wh - p.covered_wh), 0);
      const remainingWorkloadWh = c.energyWh - c.alreadyWh;
      assert.ok(res.entitlement * 1000 <= uncoveredPoolWh);
      assert.ok(res.decision.capacity.admitted_maximum * 1000 <= uncoveredPoolWh);
      assert.ok(res.entitlement * 1000 <= remainingWorkloadWh);
      assert.ok(res.decision.capacity.admitted_maximum * 1000 <= remainingWorkloadWh);
    }
  }
  assert.ok(admitted > 0, 'expected at least one admitted clean-compute-retirement case');
});
