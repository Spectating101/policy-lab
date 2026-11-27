#!/usr/bin/env node
// Policy Lab backtest on the pinned public Ausgrid archive (300 customers, one year).
//
// What this does:
//   1. Cuts every customer-year into consecutive 7-day evidence windows.
//   2. Runs each window through the real constraint-core engine:
//        - at its actual assurance (L0, public mirror) under the open case policy;
//        - under HYPOTHETICAL assurance L1-L4 under the pilot/strict policies.
//      The hypothetical levels are labelled counterfactual: public data cannot be
//      promoted above L0, so these show what the declared policy would do if
//      someone later supplied that level of evidence. They are not evidence.
//   3. Compares the admitted quantity against outcomes the dataset can actually
//      show: the next 1 and next 4 weeks of the same meter (forward holdout), and
//      physical-plausibility checks on the evidence the policy admitted.
//
// What this cannot do: the dataset has no independent ground truth for metered
// export, no evidence-quality labels and no operator custody. It therefore cannot
// calibrate the L0-L4 multipliers against measurement error. See the report.
//
// Run from frontend/ so vite-node resolves the workspace packages:
//   npx vite-node ../scripts/policy_lab_backtest_ausgrid.mjs --csv=... --archive=... --out=...

import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildEvidenceEnvelope,
  casePolicyById,
  classifyProvenance,
  evaluateCaseDecision,
  normalizeGenericCsv,
} from '../packages/constraint-core/src/workbench.js';
import { buildContextManifest } from '../packages/constraint-core/src/context.js';
import { hashCaseManifest } from '../packages/constraint-core/src/case.js';
import { parseCsvLine } from '../packages/constraint-core/src/csv.js';
import { verifyArchiveCsvBinding } from './lib/archive_csv_binding.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_ARCHIVE_SHA256 = '6949ffee7ef8e2260f229f8a7e3b992390187facaaf023bb933b811a11cd1a11';
const EXPECTED_ARCHIVE_BYTES = 14973763;
const SCHEMA = 'solarpunk.policy_lab_backtest.v1';
const WINDOW_DAYS = 7;
const BLOCKS = 52; // 52 x 7 = 364 days from 2012-07-01
const SEED = 20261011;
const BOOTSTRAP_B = 2000;
const MULTIPLIERS = { L1: 0.4, L2: 0.7, L3: 0.88, L4: 0.95 }; // mirrors PROVENANCE_MULTIPLIERS
const COVERAGE_TARGETS = [0.9, 0.95, 0.99];

const LEVEL_CONTEXT = {
  L1: { real_operator_source: true, operator_signed: true },
  L2: { real_operator_source: true, signed: true, live_gateway: true },
  L3: { real_operator_source: true, signed: true, revenue_grade: true, gateway_custody: true },
  L4: { real_operator_source: true, signed: true, revenue_grade: true, gateway_custody: true, external_corroboration: true },
};

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const match = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

const sha256Bytes = (bytes) => createHash('sha256').update(bytes).digest('hex');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const sum = (values) => values.reduce((a, b) => a + b, 0);
const round = (value, digits = 6) => (value == null ? null : Number(value.toFixed(digits)));

function parseDmy(text) {
  const match = String(text).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) throw new Error(`unsupported Ausgrid date: ${text}`);
  const [, d, m, y] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Fixed +10:00. Surplus does not depend on the offset; a fixed offset keeps
// windows unique and monotonic across the daylight-saving change.
function interval(date, label) {
  const [h, m] = label.split(':').map(Number);
  const endDate = h === 0 && m === 0 ? addDays(date, 1) : date;
  const end = new Date(`${endDate}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+10:00`);
  const start = new Date(end.getTime() - 30 * 60 * 1000);
  return { window_start: start.toISOString(), window_end: end.toISOString() };
}

function season(dateIso) {
  const month = Number(dateIso.slice(5, 7));
  if (month === 12 || month <= 2) return 'summer';
  if (month <= 5) return 'autumn';
  if (month <= 8) return 'winter';
  return 'spring';
}

