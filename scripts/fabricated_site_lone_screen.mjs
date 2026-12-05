#!/usr/bin/env node
// What the opt-in neighbourless weather fallback does to a site that does not exist (exploratory,
// not pre-registered). Every fake and every real home month of fabricated-site benchmark v1 is put
// through the product screen (screenFleet) with too few neighbours for the peer check, once strict and
// once with the weather fallback rule (tried as a product option on 3 December 2026 and removed
// because of this measurement), in two settings: ALONE (one file in the run), and with
// ONE OTHER FILE (one real home of the same cell). Weather thresholds are claim-readiness v2's
// seasonal ones. The fakes are the benchmark's own, checked series by series against FAKE_HASHES.csv.
//
//   node scripts/fabricated_site_lone_screen.mjs --source <Ausgrid dir> --context <CONTEXT.json> [--out FILE]
//
// No raw Ausgrid rows and no generated series are written.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { screenFleet } from '../packages/constraint-core/src/fleetScreen.js';
import { clearSky, historicalReplay, neighbourBlend, neighbourTemplate, sunshineScaled, wilson } from './fabricated_site_benchmark.mjs';
import { fnv1a, monthsOf, mulberry32, sha256 } from './claim_readiness_benchmark.mjs';
import { casesFor, loadYearFile } from './claim_readiness_benchmark_v2.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH = path.join(ROOT, 'docs/research/fabricated_site_benchmark_v1');
const V2_RESULTS = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v2/RESULTS.json');
const CALIBRATION_FILE = 'Solar home 2010-2011.csv';
const TEST_FILES = ['Solar home 2011-2012.csv', 'Solar home 2012-2013.csv'];
const GENERATORS = ['G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY'];
const PER_CELL = 10;
const MIN_REAL = 10;
const HALF_HOUR = 1_800_000;
const OFFSET_HOURS = 10;
const sumOf = (a) => a.reduce((x, y) => x + y, 0);
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const seasonOf = (m) => (['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'])[m];
const dayKey = (startUtc) => new Date(startUtc + OFFSET_HOURS * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '');

/** One site screened with fewer neighbours than the peer check needs, strict and with the opt-in fallback. */
export function screenSmallRun({ starts, generation, capacityKw, lat, lon, irradianceByDay, weatherRatio, nightPerKwPerDay, peerRatio, others = [] }) {
  const asSite = (id, values, kw) => ({
    id, lat, lon, capacity_kw: kw, utc_offset_hours: OFFSET_HOURS,
    intervals: starts.map((s, i) => ({ window_start: s, window_end: s + HALF_HOUR, generation_kwh: values[i] })),
  });
  const sites = [asSite('TARGET', generation, capacityKw), ...others.map((o, i) => asSite(`OTHER-${i}`, o.generation, o.capacityKw))];
  const thresholds = { night_kwh_per_kw_per_day: nightPerKwPerDay, peer_ratio: peerRatio, weather_ratio: weatherRatio };
  const strict = screenFleet({
    sites, irradiance: Object.fromEntries(sites.map((s) => [s.id, irradianceByDay])), thresholds,
    options: { dstAmbiguous: true },
  })[0];
  // The fallback rule itself: a passing weather check clears a neighbour check that could not run.
  const weatherPassed = strict.checks.some((c) => c.id === 'WEATHER_YIELD' && c.status === 'PASS');
  const held = strict.checks
    .filter((c) => c.status === 'HOLD' && !(weatherPassed && c.id === 'PEER_YIELD' && c.could_not_check))
    .map((c) => c.id);
  return { strictPass: strict.status === 'PASS', fallbackPass: held.length === 0, held };
}

const rate = (records, key) => {
  const n = records.length;
  const k = records.filter((r) => r[key]).length;
  return { n, passed: k, pass_rate: n ? Math.round((k / n) * 1e6) / 1e6 : null, wilson95: wilson(k, n) };
};

