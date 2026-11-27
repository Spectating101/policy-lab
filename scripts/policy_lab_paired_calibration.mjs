#!/usr/bin/env node
// Policy Lab: calibrate haircut multipliers from paired measurements.
//
//   node scripts/policy_lab_paired_calibration.mjs --csv paired.csv --out out/
//
// The question this answers, and the one the Ausgrid backtest could not: when a
// source of declared assurance tier T claims a quantity, how often does an
// independent reference chain measure less, and what multiplier would have been
// backed by the reference X% of the time?
//
// Input CSV columns (header names are exact):
//   site_id        identifier for the site; sites are the unit of independence
//   window         any label for the measurement window (not interpreted)
//   tier           declared assurance tier of the PRIMARY chain: L1, L2, L3 or L4
//                  (L0 has a declared multiplier of 0, so it is not calibrated here)
//   primary_kwh    quantity the primary chain reported for the window
//   reference_kwh  quantity an independent higher-assurance chain measured
// Lines starting with # are ignored.
//
// Output: calibration-summary.json and calibration-report.md. The result is only
// as good as the reference chain, which is itself an assumption the report states.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { casePolicyById } from '../packages/constraint-core/src/workbench.js';
import { parseCsv } from '../packages/constraint-core/src/csv.js';

const USAGE = `Policy Lab paired calibration

Usage:
  node scripts/policy_lab_paired_calibration.mjs --csv <file> --out <dir> [options]

Options:
  --target-coverage <f>   Share of windows the multiplier should be backed on (default 0.95)
  --min-sites <n>         Fewer sites than this per tier is INSUFFICIENT_DATA (default 30)
  --bootstrap <n>         Site-block bootstrap resamples (default 2000)
  --seed <n>              Bootstrap seed (default 20261012)
  --help
`;

const REQUIRED = ['site_id', 'window', 'tier', 'primary_kwh', 'reference_kwh'];
const COVERAGE_TARGETS = [0.9, 0.95, 0.99];

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) throw new Error(`unexpected argument: ${item}`);
    const body = item.slice(2);
    if (body === 'help') { args.help = true; continue; }
    const eq = body.indexOf('=');
    if (eq >= 0) { args[body.slice(0, eq)] = body.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`--${body} needs a value`);
    args[body] = next;
    i += 1;
  }
  return args;
}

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

const r4 = (v) => (v == null ? null : Number(v.toFixed(4)));

function loadPairs(csvText) {
  const { headers, rows } = parseCsv(csvText);
  const missing = REQUIRED.filter((name) => !headers.includes(name));
  if (missing.length) throw new Error(`missing column(s): ${missing.join(', ')}. Found: ${headers.join(', ')}.`);
  const pairs = [];
  const rejected = [];
  rows.forEach((row, index) => {
    const cell = (value) => String(value ?? '').trim();
    const primary = cell(row.primary_kwh) === '' ? NaN : Number(row.primary_kwh);
    const reference = cell(row.reference_kwh) === '' ? NaN : Number(row.reference_kwh);
    const tier = cell(row.tier).toUpperCase();
    const problems = [];
    if (!Number.isFinite(primary) || primary < 0) problems.push('primary_kwh must be a non-negative number (empty cells are not accepted)');
    if (!Number.isFinite(reference) || reference < 0) problems.push('reference_kwh must be a non-negative number (empty cells are not accepted)');
    if (!/^L[1-4]$/.test(tier)) problems.push('tier must be L1, L2, L3 or L4');
    if (!String(row.site_id).trim()) problems.push('site_id is empty');
    if (problems.length) {
      rejected.push({ row: index + 2, problems });
      return;
    }
    pairs.push({ site: String(row.site_id).trim(), window: row.window, tier, primary, reference });
  });
  return { pairs, rejected };
}

function requiredMultiplier(ratios, coverage) {
  return quantile([...ratios].sort((a, b) => a - b), 1 - coverage);
}

function coverageOf(pairs, multiplier) {
  const usable = pairs.filter((p) => p.primary > 0);
  if (!usable.length) return null;
  return usable.filter((p) => multiplier * p.primary <= p.reference + 1e-9).length / usable.length;
}

function bySite(pairs) {
  const map = new Map();
  for (const p of pairs) {
    if (!map.has(p.site)) map.set(p.site, []);
    map.get(p.site).push(p);
  }
  return map;
}

function siteBootstrap(pairs, statFn, B, seed) {
  const sites = [...bySite(pairs).values()];
  const rand = mulberry32(seed);
  const samples = [];
  for (let b = 0; b < B; b += 1) {
    const resampled = [];
    for (let i = 0; i < sites.length; i += 1) resampled.push(...sites[Math.floor(rand() * sites.length)]);
    const value = statFn(resampled);
    if (value != null && Number.isFinite(value)) samples.push(value);
  }
  samples.sort((a, b) => a - b);
  return { lo: r4(quantile(samples, 0.025)), hi: r4(quantile(samples, 0.975)) };
}

