#!/usr/bin/env node
// Would a correlation copy check stop the forgers that the exact-match copy check misses?
// Exploratory, not pre-registered (added after outside review of the paper draft).
//
// The check: hold a site whose half-hourly deviations correlate with any ONE neighbour more closely
// than real homes' do. Its limit is set like the screen's other limits: the 99.5th percentile of real
// home months in the 2010-11 calibration year. It is added to fabricated-site benchmark v1 under the
// protocol's hold rule (a check that cannot run also holds), in two settings:
//   source_in_scheme: the file the forger copied is among the neighbours compared against;
//   source_outside:   it is not (the forger bought or was given a file from outside the scheme).
// It is then attacked by one-neighbour forgers who add more noise than the benchmark's ±3%.
//
//   node scripts/fabricated_site_correlation.mjs --source <Ausgrid dir> --context <CONTEXT.json> [--out FILE]
//
// Fakes are the benchmark's own (checked against FAKE_HASHES.csv) and the screen results without the
// new check are checked against RESULTS.json. No raw Ausgrid rows or generated series are written.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessClaimReadiness } from '../packages/constraint-core/src/claimReadiness.js';
import { clearSky, historicalReplay, neighbourBlend, neighbourTemplate, sunshineScaled, wilson } from './fabricated_site_benchmark.mjs';
import { fnv1a, intervalsFor, monthsOf, mulberry32, scenarios, sha256 } from './claim_readiness_benchmark.mjs';
import { casesFor, contextChecks, loadYearFile, monthContext } from './claim_readiness_benchmark_v2.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH = path.join(ROOT, 'docs/research/fabricated_site_benchmark_v1');
const V1_PROTOCOL = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json');
const V2_RESULTS = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v2/RESULTS.json');
const CALIBRATION_FILE = 'Solar home 2010-2011.csv';
const TEST_FILES = ['Solar home 2011-2012.csv', 'Solar home 2012-2013.csv'];
const GENERATORS = ['G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY'];
const CHECKS = ['REPEATED_DAYS', 'NIGHT_OUTPUT', 'WEATHER_YIELD', 'PEER_YIELD', 'COPIED_SERIES'];
const PER_CELL = 10;
const MIN_REAL = 10;
export const CALIBRATION_PERCENTILE = 0.995;
const SWEEP_PERCENTILES = [0.995, 0.99, 0.98, 0.95];
const NOISE_LEVELS = [0.03, 0.1, 0.2, 0.3];
const sumOf = (a) => a.reduce((x, y) => x + y, 0);
const r3 = (x) => Math.round(x * 1000) / 1000;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const seasonOf = (m) => (['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'])[m];
const dayKey = (startUtc) => new Date(startUtc + 10 * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '');

/** A half-hourly series per kW with each slot's mean over the period removed, so the sun curve drops out. */
export function deviations(series, capacityKw) {
  const days = series.length / 48;
  const slot = new Array(48).fill(0);
  for (let i = 0; i < series.length; i += 1) slot[i % 48] += series[i] / capacityKw / days;
  return Array.from(series, (v, i) => v / capacityKw - slot[i % 48]);
}

export function pearson(a, b) {
  let ma = 0; let mb = 0;
  for (let i = 0; i < a.length; i += 1) { ma += a[i] / a.length; mb += b[i] / a.length; }
  let sa = 0; let sb = 0; let sab = 0;
  for (let i = 0; i < a.length; i += 1) { const da = a[i] - ma; const db = b[i] - mb; sa += da * da; sb += db * db; sab += da * db; }
  return sa > 0 && sb > 0 ? sab / Math.sqrt(sa * sb) : 0;
}

/** Highest correlation with any one of the neighbours, skipping excluded ids; null when none is left. */
export function maxPeerCorrelation(mine, neighbours, excluded = new Set()) {
  let best = null;
  for (const [id, other] of neighbours) {
    if (excluded.has(id)) continue;
    const c = pearson(mine, other);
    if (best === null || c > best) best = c;
  }
  return best;
}

const neighboursByCell = (cases, cellOf) => {
  const out = new Map();
  for (const [id, kase] of cases) {
    const cell = cellOf(id);
    if (!out.has(cell)) out.set(cell, new Map());
    out.get(cell).set(id, deviations(kase.gg, kase.capacity_kw));
  }
  return out;
};

const rate = (records, passes) => {
  const n = records.length;
  const k = records.filter(passes).length;
  return { n, passed: k, pass_rate: n ? r6(k / n) : null, wilson95: wilson(k, n) };
};

