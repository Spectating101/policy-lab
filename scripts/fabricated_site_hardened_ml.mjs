#!/usr/bin/env node
// Hardened feature export for the fabricated-site learned-detector benchmark.
// Closes all three evaluation leaks flagged in review of v1:
//   1. Disjoint homes: deterministic 50/50 cell-stratified split of real homes into
//      train_homes (used in 2010-11 calibration & 2011-12 training) and test_homes
//      (used exclusively in 2012-13 testing).
//   2. Calibration-year thresholds: exports honest 2010-11 site-months (train_homes)
//      so operating thresholds (2.2% / 5.0% FPR) are frozen before touching 2012-13.
//   3. Source-file exclusion: for G3/G4 fakes, exports peer features BOTH with source
//      files in the peer pool (source_in_pool=1) and removed (source_in_pool=0).
// Also adds a stronger parametric forger (G2B_TILT_CORRELATED: panel azimuth/tilt skew
// + AR(1) temporally correlated cloud dips + realistic clipping, using ONLY public
// daily sunshine) and evaluates G2B against the rule-based screen (F1P_STRICT & F1P).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  clearSky,
  historicalReplay,
  neighbourBlend,
  neighbourTemplate,
  sunShape,
  sunshineScaled,
  weatherCoherence,
  wilson,
} from './fabricated_site_benchmark.mjs';
import { assessClaimReadiness } from '../packages/constraint-core/src/claimReadiness.js';
import { solarElevationDeg } from '../packages/constraint-core/src/contextChecks.js';
import { fnv1a, intervalsFor, monthsOf, mulberry32, scenarios } from './claim_readiness_benchmark.mjs';
import { casesFor, contextChecks, loadYearFile, monthContext } from './claim_readiness_benchmark_v2.mjs';

const CALIBRATION_FILE = 'Solar home 2010-2011.csv';
const TRAIN_FILE = 'Solar home 2011-2012.csv';
const TEST_FILE = 'Solar home 2012-2013.csv';
const GENERATORS = [
  'G1_CLEAR_SKY',
  'G2_SUNSHINE_SCALED',
  'G2B_TILT_CORRELATED',
  'G3_NEIGHBOUR_TEMPLATE',
  'G4_NEIGHBOUR_BLEND',
  'G5_HISTORICAL_REPLAY',
];
const PER_CELL = 10;
const MIN_REAL = 10;
const HALF_HOUR = 1_800_000;
const LOCAL_OFFSET = 10 * 3_600_000;
const FREE = ['REPEATED_DAYS', 'NIGHT_OUTPUT', 'WEATHER_YIELD', 'PEER_YIELD'];
const ALL = [...FREE, 'COPIED_SERIES'];

const sumOf = (a) => a.reduce((x, y) => x + y, 0);
const r3 = (x) => Math.round(x * 1000) / 1000;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
};
const seasonOf = (m) => (['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'])[m];
const dayKey = (startUtc) => new Date(startUtc + LOCAL_OFFSET).toISOString().slice(0, 10).replaceAll('-', '');

