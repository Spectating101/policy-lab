import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  RULES,
  FLAG_POLICIES,
  simulate,
  runScenarios,
} from '../scripts/holdback_economics_sim.mjs';

function assertFiniteNonNegativeMetrics(metrics, label) {
  for (const [key, value] of Object.entries(metrics)) {
    if (key === 'policies') {
      continue;
    }
    assert.equal(typeof value, 'number', `${label}.${key} must be a number`);
    assert.ok(Number.isFinite(value), `${label}.${key} must be finite`);
    assert.ok(value >= 0, `${label}.${key} must be non-negative`);
  }
  if (metrics.policies) {
    for (const policy of FLAG_POLICIES) {
      const policyMetrics = metrics.policies[policy];
      assert.ok(policyMetrics, `${label}.policies.${policy} must exist`);
      for (const [key, value] of Object.entries(policyMetrics)) {
        assert.equal(typeof value, 'number', `${label}.policies.${policy}.${key} must be a number`);
        assert.ok(Number.isFinite(value), `${label}.policies.${policy}.${key} must be finite`);
        assert.ok(value >= 0 && value <= 1, `${label}.policies.${policy}.${key} must be in [0, 1]`);
      }
    }
  }
}

test('determinism: same seed produces identical simulation and scenario grid results', () => {
  const a = simulate({ seed: 12345, producers: 40, months: 12 });
  const b = simulate({ seed: 12345, producers: 40, months: 12 });
  assert.deepEqual(a, b);

  const gridA = runScenarios({ seed: 99, producers: 20, months: 12 });
  const gridB = runScenarios({ seed: 99, producers: 20, months: 12 });
  assert.deepEqual(gridA, gridB);
});

test('with statementArrival 1 and meterSdPct 0.5 honest producers under NEW variants receive more SPK per true kWh than under OLD', () => {
  const result = simulate({
    seed: 7,
    producers: 50,
    months: 12,
    honestShare: 0.8,
    inflation: 0.05,
    meterSdPct: 0.5,
    statementArrival: 1,
  });
  for (const rule of ['NEW_QUARTERLY', 'NEW_PER_CLAIM']) {
    assert.ok(
      result[rule].honestSpkPerTrueKwh > result.OLD.honestSpkPerTrueKwh,
      `expected ${rule} (${result[rule].honestSpkPerTrueKwh}) > OLD (${result.OLD.honestSpkPerTrueKwh})`
    );
    assert.ok(result[rule].honestLossVsFullValue < result.OLD.honestLossVsFullValue);
  }
});

test('all quantities across the scenario grid and all flag policies are finite and non-negative', () => {
  const grid = runScenarios({ seed: 42, producers: 50, months: 12, honestShare: 0.8 });
  assert.equal(grid.scenarios.length, 48);
  assert.deepEqual(grid.rules, [...RULES]);

  for (const cell of grid.scenarios) {
    assertFiniteNonNegativeMetrics(cell.OLD, 'OLD');
    assert.ok(cell.OLD.honestMintShare >= 0 && cell.OLD.honestMintShare <= 1);
    assert.ok(cell.OLD.inflatingMintShare >= 0 && cell.OLD.inflatingMintShare <= 1);
    for (const rule of ['NEW_QUARTERLY', 'NEW_PER_CLAIM']) {
      assertFiniteNonNegativeMetrics(cell[rule], rule);
      assert.deepEqual(Object.keys(cell[rule].policies), [...FLAG_POLICIES]);
    }
  }
});

test('NEW_PER_CLAIM per-claim unbacked never exceeds OLD by more than utility meter noise (0.002) across the grid', () => {
  const grid = runScenarios({ seed: 42, producers: 50, months: 12, honestShare: 0.8 });
  for (const cell of grid.scenarios) {
    assert.ok(
      cell.NEW_PER_CLAIM.unbackedSpkPerTrueKwh <= cell.OLD.unbackedSpkPerTrueKwh + 0.002,
      `expected NEW_PER_CLAIM unbacked (${cell.NEW_PER_CLAIM.unbackedSpkPerTrueKwh}) <= OLD (${cell.OLD.unbackedSpkPerTrueKwh}) + 0.002 at ${JSON.stringify(cell.params)}`
    );
  }
});

