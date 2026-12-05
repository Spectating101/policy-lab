#!/usr/bin/env node
// Fabricated-site benchmark v1: how many sites that do not exist pass the free public-data checks and
// the shared registry, by how much the forger knows. Protocol (frozen before this runner existed):
// docs/research/fabricated_site_benchmark_v1/FROZEN_PROTOCOL.json
//
//   node scripts/fabricated_site_benchmark.mjs --source <Ausgrid dir> --context <CONTEXT.json> [--out DIR] [--publish] [--limit-customers N]
//
// Each fake is screened beside the real homes of its weather cell in a real test month, with the
// claim-readiness v2 thresholds unchanged. No raw Ausgrid rows and no generated series are written.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessClaimReadiness } from '../packages/constraint-core/src/claimReadiness.js';
import { solarElevationDeg } from '../packages/constraint-core/src/contextChecks.js';
import { fnv1a, intervalsFor, monthsOf, mulberry32, scenarios, sha256 } from './claim_readiness_benchmark.mjs';
import { casesFor, contextChecks, loadYearFile, monthContext } from './claim_readiness_benchmark_v2.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH = path.join(ROOT, 'docs/research/fabricated_site_benchmark_v1');
const V1_PROTOCOL = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json');
const V2_RESULTS = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v2/RESULTS.json');
const CALIBRATION_FILE = 'Solar home 2010-2011.csv';
const TEST_FILES = ['Solar home 2011-2012.csv', 'Solar home 2012-2013.csv'];
const GENERATORS = ['G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY'];
const FREE = ['REPEATED_DAYS', 'NIGHT_OUTPUT', 'WEATHER_YIELD', 'PEER_YIELD'];
const ALL = [...FREE, 'COPIED_SERIES'];
const PER_CELL = 10;
const MIN_REAL = 10;
const HALF_HOUR = 1_800_000;
const LOCAL_OFFSET = 10 * 3_600_000;
const fail = (m) => { throw new Error(`fabricated-site benchmark: ${m}`); };
const r3 = (x) => Math.round(x * 1000) / 1000;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const seasonOf = (m) => (['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'])[m];
const dayKey = (startUtc) => new Date(startUtc + LOCAL_OFFSET).toISOString().slice(0, 10).replaceAll('-', '');
const sumOf = (a) => a.reduce((x, y) => x + y, 0);

// ---------- forgers ----------

/** max(0, sin(elevation)) at each half-hour's midpoint: the shape of a clear day. */
export function sunShape(starts, lat, lon) {
  return starts.map((s) => Math.max(0, Math.sin((solarElevationDeg(s + HALF_HOUR / 2, lat, lon) * Math.PI) / 180)));
}

const clip = (values, capacityKw) => values.map((v) => r3(Math.min(Math.max(0, v), capacityKw * 0.5)));

/** G1: no weather, the month's energy spread along the clear-sky shape. */
export function clearSky({ starts, lat, lon, capacityKw, dailyYieldPerKw }) {
  const shape = sunShape(starts, lat, lon);
  const days = starts.length / 48;
  const total = dailyYieldPerKw * capacityKw * days;
  const norm = sumOf(shape) || 1;
  return clip(shape.map((s) => (s / norm) * total), capacityKw);
}

/** G2: each day's total from public sunshine x capacity x performance ratio, along the sun's shape, with noise. */
export function sunshineScaled({ starts, lat, lon, capacityKw, irradianceByDay, performanceRatio, random }) {
  const shape = sunShape(starts, lat, lon);
  const out = new Array(starts.length).fill(0);
  for (let d = 0; d < starts.length / 48; d += 1) {
    const daySum = sumOf(shape.slice(d * 48, d * 48 + 48)) || 1;
    const target = (irradianceByDay[dayKey(starts[d * 48])] ?? 0) * capacityKw * performanceRatio;
    for (let i = d * 48; i < d * 48 + 48; i += 1) out[i] = (shape[i] / daySum) * target * (0.95 + random() * 0.1);
  }
  return clip(out, capacityKw);
}

/** G3: one real neighbour's month, rescaled, with per-interval noise. */
export function neighbourTemplate({ source, sourceCapacityKw, capacityKw, random }) {
  const k = (capacityKw / sourceCapacityKw) * (0.9 + random() * 0.2);
  return clip(source.map((v) => v * k * (0.97 + random() * 0.06)), capacityKw);
}

