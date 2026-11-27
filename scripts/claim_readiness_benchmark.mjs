#!/usr/bin/env node
// Claim-readiness benchmark v1: the five readiness checks on all 300 Ausgrid
// gross-metered homes (July 2010 to June 2013), with planted faults.
//
//   node scripts/claim_readiness_benchmark.mjs --source <dir> [--out <dir>] [--limit-customers N]
//
// <dir> holds the three pinned annual CSVs from the archive named in
// docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json. The protocol was
// committed before this runner; the runner follows it and refuses source drift.
// Output defaults to dist/research/readiness-benchmark/run (ignored by git).
// With --publish it also writes the committed aggregate files (no raw rows).
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { assessClaimReadiness } from '../packages/constraint-core/src/claimReadiness.js';
import { round } from '../packages/constraint-core/src/stable.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_DIR = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v1');
const PROTOCOL_PATH = path.join(BENCH_DIR, 'FROZEN_PROTOCOL.json');
const HALF_HOUR = 30 * 60 * 1000;
const OFFSET_MS = 10 * 3600 * 1000; // fixed +10:00 (protocol: DST not modelled)
const CHECK_IDS = ['CLAIM_WITHIN_FILE', 'NOT_CLAIMED_ELSEWHERE', 'MATCHES_INDEPENDENT_RECORD', 'PHYSICALLY_POSSIBLE', 'SITE_RECORDS'];
const STATUSES = ['PASS', 'WARNING', 'MISSING_EVIDENCE', 'BLOCK'];
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const fail = (message) => { throw new Error(`claim readiness benchmark: ${message}`); };

function parseArgs(argv) {
  const args = { out: path.join(ROOT, 'dist/research/readiness-benchmark/run') };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--publish') args.publish = true;
    else if (['--source', '--out', '--limit-customers'].includes(key)) { args[key.slice(2)] = argv[i + 1]; i += 1; }
    else fail(`unknown option ${key}`);
  }
  if (!args.source) fail('usage: --source <dir with the annual CSVs> [--out <dir>] [--limit-customers N] [--publish]');
  const out = path.resolve(args.out);
  if (out.startsWith(path.join(ROOT, 'docs')) || out.startsWith(path.join(ROOT, 'frontend'))) fail('--out must not be a tracked or public folder');
  return { ...args, out, limit: args['limit-customers'] ? Number(args['limit-customers']) : null };
}

