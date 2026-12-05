#!/usr/bin/env node
/**
 * Holdback economics simulation (research).
 *
 * Compares three SPK minting rules at evidence level 2 (after an authenticated utility record check
 * requiring |claim / record - 1| <= recordTolerance; claims outside tolerance mint nothing):
 * - OLD: mints floor(proven * 952380 / 1e6); remaining 4.762% is permanently destroyed.
 * - NEW_QUARTERLY: mints liquid = floor(proven * 952380 / 1e6) and holds the remainder;
 *        reconciles 3 monthly claims per quarterly statement:
 *        release = min(held_sum, max(0, floor(verified_quarter) - liquid_sum)),
 *        or forfeits if verified_quarter < liquid_sum or no statement arrives.
 * - NEW_PER_CLAIM: reconciles each monthly claim against its own reading in the quarterly statement:
 *        release_i = min(held_i, max(0, floor(reading_i) - liquid_i)),
 *        over-issuance judged per claim (reading_i < liquid_i).
 *
 * Compares three flagging policies under both NEW variants (forfeiture unchanged; flags only):
 * - STRICT: flag on any over-issued quarter or any missing statement.
 * - TOLERANT: flag only when over-issued > 2% or 2 consecutive missing statements (plus under
 *             NEW_PER_CLAIM, cumulative bias sum(liquid) > sum(verified) * 1.005 over last 12
 *             reconciled claims, minimum 3).
 * - REPEAT: flag only when over-issued in 2 of the last 4 quarters or 2 consecutive missing statements.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIQUID_NUMERATOR = 952380;
const LIQUID_DENOMINATOR = 1e6;
const TRUE_MEAN_KWH = 400;
const TRUE_REL_SD = 0.25;
const UTILITY_METER_SD = 0.005;
const DEFAULT_RECORD_TOLERANCE = 0.02;
const QUARTER_MONTHS = 3;
const TOLERANT_OVERISSUANCE_FACTOR = 1.02;
const CUMULATIVE_BIAS_WINDOW_CLAIMS = 12;
const CUMULATIVE_BIAS_MIN_CLAIMS = 3;
const CUMULATIVE_BIAS_FACTOR = 1.005;
const REPEAT_WINDOW_QUARTERS = 4;
const REPEAT_OVERISSUED_THRESHOLD = 2;
const CONSECUTIVE_MISSING_THRESHOLD = 2;

export const RULES = Object.freeze(['OLD', 'NEW_QUARTERLY', 'NEW_PER_CLAIM']);
export const FLAG_POLICIES = Object.freeze(['STRICT', 'TOLERANT', 'REPEAT']);

export const SCENARIO_GRID = Object.freeze({
  meterSdPct: [0.5, 2, 5],
  inflation: [0, 0.015, 0.05, 0.10],
  statementArrival: [0.95, 1.0],
  recordTolerance: [0.02, 0.05],
});

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * @param {number} seed
 * @returns {() => number}
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Standard normal sample via Box-Muller transform.
 * @param {() => number} rng
 * @returns {number}
 */