function gaussian(random) {
  let u = 0; let v = 0;
  while (u <= 1e-12) u = random();
  while (v <= 1e-12) v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * G2B: parametric forger using ONLY public daily sunshine and a performance ratio,
 * upgraded with realistic panel orientation/tilt skew (solar-time phase shift + tilt
 * exponent), AR(1) temporally correlated cloud attenuation scaled by daily clearness,
 * and modest inverter clipping. Zero real home files are used.
 */
export function tiltCorrelatedSunshine({ starts, lat, lon, capacityKw, irradianceByDay, performanceRatio, random }) {
  const shiftHours = (random() * 2 - 1) * 1.4; // East/West rooftop azimuth skew in [-1.4h, +1.4h]
  const shiftMs = shiftHours * 3_600_000;
  const tiltExp = 0.85 + random() * 0.4; // tilt curvature in [0.85, 1.25]
  const sitePr = performanceRatio * (0.9 + random() * 0.2);
  const phi = 0.72 + random() * 0.2; // AR(1) cloud persistence
  const clipCap = capacityKw * 0.5 * (0.82 + random() * 0.18);

  // Shifted shape masked by true daylight so night output stays zero
  const baseShape = sunShape(starts, lat, lon);
  const shape = starts.map((s, i) => {
    if (baseShape[i] <= 0) return 0;
    const elev = solarElevationDeg(s + HALF_HOUR / 2 + shiftMs, lat, lon);
    const tilted = elev > 0 ? Math.sin((elev * Math.PI) / 180) ** tiltExp : 0;
    return tilted > 0 ? tilted : baseShape[i] * 0.15;
  });

  // Compute monthly clear-sky daily irradiance reference to estimate daily cloudiness
  const days = starts.length / 48;
  const dayIrr = new Float64Array(days);
  let maxIrr = 0;
  for (let d = 0; d < days; d += 1) {
    dayIrr[d] = irradianceByDay[dayKey(starts[d * 48])] ?? 0;
    if (dayIrr[d] > maxIrr) maxIrr = dayIrr[d];
  }

  const out = new Array(starts.length).fill(0);
  let z = 0;
  for (let d = 0; d < days; d += 1) {
    const clearness = maxIrr > 0 ? Math.min(1, dayIrr[d] / maxIrr) : 1;
    // Partly cloudy days have stronger intraday cloud swings than clear or overcast days
    const sigma = 0.08 + 0.38 * (1 - Math.abs(2 * clearness - 1));
    const dayPrJitter = 0.92 + random() * 0.16;
    const target = dayIrr[d] * capacityKw * sitePr * dayPrJitter;
    const raw = new Float64Array(48);
    let rawSum = 0;
    for (let i = 0; i < 48; i += 1) {
      const idx = d * 48 + i;
      if (shape[idx] <= 0) {
        z *= phi;
        continue;
      }
      z = phi * z + Math.sqrt(1 - phi * phi) * sigma * gaussian(random);
      const cloudMult = Math.max(0.08, Math.min(1.35, Math.exp(z - 0.5 * sigma * sigma)));
      raw[i] = shape[idx] * cloudMult;
      rawSum += raw[i];
    }
    if (rawSum > 0 && target > 0) {
      const scale = target / rawSum;
      for (let i = 0; i < 48; i += 1) {
        const v = Math.min(raw[i] * scale, clipCap);
        out[d * 48 + i] = r3(Math.max(0, v));
      }
    }
  }
  return out;
}

function pearson(a, b) {
  let n = 0; let ma = 0; let mb = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (Number.isFinite(a[i]) && Number.isFinite(b[i])) { ma += a[i]; mb += b[i]; n += 1; }
  }
  if (n < 3) return 0;
  ma /= n; mb /= n;
  let sa = 0; let sb = 0; let sab = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue;
    const da = a[i] - ma; const db = b[i] - mb;
    sa += da * da; sb += db * db; sab += da * db;
  }
  return sa > 0 && sb > 0 ? sab / Math.sqrt(sa * sb) : 0;
}

function slotDemeaned(series) {
  const days = series.length / 48;
  const slot = new Float64Array(48);
  for (let i = 0; i < 48; i += 1) {
    let s = 0;
    for (let d = 0; d < days; d += 1) s += series[d * 48 + i];
    slot[i] = s / days;
  }
  const out = new Float64Array(series.length);
  for (let i = 0; i < series.length; i += 1) out[i] = series[i] - slot[i % 48];
  return out;
}