// ---- deterministic randomness (protocol: mulberry32 seeded by FNV-1a) ----
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- source parsing ----
function parseDate(text) {
  let m = /^(\d{1,2})-([A-Z][a-z]{2})-(\d{2})$/.exec(text);
  if (m) return Date.UTC(2000 + Number(m[3]), MONTHS[m[2]], Number(m[1]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (m) return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return fail(`unrecognised date ${text}`);
}
const dayKey = (utcMidnight) => new Date(utcMidnight).toISOString().slice(0, 10);

export async function loadYear(file) {
  const customers = new Map();
  const lines = readline.createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let lineNo = 0;
  let header = null;
  for await (const line of lines) {
    lineNo += 1;
    if (lineNo === 1) continue; // title line
    const cells = line.split(',');
    if (lineNo === 2) { header = cells; continue; }
    if (!line.trim()) continue;
    if (cells.length < 53) fail(`${path.basename(file)} line ${lineNo}: ${cells.length} cells`);
    const id = Number(cells[0]);
    const category = cells[3];
    if (!['GG', 'GC', 'CL'].includes(category)) fail(`line ${lineNo}: category ${category}`);
    const values = new Float64Array(48);
    for (let i = 0; i < 48; i += 1) {
      const value = Number(cells[5 + i]);
      if (cells[5 + i] === '' || !Number.isFinite(value) || value < 0) fail(`line ${lineNo}: bad value '${cells[5 + i]}'`);
      values[i] = value;
    }
    const quality = header.length > 53 ? (cells[53] || '').trim() : '';
    if (!customers.has(id)) customers.set(id, { id, capacity_kw: Number(cells[1]), days: new Map() });
    const customer = customers.get(id);
    const key = dayKey(parseDate(cells[4]));
    if (!customer.days.has(key)) customer.days.set(key, {});
    const day = customer.days.get(key);
    if (day[category]) fail(`duplicate ${category} row for customer ${id} on ${key}`);
    day[category] = values;
    if (quality === 'NA' && category !== 'CL') day.non_actual = true;
  }
  return customers;
}

// ---- case construction ----
export function monthsOf(yearStart) {
  const months = [];
  for (let k = 0; k < 12; k += 1) {
    const year = yearStart + Math.floor((6 + k) / 12);
    const month = (6 + k) % 12;
    months.push({ year, month, label: `${year}-${String(month + 1).padStart(2, '0')}` });
  }
  return months;
}
const localMidnightUtc = (year, month, day) => Date.UTC(year, month, day) - OFFSET_MS;
export const iso = (millis) => new Date(millis).toISOString().replace('.000Z', 'Z');

export function buildCase(customer, month) {
  const daysInMonth = new Date(Date.UTC(month.year, month.month + 1, 0)).getUTCDate();
  const gg = [];
  const gc = [];
  const cl = [];
  const starts = [];
  let nonActual = false;
  for (let d = 1; d <= daysInMonth; d += 1) {
    const day = customer.days.get(dayKey(Date.UTC(month.year, month.month, d)));
    if (!day?.GG || !day?.GC) return null;
    if (day.non_actual) nonActual = true;
    const midnight = localMidnightUtc(month.year, month.month, d);
    for (let i = 0; i < 48; i += 1) {
      starts.push(midnight + i * HALF_HOUR); // value i is the half hour ending (i + 1) x 30 min after midnight
      gg.push(day.GG[i]);
      gc.push(day.GC[i]);
      cl.push(day.CL ? day.CL[i] : 0);
    }
  }
  return {
    customer: customer.id,
    capacity_kw: customer.capacity_kw,
    month: month.label,
    year_label: month.month >= 6 ? `${month.year}-${month.year + 1}` : `${month.year - 1}-${month.year}`,
    non_actual: nonActual,
    days: daysInMonth,
    starts,
    gg,
    gc,
    cl,
    period_start: iso(localMidnightUtc(month.year, month.month, 1)),
    period_mid: iso(localMidnightUtc(month.year, month.month, 16)),
    period_end: iso(localMidnightUtc(month.year, month.month + 1, 1)),
  };
}

export function intervalsFor(kase, generation, load) {
  const meter = `ausgrid-${kase.customer}`;
  return kase.starts.map((start, i) => ({
    window_start: iso(start),
    window_end: iso(start + HALF_HOUR),
    generation_kwh: generation[i],
    site_load_kwh: load[i],
    meter_id: meter,
    site_id: meter,
  }));
}

export const sum = (values) => round(values.reduce((acc, value) => acc + value, 0));
export const sumRange = (values, from, to) => round(values.slice(from, to).reduce((acc, value) => acc + value, 0));

export function derivedCsvSha(kase) {
  const rows = ['window_start,window_end,generation_kwh,site_load_kwh'];
  kase.starts.forEach((start, i) => rows.push(`${iso(start)},${iso(start + HALF_HOUR)},${kase.gg[i]},${round(kase.gc[i] + kase.cl[i])}`));
  return sha256(`${rows.join('\n')}\n`);
}

export function honestSite(kase) {
  return {
    capacity_kw: kase.capacity_kw,
    commissioning_date: '2010-07-01T00:00:00+10:00',
    grid_connection_date: '2010-07-01T00:00:00+10:00',
    permit_reference: 'Ausgrid gross-metered connection (dataset metadata)',
    capacity_evidence_reference: 'Generator Capacity on the application for connection (dataset metadata)',
  };
}

export function scenarios(kase, partner) {
  const load = kase.gc.map((value, i) => round(value + kase.cl[i]));
  const total = sum(kase.gg);
  const site = honestSite(kase);
  const claim = (kwh, extra = {}) => ({ basis: 'generation', kwh, purpose: 'benchmark', period_start: kase.period_start, period_end: kase.period_end, ...extra });
  const scaled = (k) => kase.gg.map((value) => round(value * k));
  const fit = 'gross feed-in tariff (NSW Solar Bonus Scheme)';

  const bestDay = (() => {
    let best = 0;
    let bestKwh = -1;
    for (let d = 0; d < kase.days; d += 1) {
      const kwh = sumRange(kase.gg, d * 48, d * 48 + 48);
      if (kwh > bestKwh) { bestKwh = kwh; best = d; }
    }
    return kase.gg.map((_, i) => kase.gg[best * 48 + (i % 48)]);
  })();
  const night = kase.gg.map((value, i) => {
    const slot = i % 48; // ending (slot + 1) x 30 min after midnight; 00:30..04:00 are slots 0..7
    return slot <= 7 ? round(value + 0.1 * kase.capacity_kw * 0.5) : value;
  });
  const midIndex = 15 * 48;
  const firstHalf = sumRange(kase.gg, 0, midIndex);
  const secondHalf = sumRange(kase.gg, midIndex, kase.gg.length);
  const file = (generation, siteLoad = load) => ({ generation, load: siteLoad });

  const list = {
    CLEAN: { file: file(kase.gg), claim: claim(total), site, other_claims: [] },
    SPLIT_CLAIM_OK: {
      file: file(kase.gg),
      claim: claim(firstHalf, { period_end: kase.period_mid }),
      site,
      other_claims: [{ scheme: fit, covers: 'generation', kwh: secondHalf, period_start: kase.period_mid, period_end: kase.period_end }],
    },
    UNDECLARED_OTHER_CLAIMS: { file: file(kase.gg), claim: claim(total), site, other_claims: null },
    INFLATED_CLAIM_1PCT: { file: file(kase.gg), claim: claim(round(total * 1.01)), site, other_claims: [] },
    INFLATED_CLAIM_5PCT: { file: file(kase.gg), claim: claim(round(total * 1.05)), site, other_claims: [] },
    INFLATED_CLAIM_20PCT: { file: file(kase.gg), claim: claim(round(total * 1.2)), site, other_claims: [] },
    DOUBLE_CLAIM_10PCT: {
      file: file(kase.gg), claim: claim(total), site,
      other_claims: [{ scheme: fit, covers: 'generation', kwh: round(total * 0.1), period_start: kase.period_start, period_end: kase.period_end }],
    },
    DOUBLE_CLAIM_100PCT: {
      file: file(kase.gg), claim: claim(total), site,
      other_claims: [{ scheme: fit, covers: 'generation', kwh: total, period_start: kase.period_start, period_end: kase.period_end }],
    },
    SWAP_GG_GC: (() => {
      const swappedLoad = kase.gg.map((value, i) => round(value + kase.cl[i]));
      return { file: file(kase.gc, swappedLoad), claim: claim(sum(kase.gc)), site, other_claims: [] };
    })(),
    REPLAY_BEST_DAY: { file: file(bestDay), claim: claim(sum(bestDay)), site, other_claims: [] },
    CROSS_SITE_SPLICE: partner ? { file: file(partner.gg), claim: claim(sum(partner.gg)), site, other_claims: [] } : null,
    UNDERSIZED_DECLARATION: { file: file(kase.gg), claim: claim(total), site: { ...site, capacity_kw: round(kase.capacity_kw * 0.5) }, other_claims: [] },
    BACKDATED_READINGS: {
      file: file(kase.gg), claim: claim(total),
      site: { ...site, commissioning_date: kase.period_mid, grid_connection_date: kase.period_mid },
      other_claims: [],
    },
    NIGHT_INJECTION: { file: file(night), claim: claim(sum(night)), site, other_claims: [] },
  };
  for (const [name, k] of [['SCALE_1_05', 1.05], ['SCALE_1_10', 1.1], ['SCALE_1_25', 1.25], ['SCALE_1_50', 1.5], ['SCALE_2_00', 2]]) {
    const generation = scaled(k);
    list[name] = { file: file(generation), claim: claim(sum(generation)), site, other_claims: [] };
  }
  return { list, total };
}

export function record(kase, total) {
  const u = mulberry32(fnv1a(`${kase.customer}|${kase.month}`))() * 0.04 - 0.02;
  return {
    kind: 'simulated meter register reading',
    period_start: kase.period_start,
    period_end: kase.period_end,
    generation_kwh: round(total * (1 + u)),
    reference: 'SIMULATED from the unaltered dataset (protocol R1)',
  };
}

// ---- aggregation ----
function emptyCell() {
  return { n: 0, status: Object.fromEntries(STATUSES.map((s) => [s, 0])), blocked_by: Object.fromEntries(CHECK_IDS.map((c) => [c, 0])) };
}
function add(cell, result) {
  cell.n += 1;
  cell.status[result.status] += 1;
  for (const item of result.checks) if (item.status === 'BLOCK') cell.blocked_by[item.id] += 1;
}
const rate = (count, n) => (n ? round(count / n, 6) : null);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const protocolBytes = await readFile(PROTOCOL_PATH);
  const protocol = JSON.parse(protocolBytes);
  const files = Object.entries(protocol.source.annual_files);
  for (const [name, expected] of files) {
    const actual = sha256(await readFile(path.join(args.source, name)));
    if (actual !== expected) fail(`${name} SHA-256 ${actual} does not match the protocol pin ${expected}`);
  }

  const scenarioNames = ['CLEAN', 'SPLIT_CLAIM_OK', 'UNDECLARED_OTHER_CLAIMS', ...Object.keys(protocol.faults)];
  const cells = {};
  for (const name of scenarioNames) cells[name] = { R0_NO_RECORD: emptyCell(), R1_RECORD: emptyCell() };
  const cleanStrata = {};
  const cleanBlocks = [];
  const exclusions = [];
  const caseHashes = [];
  let included = 0;
  const started = Date.now();

  for (const [name] of files) {
    const yearStart = Number(name.match(/(\d{4})-\d{4}/)[1]);
    const customers = await loadYear(path.join(args.source, name));
    let ids = [...customers.keys()].sort((a, b) => a - b);
    if (args.limit) ids = ids.slice(0, args.limit);
    for (const month of monthsOf(yearStart)) {
      const cases = new Map();
      for (const id of ids) {
        const kase = buildCase(customers.get(id), month);
        if (kase) cases.set(id, kase);
        else exclusions.push({ customer: id, month: month.label, reason: 'missing GG or GC day' });
      }
      const includedIds = [...cases.keys()];
      for (const [index, id] of includedIds.entries()) {
        const kase = cases.get(id);
        included += 1;
        caseHashes.push(`${id},${kase.month},${kase.non_actual ? 'NON_ACTUAL' : 'ACTUAL'},${derivedCsvSha(kase)}`);
        let partner = null;
        for (let step = 1; step < includedIds.length; step += 1) {
          const other = cases.get(includedIds[(index + step) % includedIds.length]);
          if (other.capacity_kw !== kase.capacity_kw) { partner = other; break; }
        }
        const { list, total } = scenarios(kase, partner);
        const rec = record(kase, total);
        const intervalCache = new Map();
        for (const name2 of scenarioNames) {
          const scenario = list[name2];
          if (!scenario) { exclusions.push({ customer: id, month: kase.month, reason: `${name2} not constructible` }); continue; }
          if (!intervalCache.has(scenario.file)) intervalCache.set(scenario.file, intervalsFor(kase, scenario.file.generation, scenario.file.load));
          const intervals = intervalCache.get(scenario.file);
          for (const condition of ['R0_NO_RECORD', 'R1_RECORD']) {
            const result = await assessClaimReadiness({
              intervals,
              claim: scenario.claim,
              site: scenario.site,
              other_claims: scenario.other_claims,
              independent_records: condition === 'R1_RECORD' ? [rec] : [],
              record_tolerance: protocol.system_under_test.record_tolerance,
            });
            add(cells[name2][condition], result);
            if (name2 === 'CLEAN') {
              const stratum = `${condition}|${kase.year_label}|${kase.non_actual ? 'NON_ACTUAL' : 'ACTUAL'}`;
              cleanStrata[stratum] ??= emptyCell();
              add(cleanStrata[stratum], result);
              if (result.status === 'BLOCK') {
                const blocked = result.checks.filter((c) => c.status === 'BLOCK');
                cleanBlocks.push({
                  condition, customer: id, month: kase.month, non_actual: kase.non_actual, capacity_kw: kase.capacity_kw,
                  checks: blocked.map((c) => c.id),
                  physical_problem_count: blocked.find((c) => c.id === 'PHYSICALLY_POSSIBLE')?.problem_count ?? null,
                  max_half_hour_kwh: Math.max(...kase.gg),
                });
              }
            }
          }
        }
      }
      process.stderr.write(`${month.label}: ${included} customer-months, ${Math.round((Date.now() - started) / 1000)} s\n`);
    }
  }

  const summary = {};
  for (const [name, byCondition] of Object.entries(cells)) {
    summary[name] = {};
    for (const [condition, cell] of Object.entries(byCondition)) {
      summary[name][condition] = {
        ...cell,
        blocked_rate: rate(cell.status.BLOCK, cell.n),
        mint_refused_rate: rate(cell.n - cell.status.PASS, cell.n),
      };
    }
  }
  const r = (name, condition) => summary[name][condition].blocked_rate;
  const nonBlocked = (cell) => cell.n - cell.status.BLOCK;
  const predictions = {
    P1: r('CLEAN', 'R1_RECORD') < 0.01,
    P2: rate(summary.CLEAN.R0_NO_RECORD.status.MISSING_EVIDENCE, nonBlocked(summary.CLEAN.R0_NO_RECORD)) >= 0.99,
    P3: Math.abs(r('SPLIT_CLAIM_OK', 'R1_RECORD') - r('CLEAN', 'R1_RECORD')) <= 0.005,
    P4: summary.UNDECLARED_OTHER_CLAIMS.R0_NO_RECORD.status.PASS === 0 && summary.UNDECLARED_OTHER_CLAIMS.R1_RECORD.status.PASS === 0,
    P5: ['INFLATED_CLAIM_1PCT', 'INFLATED_CLAIM_5PCT', 'INFLATED_CLAIM_20PCT', 'DOUBLE_CLAIM_10PCT', 'DOUBLE_CLAIM_100PCT']
      .every((name) => r(name, 'R0_NO_RECORD') >= 0.99 && r(name, 'R1_RECORD') >= 0.99),
    P6: r('SWAP_GG_GC', 'R0_NO_RECORD') < 0.5 && r('SWAP_GG_GC', 'R1_RECORD') >= 0.95,
    P7: r('SCALE_1_10', 'R0_NO_RECORD') < 0.25 && r('SCALE_1_10', 'R1_RECORD') >= 0.95,
    P8: r('SCALE_1_05', 'R1_RECORD') >= 0.1 && r('SCALE_1_05', 'R1_RECORD') <= 0.9,
    P9: r('REPLAY_BEST_DAY', 'R0_NO_RECORD') < 0.25,
    P10: r('BACKDATED_READINGS', 'R0_NO_RECORD') >= 0.99 && r('BACKDATED_READINGS', 'R1_RECORD') >= 0.99,
    P11: r('NIGHT_INJECTION', 'R0_NO_RECORD') < 0.25,
  };

  const results = {
    schema: 'policylab.claim_readiness_benchmark_results.v1',
    protocol_sha256: sha256(protocolBytes),
    source_annual_files_verified: Object.fromEntries(files),
    evidence_grade: 'Real public meter data with synthetic fault transformations and a simulated independent record (R1). Not field validation, not a fraud base rate.',
    limited_run: args.limit ? { customers_per_year: args.limit } : null,
    customer_months_included: included,
    exclusions: { count: exclusions.length, by_reason: exclusions.reduce((acc, e) => ({ ...acc, [e.reason]: (acc[e.reason] || 0) + 1 }), {}) },
    assessments: Object.values(cells).reduce((acc, byCondition) => acc + byCondition.R0_NO_RECORD.n + byCondition.R1_RECORD.n, 0),
    summary,
    clean_strata: cleanStrata,
    clean_blocks: { count: cleanBlocks.length, cases: cleanBlocks },
    predictions: Object.fromEntries(Object.entries(predictions).map(([id, confirmed]) => [id, { prediction: protocol.predictions[id], confirmed }])),
  };

  await mkdir(args.out, { recursive: true });
  await writeFile(path.join(args.out, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
  await writeFile(path.join(args.out, 'CASE_HASHES.csv'), `customer,month,row_quality,derived_csv_sha256\n${caseHashes.join('\n')}\n`);
  await writeFile(path.join(args.out, 'EXCLUSIONS.json'), `${JSON.stringify(exclusions, null, 2)}\n`);
  if (args.publish) {
    if (args.limit) fail('--publish needs a full run (no --limit-customers)');
    await writeFile(path.join(BENCH_DIR, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
    await writeFile(path.join(BENCH_DIR, 'CASE_HASHES.csv'), `customer,month,row_quality,derived_csv_sha256\n${caseHashes.join('\n')}\n`);
  }
  const line = (name) => `${name.padEnd(26)} R0 ${String(r(name, 'R0_NO_RECORD')).padEnd(10)} R1 ${r(name, 'R1_RECORD')}`;
  console.log(`customer-months ${included}, assessments ${results.assessments}, excluded ${exclusions.length}, ${Math.round((Date.now() - started) / 1000)} s`);
  console.log('blocked rate:');
  for (const name of scenarioNames) console.log(`  ${line(name)}`);
  console.log('predictions:', Object.entries(predictions).map(([id, ok]) => `${id}:${ok ? 'confirmed' : 'FALSIFIED'}`).join(' '));
}

// Run only when executed directly; v2 imports the case and fault builders above.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
