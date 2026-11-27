#!/usr/bin/env node
// Claim-readiness benchmark v2: what each verification step buys.
//
//   node scripts/claim_readiness_benchmark_v2.mjs --source <dir> --context <CONTEXT.json> [--out <dir>] [--limit-customers N] [--publish]
//
// Follows docs/research/claim_readiness_benchmark_v2/FROZEN_PROTOCOL.json, committed and pushed
// before this runner. Cases, v1 faults and the simulated record come from the v1 runner unchanged.
// Thresholds are calibrated on CLEAN 2010-11 cases; predictions are scored on 2011-13 only.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessClaimReadiness } from '../packages/constraint-core/src/claimReadiness.js';
import {
  checkCopiedSeries,
  checkNightOutput,
  checkPeerYield,
  checkRepeatedDays,
  checkWeatherYield,
  nearestRankPercentile,
  nightMask,
  weatherYieldMetric,
} from '../packages/constraint-core/src/contextChecks.js';
import {
  buildCase, derivedCsvSha, fnv1a, intervalsFor, iso, loadYear, monthsOf, mulberry32, record, scenarios, sha256, sum,
} from './claim_readiness_benchmark.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V1_PROTOCOL = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json');
const BENCH_DIR = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v2');
const PROTOCOL_PATH = path.join(BENCH_DIR, 'FROZEN_PROTOCOL.json');
const CALIBRATION_FILE = 'Solar home 2010-2011.csv';
const TIERS = ['F0', 'F1', 'F1P', 'R', 'F1PR'];
const CONTEXT_IDS = ['REPEATED_DAYS', 'NIGHT_OUTPUT', 'WEATHER_YIELD', 'PEER_YIELD', 'COPIED_SERIES'];
const SCALES = [['SCALE_1_05', 1.05], ['SCALE_1_10', 1.1], ['SCALE_1_25', 1.25], ['SCALE_1_50', 1.5], ['SCALE_2_00', 2]];
const fail = (message) => { throw new Error(`claim readiness benchmark v2: ${message}`); };
const round6 = (x) => Math.round(x * 1e6) / 1e6;
const rate = (count, n) => (n ? round6(count / n) : null);

function parseArgs(argv) {
  const args = { out: path.join(ROOT, 'dist/research/readiness-benchmark-v2/run') };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--publish') args.publish = true;
    else if (['--source', '--context', '--out', '--limit-customers'].includes(key)) { args[key.slice(2)] = argv[i + 1]; i += 1; }
    else fail(`unknown option ${key}`);
  }
  if (!args.source || !args.context) fail('usage: --source <dir> --context <CONTEXT.json> [--out <dir>] [--limit-customers N] [--publish]');
  const out = path.resolve(args.out);
  if (out.startsWith(path.join(ROOT, 'docs')) || out.startsWith(path.join(ROOT, 'frontend'))) fail('--out must not be a tracked or public folder');
  return { ...args, out, limit: args['limit-customers'] ? Number(args['limit-customers']) : null };
}

const seasonOf = (monthIndex) => (['DJF', 'DJF', 'MAM', 'MAM', 'MAM', 'JJA', 'JJA', 'JJA', 'SON', 'SON', 'SON', 'DJF'])[monthIndex];

/** Per-month shared context: night masks per postcode, irradiation per cell, honest yields per home. */
export function monthContext(month, cases, context, maskCache) {
  const first = cases.values().next().value;
  const shell = first.starts.map((start) => ({ window_start: start, window_end: start + 1_800_000 }));
  const daysPrefix = month.label; // YYYY-MM
  const irradiation = {};
  for (const [cell, data] of Object.entries(context.cells)) {
    let total = 0;
    for (const [date, value] of Object.entries(data.daily_kwh_m2)) if (`${date.slice(0, 4)}-${date.slice(4, 6)}` === daysPrefix) total += value;
    irradiation[cell] = total;
  }
  const homes = new Map();
  for (const [id, kase] of cases) {
    const postcode = context.customers[String(id)];
    const place = context.postcodes[postcode];
    if (!place) fail(`no context for customer ${id} postcode ${postcode}`);
    const maskKey = `${postcode}|${month.label}`;
    if (!maskCache.has(maskKey)) maskCache.set(maskKey, nightMask(shell, place.lat, place.lon));
    homes.set(id, {
      cell: place.cell,
      mask: maskCache.get(maskKey),
      honestYield: sum(kase.gg) / kase.capacity_kw,
      generation: Float64Array.from(kase.gg),
    });
  }
  return { irradiation, homes, season: seasonOf(month.month) };
}