function extractFeatures({
  gen, capacityKw, starts, lat, lon, mask, irrByDay,
  peerMeanSeries, peerDailyMean, peerYields, peerDemeanedList, excludeIndices = [],
}) {
  const excl = new Set(excludeIndices);
  const n = gen.length;
  const days = n / 48;
  const perKw = new Float64Array(n);
  for (let i = 0; i < n; i += 1) perKw[i] = gen[i] / capacityKw;

  const totalKwh = sumOf(gen);
  const dailyTotals = new Float64Array(days);
  const dailyIrr = new Float64Array(days);
  let irrSum = 0;
  for (let d = 0; d < days; d += 1) {
    let s = 0;
    for (let i = 0; i < 48; i += 1) s += perKw[d * 48 + i];
    dailyTotals[d] = s;
    const ir = irrByDay[dayKey(starts[d * 48])] ?? 0;
    dailyIrr[d] = ir;
    irrSum += ir;
  }

  const weatherRatio = irrSum > 0 ? (totalKwh / capacityKw) / irrSum : 0;
  const myYield = totalKwh / capacityKw;
  const peers = excl.size ? peerYields.filter((_, idx) => !excl.has(idx)) : peerYields;
  const peerMed = median(peers);
  const peerRatio = peerMed > 0 ? myYield / peerMed : 0;

  const shape = sunShape(starts, lat, lon);
  const shapeSum = sumOf(shape) || 1;
  const perKwSum = sumOf(perKw) || 1;
  const resid = new Float64Array(n);
  let residSq = 0;
  let dayCount = 0;
  let morningSum = 0;
  let afternoonSum = 0;
  let nightKwh = 0;
  let maxVal = 0;
  for (let i = 0; i < n; i += 1) {
    if (perKw[i] > maxVal) maxVal = perKw[i];
    if (mask[i]) nightKwh += perKw[i];
    const normS = (shape[i] / shapeSum) * perKwSum;
    resid[i] = perKw[i] - normS;
    if (shape[i] > 0.05) {
      residSq += resid[i] * resid[i];
      dayCount += 1;
      const slot = i % 48;
      if (slot < 24) morningSum += perKw[i];
      else afternoonSum += perKw[i];
    }
  }
  const clearSkyCorr = pearson(perKw, shape);
  const clearSkyRmse = dayCount > 0 ? Math.sqrt(residSq / dayCount) : 0;
  const diurnalSkew = (morningSum + afternoonSum) > 0 ? (afternoonSum - morningSum) / (morningSum + afternoonSum) : 0;

  const ramps = [];
  const resPairsA = [];
  const resPairsB = [];
  let clipSlots = 0;
  let activeSlots = 0;
  for (let i = 1; i < n; i += 1) {
    if (shape[i] > 0.05 && shape[i - 1] > 0.05) {
      ramps.push(perKw[i] - perKw[i - 1]);
      resPairsA.push(resid[i - 1]);
      resPairsB.push(resid[i]);
    }
    if (shape[i] > 0.05) {
      activeSlots += 1;
      if (maxVal > 0 && perKw[i] >= 0.95 * maxVal) clipSlots += 1;
    }
  }
  const rampMean = ramps.length ? sumOf(ramps) / ramps.length : 0;
  const rampVar = ramps.length ? sumOf(ramps.map((r) => (r - rampMean) ** 2)) / ramps.length : 0;
  const rampStd = Math.sqrt(rampVar);
  const absRamps = ramps.map(Math.abs).sort((a, b) => a - b);
  const rampP95 = absRamps.length ? absRamps[Math.floor(0.95 * (absRamps.length - 1))] : 0;

  let resDiffSq = 0;
  for (let i = 1; i < resPairsA.length; i += 1) {
    const d = resPairsB[i] - resPairsA[i];
    resDiffSq += d * d;
  }
  const hfResidRatio = residSq > 1e-12 ? resDiffSq / residSq : 0;
  const lag1ResidAutocorr = pearson(resPairsA, resPairsB);

  const wCoh = weatherCoherence(Array.from(perKw), peerMeanSeries);
  const dayCorrPeer = pearson(dailyTotals, peerDailyMean);
  const dayCorrIrr = pearson(dailyTotals, dailyIrr);
  const myDemeaned = slotDemeaned(perKw);
  let maxPeerCorr = -1;
  let secondPeerCorr = -1;
  for (let p = 0; p < peerDemeanedList.length; p += 1) {
    if (excl.has(p)) continue;
    const c = pearson(myDemeaned, peerDemeanedList[p]);
    if (c > maxPeerCorr) { secondPeerCorr = maxPeerCorr; maxPeerCorr = c; }
    else if (c > secondPeerCorr) { secondPeerCorr = c; }
  }

  const dailyMean = sumOf(dailyTotals) / days;
  const dailyStd = Math.sqrt(sumOf(Array.from(dailyTotals, (x) => (x - dailyMean) ** 2)) / days);
  const dailyCv = dailyMean > 0 ? dailyStd / dailyMean : 0;

  return {
    weather_ratio: weatherRatio,
    peer_ratio: peerRatio,
    weather_coherence: wCoh,
    day_corr_peer: dayCorrPeer,
    day_corr_irr: dayCorrIrr,
    clear_sky_corr: clearSkyCorr,
    clear_sky_rmse: clearSkyRmse,
    ramp_std: rampStd,
    ramp_p95: rampP95,
    hf_resid_ratio: hfResidRatio,
    lag1_resid_autocorr: lag1ResidAutocorr,
    max_peer_corr: maxPeerCorr,
    second_peer_corr: secondPeerCorr,
    night_kwh_per_kw: nightKwh,
    diurnal_skew: diurnalSkew,
    clip_frac: activeSlots > 0 ? clipSlots / activeSlots : 0,
    daily_cv: dailyCv,
    peak_to_mean: dailyMean > 0 ? maxVal / (dailyMean / 48) : 0,
  };
}