async function main() {
  const argv = process.argv.slice(2);
  const args = { out: path.join(BENCH, 'LONE_SITE_FALLBACK_RESULTS.json') };
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!args.source || !args.context) throw new Error('usage: --source <dir> --context <CONTEXT.json> [--out FILE]');

  const protocol = JSON.parse(await readFile(path.join(BENCH, 'FROZEN_PROTOCOL.json')));
  const contextBytes = await readFile(args.context);
  if (sha256(contextBytes) !== protocol.source.context_sha256) throw new Error('CONTEXT.json does not match the protocol pin');
  const context = JSON.parse(contextBytes);
  const v2 = JSON.parse(await readFile(V2_RESULTS)).thresholds;
  const expected = new Map((await readFile(path.join(BENCH, 'FAKE_HASHES.csv'), 'utf8')).trim().split('\n').slice(1)
    .map((line) => { const parts = line.split(','); const hash = parts.pop(); return [parts.join(','), hash]; }));

  const cellOf = (id) => context.postcodes[context.customers[String(id)]].cell;
  const placeOf = (id) => context.postcodes[context.customers[String(id)]];
  const irr = (cell) => context.cells[cell].daily_kwh_m2;

  // What the forger knows: the calibration year (as in the benchmark runner).
  const calib = await loadYearFile({ source: args.source, limit: null }, CALIBRATION_FILE);
  const yields = new Map();
  const ratios = new Map();
  const olds = new Map();
  for (const month of monthsOf(calib.yearStart)) {
    for (const [id, kase] of casesFor(calib, month, null)) {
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
      olds.get(key).push({ gg: kase.gg, starts: kase.starts, capacity_kw: kase.capacity_kw });
    }
  }

  const SETTINGS = ['alone', 'with_one_other_file'];
  const fakes = { alone: [], with_one_other_file: [] };
  const honest = { alone: [], with_one_other_file: [] };
  let verified = 0;
  for (const file of TEST_FILES) {
    const year = await loadYearFile({ source: args.source, limit: null }, file);
    for (const month of monthsOf(year.yearStart)) {
      const cases = casesFor(year, month, null);
      if (!cases.size) continue;
      const season = seasonOf(month.month);
      const limits = { weatherRatio: v2.weather[season], nightPerKwPerDay: v2.night / 30.4, peerRatio: v2.peer };
      const byCell = new Map();
      for (const id of cases.keys()) { const c = cellOf(id); if (!byCell.has(c)) byCell.set(c, []); byCell.get(c).push(id); }
      // The one other file: a real home of the same cell, not the site itself.
      const companion = (cell, notCustomer, seed) => {
        const pool = (byCell.get(cell) ?? []).filter((id) => cases.get(id).customer !== notCustomer);
        if (!pool.length) return [];
        const other = cases.get(pool[Math.floor(mulberry32(fnv1a(seed))() * pool.length)]);
        return [{ generation: Array.from(other.gg), capacityKw: other.capacity_kw }];
      };
      for (const [id, kase] of cases) {
        const place = placeOf(id);
        const target = { starts: kase.starts, generation: Array.from(kase.gg), capacityKw: kase.capacity_kw, lat: place.lat, lon: place.lon, irradianceByDay: irr(cellOf(id)), ...limits };
        honest.alone.push(screenSmallRun(target));
        const others = companion(cellOf(id), kase.customer, `honest|${month.label}|${id}`);
        if (others.length) honest.with_one_other_file.push(screenSmallRun({ ...target, others }));
      }
      for (const [cell, ids] of [...byCell].sort()) {
        if (ids.length < MIN_REAL) continue;
        for (const generator of GENERATORS) {
          for (let k = 0; k < PER_CELL; k += 1) {
            const random = mulberry32(fnv1a(`${generator}|${month.label}|${cell}|${k}`));
            const pick = () => ids[Math.floor(random() * ids.length)];
            const t = cases.get(pick());
            const place = placeOf(t.customer);
            const capacityKw = cases.get(pick()).capacity_kw;
            const base = { starts: t.starts, lat: place.lat, lon: place.lon, capacityKw, irradianceByDay: irr(cell), random };
            let generation;
            if (generator === 'G1_CLEAR_SKY') generation = clearSky({ ...base, dailyYieldPerKw: median(yields.get(`${cell}|${month.month}`)) });
            else if (generator === 'G2_SUNSHINE_SCALED') generation = sunshineScaled({ ...base, performanceRatio: median(ratios.get(`${cell}|${season}`)) });
            else if (generator === 'G3_NEIGHBOUR_TEMPLATE') generation = neighbourTemplate({ ...base, source: t.gg, sourceCapacityKw: t.capacity_kw });
            else if (generator === 'G4_NEIGHBOUR_BLEND') {
              let other = cases.get(pick());
              for (let tries = 0; other.customer === t.customer && tries < 20; tries += 1) other = cases.get(pick());
              generation = neighbourBlend({ ...base, a: t.gg, aCapacityKw: t.capacity_kw, b: other.gg, bCapacityKw: other.capacity_kw });
            } else {
              const list = olds.get(`${cell}|${month.month}`) ?? [];
              if (!list.length) continue;
              const o = list[Math.floor(random() * list.length)];
              generation = historicalReplay({ ...base, old: o.gg, oldStarts: o.starts, oldCapacityKw: o.capacity_kw });
            }
            const key = `${generator},${month.label},${cell},${k}`;
            if (expected.get(key) !== sha256(generation.join('\n'))) throw new Error(`fake differs from the benchmark's: ${key}`);
            verified += 1;
            const target = { starts: t.starts, generation, capacityKw, lat: place.lat, lon: place.lon, irradianceByDay: irr(cell), ...limits };
            fakes.alone.push({ generator, ...screenSmallRun(target) });
            fakes.with_one_other_file.push({ generator, ...screenSmallRun({ ...target, others: companion(cell, t.customer, `fake|${key}`) }) });
          }
        }
      }
      process.stderr.write(`${month.label}: ${fakes.alone.length} fakes, ${honest.alone.length} honest\n`);
    }
  }
  if (verified !== expected.size) throw new Error(`verified ${verified} fakes, the benchmark has ${expected.size}`);

  const both = (records) => ({ strict: rate(records, 'strictPass'), weather_fallback: rate(records, 'fallbackPass') });
  const holdRates = (records) => Object.fromEntries([...new Set(records.flatMap((r) => r.held))].sort()
    .map((id) => [id, Math.round((records.filter((r) => r.held.includes(id)).length / records.length) * 1e6) / 1e6]));
  const settings = Object.fromEntries(SETTINGS.map((name) => [name, {
    honest_home_months: both(honest[name]),
    fakes_all: both(fakes[name]),
    fakes_G2_to_G5: both(fakes[name].filter((f) => f.generator !== 'G1_CLEAR_SKY')),
    by_generator: Object.fromEntries(GENERATORS.map((g) => [g, both(fakes[name].filter((f) => f.generator === g))])),
    holds_under_fallback: { honest: holdRates(honest[name]), fakes: holdRates(fakes[name]) },
  }]));
  const results = {
    schema: 'policylab.fabricated_site_lone_screen.v1',
    status: 'exploratory, not pre-registered',
    setting: 'fewer neighbours than the peer check needs; claim-readiness v2 seasonal weather thresholds; strict zero-gap completeness',
    fakes_verified_against_FAKE_HASHES: verified,
    settings,
  };
  await writeFile(args.out, `${JSON.stringify(results, null, 2)}\n`);
  for (const name of SETTINGS) {
    const r = settings[name];
    const line = (label, x) => console.log(`${label.padEnd(26)} strict ${(x.strict.pass_rate * 100).toFixed(1).padStart(5)}%   fallback ${(x.weather_fallback.pass_rate * 100).toFixed(1).padStart(5)}%   n=${x.strict.n}`);
    console.log(`\n== ${name}`);
    line('honest home months', r.honest_home_months);
    line('fakes G2-G5', r.fakes_G2_to_G5);
    for (const g of GENERATORS) line(g, r.by_generator[g]);
    console.log('holds under fallback', JSON.stringify(r.holds_under_fallback));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