export function peerYields(ctx, id) {
  const me = ctx.homes.get(id);
  const peers = [];
  for (const [otherId, other] of ctx.homes) if (otherId !== id && other.cell === me.cell) peers.push(other.honestYield);
  return peers;
}

export function contextChecks({ id, ctx, generation, capacityKw, thresholds, intervals }) {
  const me = ctx.homes.get(id);
  const total = generation.reduce((a, b) => a + b, 0);
  const registry = [];
  for (const [otherId, other] of ctx.homes) if (otherId !== id) registry.push({ id: otherId, generation: other.generation });
  return {
    REPEATED_DAYS: checkRepeatedDays(intervals, { capacityKw }),
    NIGHT_OUTPUT: checkNightOutput(intervals, me.mask, { capacityKw, thresholdKwhPerKw: thresholds.night }),
    WEATHER_YIELD: checkWeatherYield(total, { capacityKw, irradiationKwhM2: ctx.irradiation[me.cell], thresholdRatio: thresholds.weather[ctx.season] }),
    PEER_YIELD: checkPeerYield(total / capacityKw, peerYields(ctx, id), { thresholdRatio: thresholds.peer }),
    COPIED_SERIES: checkCopiedSeries(generation, registry),
  };
}

export function jitteredReplay(kase) {
  let best = 0;
  let bestKwh = -1;
  for (let d = 0; d < kase.days; d += 1) {
    let kwh = 0;
    for (let i = d * 48; i < d * 48 + 48; i += 1) kwh += kase.gg[i];
    if (kwh > bestKwh) { bestKwh = kwh; best = d; }
  }
  const random = mulberry32(fnv1a(`${kase.customer}|${kase.month}|jitter`));
  return kase.gg.map((_, i) => Math.round(kase.gg[best * 48 + (i % 48)] * (1 + (random() * 0.06 - 0.03)) * 1000) / 1000);
}

export async function loadYearFile(args, name) {
  const customers = await loadYear(path.join(args.source, name));
  let ids = [...customers.keys()].sort((a, b) => a - b);
  if (args.limit) ids = ids.slice(0, args.limit);
  return { customers, ids, yearStart: Number(name.match(/(\d{4})-\d{4}/)[1]) };
}

export function casesFor(year, month, exclusions) {
  const cases = new Map();
  for (const id of year.ids) {
    const kase = buildCase(year.customers.get(id), month);
    if (kase) cases.set(id, kase);
    else if (exclusions) exclusions.push({ customer: id, month: month.label, reason: 'missing GG or GC day' });
  }
  return cases;
}

async function calibrate(args, context, maskCache) {
  const year = await loadYearFile(args, CALIBRATION_FILE);
  const night = [];
  const weather = { DJF: [], MAM: [], JJA: [], SON: [] };
  const peer = [];
  let peerNotApplicable = 0;
  for (const month of monthsOf(year.yearStart)) {
    const cases = casesFor(year, month, null);
    if (!cases.size) continue;
    const ctx = monthContext(month, cases, context, maskCache);
    for (const [id, kase] of cases) {
      const me = ctx.homes.get(id);
      let nightKwh = 0;
      kase.gg.forEach((value, i) => { if (me.mask[i]) nightKwh += value; });
      night.push(nightKwh / kase.capacity_kw);
      const w = weatherYieldMetric(sum(kase.gg), kase.capacity_kw, ctx.irradiation[me.cell]);
      if (w != null) weather[ctx.season].push(w);
      const peers = peerYields(ctx, id);
      if (peers.length >= 10) {
        const sorted = [...peers].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        if (median > 0) peer.push(me.honestYield / median);
      } else peerNotApplicable += 1;
    }
  }
  return {
    night: Math.max(0.01, nearestRankPercentile(night, 99.5)),
    weather: Object.fromEntries(Object.entries(weather).map(([season, values]) => [season, nearestRankPercentile(values, 99.5)])),
    peer: nearestRankPercentile(peer, 99.5),
    calibration_counts: { night: night.length, weather: Object.fromEntries(Object.entries(weather).map(([k, v]) => [k, v.length])), peer: peer.length, peer_not_applicable: peerNotApplicable },
  };
}