// Wilson score bounds at the level of sites. Windows within a site are correlated, so
// the number of sites is used as the number of trials. This is what stops a short
// run of zero failures from reading as proof: the percentile bootstrap collapses to a
// single point when no resample contains a failure.
function wilson(phat, n, z = 1.959964) {
  const denom = 1 + (z * z) / n;
  const centre = phat + (z * z) / (2 * n);
  const margin = z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n));
  return { lo: Math.max(0, (centre - margin) / denom), hi: Math.min(1, (centre + margin) / denom) };
}

function analyseTier(tier, pairs, declared, options) {
  const usable = pairs.filter((p) => p.primary > 0);
  const sites = bySite(usable);
  const totalPrimary = usable.reduce((a, p) => a + p.primary, 0);
  const totalReference = usable.reduce((a, p) => a + p.reference, 0);
  const ratios = usable.map((p) => p.reference / p.primary);
  const result = {
    tier,
    windows: pairs.length,
    windows_with_primary_above_zero: usable.length,
    sites: sites.size,
    sites_with_only_zero_primary: bySite(pairs).size - sites.size,
    aggregate_reference_over_primary: r4(totalPrimary > 0 ? totalReference / totalPrimary : null),
    share_of_windows_where_primary_exceeds_reference: r4(usable.length ? usable.filter((p) => p.primary > p.reference).length / usable.length : null),
    median_reference_over_primary: r4(quantile([...ratios].sort((a, b) => a - b), 0.5)),
    required_multiplier: {},
    declared_multiplier: declared ?? null,
  };
  if (!usable.length) {
    result.verdict = 'NO_DATA';
    result.warning = 'every window has a primary quantity of zero, so there is nothing to compare';
    return result;
  }
  result.required_multiplier_at_target = {
    target: options.target,
    value: r4(requiredMultiplier(ratios, options.target)),
    ci95_site_bootstrap: siteBootstrap(usable, (s) => requiredMultiplier(s.filter((p) => p.primary > 0).map((p) => p.reference / p.primary), options.target), options.bootstrap, options.seed),
  };
  for (const c of COVERAGE_TARGETS) {
    result.required_multiplier[`covers_${Math.round(c * 100)}pct`] = {
      value: r4(requiredMultiplier(ratios, c)),
      ci95_site_bootstrap: siteBootstrap(usable, (s) => requiredMultiplier(s.filter((p) => p.primary > 0).map((p) => p.reference / p.primary), c), options.bootstrap, options.seed),
    };
  }
  if (declared != null) {
    const covered = coverageOf(usable, declared);
    const ci = siteBootstrap(usable, (s) => coverageOf(s, declared), options.bootstrap, options.seed + 1);
    const perSite = [...sites.values()].map((rows) => coverageOf(rows, declared));
    const siteMean = perSite.reduce((a, v) => a + v, 0) / perSite.length;
    const w = wilson(siteMean, perSite.length);
    result.declared_multiplier_empirical_coverage = {
      value: r4(covered),
      ci95_site_bootstrap: ci,
      wilson_bound_at_site_level: { lo: r4(w.lo), hi: r4(w.hi), sites: perSite.length, site_mean_coverage: r4(siteMean) },
      target: options.target,
    };
    // The verdict uses the more cautious of the two intervals on each side.
    const lower = Math.min(ci.lo, w.lo);
    const upper = Math.max(ci.hi, w.hi);
    if (sites.size < options.minSites) result.verdict = 'INSUFFICIENT_DATA';
    else if (lower >= options.target) result.verdict = 'SUPPORTED';
    else if (upper < options.target) result.verdict = 'NOT_SUPPORTED';
    else result.verdict = 'INCONCLUSIVE';
  } else {
    result.verdict = 'NO_DECLARED_MULTIPLIER';
  }
  if (sites.size < options.minSites) result.warning = `only ${sites.size} site(s); at least ${options.minSites} are needed before any verdict is shown`;
  return result;
}