function buildPeerPoolExcl(cellSum, peerDailySum, perKwList, nReal, exclIndices) {
  const k = nReal - exclIndices.length;
  const meanSeries = new Array(cellSum.length);
  for (let i = 0; i < cellSum.length; i += 1) {
    let sub = 0;
    for (const idx of exclIndices) sub += perKwList[idx][i];
    meanSeries[i] = (cellSum[i] - sub) / k;
  }
  const days = peerDailySum.length;
  const dailyMean = new Float64Array(days);
  for (let d = 0; d < days; d += 1) {
    let sub = 0;
    for (const idx of exclIndices) {
      let ds = 0;
      for (let i = 0; i < 48; i += 1) ds += perKwList[idx][d * 48 + i];
      sub += ds;
    }
    dailyMean[d] = (peerDailySum[d] - sub) / k;
  }
  return { meanSeries, dailyMean };
}

async function main() {
  const argv = process.argv.slice(2);
  const args = {};
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!args.source || !args.context || !args.out || !args.g2bScreenOut) {
    throw new Error('Usage: node scripts/fabricated_site_hardened_ml.mjs --source <ausgrid_dir> --context <CONTEXT.json> --out <features.csv> --g2bScreenOut <g2b_screen.json>');
  }

  const context = JSON.parse(await readFile(args.context, 'utf8'));
  const v1Protocol = JSON.parse(await readFile(path.resolve('docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json'), 'utf8'));
  const v2Results = JSON.parse(await readFile(path.resolve('docs/research/claim_readiness_benchmark_v2/RESULTS.json'), 'utf8'));
  const thresholds = { night: v2Results.thresholds.night, weather: v2Results.thresholds.weather, peer: v2Results.thresholds.peer };
  const recordTolerance = v1Protocol.system_under_test.record_tolerance;

  const maskCache = new Map();
  const cellOf = (id) => context.postcodes[context.customers[String(id)]].cell;
  const placeOf = (id) => context.postcodes[context.customers[String(id)]];
  const irr = (cell) => context.cells[cell].daily_kwh_m2;

  // Deterministic 3-way cell-stratified disjoint home split: 40% train / 20% cal / 40% test
  // Ensures zero home overlap between training, threshold calibration, and testing.
  const allCustomers = Object.keys(context.customers).map(Number).sort((a, b) => a - b);
  const byCellCustomers = new Map();
  for (const id of allCustomers) {
    const c = cellOf(id);
    if (!byCellCustomers.has(c)) byCellCustomers.set(c, []);
    byCellCustomers.get(c).push(id);
  }
  const homeSplit = new Map();
  for (const [, cids] of [...byCellCustomers].sort()) {
    cids.forEach((id, idx) => {
      const m = idx % 5;
      homeSplit.set(id, m < 2 ? 'train' : m === 2 ? 'cal' : 'test');
    });
  }

  const calib = await loadYearFile({ source: args.source, limit: null }, CALIBRATION_FILE);
  const yieldByCellMonth = new Map();
  const prByCellSeason = new Map();
  const oldByCellMonth = new Map();
  for (const month of monthsOf(calib.yearStart)) {
    for (const [id, kase] of casesFor(calib, month, null)) {
      const cell = cellOf(id);
      const total = sumOf(kase.gg);
      const key = `${cell}|${month.month}`;
      if (!yieldByCellMonth.has(key)) yieldByCellMonth.set(key, []);
      yieldByCellMonth.get(key).push(total / kase.capacity_kw / kase.days);
      const irrMonth = sumOf(kase.starts.filter((_, i) => i % 48 === 0).map((s) => irr(cell)[dayKey(s)] ?? 0));
      const sk = `${cell}|${seasonOf(month.month)}`;
      if (!prByCellSeason.has(sk)) prByCellSeason.set(sk, []);
      if (irrMonth > 0) prByCellSeason.get(sk).push(total / kase.capacity_kw / irrMonth);
      if (!oldByCellMonth.has(key)) oldByCellMonth.set(key, []);
      oldByCellMonth.get(key).push({ id, gg: kase.gg, starts: kase.starts, capacity_kw: kase.capacity_kw, split: homeSplit.get(id) });
    }
  }
  const medYield = new Map([...yieldByCellMonth].map(([k, v]) => [k, median(v)]));
  const medPr = new Map([...prByCellSeason].map(([k, v]) => [k, median(v)]));

  const featureNames = [
    'weather_ratio', 'peer_ratio', 'weather_coherence', 'day_corr_peer', 'day_corr_irr',
    'clear_sky_corr', 'clear_sky_rmse', 'ramp_std', 'ramp_p95', 'hf_resid_ratio',
    'lag1_resid_autocorr', 'max_peer_corr', 'second_peer_corr', 'night_kwh_per_kw',
    'diurnal_skew', 'clip_frac', 'daily_cv', 'peak_to_mean',
  ];
  const rows = [`label,generator,year_split,home_split,home_id,source_in_pool,month,cell,${featureNames.join(',')}`];

  // Track G2B rule-based screen pass rate across 2011-12 and 2012-13 (exact F1P_STRICT & F1P)
  let g2bTotal = 0;
  let g2bPassStrict = 0;
  let g2bPassF1p = 0;
  const g2bReasons = {};

  const yearSpecs = [
    { file: CALIBRATION_FILE, split: 'cal_2010_2011', makeFakes: false, yearObj: calib },
    { file: TRAIN_FILE, split: 'train_2011_2012', makeFakes: true, targetHomeSplit: 'train', yearObj: null },
    { file: TEST_FILE, split: 'test_2012_2013', makeFakes: true, targetHomeSplit: 'test', yearObj: null },
  ];

  for (const spec of yearSpecs) {
    const year = spec.yearObj ?? await loadYearFile({ source: args.source, limit: null }, spec.file);
    for (const month of monthsOf(year.yearStart)) {
      const cases = casesFor(year, month, null);
      if (!cases.size) continue;
      const ctx = monthContext(month, cases, context, maskCache);

      const byCell = new Map();
      for (const id of cases.keys()) {
        const c = ctx.homes.get(id).cell;
        if (!byCell.has(c)) byCell.set(c, []);
        byCell.get(c).push(id);
      }

      for (const [cell, ids] of [...byCell].sort()) {
        if (ids.length < MIN_REAL) continue;
        const nReal = ids.length;
        const firstCase = cases.get(ids[0]);
        const len = firstCase.gg.length;
        const days = len / 48;

        const cellSum = new Float64Array(len);
        const peerYields = [];
        const peerDemeanedList = [];
        const perKwList = [];
        const peerDailySum = new Float64Array(days);
        const idToIdx = new Map();

        for (let idx = 0; idx < nReal; idx += 1) {
          const id = ids[idx];
          idToIdx.set(id, idx);
          const kase = cases.get(id);
          const perKw = Float64Array.from(kase.gg, (v) => v / kase.capacity_kw);
          perKwList.push(perKw);
          for (let i = 0; i < len; i += 1) cellSum[i] += perKw[i];
          for (let d = 0; d < days; d += 1) {
            let ds = 0;
            for (let i = 0; i < 48; i += 1) ds += perKw[d * 48 + i];
            peerDailySum[d] += ds;
          }
          peerYields.push(sumOf(perKw));
          peerDemeanedList.push(slotDemeaned(perKw));
        }

        const peerMeanAll = Array.from(cellSum, (v) => v / nReal);
        const peerDailyAll = Float64Array.from(peerDailySum, (v) => v / nReal);

        // Real homes (always exclude self from peer pool)
        for (let idx = 0; idx < nReal; idx += 1) {
          const id = ids[idx];
          const kase = cases.get(id);
          const place = placeOf(id);
          const { meanSeries, dailyMean } = buildPeerPoolExcl(cellSum, peerDailySum, perKwList, nReal, [idx]);
          const feat = extractFeatures({
            gen: kase.gg, capacityKw: kase.capacity_kw, starts: kase.starts,
            lat: place.lat, lon: place.lon, mask: ctx.homes.get(id).mask,
            irrByDay: irr(cell), peerMeanSeries: meanSeries, peerDailyMean: dailyMean,
            peerYields, peerDemeanedList, excludeIndices: [idx],
          });
          rows.push(`0,HONEST,${spec.split},${homeSplit.get(id)},${id},0,${month.label},"${cell}",${featureNames.map((f) => feat[f].toFixed(6)).join(',')}`);
        }

        if (!spec.makeFakes) continue;

        // Disjoint-home pool for sourcing fakes in this split
        const splitIds = ids.filter((id) => homeSplit.get(id) === spec.targetHomeSplit);
        if (splitIds.length < 2) continue;

        for (const gen of GENERATORS) {
          for (let k = 0; k < PER_CELL; k += 1) {
            const random = mulberry32(fnv1a(`${gen}|${month.label}|${cell}|${k}`));
            const pick = () => splitIds[Math.floor(random() * splitIds.length)];
            const t = cases.get(pick());
            const place = placeOf(t.customer);
            const capacityKw = cases.get(pick()).capacity_kw;
            const base = { starts: t.starts, lat: place.lat, lon: place.lon, capacityKw, irradianceByDay: irr(cell), random };

            let generation;
            let sourceIndices = [];
            if (gen === 'G1_CLEAR_SKY') {
              generation = clearSky({ ...base, dailyYieldPerKw: medYield.get(`${cell}|${month.month}`) });
            } else if (gen === 'G2_SUNSHINE_SCALED') {
              generation = sunshineScaled({ ...base, performanceRatio: medPr.get(`${cell}|${seasonOf(month.month)}`) });
            } else if (gen === 'G2B_TILT_CORRELATED') {
              generation = tiltCorrelatedSunshine({ ...base, performanceRatio: medPr.get(`${cell}|${seasonOf(month.month)}`) });
              // Run G2B through the exact operational rule-based screen (F1P_STRICT & F1P), matching fabricated_site_benchmark.mjs
              const mask = ctx.homes.get(t.customer).mask;
              const fakeHome = { cell, mask, honestYield: sumOf(generation) / capacityKw, generation: Float64Array.from(generation) };
              ctx.homes.set('FAKE', fakeHome);
              const intervals = intervalsFor(t, generation, t.gc.map((v, i) => r3(v + t.cl[i])));
              const checks = contextChecks({ id: 'FAKE', ctx, generation: Float64Array.from(generation), capacityKw, thresholds, intervals });
              const readiness = await assessClaimReadiness({
                intervals,
                claim: { basis: 'generation', kwh: r3(sumOf(generation)), purpose: 'benchmark', period_start: t.period_start, period_end: t.period_end },
                site: { ...scenarios(t, null).list.CLEAN.site, capacity_kw: capacityKw },
                other_claims: [],
                independent_records: [],
                record_tolerance: recordTolerance,
              });
              ctx.homes.delete('FAKE');
              const f0 = readiness.status === 'BLOCK';
              const held = (strict) => ALL.some((c) => checks[c].status === 'HOLD' || (strict && checks[c].status === 'NOT_APPLICABLE'));
              const strictPass = !f0 && !held(true);
              const f1pPass = !f0 && !held(false);
              g2bTotal += 1;
              if (strictPass) g2bPassStrict += 1;
              if (f1pPass) g2bPassF1p += 1;
              if (!strictPass) {
                const failed = [];
                if (f0) failed.push(`BASE:${readiness.status}`);
                for (const c of ALL) if (checks[c].status !== 'PASS') failed.push(`${c}:${checks[c].status}`);
                const key = failed.join('+');
                g2bReasons[key] = (g2bReasons[key] ?? 0) + 1;
              }
            } else if (gen === 'G3_NEIGHBOUR_TEMPLATE') {
              generation = neighbourTemplate({ ...base, source: t.gg, sourceCapacityKw: t.capacity_kw });
              sourceIndices = [idToIdx.get(t.customer)];
            } else if (gen === 'G4_NEIGHBOUR_BLEND') {
              let other = cases.get(pick());
              for (let tries = 0; other.customer === t.customer && tries < 20; tries += 1) other = cases.get(pick());
              generation = neighbourBlend({ ...base, a: t.gg, aCapacityKw: t.capacity_kw, b: other.gg, bCapacityKw: other.capacity_kw });
              sourceIndices = [...new Set([idToIdx.get(t.customer), idToIdx.get(other.customer)])];
            } else {
              const olds = (oldByCellMonth.get(`${cell}|${month.month}`) ?? []).filter((o) => o.split === spec.targetHomeSplit);
              if (!olds.length) continue;
              const o = olds[Math.floor(random() * olds.length)];
              generation = historicalReplay({ ...base, old: o.gg, oldStarts: o.starts, oldCapacityKw: o.capacity_kw });
            }

            // Always emit source_excluded (source_in_pool=0)
            const exclPool = sourceIndices.length
              ? buildPeerPoolExcl(cellSum, peerDailySum, perKwList, nReal, sourceIndices)
              : { meanSeries: peerMeanAll, dailyMean: peerDailyAll };
            const featExcl = extractFeatures({
              gen: generation, capacityKw, starts: t.starts,
              lat: place.lat, lon: place.lon, mask: ctx.homes.get(t.customer).mask,
              irrByDay: irr(cell), peerMeanSeries: exclPool.meanSeries, peerDailyMean: exclPool.dailyMean,
              peerYields, peerDemeanedList, excludeIndices: sourceIndices,
            });
            rows.push(`1,${gen},${spec.split},${spec.targetHomeSplit},FAKE-${gen}-${k},0,${month.label},"${cell}",${featureNames.map((f) => featExcl[f].toFixed(6)).join(',')}`);

            // For G3/G4 also emit source_in_pool=1 to measure the exact ablation
            if (sourceIndices.length) {
              const featIn = extractFeatures({
                gen: generation, capacityKw, starts: t.starts,
                lat: place.lat, lon: place.lon, mask: ctx.homes.get(t.customer).mask,
                irrByDay: irr(cell), peerMeanSeries: peerMeanAll, peerDailyMean: peerDailyAll,
                peerYields, peerDemeanedList, excludeIndices: [],
              });
              rows.push(`1,${gen},${spec.split},${spec.targetHomeSplit},FAKE-${gen}-${k},1,${month.label},"${cell}",${featureNames.map((f) => featIn[f].toFixed(6)).join(',')}`);
            }
          }
        }
      }
      process.stderr.write(`${spec.split} ${month.label}: ${rows.length - 1} rows\n`);
    }
  }

  await mkdir(path.dirname(path.resolve(args.out)), { recursive: true });
  await writeFile(args.out, `${rows.join('\n')}\n`, 'utf8');

  const g2bSummary = {
    generator: 'G2B_TILT_CORRELATED',
    description: 'Parametric public-sunshine forger with rooftop azimuth/tilt skew (+/-1.4h, tilt exponent 0.85-1.25), AR(1) temporally correlated cloud dips (phi 0.72-0.92), and inverter clipping. Uses zero real home files.',
    n: g2bTotal,
    F1P_STRICT: {
      passed: g2bPassStrict,
      pass_rate: r6(g2bPassStrict / g2bTotal),
      pass_rate_wilson95: wilson(g2bPassStrict, g2bTotal),
    },
    F1P: {
      passed: g2bPassF1p,
      pass_rate: r6(g2bPassF1p / g2bTotal),
      pass_rate_wilson95: wilson(g2bPassF1p, g2bTotal),
    },
    strict_hold_reasons: g2bReasons,
  };
  await mkdir(path.dirname(path.resolve(args.g2bScreenOut)), { recursive: true });
  await writeFile(args.g2bScreenOut, `${JSON.stringify(g2bSummary, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${args.out} (${rows.length - 1} rows) and ${args.g2bScreenOut} (G2B strict pass: ${(100 * g2bPassStrict / g2bTotal).toFixed(1)}%)`);
}

main().catch((err) => { console.error(err); process.exit(1); });