function loadDataset(csvText) {
  const lines = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const headerIndex = lines.findIndex((line) => line.startsWith('Customer,Generator Capacity,Postcode,Consumption Category,date'));
  if (headerIndex < 0) throw new Error('Ausgrid source header not found');
  const header = parseCsvLine(lines[headerIndex]);
  const labels = header.filter((key) => /^\d{1,2}:\d{2}$/.test(key));
  if (labels.length !== 48) throw new Error(`expected 48 half-hour columns, received ${labels.length}`);
  const firstLabel = header.indexOf(labels[0]);
  const qualityIndex = header.indexOf('Row Quality');
  const customers = new Map();
  let nonActualRows = 0;
  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    if (!lines[i]) continue;
    const cells = parseCsvLine(lines[i]);
    const category = cells[3];
    if (!['GG', 'GC', 'CL'].includes(category)) continue;
    const nonActual = qualityIndex >= 0 && (cells[qualityIndex] || '') !== '';
    if (nonActual) nonActualRows += 1;
    const id = cells[0];
    const date = parseDmy(cells[4]);
    if (!customers.has(id)) {
      customers.set(id, { id, capacity_kw: Number(cells[1]), postcode: cells[2], days: new Map() });
    }
    const days = customers.get(id).days;
    if (!days.has(date)) days.set(date, {});
    days.get(date)[category] = cells.slice(firstLabel, firstLabel + 48).map(Number);
    if (nonActual) days.get(date).estimated = true;
  }
  return { customers, labels, nonActualRows };
}

function buildWindowCsv(customer, startDate, labels, hasCl) {
  const header = ['window_start', 'window_end', 'generation_kwh', 'site_load_kwh', 'export_kwh', 'meter_id', 'site_id', 'quality_score'];
  const lines = [header.join(',')];
  let nightGen = 0;
  let nightSurplus = 0;
  let overNameplate = 0;
  let estimatedDays = 0;
  let estimatedSurplus = 0;
  const halfHourNameplate = customer.capacity_kw * 0.5;
  for (let d = 0; d < WINDOW_DAYS; d += 1) {
    const date = addDays(startDate, d);
    const day = customer.days.get(date);
    if (!day || !day.GG || !day.GC || (hasCl && !day.CL)) return null;
    if (day.estimated) estimatedDays += 1;
    for (let i = 0; i < 48; i += 1) {
      const gen = day.GG[i];
      const load = day.GC[i] + (day.CL ? day.CL[i] : 0);
      if (![gen, load].every((v) => Number.isFinite(v) && v >= 0)) return null;
      const label = labels[i];
      const hour = Number(label.split(':')[0]);
      const minute = Number(label.split(':')[1]);
      const endHour = hour === 0 && minute === 0 ? 24 : hour + minute / 60;
      // Local-time intervals ending between 22:00 and 04:30 cannot contain sunlight in Sydney.
      if (gen > 0.005 && (endHour >= 22 || endHour <= 4.5)) {
        nightGen += 1;
        nightSurplus += Math.max(gen - load, 0);
      }
      if (gen > halfHourNameplate * 1.0001) overNameplate += 1;
      const exported = Math.max(gen - load, 0);
      if (day.estimated) estimatedSurplus += exported;
      const iv = interval(date, label);
      lines.push([iv.window_start, iv.window_end, gen, load, exported, `AUSGRID-DEID-${customer.id}`, `AUSGRID-POSTCODE-${customer.postcode}`, day.estimated ? 0 : 1].join(','));
    }
  }
  return { csv: `${lines.join('\n')}\n`, nightGen, nightSurplus, overNameplate, estimatedDays, estimatedSurplus };
}

async function normalizeEnvelope(csv, customer, capabilities) {
  const normalized = normalizeGenericCsv(csv, {
    timestamp: 'window_start',
    window_end: 'window_end',
    generation_kwh: 'generation_kwh',
    site_load_kwh: 'site_load_kwh',
    export_kwh: 'export_kwh',
    meter_id: 'meter_id',
    site_id: 'site_id',
    quality_score: 'quality_score',
  });
  normalized.source = {
    kind: 'public_historical_dataset_mirror',
    publisher: 'Ausgrid',
    dataset: 'Solar Home Electricity Data',
    mirror_archive_sha256: EXPECTED_ARCHIVE_SHA256,
    synthetic_fixture: false,
    local_only: false,
    backtest_customer: customer.id,
  };
  normalized.capabilities = {
    ...normalized.capabilities,
    signed: false,
    operator_signed: false,
    cryptographically_verified: false,
    external_corroboration: false,
    ...capabilities,
  };
  return buildEvidenceEnvelope(normalized, { source_label: `Ausgrid backtest customer ${customer.id}`, public_source: true });
}