function render(summary) {
  const lines = ['# Paired calibration report', ''];
  lines.push(`Source \`${summary.source.file}\`: ${summary.source.rows_used} usable rows, ${summary.source.rows_rejected} rejected.`);
  lines.push(`Target coverage ${summary.options.target_coverage}. Declared multipliers come from \`${summary.declared_from}\`.`, '');
  lines.push(`| Tier | Sites | Windows | Reference / primary (aggregate) | Primary exceeds reference | Declared | Declared is backed on | Multiplier backed ${Math.round(summary.options.target_coverage * 100)}% | Verdict |`);
  lines.push('|---|---:|---:|---:|---:|---:|---|---|---|');
  for (const t of summary.tiers) {
    const cov = t.declared_multiplier_empirical_coverage;
    const req = t.required_multiplier_at_target;
    lines.push(`| ${t.tier} | ${t.sites} | ${t.windows} | ${t.aggregate_reference_over_primary ?? 'n/a'} | ${t.share_of_windows_where_primary_exceeds_reference ?? 'n/a'} | ${t.declared_multiplier ?? 'n/a'} | ${cov ? `${cov.value} (site-level lower bound ${cov.wilson_bound_at_site_level.lo})` : 'n/a'} | ${req ? `${req.value} (${req.ci95_site_bootstrap.lo} to ${req.ci95_site_bootstrap.hi})` : 'n/a'} | ${t.verdict} |`);
  }
  lines.push('');
  lines.push('How to read it: "Reference / primary" below 1 means the primary chain overstated. "Declared is backed on" is the share of windows where the declared multiplier times the primary quantity stayed at or below what the reference chain measured. "Multiplier backed 95%" is the multiplier that would have held on 95% of windows. Intervals are 95% site-block bootstrap intervals, because windows within a site are not independent. The verdict uses the more cautious of the bootstrap interval and a Wilson bound that treats each site as one trial, so SUPPORTED at a 0.95 target needs about 73 sites with no failures; a smaller clean sample is INCONCLUSIVE, not supported.', '');
  for (const t of summary.tiers) if (t.warning) lines.push(`- ${t.tier}: ${t.warning}`);
  if (summary.rejected_rows.length) {
    lines.push('', 'Rejected rows (first 10):');
    for (const r of summary.rejected_rows.slice(0, 10)) lines.push(`- row ${r.row}: ${r.problems.join('; ')}`);
  }
  lines.push('', '## What this does and does not establish', '');
  lines.push('- It measures disagreement between two chains. It is a calibration of the haircut only if the reference chain is accurate, independent of the primary chain, and of the same site and window. Those are assumptions about your data, not facts this script can check.');
  lines.push('- It says nothing about additionality, baselines, double counting or fraud.');
  lines.push('- A tier with few sites cannot be judged; the verdict is withheld.');
  lines.push('- The multipliers are policy choices. A result here informs the choice; it does not make one.', '');
  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { process.stdout.write(USAGE); return; }
  if (!args.csv || !args.out) {
    process.stderr.write(`${USAGE}\nerror: --csv and --out are required\n`);
    process.exitCode = 2;
    return;
  }
  const options = {
    target: args['target-coverage'] == null ? 0.95 : Number(args['target-coverage']),
    minSites: args['min-sites'] == null ? 30 : Number(args['min-sites']),
    bootstrap: args.bootstrap == null ? 2000 : Number(args.bootstrap),
    seed: args.seed == null ? 20261012 : Number(args.seed),
  };
  if (!(options.target > 0 && options.target < 1)) throw new Error('--target-coverage must be between 0 and 1');
  if (!(Number.isInteger(options.minSites) && options.minSites >= 1)) throw new Error('--min-sites must be a positive integer');
  if (!(Number.isInteger(options.bootstrap) && options.bootstrap >= 100)) throw new Error('--bootstrap must be an integer of at least 100');
  if (!Number.isInteger(options.seed)) throw new Error('--seed must be an integer');

  const csvPath = path.resolve(args.csv);
  const text = await readFile(csvPath, 'utf8').catch(() => { throw new Error(`cannot read ${csvPath}`); });
  const { pairs, rejected } = loadPairs(text);
  if (!pairs.length) {
    const reasons = rejected.slice(0, 3).map((r) => `row ${r.row}: ${r.problems.join('; ')}`).join(' | ');
    throw new Error(`no usable rows${reasons ? `. First problems: ${reasons}` : ''}`);
  }

  const declared = casePolicyById('ENERGY-CASE-PILOT-005').quantity_rules
    .find((rule) => rule.calculator_id === 'PROVENANCE_POLICY_CAPACITY').parameters.capacity_multiplier_by_level;
  const tiers = [...new Set(pairs.map((p) => p.tier))].sort();
  const summary = {
    schema: 'policylab.paired_calibration.v1',
    source: { file: path.basename(csvPath), rows_used: pairs.length, rows_rejected: rejected.length },
    options: { target_coverage: options.target, min_sites: options.minSites, bootstrap: options.bootstrap, seed: options.seed },
    declared_from: 'ENERGY-CASE-PILOT-005 PROVENANCE_POLICY_CAPACITY',
    tiers: tiers.map((tier) => analyseTier(tier, pairs.filter((p) => p.tier === tier), declared[tier], options)),
    rejected_rows: rejected,
    boundary: 'Disagreement between two measurement chains. A calibration only to the extent the reference chain is accurate and independent. Not a statement about additionality, baselines or fraud.',
  };

  const outDir = path.resolve(args.out);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'calibration-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  await writeFile(path.join(outDir, 'calibration-report.md'), render(summary));
  for (const t of summary.tiers) {
    process.stdout.write(`${t.tier}: ${t.sites} sites, ${t.windows} windows, verdict ${t.verdict}\n`);
  }
  process.stdout.write(`written to ${outDir}\n`);
}

main().catch((error) => {
  process.stderr.write(`error: ${error.message}\n`);
  process.exitCode = 1;
});