async function main() {
  const argv = process.argv.slice(2);
  const args = { out: path.join(BENCH, 'CORRELATION_CHECK_RESULTS.json'), limit: null };
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!args.source || !args.context) throw new Error('usage: --source <dir> --context <CONTEXT.json> [--out FILE]');

  const protocol = JSON.parse(await readFile(path.join(BENCH, 'FROZEN_PROTOCOL.json')));
  const v1 = JSON.parse(await readFile(V1_PROTOCOL));
  for (const [name, expected] of Object.entries(v1.source.annual_files)) {
    if (sha256(await readFile(path.join(args.source, name))) !== expected) throw new Error(`${name} does not match its pin`);
  }
  const contextBytes = await readFile(args.context);
  if (sha256(contextBytes) !== protocol.source.context_sha256) throw new Error('CONTEXT.json does not match the protocol pin');
  const context = JSON.parse(contextBytes);
  const v2 = JSON.parse(await readFile(V2_RESULTS)).thresholds;
  const thresholds = { night: v2.night, weather: v2.weather, peer: v2.peer };
  const recordTolerance = v1.system_under_test.record_tolerance;
  const expectedHashes = new Map((await readFile(path.join(BENCH, 'FAKE_HASHES.csv'), 'utf8')).trim().split('\n').slice(1)
    .map((line) => { const parts = line.split(','); const hash = parts.pop(); return [parts.join(','), hash]; }));
  const cellOf = (id) => context.postcodes[context.customers[String(id)]].cell;
  const placeOf = (id) => context.postcodes[context.customers[String(id)]];
  const irr = (cell) => context.cells[cell].daily_kwh_m2;
  const maskCache = new Map();

  // Calibration year: what the forger knows, and where the new limit comes from.
  const calib = await loadYearFile({ source: args.source, limit: null }, CALIBRATION_FILE);
  const yields = new Map();
  const ratios = new Map();
  const olds = new Map();
  const calibration = [];
  for (const month of monthsOf(calib.yearStart)) {
    const cases = casesFor(calib, month, null);
    for (const cellMap of neighboursByCell(cases, cellOf).values()) {
      for (const [id, mine] of cellMap) {
        const c = maxPeerCorrelation(mine, cellMap, new Set([id]));
        if (c !== null) calibration.push(c);
      }
    }
    for (const [id, kase] of cases) {
      const cell = cellOf(id);
      const total = sumOf(kase.gg);
      const key = `${cell}|${month.month}`;
      if (!yields.has(key)) yields.set(key, []);
      yields.get(key).push(total / kase.capacity_kw / kase.days);
      const irrMonth = sumOf(kase.starts.filter((_, i) => i % 48 === 0).map((s) => irr(cell)[dayKey(s)] ?? 0));
      const sk = `${cell}|${seasonOf(month.month)}`;
      if (!ratios.has(sk)) ratios.set(sk, []);
      if (irrMonth > 0) ratios.get(sk).push(total / kase.capacity_kw / irrMonth);
      if (!olds.has(key)) olds.set(key, []);
      olds.get(key).push({ id, gg: kase.gg, starts: kase.starts, capacity_kw: kase.capacity_kw });
    }
  }
  calibration.sort((a, b) => a - b);
  const limitAt = (p) => calibration[Math.min(calibration.length - 1, Math.ceil(p * calibration.length) - 1)];
  const limit = limitAt(CALIBRATION_PERCENTILE);

  /** The benchmark's screen under the protocol's rule: file checks block, or any check holds or cannot run. */
  async function screenPasses({ id, ctx, generation, capacityKw, kase, site }) {
    const intervals = intervalsFor(kase, generation, kase.gc.map((v, i) => r3(v + kase.cl[i])));
    const checks = contextChecks({ id, ctx, generation: Float64Array.from(generation), capacityKw, thresholds, intervals });
    const readiness = await assessClaimReadiness({ intervals, claim: { basis: 'generation', kwh: r3(sumOf(generation)), purpose: 'benchmark', period_start: kase.period_start, period_end: kase.period_end },
      site: { ...site, capacity_kw: capacityKw }, other_claims: [], independent_records: [], record_tolerance: recordTolerance });
    return readiness.status !== 'BLOCK' && CHECKS.every((c) => checks[c].status === 'PASS');
  }

  const honest = [];
  const fakes = [];
  const noisy = [];
  let verified = 0;
  for (const file of TEST_FILES) {
    const year = await loadYearFile({ source: args.source, limit: null }, file);
    for (const month of monthsOf(year.yearStart)) {
      const cases = casesFor(year, month, null);
      if (!cases.size) continue;
      const ctx = monthContext(month, cases, context, maskCache);
      const neighbours = neighboursByCell(cases, cellOf);
      const byCell = new Map();
      for (const id of cases.keys()) { const c = cellOf(id); if (!byCell.has(c)) byCell.set(c, []); byCell.get(c).push(id); }
      for (const [id, kase] of cases) {
        const cell = cellOf(id);
        honest.push({
          matched: byCell.get(cell).length >= MIN_REAL,
          base: await screenPasses({ id, ctx, generation: kase.gg, capacityKw: kase.capacity_kw, kase, site: scenarios(kase, null).list.CLEAN.site }),
          corr: maxPeerCorrelation(neighbours.get(cell).get(id), neighbours.get(cell), new Set([id])),
        });
      }
      for (const [cell, ids] of [...byCell].sort()) {
        if (ids.length < MIN_REAL) continue;
        for (const generator of GENERATORS) {
          for (let k = 0; k < PER_CELL; k += 1) {
            const seed = `${generator}|${month.label}|${cell}|${k}`;
            const random = mulberry32(fnv1a(seed));
            const pick = () => ids[Math.floor(random() * ids.length)];
            const tId = pick();
            const t = cases.get(tId);
            const place = placeOf(t.customer);
            const capacityKw = cases.get(pick()).capacity_kw;
            const base = { starts: t.starts, lat: place.lat, lon: place.lon, capacityKw, irradianceByDay: irr(cell), random };
            const sources = new Set();
            let generation;
            if (generator === 'G1_CLEAR_SKY') generation = clearSky({ ...base, dailyYieldPerKw: median(yields.get(`${cell}|${month.month}`)) });
            else if (generator === 'G2_SUNSHINE_SCALED') generation = sunshineScaled({ ...base, performanceRatio: median(ratios.get(`${cell}|${seasonOf(month.month)}`)) });
            else if (generator === 'G3_NEIGHBOUR_TEMPLATE') { sources.add(tId); generation = neighbourTemplate({ ...base, source: t.gg, sourceCapacityKw: t.capacity_kw }); }
            else if (generator === 'G4_NEIGHBOUR_BLEND') {
              let otherId = pick();
              for (let tries = 0; cases.get(otherId).customer === t.customer && tries < 20; tries += 1) otherId = pick();
              const other = cases.get(otherId);
              sources.add(tId).add(otherId);
              generation = neighbourBlend({ ...base, a: t.gg, aCapacityKw: t.capacity_kw, b: other.gg, bCapacityKw: other.capacity_kw });
            } else {
              const list = olds.get(`${cell}|${month.month}`) ?? [];
              if (!list.length) continue;
              const o = list[Math.floor(random() * list.length)];
              sources.add(o.id);
              generation = historicalReplay({ ...base, old: o.gg, oldStarts: o.starts, oldCapacityKw: o.capacity_kw });
            }
            const key = `${generator},${month.label},${cell},${k}`;
            if (expectedHashes.get(key) !== sha256(generation.join('\n'))) throw new Error(`fake differs from the benchmark's: ${key}`);
            verified += 1;
            const screen = async (series) => {
              ctx.homes.set('FAKE', { cell, mask: ctx.homes.get(t.customer).mask, honestYield: sumOf(series) / capacityKw, generation: Float64Array.from(series) });
              const passed = await screenPasses({ id: 'FAKE', ctx, generation: series, capacityKw, kase: t, site: scenarios(t, null).list.CLEAN.site });
              ctx.homes.delete('FAKE');
              return passed;
            };
            const mine = deviations(generation, capacityKw);
            fakes.push({
              generator,
              base: await screen(generation),
              corrIn: maxPeerCorrelation(mine, neighbours.get(cell)),
              corrOut: maxPeerCorrelation(mine, neighbours.get(cell), sources),
            });
            // The one-neighbour forger again, with more noise: same source, same capacity.
            if (generator === 'G3_NEIGHBOUR_TEMPLATE') {
              for (const amplitude of NOISE_LEVELS.slice(1)) {
                const noise = mulberry32(fnv1a(`noise|${amplitude}|${seed}`));
                const scale = (capacityKw / t.capacity_kw) * (0.9 + noise() * 0.2);
                const series = t.gg.map((v) => r3(Math.min(Math.max(0, v * scale * (1 - amplitude + noise() * 2 * amplitude)), capacityKw * 0.5)));
                const dev = deviations(series, capacityKw);
                noisy.push({ amplitude, base: await screen(series), corrIn: maxPeerCorrelation(dev, neighbours.get(cell)), corrOut: maxPeerCorrelation(dev, neighbours.get(cell), sources) });
              }
            }
          }
        }
      }
      process.stderr.write(`${month.label}: ${fakes.length} fakes, ${honest.length} honest\n`);
    }
  }
  if (verified !== expectedHashes.size) throw new Error(`verified ${verified} fakes, the benchmark has ${expectedHashes.size}`);

  // The screen without the new check must reproduce the benchmark's published results.
  const published = JSON.parse(await readFile(path.join(BENCH, 'RESULTS.json')));
  for (const generator of GENERATORS) {
    const got = rate(fakes.filter((f) => f.generator === generator), (f) => f.base).pass_rate;
    const want = published.generators[generator].tiers.F1P_STRICT.pass_rate;
    if (Math.abs(got - want) > 1e-6) throw new Error(`${generator}: base pass rate ${got} differs from RESULTS.json ${want}`);
  }
  const gotHonest = rate(honest, (h) => h.base).pass_rate;
  if (Math.abs(gotHonest - (1 - published.honest_reference.tiers.F1P_STRICT.held_rate)) > 2e-6) throw new Error(`honest base pass rate ${gotHonest} differs from RESULTS.json`);

  // A site with no neighbour to compare with cannot be checked, so it is held.
  const passesAt = (cut, field) => (r) => r.base && r[field] !== null && r[field] <= cut;
  const summary = (cut) => {
    const pooled = fakes.filter((f) => f.generator !== 'G1_CLEAR_SKY');
    const matched = honest.filter((h) => h.matched);
    return {
      limit: r6(cut),
      honest_matched_cells: { without: rate(matched, (h) => h.base), with: rate(matched, passesAt(cut, 'corr')) },
      by_generator: Object.fromEntries(GENERATORS.map((g) => {
        const records = fakes.filter((f) => f.generator === g);
        return [g, { without: rate(records, (f) => f.base), source_in_scheme: rate(records, passesAt(cut, 'corrIn')), source_outside: rate(records, passesAt(cut, 'corrOut')) }];
      })),
      pooled_G2_to_G5: { without: rate(pooled, (f) => f.base), source_in_scheme: rate(pooled, passesAt(cut, 'corrIn')), source_outside: rate(pooled, passesAt(cut, 'corrOut')) },
    };
  };
  const atNoise = (cut) => (amplitude) => {
    const records = amplitude === NOISE_LEVELS[0] ? fakes.filter((f) => f.generator === 'G3_NEIGHBOUR_TEMPLATE') : noisy.filter((f) => f.amplitude === amplitude);
    return { noise: amplitude, median_correlation_source_in_scheme: r6(median(records.map((f) => f.corrIn))),
      without: rate(records, (f) => f.base), source_in_scheme: rate(records, passesAt(cut, 'corrIn')), source_outside: rate(records, passesAt(cut, 'corrOut')) };
  };
  const results = {
    schema: 'policylab.fabricated_site_correlation.v1',
    status: 'exploratory, not pre-registered',
    check: 'hold when the highest correlation with any one neighbour exceeds the limit, or no neighbour exists',
    hold_rule: 'the protocol: any check that holds or cannot run holds',
    calibration: { year: '2010-07 to 2011-06', percentile: CALIBRATION_PERCENTILE, home_months: calibration.length },
    fakes_verified_against_FAKE_HASHES: verified,
    primary: summary(limit),
    limit_sweep: SWEEP_PERCENTILES.map((p) => ({ calibration_percentile: p, ...summary(limitAt(p)), noisier_one_neighbour_forger: NOISE_LEVELS.map(atNoise(limitAt(p))) })),
    noisier_one_neighbour_forger: NOISE_LEVELS.map(atNoise(limit)),
  };
  await writeFile(args.out, `${JSON.stringify(results, null, 2)}\n`);
  const pct = (x) => `${(x.pass_rate * 100).toFixed(1).padStart(5)}%`;
  console.log(`limit ${results.primary.limit} from ${calibration.length} calibration home months`);
  console.log(`real homes (matched cells): ${pct(results.primary.honest_matched_cells.without)} -> ${pct(results.primary.honest_matched_cells.with)}`);
  for (const [g, x] of [...Object.entries(results.primary.by_generator), ['POOLED G2-G5', results.primary.pooled_G2_to_G5]]) {
    console.log(`${g.padEnd(24)} without ${pct(x.without)}  source in ${pct(x.source_in_scheme)}  source outside ${pct(x.source_outside)}`);
  }
  for (const s of results.limit_sweep) console.log(`sweep p${s.calibration_percentile}: limit ${s.limit} honest ${pct(s.honest_matched_cells.with)} pooled in ${pct(s.pooled_G2_to_G5.source_in_scheme)} out ${pct(s.pooled_G2_to_G5.source_outside)} G3 in ${pct(s.by_generator.G3_NEIGHBOUR_TEMPLATE.source_in_scheme)}`);
  for (const s of results.limit_sweep) console.log(`p${s.calibration_percentile} noisier, source in: ${s.noisier_one_neighbour_forger.map((n) => `±${n.noise * 100}% ${pct(n.source_in_scheme)} (median r ${n.median_correlation_source_in_scheme})`).join('  ')}`);
  for (const n of results.noisier_one_neighbour_forger) console.log(`G3 noise ±${n.noise * 100}%: without ${pct(n.without)}  source in ${pct(n.source_in_scheme)}  outside ${pct(n.source_outside)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