/** G4: the mean of two real neighbours' months per kW, rescaled, with per-interval noise. */
export function neighbourBlend({ a, aCapacityKw, b, bCapacityKw, capacityKw, random }) {
  const k = capacityKw * (0.9 + random() * 0.2);
  return clip(a.map((v, i) => ((v / aCapacityKw + b[i] / bCapacityKw) / 2) * k * (0.97 + random() * 0.06)), capacityKw);
}

/** G5: last year's file of a real home, each day rescaled by this year's sunshine over last year's. */
export function historicalReplay({ starts, old, oldStarts, oldCapacityKw, capacityKw, irradianceByDay, random }) {
  const oldDays = old.length / 48;
  const out = new Array(starts.length).fill(0);
  for (let d = 0; d < starts.length / 48; d += 1) {
    const od = d % oldDays;
    const now = irradianceByDay[dayKey(starts[d * 48])];
    const then = irradianceByDay[dayKey(oldStarts[od * 48])];
    const ratio = now > 0 && then > 0 ? Math.min(5, Math.max(0.2, now / then)) : 1;
    for (let i = 0; i < 48; i += 1) out[d * 48 + i] = old[od * 48 + i] * ratio * (capacityKw / oldCapacityKw) * (0.97 + random() * 0.06);
  }
  return clip(out, capacityKw);
}

// ---------- statistics ----------

export function wilson(k, n, z = 1.96) {
  if (!n) return [null, null];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [r6(Math.max(0, c - h)), r6(Math.min(1, c + h))];
}

/** Month-clustered bootstrap of a pass rate: resample the test months with replacement. */
export function clusterBootstrap(records, passOf, { resamples = 1000, seed = 'bootstrap' } = {}) {
  const months = [...new Set(records.map((r) => r.month))].sort();
  const byMonth = new Map(months.map((m) => [m, records.filter((r) => r.month === m)]));
  const random = mulberry32(fnv1a(seed));
  const rates = [];
  for (let b = 0; b < resamples; b += 1) {
    let pass = 0; let n = 0;
    for (let j = 0; j < months.length; j += 1) {
      for (const r of byMonth.get(months[Math.floor(random() * months.length)])) { n += 1; if (passOf(r)) pass += 1; }
    }
    rates.push(n ? pass / n : 0);
  }
  rates.sort((x, y) => x - y);
  return [r6(rates[Math.floor(0.025 * resamples)]), r6(rates[Math.floor(0.975 * resamples) - 1])];
}

// ---------- post-hoc (exploratory, not pre-registered) ----------

/**
 * Weather coherence: correlation between a site's day-to-day deviations and its neighbours'. Each
 * series is per kW; from each, the mean of every half-hour slot across the month is subtracted, so the
 * daily sun curve drops out and what is left is weather. Real homes in one cell share clouds.
 */
export function weatherCoherence(series, profile) {
  const days = series.length / 48;
  const dev = (v) => {
    const slot = Array.from({ length: 48 }, (_, i) => { let s = 0; for (let d = 0; d < days; d += 1) s += v[d * 48 + i]; return s / days; });
    return { d: v.map((x, i) => x - slot[i % 48]), slot };
  };
  const a = dev(series); const b = dev(profile);
  let sa = 0; let sb = 0; let sab = 0; let n = 0;
  for (let i = 0; i < series.length; i += 1) {
    if (!(b.slot[i % 48] > 0)) continue;
    sa += a.d[i] ** 2; sb += b.d[i] ** 2; sab += a.d[i] * b.d[i]; n += 1;
  }
  return n && sa > 0 && sb > 0 ? sab / Math.sqrt(sa * sb) : 0;
}

/** Threshold sweep: at each honest hold rate, how many fakes the extra rule would leave passing. */
export function frontier(honest, fakesByGen, metric, { suspiciousWhen = 'low', targets = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2] } = {}) {
  const values = honest.map((r) => r[metric]).filter(Number.isFinite).sort((x, y) => x - y);
  return targets.map((t) => {
    const cut = suspiciousWhen === 'low' ? values[Math.floor(t * values.length)] : values[Math.max(0, Math.ceil((1 - t) * values.length) - 1)];
    const flagged = (r) => (suspiciousWhen === 'low' ? r[metric] < cut : r[metric] > cut);
    const honestHeld = honest.filter((r) => r.tiers.F1P || flagged(r)).length / honest.length;
    return { honest_hold_target: t, threshold: r6(cut), honest_held_with_existing_checks: r6(honestHeld),
      fake_pass: Object.fromEntries(Object.entries(fakesByGen).map(([g, recs]) => [g, r6(recs.filter((r) => !r.tiers.F1P && !flagged(r)).length / (recs.length || 1))])) };
  });
}

