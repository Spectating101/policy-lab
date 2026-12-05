#!/usr/bin/env node
// Export per-site-month physical, irradiance, and peer-context features for the
// fabricated-site learned-detector benchmark. Uses the exact generators and seeds
// from scripts/fabricated_site_benchmark.mjs without writing any raw meter series.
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
} from './fabricated_site_benchmark.mjs';
import { fnv1a, monthsOf, mulberry32 } from './claim_readiness_benchmark.mjs';
import { casesFor, loadYearFile, monthContext } from './claim_readiness_benchmark_v2.mjs';

const CALIBRATION_FILE = 'Solar home 2010-2011.csv';
const TEST_FILES = ['Solar home 2011-2012.csv', 'Solar home 2012-2013.csv'];
const GENERATORS = ['G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY'];
const PER_CELL = 10;
const MIN_REAL = 10;
const LOCAL_OFFSET = 10 * 3_600_000;

const sumOf = (a) => a.reduce((x, y) => x + y, 0);
const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
};
const seasonOf = (m) => (['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'])[m];
const dayKey = (startUtc) => new Date(startUtc + LOCAL_OFFSET).toISOString().slice(0, 10).replaceAll('-', '');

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
  peerMeanSeries, peerDailyMean, peerYields, peerDemeanedList, selfIndex = -1,
}) {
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
  const peers = selfIndex >= 0 ? peerYields.filter((_, idx) => idx !== selfIndex) : peerYields;
  const peerMed = median(peers);
  const peerRatio = peerMed > 0 ? myYield / peerMed : 0;

  // Clear-sky shape features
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

  // Intraday ramp & residual autocorrelation (catches synthetic smoothness OR white-noise jitter)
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

  // High-frequency ratio on residuals: diff(resid) variance / resid variance
  let resDiffSq = 0;
  for (let i = 1; i < resPairsA.length; i += 1) {
    const d = resPairsB[i] - resPairsA[i];
    resDiffSq += d * d;
  }
  const hfResidRatio = residSq > 1e-12 ? resDiffSq / residSq : 0;
  const lag1ResidAutocorr = pearson(resPairsA, resPairsB);

  // Peer-context features (excluding self)
  const wCoh = weatherCoherence(Array.from(perKw), peerMeanSeries);
  const dayCorrPeer = pearson(dailyTotals, peerDailyMean);
  const dayCorrIrr = pearson(dailyTotals, dailyIrr);
  const myDemeaned = slotDemeaned(perKw);
  let maxPeerCorr = -1;
  let secondPeerCorr = -1;
  for (let p = 0; p < peerDemeanedList.length; p += 1) {
    if (p === selfIndex) continue;
    const c = pearson(myDemeaned, peerDemeanedList[p]);
    if (c > maxPeerCorr) { secondPeerCorr = maxPeerCorr; maxPeerCorr = c; }
    else if (c > secondPeerCorr) { secondPeerCorr = c; }
  }

  // Daily variability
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

async function main() {
  const argv = process.argv.slice(2);
  const args = {};
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!args.source || !args.context || !args.out) {
    throw new Error('Usage: node scripts/fabricated_site_features.mjs --source <ausgrid_dir> --context <CONTEXT.json> --out <features.csv>');
  }

  const context = JSON.parse(await readFile(args.context, 'utf8'));
  const maskCache = new Map();
  const cellOf = (id) => context.postcodes[context.customers[String(id)]].cell;
  const placeOf = (id) => context.postcodes[context.customers[String(id)]];
  const irr = (cell) => context.cells[cell].daily_kwh_m2;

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
      oldByCellMonth.get(key).push({ id, gg: kase.gg, starts: kase.starts, capacity_kw: kase.capacity_kw });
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
  const rows = [`label,generator,year_split,month,cell,${featureNames.join(',')}`];

  for (let yi = 0; yi < TEST_FILES.length; yi += 1) {
    const yearSplit = yi === 0 ? 'train_2011_2012' : 'test_2012_2013';
    const year = await loadYearFile({ source: args.source, limit: null }, TEST_FILES[yi]);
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
        const peerDailySum = new Float64Array(days);

        for (const id of ids) {
          const kase = cases.get(id);
          const perKw = Float64Array.from(kase.gg, (v) => v / kase.capacity_kw);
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

        // Real homes
        for (let idx = 0; idx < nReal; idx += 1) {
          const id = ids[idx];
          const kase = cases.get(id);
          const place = placeOf(id);
          const perKw = Float64Array.from(kase.gg, (v) => v / kase.capacity_kw);
          const peerMeanExcl = Array.from(cellSum, (v, i) => (v - perKw[i]) / (nReal - 1));
          const peerDailyExcl = new Float64Array(days);
          for (let d = 0; d < days; d += 1) {
            let ds = 0;
            for (let i = 0; i < 48; i += 1) ds += perKw[d * 48 + i];
            peerDailyExcl[d] = (peerDailySum[d] - ds) / (nReal - 1);
          }
          const feat = extractFeatures({
            gen: kase.gg, capacityKw: kase.capacity_kw, starts: kase.starts,
            lat: place.lat, lon: place.lon, mask: ctx.homes.get(id).mask,
            irrByDay: irr(cell), peerMeanSeries: peerMeanExcl, peerDailyMean: peerDailyExcl,
            peerYields, peerDemeanedList, selfIndex: idx,
          });
          rows.push(`0,HONEST,${yearSplit},${month.label},"${cell}",${featureNames.map((f) => feat[f].toFixed(6)).join(',')}`);
        }

        // Fabricated sites (exact same seeds/generators)
        for (const gen of GENERATORS) {
          for (let k = 0; k < PER_CELL; k += 1) {
            const random = mulberry32(fnv1a(`${gen}|${month.label}|${cell}|${k}`));
            const pick = () => ids[Math.floor(random() * ids.length)];
            const t = cases.get(pick());
            const place = placeOf(t.customer);
            const capacityKw = cases.get(pick()).capacity_kw;
            const base = { starts: t.starts, lat: place.lat, lon: place.lon, capacityKw, irradianceByDay: irr(cell), random };
            let generation;
            if (gen === 'G1_CLEAR_SKY') generation = clearSky({ ...base, dailyYieldPerKw: medYield.get(`${cell}|${month.month}`) });
            else if (gen === 'G2_SUNSHINE_SCALED') generation = sunshineScaled({ ...base, performanceRatio: medPr.get(`${cell}|${seasonOf(month.month)}`) });
            else if (gen === 'G3_NEIGHBOUR_TEMPLATE') generation = neighbourTemplate({ ...base, source: t.gg, sourceCapacityKw: t.capacity_kw });
            else if (gen === 'G4_NEIGHBOUR_BLEND') {
              let other = cases.get(pick());
              for (let tries = 0; other.customer === t.customer && tries < 20; tries += 1) other = cases.get(pick());
              generation = neighbourBlend({ ...base, a: t.gg, aCapacityKw: t.capacity_kw, b: other.gg, bCapacityKw: other.capacity_kw });
            } else {
              const olds = oldByCellMonth.get(`${cell}|${month.month}`) ?? [];
              if (!olds.length) continue;
              const o = olds[Math.floor(random() * olds.length)];
              generation = historicalReplay({ ...base, old: o.gg, oldStarts: o.starts, oldCapacityKw: o.capacity_kw });
            }
            const feat = extractFeatures({
              gen: generation, capacityKw, starts: t.starts,
              lat: place.lat, lon: place.lon, mask: ctx.homes.get(t.customer).mask,
              irrByDay: irr(cell), peerMeanSeries: peerMeanAll, peerDailyMean: peerDailyAll,
              peerYields, peerDemeanedList, selfIndex: -1,
            });
            rows.push(`1,${gen},${yearSplit},${month.label},"${cell}",${featureNames.map((f) => feat[f].toFixed(6)).join(',')}`);
          }
        }
      }
      process.stderr.write(`${month.label}: ${rows.length - 1} rows\n`);
    }
  }

  await mkdir(path.dirname(path.resolve(args.out)), { recursive: true });
  await writeFile(args.out, `${rows.join('\n')}\n`, 'utf8');
  console.log(`Wrote ${args.out}: ${rows.length - 1} site-month feature rows`);
}

main().catch((err) => { console.error(err); process.exit(1); });