function emptyCell() {
  return { n: 0, detected: Object.fromEntries(TIERS.map((t) => [t, 0])), flags: Object.fromEntries(CONTEXT_IDS.map((c) => [c, 0])), not_applicable: Object.fromEntries(CONTEXT_IDS.map((c) => [c, 0])) };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const v1Protocol = JSON.parse(await readFile(V1_PROTOCOL));
  const protocolBytes = await readFile(PROTOCOL_PATH);
  const protocol = JSON.parse(protocolBytes);
  for (const [name, expected] of Object.entries(v1Protocol.source.annual_files)) {
    const actual = sha256(await readFile(path.join(args.source, name)));
    if (actual !== expected) fail(`${name} SHA-256 ${actual} does not match the v1 pin ${expected}`);
  }
  const contextBytes = await readFile(args.context);
  if (sha256(contextBytes) !== protocol.context_data.context_json_sha256) fail('CONTEXT.json does not match the protocol pin');
  const context = JSON.parse(contextBytes);
  const started = Date.now();
  const maskCache = new Map();

  const thresholds = await calibrate(args, context, maskCache);
  process.stderr.write(`calibrated: ${JSON.stringify(thresholds)}\n`);

  const scenarioNames = ['CLEAN', 'SPLIT_CLAIM_OK', 'UNDECLARED_OTHER_CLAIMS', ...Object.keys(v1Protocol.faults), 'REPLAY_JITTERED'];
  const cells = { calibration: {}, test: {} };
  for (const split of Object.keys(cells)) for (const name of scenarioNames) cells[split][name] = emptyCell();
  const exclusions = [];
  const caseHashes = [];
  const counts = { calibration: 0, test: 0 };

  for (const name of Object.keys(v1Protocol.source.annual_files)) {
    const split = name === CALIBRATION_FILE ? 'calibration' : 'test';
    const year = await loadYearFile(args, name);
    for (const month of monthsOf(year.yearStart)) {
      const cases = casesFor(year, month, exclusions);
      if (!cases.size) continue;
      const ctx = monthContext(month, cases, context, maskCache);
      const includedIds = [...cases.keys()];
      for (const [index, id] of includedIds.entries()) {
        const kase = cases.get(id);
        counts[split] += 1;
        caseHashes.push(`${id},${kase.month},${split},${derivedCsvSha(kase)}`);
        let partner = null;
        for (let step = 1; step < includedIds.length; step += 1) {
          const other = cases.get(includedIds[(index + step) % includedIds.length]);
          if (other.capacity_kw !== kase.capacity_kw) { partner = other; break; }
        }
        const { list, total } = scenarios(kase, partner);
        const jittered = jitteredReplay(kase);
        list.REPLAY_JITTERED = { file: { generation: jittered, load: list.CLEAN.file.load }, claim: { ...list.CLEAN.claim, kwh: sum(jittered) }, site: list.CLEAN.site, other_claims: [] };
        const rec = record(kase, total);
        const fileCache = new Map();
        for (const scenarioName of scenarioNames) {
          const scenario = list[scenarioName];
          if (!scenario) { exclusions.push({ customer: id, month: kase.month, reason: `${scenarioName} not constructible` }); continue; }
          if (!fileCache.has(scenario.file)) {
            const intervals = intervalsFor(kase, scenario.file.generation, scenario.file.load);
            fileCache.set(scenario.file, { intervals, generation: Float64Array.from(scenario.file.generation), checks: new Map() });
          }
          const file = fileCache.get(scenario.file);
          const capacityKw = scenario.site.capacity_kw;
          if (!file.checks.has(capacityKw)) file.checks.set(capacityKw, contextChecks({ id, ctx, generation: file.generation, capacityKw, thresholds, intervals: file.intervals }));
          const checks = file.checks.get(capacityKw);
          const v1 = {};
          for (const condition of ['R0_NO_RECORD', 'R1_RECORD']) {
            const result = await assessClaimReadiness({
              intervals: file.intervals,
              claim: scenario.claim,
              site: scenario.site,
              other_claims: scenario.other_claims,
              independent_records: condition === 'R1_RECORD' ? [rec] : [],
              record_tolerance: v1Protocol.system_under_test.record_tolerance,
            });
            v1[condition] = result.status === 'BLOCK';
          }
          const held = (ids) => ids.some((cid) => checks[cid].status === 'HOLD');
          const free = held(['REPEATED_DAYS', 'NIGHT_OUTPUT', 'WEATHER_YIELD', 'PEER_YIELD']);
          const copied = held(['COPIED_SERIES']);
          const tiers = { F0: v1.R0_NO_RECORD, F1: v1.R0_NO_RECORD || free, F1P: v1.R0_NO_RECORD || free || copied, R: v1.R1_RECORD, F1PR: v1.R1_RECORD || free || copied };
          const cell = cells[split][scenarioName];
          cell.n += 1;
          for (const tier of TIERS) if (tiers[tier]) cell.detected[tier] += 1;
          for (const cid of CONTEXT_IDS) {
            if (checks[cid].status === 'HOLD') cell.flags[cid] += 1;
            if (checks[cid].status === 'NOT_APPLICABLE') cell.not_applicable[cid] += 1;
          }
        }
      }
      process.stderr.write(`${month.label}: ${counts.calibration + counts.test} customer-months, ${Math.round((Date.now() - started) / 1000)} s\n`);
    }
  }

  const summarize = (split) => Object.fromEntries(Object.entries(cells[split]).map(([name, cell]) => [name, {
    n: cell.n,
    detection: Object.fromEntries(TIERS.map((t) => [t, rate(cell.detected[t], cell.n)])),
    flag_rate: Object.fromEntries(CONTEXT_IDS.map((c) => [c, rate(cell.flags[c], cell.n)])),
    not_applicable: cell.not_applicable,
  }]));
  const test = summarize('test');
  const d = (name, tier) => test[name].detection[tier];
  const f = (name, check) => test[name].flag_rate[check];

  const value = {};
  for (const tier of TIERS) {
    let margin = 1;
    for (const [name, k] of SCALES) if (d(name, tier) < 0.5) margin = k;
    const at = SCALES.find(([, k]) => k === margin);
    const detectionAtMargin = at ? d(at[0], tier) : null;
    value[tier] = {
      honest_hold_rate: d('CLEAN', tier),
      undetected_inflation_margin: margin,
      detection_at_margin: detectionAtMargin,
      excess_kwh_per_100_honest: at ? round6((margin - 1) * 100 * (1 - detectionAtMargin)) : 0,
    };
  }

  const predictions = {
    V1: f('CLEAN', 'REPEATED_DAYS') <= 0.001,
    V2: f('CLEAN', 'NIGHT_OUTPUT') <= 0.01,
    V3: d('CLEAN', 'F1') <= 0.03,
    V4: d('REPLAY_BEST_DAY', 'F1') >= 0.98,
    V5: d('NIGHT_INJECTION', 'F1') >= 0.98,
    V6: d('SCALE_1_10', 'F1') < 0.25,
    V7: d('SCALE_1_50', 'F1') >= 0.9,
    V8: d('REPLAY_JITTERED', 'F1') >= 0.5,
    V9: d('CROSS_SITE_SPLICE', 'F1P') >= 0.98 && d('CROSS_SITE_SPLICE', 'F1') < 0.6,
    V10: f('SCALE_1_25', 'PEER_YIELD') > f('SCALE_1_25', 'WEATHER_YIELD'),
    V11: value.F0.undetected_inflation_margin === 1.25 && value.F1.undetected_inflation_margin === 1.1 && value.R.undetected_inflation_margin === 1.05,
  };

  const results = {
    schema: 'policylab.claim_readiness_benchmark_results.v2',
    protocol_sha256: sha256(protocolBytes),
    context_json_sha256: sha256(contextBytes),
    evidence_grade: 'Real public meter data with synthetic fault transformations, a simulated independent record, postcode-level locations and 1-degree daily weather. Not field validation, not a fraud base rate.',
    limited_run: args.limit ? { customers_per_year: args.limit } : null,
    customer_months: counts,
    exclusions: { count: exclusions.length, by_reason: exclusions.reduce((acc, e) => ({ ...acc, [e.reason]: (acc[e.reason] || 0) + 1 }), {}) },
    thresholds,
    test_summary: test,
    calibration_summary: summarize('calibration'),
    value,
    predictions: Object.fromEntries(Object.entries(predictions).map(([pid, confirmed]) => [pid, { prediction: protocol.predictions[pid], confirmed }])),
    generated_at: iso(Date.now()),
  };

  await mkdir(args.out, { recursive: true });
  await writeFile(path.join(args.out, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
  await writeFile(path.join(args.out, 'CASE_HASHES.csv'), `customer,month,split,derived_csv_sha256\n${caseHashes.join('\n')}\n`);
  if (args.publish) {
    if (args.limit) fail('--publish needs a full run (no --limit-customers)');
    await writeFile(path.join(BENCH_DIR, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
  }
  console.log(`customer-months ${JSON.stringify(counts)}, ${Math.round((Date.now() - started) / 1000)} s`);
  console.log('thresholds', JSON.stringify(thresholds));
  console.log('detection on test years (F0 F1 F1P R F1PR):');
  for (const name of scenarioNames) console.log(`  ${name.padEnd(24)} ${TIERS.map((t) => String(d(name, t)).padEnd(9)).join(' ')}`);
  console.log('value', JSON.stringify(value));
  console.log('predictions:', Object.entries(predictions).map(([pid, ok]) => `${pid}:${ok ? 'confirmed' : 'FALSIFIED'}`).join(' '));
}

// Run only when executed directly; the mint-leakage benchmark imports the context builders above.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