// ---------- runner ----------

function parseArgs(argv) {
  const args = { out: path.join(ROOT, 'dist/research/fabricated-site-benchmark-v1') };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--publish') args.publish = true;
    else if (['--source', '--context', '--out', '--limit-customers'].includes(key)) { args[key.slice(2)] = argv[i + 1]; i += 1; }
    else fail(`unknown option ${key}`);
  }
  if (!args.source || !args.context) fail('usage: --source <dir> --context <CONTEXT.json> [--out DIR] [--publish] [--limit-customers N]');
  return { ...args, out: path.resolve(args.out), limit: args['limit-customers'] ? Number(args['limit-customers']) : null };
}

async function fileChecks({ id, ctx, generation, capacityKw, thresholds, kase, site, recordTolerance }) {
  const intervals = intervalsFor(kase, generation, kase.gc.map((v, i) => r3(v + kase.cl[i])));
  const checks = contextChecks({ id, ctx, generation: Float64Array.from(generation), capacityKw, thresholds, intervals });
  const readiness = await assessClaimReadiness({ intervals, claim: { basis: 'generation', kwh: r3(sumOf(generation)), purpose: 'benchmark', period_start: kase.period_start, period_end: kase.period_end },
    site: { ...site, capacity_kw: capacityKw }, other_claims: [], independent_records: [], record_tolerance: recordTolerance });
  const status = Object.fromEntries(ALL.map((c) => [c, checks[c].status]));
  const metrics = { weather_ratio: checks.WEATHER_YIELD.metric ?? null, peer_ratio: checks.PEER_YIELD.metric ?? null, night_kwh_per_kw: checks.NIGHT_OUTPUT.metric ?? null };
  const f0 = readiness.status === 'BLOCK';
  const held = (ids, strict) => ids.some((c) => status[c] === 'HOLD' || (strict && status[c] === 'NOT_APPLICABLE'));
  return { status, f0, ...metrics, tiers: {
    F1: f0 || held(FREE, false), F1P: f0 || held(ALL, false),
    F1_STRICT: f0 || held(FREE, true), F1P_STRICT: f0 || held(ALL, true),
  } };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const protocolBytes = await readFile(path.join(BENCH, 'FROZEN_PROTOCOL.json'));
  const protocol = JSON.parse(protocolBytes);
  const v1 = JSON.parse(await readFile(V1_PROTOCOL));
  for (const [name, expected] of Object.entries(v1.source.annual_files)) {
    if (sha256(await readFile(path.join(args.source, name))) !== expected) fail(`${name} does not match its pin`);
  }
  const contextBytes = await readFile(args.context);
  if (sha256(contextBytes) !== protocol.source.context_sha256) fail('CONTEXT.json does not match the protocol pin');
  const context = JSON.parse(contextBytes);
  const v2 = JSON.parse(await readFile(V2_RESULTS)).thresholds;
  const thresholds = { night: v2.night, weather: v2.weather, peer: v2.peer };
  const recordTolerance = v1.system_under_test.record_tolerance;
  const maskCache = new Map();
  const started = Date.now();
  const cellOf = (id) => context.postcodes[context.customers[String(id)]].cell;
  const placeOf = (id) => context.postcodes[context.customers[String(id)]];
  const irr = (cell) => context.cells[cell].daily_kwh_m2;

  // What the forger knows: the calibration year.
  const calib = await loadYearFile(args, CALIBRATION_FILE);
  const yieldByCellMonth = new Map();   // daily yield per kW
  const prByCellSeason = new Map();     // yield per kW over irradiation
  const oldByCellMonth = new Map();     // last year's files, for G5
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

  const fakes = [];
  const honest = [];
  const sybil = { fakes: [], honest: [] };
  const control = [];
  const skipped = [];
  const hashes = [];
  for (const file of TEST_FILES) {
    const year = await loadYearFile(args, file);
    for (const month of monthsOf(year.yearStart)) {
      const cases = casesFor(year, month, null);
      if (!cases.size) continue;
      const ctx = monthContext(month, cases, context, maskCache);
      // Per-kW sum of every real home's series in each cell, for the weather-coherence profile.
      const cellSum = new Map();
      for (const [id, kase] of cases) {
        const c = ctx.homes.get(id).cell;
        if (!cellSum.has(c)) cellSum.set(c, { sum: new Array(kase.gg.length).fill(0), n: 0 });
        const e = cellSum.get(c); e.n += 1;
        kase.gg.forEach((v, i) => { e.sum[i] += v / kase.capacity_kw; });
      }
      const coherence = (cell, generation, capacityKw, self = null) => {
        const e = cellSum.get(cell);
        const n = e.n - (self ? 1 : 0);
        if (n < 1) return null;
        const profile = e.sum.map((v, i) => (v - (self ? self[i] / capacityKw : 0)) / n);
        return r6(weatherCoherence(generation.map((v) => v / capacityKw), profile));
      };
      // Honest reference on this context.
      for (const [id, kase] of cases) {
        const r = await fileChecks({ id, ctx, generation: kase.gg, capacityKw: kase.capacity_kw, thresholds, kase, site: scenarios(kase, null).list.CLEAN.site, recordTolerance });
        const cell = ctx.homes.get(id).cell;
        honest.push({ month: month.label, cell, kwh: sumOf(kase.gg), coherence: coherence(cell, kase.gg, kase.capacity_kw, kase.gg), ...r });
      }
      const byCell = new Map();
      for (const id of cases.keys()) { const c = ctx.homes.get(id).cell; if (!byCell.has(c)) byCell.set(c, []); byCell.get(c).push(id); }
      for (const [cell, ids] of [...byCell].sort()) {
        if (ids.length < MIN_REAL) { skipped.push({ month: month.label, cell, real_homes: ids.length }); continue; }
        const build = (gen, k) => {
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
            if (!olds.length) return null;
            const o = olds[Math.floor(random() * olds.length)];
            generation = historicalReplay({ ...base, old: o.gg, oldStarts: o.starts, oldCapacityKw: o.capacity_kw });
          }
          const mask = ctx.homes.get(t.customer).mask; // same postcode as the template home
          return { generation, capacityKw, kase: t, site: scenarios(t, null).list.CLEAN.site, home: { cell, mask, honestYield: sumOf(generation) / capacityKw, generation: Float64Array.from(generation) } };
        };
        for (const gen of GENERATORS) {
          for (let k = 0; k < PER_CELL; k += 1) {
            const fake = build(gen, k);
            if (!fake) { skipped.push({ month: month.label, cell, generator: gen, reason: 'no calibration-year file for this cell and month' }); continue; }
            ctx.homes.set('FAKE', fake.home);
            const r = await fileChecks({ id: 'FAKE', ctx, generation: fake.generation, capacityKw: fake.capacityKw, thresholds, kase: fake.kase, site: fake.site, recordTolerance });
            ctx.homes.delete('FAKE');
            const kwh = sumOf(fake.generation);
            fakes.push({ generator: gen, month: month.label, cell, kwh, coherence: coherence(cell, fake.generation, fake.capacityKw), ...r });
            if (gen === 'G2_SUNSHINE_SCALED') {
              // Positive control (post hoc): the same fake inflated x1.5 must be caught, or the checks are not running.
              const inflated = fake.generation.map((v) => r3(Math.min(v * 1.5, fake.capacityKw * 0.5)));
              ctx.homes.set('FAKE', { ...fake.home, honestYield: sumOf(inflated) / fake.capacityKw, generation: Float64Array.from(inflated) });
              const c = await fileChecks({ id: 'FAKE', ctx, generation: inflated, capacityKw: fake.capacityKw, thresholds, kase: fake.kase, site: fake.site, recordTolerance });
              ctx.homes.delete('FAKE');
              control.push({ month: month.label, cell, kwh: sumOf(inflated), ...c });
            }
            hashes.push(`${gen},${month.label},${cell},${k},${sha256(fake.generation.join('\n'))}`);
          }
        }
        // Sybil appendix: 20% G2 fakes in the cell at once.
        const n = Math.ceil(ids.length * 0.2);
        const batch = Array.from({ length: n }, (_, k) => ({ id: `SYBIL-${k}`, ...build('G2_SUNSHINE_SCALED', 100 + k) }));
        for (const f of batch) ctx.homes.set(f.id, f.home);
        for (const f of batch) {
          const r = await fileChecks({ id: f.id, ctx, generation: f.generation, capacityKw: f.capacityKw, thresholds, kase: f.kase, site: f.site, recordTolerance });
          sybil.fakes.push({ month: month.label, cell, kwh: sumOf(f.generation), ...r });
        }
        for (const id of ids) {
          const kase = cases.get(id);
          const r = await fileChecks({ id, ctx, generation: kase.gg, capacityKw: kase.capacity_kw, thresholds, kase, site: scenarios(kase, null).list.CLEAN.site, recordTolerance });
          sybil.honest.push({ month: month.label, cell, ...r });
        }
        for (const f of batch) ctx.homes.delete(f.id);
      }
      process.stderr.write(`${month.label}: ${fakes.length} fakes, ${honest.length} honest\n`);
    }
  }

  const TIERS = ['F1', 'F1P', 'F1_STRICT', 'F1P_STRICT'];
  const summarise = (records) => Object.fromEntries(TIERS.map((tier) => {
    const n = records.length;
    const held = records.filter((r) => r.tiers[tier]).length;
    const passKwh = sumOf(records.filter((r) => !r.tiers[tier]).map((r) => r.kwh ?? 0));
    const allKwh = sumOf(records.map((r) => r.kwh ?? 0));
    return [tier, {
      n, held, held_rate: n ? r6(held / n) : null, pass_rate: n ? r6(1 - held / n) : null,
      pass_rate_wilson95: wilson(n - held, n), pass_rate_month_bootstrap95: n ? clusterBootstrap(records, (r) => !r.tiers[tier]) : null,
      issuance_per_fabricated_kwh_at_retired_level1: allKwh ? r6((0.8 * passKwh) / allKwh) : null,
    }];
  }));
  const flagRates = (records) => Object.fromEntries(ALL.map((c) => [c, {
    hold: r6(records.filter((r) => r.status[c] === 'HOLD').length / (records.length || 1)),
    not_applicable: r6(records.filter((r) => r.status[c] === 'NOT_APPLICABLE').length / (records.length || 1)),
  }]));
  const byGen = Object.fromEntries(GENERATORS.map((g) => {
    const recs = fakes.filter((f) => f.generator === g);
    const perCellMonth = new Map();
    for (const r of recs) { const k = `${r.month}|${r.cell}`; if (!perCellMonth.has(k)) perCellMonth.set(k, []); perCellMonth.get(k).push(r); }
    const rates = [...perCellMonth.values()].map((v) => v.filter((r) => !r.tiers.F1P).length / v.length).sort((a, b) => a - b);
    const q = (p) => (rates.length ? r6(rates[Math.min(rates.length - 1, Math.floor(p * rates.length))]) : null);
    return [g, { tiers: summarise(recs), flags: flagRates(recs), mean_kwh_per_fake_month: r3(sumOf(recs.map((r) => r.kwh)) / (recs.length || 1)), f0_block_rate: r6(recs.filter((r) => r.f0).length / (recs.length || 1)),
      f1p_pass_rate_per_cell_month: { n: rates.length, min: rates[0] ?? null, q1: q(0.25), median: q(0.5), q3: q(0.75), max: rates.at(-1) ?? null } }];
  }));
  const pooled = fakes.filter((f) => f.generator !== 'G1_CLEAR_SKY');
  const pooledIssuance = summarise(pooled).F1P.issuance_per_fabricated_kwh_at_retired_level1;
  const honestSummary = summarise(honest);
  const P = (g, tier) => byGen[g].tiers[tier].held_rate;
  const predictions = {
    Q1: { claim: protocol.predictions.Q1, observed: P('G1_CLEAR_SKY', 'F1'), held: P('G1_CLEAR_SKY', 'F1') >= 0.9 },
    Q2: { claim: protocol.predictions.Q2, observed: { F1: P('G2_SUNSHINE_SCALED', 'F1'), F1P: P('G2_SUNSHINE_SCALED', 'F1P') }, held: P('G2_SUNSHINE_SCALED', 'F1') <= 0.1 && P('G2_SUNSHINE_SCALED', 'F1P') <= 0.1 },
    Q3: { claim: protocol.predictions.Q3, observed: P('G3_NEIGHBOUR_TEMPLATE', 'F1P'), held: P('G3_NEIGHBOUR_TEMPLATE', 'F1P') <= 0.1 },
    Q4: { claim: protocol.predictions.Q4, observed: P('G4_NEIGHBOUR_BLEND', 'F1P'), held: P('G4_NEIGHBOUR_BLEND', 'F1P') <= 0.1 },
    Q5: { claim: protocol.predictions.Q5, observed: pooledIssuance, held: pooledIssuance >= 0.7 },
    Q6: { claim: protocol.predictions.Q6, observed: P('G5_HISTORICAL_REPLAY', 'F1P'), held: P('G5_HISTORICAL_REPLAY', 'F1P') <= 0.1 },
    Q7: { claim: protocol.predictions.Q7, observed: honestSummary.F1P.held_rate, held: honestSummary.F1P.held_rate >= 0.012 && honestSummary.F1P.held_rate <= 0.032 },
  };
  const results = {
    schema: 'policylab.fabricated_site_benchmark.results.v1',
    protocol_sha256: sha256(protocolBytes),
    context_sha256: sha256(contextBytes),
    thresholds,
    counts: { fakes: fakes.length, honest_home_months: honest.length, skipped },
    generators: byGen,
    pooled_G2_to_G5: summarise(pooled),
    honest_reference: { tiers: honestSummary, flags: flagRates(honest), mean_kwh_per_home_month: r3(sumOf(honest.map((r) => r.kwh)) / (honest.length || 1)), v2_quoted: { F1: 0.022, F1P: 0.022 } },
    sybil_appendix_G2_20pct: { fakes: summarise(sybil.fakes), honest: summarise(sybil.honest), one_at_a_time_G2: byGen.G2_SUNSHINE_SCALED.tiers },
    honest_reference_matched_cells: (() => { const used = new Set(fakes.map((f) => `${f.month}|${f.cell}`)); const m = honest.filter((h) => used.has(`${h.month}|${h.cell}`)); return { tiers: summarise(m), f0_block_rate: r6(m.filter((r) => r.f0).length / (m.length || 1)) }; })(),
    honest_f0_block_rate: r6(honest.filter((r) => r.f0).length / (honest.length || 1)),
    post_hoc_exploratory: {
      note: 'Not pre-registered. Added after review (Gemini Neon, round 3) to show every check scores fakes and to test whether a stricter or extra public-data rule could close the gap.',
      positive_control_G2_inflated_x1_5: { tiers: summarise(control), flags: flagRates(control) },
      weather_coherence: {
        definition: 'correlation of day-to-day deviations (per kW, each half-hour slot minus its monthly mean) with the leave-one-out mean of the real homes in the cell',
        honest_quantiles: (() => { const v = honest.map((r) => r.coherence).filter(Number.isFinite).sort((a, b) => a - b); return Object.fromEntries([0.01, 0.05, 0.25, 0.5].map((q) => [q, r6(v[Math.floor(q * v.length)])])); })(),
        fake_median: Object.fromEntries(GENERATORS.map((g) => [g, median(fakes.filter((f) => f.generator === g).map((f) => f.coherence).filter(Number.isFinite))])),
        frontier: frontier(honest.filter((h) => new Set(fakes.map((f) => `${f.month}|${f.cell}`)).has(`${h.month}|${h.cell}`)), Object.fromEntries(GENERATORS.map((g) => [g, fakes.filter((f) => f.generator === g)])), 'coherence', { suspiciousWhen: 'low' }),
      },
      stricter_thresholds: Object.fromEntries(['weather_ratio', 'peer_ratio'].map((m) => [m, frontier(honest, Object.fromEntries(GENERATORS.map((g) => [g, fakes.filter((f) => f.generator === g)])), m, { suspiciousWhen: 'high' })])),
    },
    issuance_under_current_rule: '0 for every generator: no registered independent issuer signs a record for a site that does not exist, and level 1 is not mintable',
    predictions,
    runtime_seconds: Math.round((Date.now() - started) / 1000),
  };
  await mkdir(args.out, { recursive: true });
  await writeFile(path.join(args.out, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
  await writeFile(path.join(args.out, 'FAKE_HASHES.csv'), `generator,month,cell,k,sha256\n${hashes.join('\n')}\n`);
  if (args.publish) {
    await writeFile(path.join(BENCH, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
    await writeFile(path.join(BENCH, 'FAKE_HASHES.csv'), `generator,month,cell,k,sha256\n${hashes.join('\n')}\n`);
  }
  console.log(JSON.stringify({ predictions: Object.fromEntries(Object.entries(predictions).map(([k, v]) => [k, { observed: v.observed, held: v.held }])),
    pooled_issuance: pooledIssuance, honest_F1P: honestSummary.F1P.held_rate, runtime_seconds: results.runtime_seconds }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