function summarizeDecision(decision) {
  return {
    decision: decision.decision,
    admitted: decision.capacity.admitted_maximum,
    binding: decision.capacity.binding_constraints.join('+') || null,
    blocked_by: decision.admission.blocking_rules.join('+') || null,
  };
}

async function main() {
  const csvPath = path.resolve(arg('csv') ?? (() => { throw new Error('--csv is required'); })());
  const archivePath = path.resolve(arg('archive') ?? (() => { throw new Error('--archive is required'); })());
  const outDir = path.resolve(arg('out', 'state/backtest/ausgrid-policy-lab'));
  const customerLimit = Number(arg('customers', '0')) || Infinity;
  const engineEvery = Math.max(1, Number(arg('engine-every', '1')));

  const archiveBytes = await readFile(archivePath);
  if (sha256Bytes(archiveBytes) !== EXPECTED_ARCHIVE_SHA256 || archiveBytes.length !== EXPECTED_ARCHIVE_BYTES) {
    throw new Error('archive does not match the pinned Ausgrid mirror');
  }
  const csvBytes = await readFile(csvPath);
  await verifyArchiveCsvBinding({
    archivePath,
    csvBytes,
    memberName: '2012-2013 Solar home electricity data v2.csv',
    expectedArchiveSha256: EXPECTED_ARCHIVE_SHA256,
  });

  const { customers, labels, nonActualRows } = loadDataset(csvBytes.toString('utf8'));
  const startDate = '2012-07-01';

  const openPolicy = casePolicyById('LAB-CASE-OPEN-004');
  const pilotPolicy = casePolicyById('ENERGY-CASE-PILOT-005');
  const strictPolicy = casePolicyById('ENERGY-CASE-STRICT-006');

  // The hypothetical provenance objects must classify to the level they claim.
  const provenanceFor = {};
  for (const [level, ctx] of Object.entries(LEVEL_CONTEXT)) {
    const result = classifyProvenance({ capabilities: {} }, ctx);
    if (result.level !== level) throw new Error(`counterfactual context for ${level} classified as ${result.level}`);
    provenanceFor[level] = result;
  }
  const l0Provenance = classifyProvenance({ capabilities: {} }, {});
  if (l0Provenance.level !== 'L0') throw new Error('public mirror evidence must classify as L0');

  const windows = [];
  const estimatedWindows = [];
  let skippedIncomplete = 0;
  let customerCount = 0;
  let engineRuns = 0;
  let parityMismatch = 0;
  const parityExamples = [];

  for (const customer of customers.values()) {
    if (customerCount >= customerLimit) break;
    customerCount += 1;
    const hasCl = [...customer.days.values()].some((day) => day.CL);
    const context = await buildContextManifest({
      schema: 'solarpunk.constraint.context_manifest.v1',
      context_id: `resource:ausgrid-deid-${customer.id}:nameplate-upper-bound-v1`,
      context_type: 'resource_model',
      label: 'Ausgrid customer nameplate physical upper bound',
      source: {
        provider: 'Policy Lab declared calculation',
        source_kind: 'nameplate_physical_upper_bound',
        input: 'Ausgrid Generator Capacity field',
        formula: 'generator_capacity_kw * 24 * 365',
      },
      spatial_identity: null,
      temporal_semantics: { kind: 'PHYSICAL_UPPER_BOUND', observed_case_window: false, expected_generation_model: false },
      values: { annual_ac_kwh: customer.capacity_kw * 24 * 365, system_capacity_kw: customer.capacity_kw },
      boundary: 'Transparent non-predictive nameplate upper bound; not expected or observed generation.',
    });
    const contextsById = { [context.context_id]: context };

    for (let block = 0; block < BLOCKS; block += 1) {
      const blockStart = addDays(startDate, block * WINDOW_DAYS);
      const built = buildWindowCsv(customer, blockStart, labels, hasCl);
      if (!built) { skippedIncomplete += 1; continue; }

      if (built.estimatedDays > 0) {
        // Window contains rows the data holder labels Non-Actual (estimated/substituted).
        // Pass them through with quality_score 0 and see whether the engine reacts.
        const envelope = await normalizeEnvelope(built.csv, customer, {});
        const caseManifest = {
          schema: 'solarpunk.constraint.case_manifest.v1',
          case_id: `BACKTEST-AUSGRID-${customer.id}-W${String(block).padStart(2, '0')}-NA`,
          subject: 'Ausgrid public-source backtest window with non-actual rows',
          case_type: 'energy_site',
          spatial_identity: null,
          measurement_window: {
            start: envelope.intervals[0].window_start,
            end: envelope.intervals[envelope.intervals.length - 1].window_end,
          },
          evidence_refs: [envelope.evidence_hash],
          context_refs: [context.context_id],
          default_policy_ref: { id: openPolicy.id, version: openPolicy.version },
          boundaries: ['Backtest window over a public historical dataset; not a claim.'],
        };
        const decision = await evaluateCaseDecision({
          caseManifest,
          evidenceByHash: { [envelope.evidence_hash]: envelope },
          contextsById,
          provenance: l0Provenance,
          policy: openPolicy,
        });
        engineRuns += 1;
        estimatedWindows.push({
          customer: customer.id,
          block,
          estimated_days: built.estimatedDays,
          surplus_kwh: envelope.summary.total_eligible_surplus_kwh,
          estimated_surplus_kwh: round(built.estimatedSurplus, 6),
          engine: summarizeDecision(decision),
          min_quality_score_in_envelope: Math.min(...envelope.intervals.map((iv) => iv.quality_score ?? 1)),
          diagnostics: envelope.diagnostics.map((d) => `${d.code}:${d.status}`),
        });
        continue;
      }

      const record = {
        customer: customer.id,
        block,
        start: blockStart,
        season: season(blockStart),
        capacity_kw: customer.capacity_kw,
        night_generation_intervals: built.nightGen,
        night_generation_surplus_kwh: round(built.nightSurplus, 6),
        over_nameplate_intervals: built.overNameplate,
        surplus_kwh: null,
        generation_kwh: null,
        engine: null,
      };

      const realEnvelope = await normalizeEnvelope(built.csv, customer, {});
      record.surplus_kwh = realEnvelope.summary.total_eligible_surplus_kwh;
      record.generation_kwh = round(sum(built.csv.split('\n').slice(1).filter(Boolean).map((line) => Number(line.split(',')[2]))), 6);

      if (block % engineEvery === 0) {
        const caseManifest = {
          schema: 'solarpunk.constraint.case_manifest.v1',
          case_id: `BACKTEST-AUSGRID-${customer.id}-W${String(block).padStart(2, '0')}`,
          subject: 'Ausgrid public-source backtest window',
          case_type: 'energy_site',
          spatial_identity: null,
          measurement_window: {
            start: realEnvelope.intervals[0].window_start,
            end: realEnvelope.intervals[realEnvelope.intervals.length - 1].window_end,
          },
          evidence_refs: [realEnvelope.evidence_hash],
          context_refs: [context.context_id],
          default_policy_ref: { id: openPolicy.id, version: openPolicy.version },
          boundaries: ['Backtest window over a public historical dataset; not a claim.'],
        };
        await hashCaseManifest(caseManifest);
        const decide = (envelope, policy, provenance) => {
          const manifest = { ...caseManifest, evidence_refs: [envelope.evidence_hash] };
          return evaluateCaseDecision({
            caseManifest: manifest,
            evidenceByHash: { [envelope.evidence_hash]: envelope },
            contextsById,
            provenance,
            policy,
          });
        };
        const engine = {};
        engine.open_L0 = summarizeDecision(await decide(realEnvelope, openPolicy, l0Provenance));
        engine.pilot_L0 = summarizeDecision(await decide(realEnvelope, pilotPolicy, l0Provenance));
        const signedEnvelope = await normalizeEnvelope(built.csv, customer, { signed: true, operator_signed: true });
        for (const level of ['L1', 'L2', 'L3']) {
          engine[`pilot_${level}`] = summarizeDecision(await decide(signedEnvelope, pilotPolicy, provenanceFor[level]));
        }
        const corroboratedEnvelope = await normalizeEnvelope(built.csv, customer, { signed: true, operator_signed: true, external_corroboration: true });
        engine.pilot_L4 = summarizeDecision(await decide(corroboratedEnvelope, pilotPolicy, provenanceFor.L4));
        engine.strict_L4 = summarizeDecision(await decide(corroboratedEnvelope, strictPolicy, provenanceFor.L4));
        engine.strict_L3 = summarizeDecision(await decide(signedEnvelope, strictPolicy, provenanceFor.L3));
        engineRuns += 8;

        // Parity: where the pilot policy admits, the admitted quantity must equal the
        // declared multiplier times the window's surplus unless the 2,500 cap binds.
        for (const level of ['L2', 'L3', 'L4']) {
          const got = engine[`pilot_${level}`];
          const expected = Math.min(round(record.surplus_kwh * MULTIPLIERS[level]), 2500);
          if (got.decision === 'ADMIT_WITH_LIMIT' && Math.abs(got.admitted - expected) > 1e-5) {
            parityMismatch += 1;
            if (parityExamples.length < 5) parityExamples.push({ customer: customer.id, block, level, got: got.admitted, expected });
          }
        }
        record.engine = engine;
      }
      windows.push(record);
    }
  }

  // ---- forward-holdout analysis -------------------------------------------------
  const byCustomer = new Map();
  for (const w of windows) {
    if (!byCustomer.has(w.customer)) byCustomer.set(w.customer, new Map());
    byCustomer.get(w.customer).set(w.block, w);
  }
  const pairs = { h1: [], h4: [] };
  for (const blocks of byCustomer.values()) {
    for (const [block, w] of blocks) {
      if (!(w.surplus_kwh > 0)) continue;
      const next = blocks.get(block + 1);
      if (next) pairs.h1.push({ customer: w.customer, block, season: w.season, base: w.surplus_kwh, realized: next.surplus_kwh, sameSeason: next.season === w.season });
      const following = [1, 2, 3, 4].map((o) => blocks.get(block + o));
      if (following.every(Boolean)) {
        pairs.h4.push({ customer: w.customer, block, season: w.season, base: w.surplus_kwh, realized: sum(following.map((f) => f.surplus_kwh)) / 4, sameSeason: following.every((f) => f.season === w.season) });
      }
    }
  }

  const allMultipliers = { ...MULTIPLIERS, 'L-none (1.00)': 1 };
  function shortfallStats(set, multiplier) {
    if (!set.length) return { n: 0 };
    const over = set.filter((p) => multiplier * p.base > p.realized);
    const fracUnbacked = set.map((p) => Math.max(multiplier * p.base - p.realized, 0) / (multiplier * p.base));
    return {
      n: set.length,
      overclaim_rate: round(over.length / set.length, 4),
      mean_unbacked_fraction_of_admitted: round(sum(fracUnbacked) / set.length, 4),
    };
  }
  function requiredMultiplier(set) {
    const ratios = set.map((p) => p.realized / p.base).sort((a, b) => a - b);
    const out = {};
    for (const c of COVERAGE_TARGETS) out[`covers_${Math.round(c * 100)}pct`] = round(quantile(ratios, 1 - c), 4);
    out.median_realized_over_base = round(quantile(ratios, 0.5), 4);
    return out;
  }

  // Week-block bootstrap: the 300 customers share Sydney weather, so the effective
  // sample is the ~51 transition weeks, not the 15,000 customer-weeks.
  function bootstrap(set, statFn) {
    const weeks = new Map();
    for (const p of set) {
      if (!weeks.has(p.block)) weeks.set(p.block, []);
      weeks.get(p.block).push(p);
    }
    const keys = [...weeks.keys()];
    const rand = mulberry32(SEED);
    const samples = [];
    for (let b = 0; b < BOOTSTRAP_B; b += 1) {
      const resampled = [];
      for (let i = 0; i < keys.length; i += 1) resampled.push(...weeks.get(keys[Math.floor(rand() * keys.length)]));
      samples.push(statFn(resampled));
    }
    samples.sort((a, b) => a - b);
    return { lo: round(quantile(samples, 0.025), 4), hi: round(quantile(samples, 0.975), 4), transition_weeks: keys.length };
  }

  const holdout = {};
  for (const [horizon, set] of Object.entries(pairs)) {
    const sameSeason = set.filter((p) => p.sameSeason);
    const entry = { pairs: set.length, by_multiplier: {}, required_multiplier: requiredMultiplier(set), required_multiplier_same_season: requiredMultiplier(sameSeason), by_season: {} };
    for (const [name, m] of Object.entries(allMultipliers)) {
      entry.by_multiplier[name] = {
        multiplier: m,
        all: shortfallStats(set, m),
        same_season_only: shortfallStats(sameSeason, m),
        overclaim_rate_ci95_week_bootstrap: bootstrap(set, (s) => s.filter((p) => m * p.base > p.realized).length / s.length),
      };
    }
    for (const s of ['summer', 'autumn', 'winter', 'spring']) {
      const sub = set.filter((p) => p.season === s);
      entry.by_season[s] = { pairs: sub.length, overclaim_rate_at_0_95: shortfallStats(sub, 0.95).overclaim_rate, overclaim_rate_at_0_70: shortfallStats(sub, 0.7).overclaim_rate };
    }
    holdout[horizon === 'h1' ? 'next_week' : 'next_4_week_mean'] = entry;
  }

  // ---- engine decision matrix -------------------------------------------------
  const engineWindows = windows.filter((w) => w.engine);
  const matrix = {};
  for (const key of ['open_L0', 'pilot_L0', 'pilot_L1', 'pilot_L2', 'pilot_L3', 'pilot_L4', 'strict_L3', 'strict_L4']) {
    const counts = { ADMIT_WITH_LIMIT: 0, BLOCKED: 0 };
    const binding = {};
    const blockers = {};
    let admittedTotal = 0;
    for (const w of engineWindows) {
      const e = w.engine[key];
      counts[e.decision] += 1;
      if (e.decision === 'ADMIT_WITH_LIMIT') {
        admittedTotal += e.admitted;
        binding[e.binding] = (binding[e.binding] || 0) + 1;
      } else {
        blockers[e.blocked_by] = (blockers[e.blocked_by] || 0) + 1;
      }
    }
    matrix[key] = { ...counts, binding_constraint: binding, blocked_by: blockers, total_admitted_kwh: round(admittedTotal, 3) };
  }

  const nonzero = windows.filter((w) => w.surplus_kwh > 0);
  const physical = {
    windows: windows.length,
    windows_with_zero_surplus: windows.length - nonzero.length,
    windows_with_night_generation: windows.filter((w) => w.night_generation_intervals > 0).length,
    night_generation_intervals_total: sum(windows.map((w) => w.night_generation_intervals)),
    night_generation_surplus_kwh_total: round(sum(windows.map((w) => w.night_generation_surplus_kwh)), 3),
    total_surplus_kwh: round(sum(windows.map((w) => w.surplus_kwh)), 3),
    night_surplus_share: round(sum(windows.map((w) => w.night_generation_surplus_kwh)) / sum(windows.map((w) => w.surplus_kwh)), 6),
    windows_with_over_nameplate_interval: windows.filter((w) => w.over_nameplate_intervals > 0).length,
    over_nameplate_intervals_total: sum(windows.map((w) => w.over_nameplate_intervals)),
    admitted_by_open_policy_despite_flag: engineWindows.filter((w) => (w.night_generation_intervals > 0 || w.over_nameplate_intervals > 0) && w.engine.open_L0.decision === 'ADMIT_WITH_LIMIT').length,
    resource_ceiling_binding_windows: engineWindows.filter((w) => /RESOURCE_CONTEXT_CAPACITY/.test(w.engine.open_L0.binding || '')).length,
  };

  const estimatedFlag = {
    windows_with_estimated_rows: estimatedWindows.length,
    windows_clean_evaluated: windows.length,
    share_of_all_complete_windows: round(estimatedWindows.length / (estimatedWindows.length + windows.length), 4),
    estimated_surplus_kwh: round(sum(estimatedWindows.map((w) => w.estimated_surplus_kwh)), 3),
    surplus_in_those_windows_kwh: round(sum(estimatedWindows.map((w) => w.surplus_kwh)), 3),
    share_of_surplus_resting_on_estimates: round(sum(estimatedWindows.map((w) => w.estimated_surplus_kwh)) / sum(estimatedWindows.map((w) => w.surplus_kwh)), 4),
    engine_open_L0_admitted_windows: estimatedWindows.filter((w) => w.engine.decision === 'ADMIT_WITH_LIMIT').length,
    engine_admitted_equals_full_surplus: estimatedWindows.filter((w) => Math.abs(w.engine.admitted - w.surplus_kwh) < 1e-5).length,
    engine_diagnostics_seen: [...new Set(estimatedWindows.flatMap((w) => w.diagnostics))],
    min_quality_score_seen: estimatedWindows.length ? Math.min(...estimatedWindows.map((w) => w.min_quality_score_in_envelope)) : null,
  };

  const windowsCsv = ['customer,block,start,season,capacity_kw,surplus_kwh,generation_kwh,night_generation_intervals,over_nameplate_intervals,open_L0_decision,open_L0_admitted,open_L0_binding']
    .concat(windows.map((w) => [w.customer, w.block, w.start, w.season, w.capacity_kw, w.surplus_kwh, w.generation_kwh, w.night_generation_intervals, w.over_nameplate_intervals, w.engine?.open_L0.decision ?? '', w.engine?.open_L0.admitted ?? '', w.engine?.open_L0.binding ?? ''].join(',')))
    .join('\n') + '\n';

  const summary = {
    schema: SCHEMA,
    boundary: 'Backtest over public historical data at actual L0. L1-L4 rows are counterfactual: they show what the declared policy would do if that assurance level were supplied. They are not evidence of any level. The dataset has no ground truth for metered export, no evidence-quality labels and no custody, so it cannot calibrate the multipliers against measurement error.',
    source: {
      dataset: 'Ausgrid Solar home electricity data, 2012-13',
      archive_sha256: EXPECTED_ARCHIVE_SHA256,
      archive_bytes: EXPECTED_ARCHIVE_BYTES,
      csv_sha256: sha256Bytes(csvBytes),
      customers: customerCount,
      window_days: WINDOW_DAYS,
      blocks_per_customer: BLOCKS,
      windows_evaluated: windows.length,
      windows_skipped_incomplete: skippedIncomplete,
      non_actual_rows_in_file: nonActualRows,
      timezone_basis: 'fixed +10:00 (surplus is offset-independent)',
    },
    method: {
      surplus_definition: 'per half-hour max(GG - (GC + CL), 0), summed over the window (same as public case PUB-AUSGRID-001P); not metered export',
      counterfactual_multipliers: MULTIPLIERS,
      holdout: 'policy fixed before data was read; no fitting; base = surplus in window k, realized = surplus in week k+1 (or mean of weeks k+1..k+4) for the same meter',
      bootstrap: { type: 'week-block', B: BOOTSTRAP_B, seed: SEED, reason: 'customers share weather, so the effective sample is the transition weeks' },
      engine_runs: engineRuns,
      engine_every_nth_block: engineEvery,
    },
    engine_decision_matrix: matrix,
    engine_parity: { mismatches: parityMismatch, examples: parityExamples },
    physical_plausibility: physical,
    estimated_rows_arm: estimatedFlag,
    forward_holdout: holdout,
    windows_csv_sha256: sha256Bytes(windowsCsv),
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'backtest-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  await writeFile(path.join(outDir, 'backtest-windows.csv'), windowsCsv);
  console.log(JSON.stringify({ windows: windows.length, engine_runs: engineRuns, parity_mismatches: parityMismatch, out: path.relative(ROOT, outDir) }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