function sampleNormal(rng) {
  let u1 = rng();
  while (u1 <= 1e-12) {
    u1 = rng();
  }
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Lognormal sample with given mean and relative standard deviation.
 * @param {() => number} rng
 * @param {number} mean
 * @param {number} relSd
 * @returns {number}
 */
function sampleLognormal(rng, mean, relSd) {
  const sigma2 = Math.log(1 + relSd * relSd);
  const sigma = Math.sqrt(sigma2);
  const mu = Math.log(mean) - 0.5 * sigma2;
  return Math.exp(mu + sigma * sampleNormal(rng));
}

/**
 * Deterministically allocate a quarterly release across claims in proportion to held amounts.
 * @param {number[]} heldList
 * @param {number} release
 * @returns {number[]}
 */
function allocateRelease(heldList, release) {
  const allocations = new Array(heldList.length).fill(0);
  if (release <= 0) {
    return allocations;
  }
  const heldSum = heldList.reduce((acc, h) => acc + h, 0);
  if (heldSum <= 0) {
    return allocations;
  }
  let assigned = 0;
  for (let i = 0; i < heldList.length; i += 1) {
    const share = Math.floor((release * heldList[i]) / heldSum);
    allocations[i] = Math.min(heldList[i], share);
    assigned += allocations[i];
  }
  let remainder = release - assigned;
  for (let i = 0; i < heldList.length && remainder > 0; i += 1) {
    if (allocations[i] < heldList[i]) {
      allocations[i] += 1;
      remainder -= 1;
    }
  }
  return allocations;
}

function createRuleAccumulator() {
  return {
    honestClaims: 0,
    honestMintedClaims: 0,
    honestIssued: 0,
    honestUnbacked: 0,
    inflatingClaims: 0,
    inflatingMintedClaims: 0,
    inflatingIssued: 0,
    inflatingUnbacked: 0,
    forfeited: 0,
  };
}

function recordClaim(acc, isHonest, minted, trueKwh, issued) {
  const unbacked = Math.max(0, issued - trueKwh);
  if (isHonest) {
    acc.honestClaims += 1;
    if (minted) {
      acc.honestMintedClaims += 1;
    }
    acc.honestIssued += issued;
    acc.honestUnbacked += unbacked;
  } else {
    acc.inflatingClaims += 1;
    if (minted) {
      acc.inflatingMintedClaims += 1;
    }
    acc.inflatingIssued += issued;
    acc.inflatingUnbacked += unbacked;
  }
}

function createFlagTracker({ enableCumulativeBias = false } = {}) {
  let consecutiveMissing = 0;
  const overIssuedWindow = [];
  const reconciledClaimsWindow = [];
  const flagged = { STRICT: false, TOLERANT: false, REPEAT: false };

  return {
    recordReconciledClaim(liquid, verified) {
      if (!enableCumulativeBias) {
        return;
      }
      reconciledClaimsWindow.push({ liquid, verified });
      if (reconciledClaimsWindow.length > CUMULATIVE_BIAS_WINDOW_CLAIMS) {
        reconciledClaimsWindow.shift();
      }
      if (reconciledClaimsWindow.length >= CUMULATIVE_BIAS_MIN_CLAIMS) {
        let sumLiquid = 0;
        let sumVerified = 0;
        for (const item of reconciledClaimsWindow) {
          sumLiquid += item.liquid;
          sumVerified += item.verified;
        }
        if (sumLiquid > sumVerified * CUMULATIVE_BIAS_FACTOR) {
          flagged.TOLERANT = true;
        }
      }
    },
    recordQuarter(statementArrived, overIssuedAny, overIssuedTolerant) {
      if (statementArrived) {
        consecutiveMissing = 0;
      } else {
        consecutiveMissing += 1;
      }

      overIssuedWindow.push(overIssuedAny);
      if (overIssuedWindow.length > REPEAT_WINDOW_QUARTERS) {
        overIssuedWindow.shift();
      }
      const overIssuedLast4Count = overIssuedWindow.reduce((acc, v) => acc + (v ? 1 : 0), 0);

      if (!statementArrived || overIssuedAny) {
        flagged.STRICT = true;
      }
      if (consecutiveMissing >= CONSECUTIVE_MISSING_THRESHOLD || overIssuedTolerant) {
        flagged.TOLERANT = true;
      }
      if (
        consecutiveMissing >= CONSECUTIVE_MISSING_THRESHOLD ||
        overIssuedLast4Count >= REPEAT_OVERISSUED_THRESHOLD
      ) {
        flagged.REPEAT = true;
      }
    },
    getFlagged() {
      return flagged;
    },
  };
}

function createFlagCounts() {
  return {
    honest: { STRICT: 0, TOLERANT: 0, REPEAT: 0 },
    inflating: { STRICT: 0, TOLERANT: 0, REPEAT: 0 },
  };
}

function recordProducerFlags(counts, isHonest, flagged) {
  for (const policy of FLAG_POLICIES) {
    if (flagged[policy]) {
      if (isHonest) {
        counts.honest[policy] += 1;
      } else {
        counts.inflating[policy] += 1;
      }
    }
  }
}

function summarizePolicies(counts, producers, honestCount, inflatingCount) {
  const policies = {};
  for (const policy of FLAG_POLICIES) {
    const hFlag = counts.honest[policy];
    const iFlag = counts.inflating[policy];
    policies[policy] = {
      flaggedShare: producers > 0 ? (hFlag + iFlag) / producers : 0,
      honestFlaggedShare: honestCount > 0 ? hFlag / honestCount : 0,
      inflatingFlaggedShare: inflatingCount > 0 ? iFlag / inflatingCount : 0,
    };
  }
  return policies;
}

function summarizeRule(acc, honestTrue, inflatingTrue, policies) {
  const totalTrue = honestTrue + inflatingTrue;
  const totalUnbacked = acc.honestUnbacked + acc.inflatingUnbacked;
  const honestSpkPerTrueKwh = honestTrue > 0 ? acc.honestIssued / honestTrue : 0;
  const inflatingSpkPerTrueKwh = inflatingTrue > 0 ? acc.inflatingIssued / inflatingTrue : 0;
  const honestMintShare = acc.honestClaims > 0 ? acc.honestMintedClaims / acc.honestClaims : 0;
  const inflatingMintShare =
    acc.inflatingClaims > 0 ? acc.inflatingMintedClaims / acc.inflatingClaims : 0;
  const unbackedSpkPerTrueKwh = totalTrue > 0 ? totalUnbacked / totalTrue : 0;
  const honestUnbackedSpkPerTrueKwh = honestTrue > 0 ? acc.honestUnbacked / honestTrue : 0;
  const inflatingUnbackedSpkPerTrueKwh = inflatingTrue > 0 ? acc.inflatingUnbacked / inflatingTrue : 0;
  const honestLossVsFullValue = Math.max(0, 1 - honestSpkPerTrueKwh);

  const summary = {
    honestSpkPerTrueKwh,
    inflatingSpkPerTrueKwh,
    honestMintShare,
    inflatingMintShare,
    unbackedSpkPerTrueKwh,
    honestUnbackedSpkPerTrueKwh,
    inflatingUnbackedSpkPerTrueKwh,
    forfeitedSpk: acc.forfeited,
    honestLossVsFullValue,
  };
  if (policies) {
    summary.policies = policies;
  }
  return summary;
}

/**
 * Simulate holdback economics under OLD, NEW_QUARTERLY, and NEW_PER_CLAIM rules.
 */
export function simulate({
  seed = 1,
  producers = 200,
  months = 24,
  honestShare = 0.8,
  inflation = 0.05,
  meterSdPct = 2,
  statementArrival = 0.95,
  recordTolerance = DEFAULT_RECORD_TOLERANCE,
} = {}) {
  if (!Number.isInteger(producers) || producers < 1) {
    throw new Error('producers must be a positive integer');
  }
  if (!Number.isInteger(months) || months < 1) {
    throw new Error('months must be a positive integer');
  }
  if (honestShare < 0 || honestShare > 1) {
    throw new Error('honestShare must be in [0, 1]');
  }
  if (inflation < 0 || meterSdPct < 0) {
    throw new Error('inflation and meterSdPct must be non-negative');
  }
  if (statementArrival < 0 || statementArrival > 1) {
    throw new Error('statementArrival must be in [0, 1]');
  }
  if (recordTolerance < 0) {
    throw new Error('recordTolerance must be non-negative');
  }

  const rng = mulberry32(seed);
  let honestCount;
  if (honestShare <= 0) {
    honestCount = 0;
  } else if (honestShare >= 1) {
    honestCount = producers;
  } else if (producers === 1) {
    honestCount = rng() < honestShare ? 1 : 0;
  } else {
    honestCount = Math.max(1, Math.min(producers - 1, Math.round(producers * honestShare)));
  }
  const inflatingCount = producers - honestCount;

  let honestTrue = 0;
  let inflatingTrue = 0;

  const oldAcc = createRuleAccumulator();
  const quarterlyAcc = createRuleAccumulator();
  const perClaimAcc = createRuleAccumulator();

  const quarterlyFlagCounts = createFlagCounts();
  const perClaimFlagCounts = createFlagCounts();

  for (let p = 0; p < producers; p += 1) {
    const isHonest = p < honestCount;
    const quarterlyTracker = createFlagTracker();
    const perClaimTracker = createFlagTracker({ enableCumulativeBias: true });

    for (let qStart = 0; qStart < months; qStart += QUARTER_MONTHS) {
      const qEnd = Math.min(months, qStart + QUARTER_MONTHS);
      const claims = [];
      let trueQuarter = 0;
      let provenSum = 0;
      let liquidSum = 0;
      let heldSum = 0;

      for (let m = qStart; m < qEnd; m += 1) {
        const trueKwh = sampleLognormal(rng, TRUE_MEAN_KWH, TRUE_REL_SD);
        const record = Math.max(0, trueKwh * (1 + sampleNormal(rng) * UTILITY_METER_SD));

        let claim = 0;
        if (isHonest) {
          const meterError = sampleNormal(rng) * (meterSdPct / 100);
          claim = Math.max(0, trueKwh * (1 + meterError));
        } else {
          claim = Math.max(0, trueKwh * (1 + inflation));
        }

        const passesCheck = record > 0 && Math.abs(claim / record - 1) <= recordTolerance;
        const proven = passesCheck ? Math.floor(claim) : 0;
        const liquid = proven > 0 ? Math.floor((proven * LIQUID_NUMERATOR) / LIQUID_DENOMINATOR) : 0;
        const held = proven - liquid;

        claims.push({ trueKwh, record, passesCheck, proven, liquid, held });
        trueQuarter += trueKwh;
        provenSum += proven;
        liquidSum += liquid;
        heldSum += held;
      }

      const statementArrived = rng() < statementArrival;
      const verifiedQuarter = statementArrived
        ? Math.max(0, trueQuarter * (1 + sampleNormal(rng) * UTILITY_METER_SD))
        : 0;
      const readings = claims.map((c) => (statementArrived ? c.record : 0));

      // OLD rule: liquid is issued; held is permanently destroyed.
      oldAcc.forfeited += heldSum;

      // NEW_QUARTERLY rule: reconcile 3 monthly claims together against the quarterly statement.
      let qRelease = 0;
      if (provenSum > 0 && statementArrived && verifiedQuarter >= liquidSum) {
        qRelease = Math.min(heldSum, Math.max(0, Math.floor(verifiedQuarter) - liquidSum));
      }
      quarterlyAcc.forfeited += heldSum - qRelease;
      const qReleases = allocateRelease(
        claims.map((c) => c.held),
        qRelease
      );
      const qOverIssuedAny = statementArrived && verifiedQuarter < liquidSum;
      const qOverIssued2Pct =
        statementArrived && liquidSum > verifiedQuarter * TOLERANT_OVERISSUANCE_FACTOR;
      quarterlyTracker.recordQuarter(statementArrived, qOverIssuedAny, qOverIssued2Pct);

      // NEW_PER_CLAIM rule: reconcile each claim against its own reading in the quarterly statement.
      let pcOverIssuedAny = false;
      let pcOverIssued2Pct = false;
      const pcReleases = new Array(claims.length).fill(0);
      for (let i = 0; i < claims.length; i += 1) {
        const { proven, liquid, held } = claims[i];
        const reading = readings[i];
        let release = 0;
        if (proven > 0 && statementArrived) {
          release = Math.min(held, Math.max(0, Math.floor(reading) - liquid));
          if (reading < liquid) {
            pcOverIssuedAny = true;
          }
          if (liquid > reading * TOLERANT_OVERISSUANCE_FACTOR) {
            pcOverIssued2Pct = true;
          }
          perClaimTracker.recordReconciledClaim(liquid, reading);
        }
        pcReleases[i] = release;
        perClaimAcc.forfeited += held - release;
      }
      perClaimTracker.recordQuarter(statementArrived, pcOverIssuedAny, pcOverIssued2Pct);

      for (let i = 0; i < claims.length; i += 1) {
        const { trueKwh, passesCheck, liquid } = claims[i];
        if (isHonest) {
          honestTrue += trueKwh;
        } else {
          inflatingTrue += trueKwh;
        }
        recordClaim(oldAcc, isHonest, passesCheck, trueKwh, liquid);
        recordClaim(quarterlyAcc, isHonest, passesCheck, trueKwh, liquid + qReleases[i]);
        recordClaim(perClaimAcc, isHonest, passesCheck, trueKwh, liquid + pcReleases[i]);
      }
    }

    recordProducerFlags(quarterlyFlagCounts, isHonest, quarterlyTracker.getFlagged());
    recordProducerFlags(perClaimFlagCounts, isHonest, perClaimTracker.getFlagged());
  }

  return {
    params: {
      seed,
      producers,
      months,
      honestShare,
      inflation,
      meterSdPct,
      statementArrival,
      recordTolerance,
    },
    OLD: summarizeRule(oldAcc, honestTrue, inflatingTrue),
    NEW_QUARTERLY: summarizeRule(
      quarterlyAcc,
      honestTrue,
      inflatingTrue,
      summarizePolicies(quarterlyFlagCounts, producers, honestCount, inflatingCount)
    ),
    NEW_PER_CLAIM: summarizeRule(
      perClaimAcc,
      honestTrue,
      inflatingTrue,
      summarizePolicies(perClaimFlagCounts, producers, honestCount, inflatingCount)
    ),
  };
}

/**
 * Run the scenario grid over meterSdPct, inflation, statementArrival, and recordTolerance.
 */
export function runScenarios({
  seed = 1,
  producers = 200,
  months = 24,
  honestShare = 0.8,
} = {}) {
  const scenarios = [];
  for (const meterSdPct of SCENARIO_GRID.meterSdPct) {
    for (const inflation of SCENARIO_GRID.inflation) {
      for (const statementArrival of SCENARIO_GRID.statementArrival) {
        for (const recordTolerance of SCENARIO_GRID.recordTolerance) {
          scenarios.push(
            simulate({
              seed,
              producers,
              months,
              honestShare,
              inflation,
              meterSdPct,
              statementArrival,
              recordTolerance,
            })
          );
        }
      }
    }
  }

  return {
    schema: 'policylab.holdback_economics_sim.v2',
    params: { seed, producers, months, honestShare },
    grid: {
      meterSdPct: [...SCENARIO_GRID.meterSdPct],
      inflation: [...SCENARIO_GRID.inflation],
      statementArrival: [...SCENARIO_GRID.statementArrival],
      recordTolerance: [...SCENARIO_GRID.recordTolerance],
    },
    rules: [...RULES],
    policies: [...FLAG_POLICIES],
    scenarios,
  };
}

function formatSummary(results) {
  const lines = [
    `Holdback economics simulation (${results.scenarios.length} scenarios x ${RULES.length} rules, producers=${results.params.producers}, months=${results.params.months}, seed=${results.params.seed})`,
  ];
  for (const cell of results.scenarios) {
    const { meterSdPct, inflation, statementArrival, recordTolerance } = cell.params;
    for (const ruleName of RULES) {
      const r = cell[ruleName];
      const tol = r.policies?.TOLERANT;
      const flagH = tol ? `${(tol.honestFlaggedShare * 100).toFixed(1)}%` : '-';
      const flagI = tol ? `${(tol.inflatingFlaggedShare * 100).toFixed(1)}%` : '-';
      lines.push(
        `sd=${meterSdPct}% inf=${(inflation * 100).toFixed(1)}% arr=${statementArrival} tol=${(recordTolerance * 100).toFixed(0)}% ${ruleName}: ` +
        `hon=${r.honestSpkPerTrueKwh.toFixed(4)} ` +
        `inf=${r.inflatingSpkPerTrueKwh.toFixed(4)} ` +
        `mintH=${(r.honestMintShare * 100).toFixed(1)}% ` +
        `mintI=${(r.inflatingMintShare * 100).toFixed(1)}% ` +
        `unb=${r.unbackedSpkPerTrueKwh.toFixed(4)} ` +
        `tolFlagH=${flagH} tolFlagI=${flagI}`
      );
    }
  }
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let outDir = null;
  if (args.length === 2 && args[0] === '--out') {
    outDir = path.resolve(args[1]);
  } else if (args.length !== 0) {
    throw new Error('Usage: node scripts/holdback_economics_sim.mjs [--out DIR]');
  }

  const results = runScenarios();
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    const outPath = path.join(outDir, 'RESULTS.json');
    await writeFile(outPath, JSON.stringify(results, null, 2) + '\n', 'utf8');
  }
  console.log(formatSummary(results));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.stack || String(err));
    process.exitCode = 1;
  });
}