test('NEW_PER_CLAIM honest SPK per true kWh exceeds OLD when statementArrival >= 0.95', () => {
  const grid = runScenarios({ seed: 42, producers: 50, months: 12, honestShare: 0.8 });
  const highArrivalCells = grid.scenarios.filter((c) => c.params.statementArrival >= 0.95);
  assert.ok(highArrivalCells.length > 0);
  for (const cell of highArrivalCells) {
    assert.ok(
      cell.NEW_PER_CLAIM.honestSpkPerTrueKwh > cell.OLD.honestSpkPerTrueKwh,
      `expected NEW_PER_CLAIM honest (${cell.NEW_PER_CLAIM.honestSpkPerTrueKwh}) > OLD (${cell.OLD.honestSpkPerTrueKwh}) at ${JSON.stringify(cell.params)}`
    );
  }
});

test('with inflation 0.10, NEW_PER_CLAIM inflating SPK per true kWh <= NEW_QUARTERLY', () => {
  const result = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0.10,
    meterSdPct: 2,
    statementArrival: 0.95,
  });
  assert.ok(
    result.NEW_PER_CLAIM.inflatingSpkPerTrueKwh <= result.NEW_QUARTERLY.inflatingSpkPerTrueKwh,
    `expected NEW_PER_CLAIM inflating (${result.NEW_PER_CLAIM.inflatingSpkPerTrueKwh}) <= NEW_QUARTERLY (${result.NEW_QUARTERLY.inflatingSpkPerTrueKwh})`
  );
});

test('with inflation 0, meterSdPct 0.5, and statementArrival 1, TOLERANT flags fewer than 5% of honest producers', () => {
  const result = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0,
    meterSdPct: 0.5,
    statementArrival: 1,
  });
  for (const rule of ['NEW_QUARTERLY', 'NEW_PER_CLAIM']) {
    assert.ok(
      result[rule].policies.TOLERANT.honestFlaggedShare < 0.05,
      `expected ${rule} TOLERANT honestFlaggedShare < 0.05, got ${result[rule].policies.TOLERANT.honestFlaggedShare}`
    );
  }
});

test('with recordTolerance 0.02 and meterSdPct 5, NEW_PER_CLAIM TOLERANT flags fewer than 10% of honest producers', () => {
  const result = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0.05,
    meterSdPct: 5,
    statementArrival: 0.95,
    recordTolerance: 0.02,
  });
  assert.ok(
    result.NEW_PER_CLAIM.policies.TOLERANT.honestFlaggedShare < 0.10,
    `expected NEW_PER_CLAIM TOLERANT honestFlaggedShare < 0.10, got ${result.NEW_PER_CLAIM.policies.TOLERANT.honestFlaggedShare}`
  );
});

test('with inflation 0.015 (under recordTolerance 0.02), inflating claims mint and NEW_PER_CLAIM caps inflating payout at verified energy', () => {
  const result = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0.015,
    meterSdPct: 2,
    statementArrival: 0.95,
    recordTolerance: 0.02,
  });
  assert.ok(
    result.NEW_PER_CLAIM.inflatingMintShare > 0.7,
    `expected most 1.5% inflating claims to pass 2% record check, got ${result.NEW_PER_CLAIM.inflatingMintShare}`
  );
  assert.ok(
    result.NEW_PER_CLAIM.inflatingSpkPerTrueKwh <= result.NEW_QUARTERLY.inflatingSpkPerTrueKwh,
    `expected NEW_PER_CLAIM inflating (${result.NEW_PER_CLAIM.inflatingSpkPerTrueKwh}) <= NEW_QUARTERLY (${result.NEW_QUARTERLY.inflatingSpkPerTrueKwh})`
  );
  assert.ok(
    result.NEW_PER_CLAIM.inflatingUnbackedSpkPerTrueKwh <= result.OLD.inflatingUnbackedSpkPerTrueKwh + 0.002,
    `expected NEW_PER_CLAIM inflating unbacked (${result.NEW_PER_CLAIM.inflatingUnbackedSpkPerTrueKwh}) <= OLD (${result.OLD.inflatingUnbackedSpkPerTrueKwh}) + 0.002`
  );

  const atHoldbackBoundary = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0.05,
    meterSdPct: 2,
    statementArrival: 0.95,
    recordTolerance: 0.05,
  });
  assert.ok(
    atHoldbackBoundary.NEW_PER_CLAIM.inflatingSpkPerTrueKwh <= atHoldbackBoundary.OLD.inflatingSpkPerTrueKwh + 0.01,
    `expected NEW_PER_CLAIM inflating (${atHoldbackBoundary.NEW_PER_CLAIM.inflatingSpkPerTrueKwh}) <= OLD (${atHoldbackBoundary.OLD.inflatingSpkPerTrueKwh}) + 0.01 at 5% inflation`
  );
});

test('with inflation 0.10 at recordTolerance 0.02, inflating claims are blocked at the record check; when allowed through, TOLERANT flags more inflating than honest producers', () => {
  const blocked = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0.10,
    meterSdPct: 2,
    statementArrival: 0.95,
    recordTolerance: 0.02,
  });
  assert.equal(blocked.NEW_PER_CLAIM.inflatingMintShare, 0);
  assert.equal(blocked.NEW_PER_CLAIM.inflatingSpkPerTrueKwh, 0);

  const subtle = simulate({
    seed: 1,
    producers: 200,
    months: 24,
    honestShare: 0.8,
    inflation: 0.06,
    meterSdPct: 2,
    statementArrival: 0.95,
    recordTolerance: 0.10,
  });
  const subtleTolerant = subtle.NEW_PER_CLAIM.policies.TOLERANT;
  assert.ok(
    subtleTolerant.inflatingFlaggedShare > subtleTolerant.honestFlaggedShare,
    `expected cumulative-bias TOLERANT inflatingFlaggedShare (${subtleTolerant.inflatingFlaggedShare}) > honestFlaggedShare (${subtleTolerant.honestFlaggedShare})`
  );
});

test('small run (20 producers, 12 months) finishes in under 2 seconds', () => {
  const start = performance.now();
  const result = simulate({ seed: 1, producers: 20, months: 12 });
  const elapsedMs = performance.now() - start;
  assert.ok(elapsedMs < 2000, `expected < 2000ms, took ${elapsedMs.toFixed(2)}ms`);
  assertFiniteNonNegativeMetrics(result.OLD, 'OLD');
  assertFiniteNonNegativeMetrics(result.NEW_QUARTERLY, 'NEW_QUARTERLY');
  assertFiniteNonNegativeMetrics(result.NEW_PER_CLAIM, 'NEW_PER_CLAIM');
});

test('CLI prints summary without --out and writes RESULTS.json with --out', async () => {
  const printOnly = spawnSync(
    process.execPath,
    ['scripts/holdback_economics_sim.mjs'],
    { cwd: process.cwd(), encoding: 'utf8', timeout: 10000 }
  );
  assert.equal(printOnly.status, 0, printOnly.stderr);
  assert.match(printOnly.stdout, /Holdback economics simulation \(48 scenarios x 3 rules/);
  assert.match(printOnly.stdout, /OLD:/);
  assert.match(printOnly.stdout, /NEW_QUARTERLY:/);
  assert.match(printOnly.stdout, /NEW_PER_CLAIM:/);
  assert.match(printOnly.stdout, /mintH=/);
  assert.match(printOnly.stdout, /mintI=/);
  assert.match(printOnly.stdout, /tolFlagH=/);

  const tempDir = await mkdtemp(path.join(tmpdir(), 'holdback-sim-'));
  try {
    const withOut = spawnSync(
      process.execPath,
      ['scripts/holdback_economics_sim.mjs', '--out', tempDir],
      { cwd: process.cwd(), encoding: 'utf8', timeout: 10000 }
    );
    assert.equal(withOut.status, 0, withOut.stderr);
    const written = JSON.parse(await readFile(path.join(tempDir, 'RESULTS.json'), 'utf8'));
    assert.equal(written.schema, 'policylab.holdback_economics_sim.v2');
    assert.deepEqual(written.rules, [...RULES]);
    assert.equal(written.scenarios.length, 48);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
