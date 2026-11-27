#!/usr/bin/env node
// Policy Lab fleet screen: which of many solar sites to hold for review before paying or minting.
//
//   node scripts/policy_lab_fleet_screen.mjs --sites sites.csv [--out DIR]
//        [--thresholds thresholds.json] [--weather irradiance.json | --weather fetch]
//        [--calibrate] [--dst-ambiguous] [--min-peers 10]
//
//   Optional offline quality cross-check (separate Python dependencies):
//        [--qc-python /path/to/python-with-pvanalytics]
//   This executes published PVAnalytics + pvlib functions once per fleet,
//   verifies source hashes match the native reader, and adds their findings.
//   No external check authenticates meter custody, claims or certificates.
//
// sites.csv columns: site_id, lat, lon, capacity_kw, file, utc_offset_hours (optional).
// Each file is an interval CSV with window_start (or timestamp), optional window_end, and
// generation_kwh. All sites should cover the same period.
//
// --calibrate writes thresholds.json from this fleet (use a period you trust), instead of screening.
// Without --thresholds the screen uses the claim-readiness benchmark v2 defaults (Australian homes).
// --weather fetch downloads daily irradiance for each 1-degree cell from NASA POWER; nothing else
// leaves the machine, and no site data is sent anywhere.
//
// Exit code: 0 when no site is held, 2 when at least one site is held (the reports are still
// written), 1 when the screen could not run. A check that could not run on a site holds it.
// Every timestamp needs Z or a UTC offset.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseCsv } from '../packages/constraint-core/src/csv.js';
import {
  BENCHMARK_DEFAULT_THRESHOLDS, calibrateFleet, reviewThresholds, cellOf, readGenerationCsv, screenFleet, validateThresholds,
} from '../packages/constraint-core/src/fleetScreen.js';
import { withScreenOutcomes, dataChecksText, peerComparisonText, DATA_COMPLETENESS_REQUIREMENT } from '../packages/constraint-core/src/screenOutcomes.js';
import { screenTable } from '../packages/constraint-core/src/screenCsv.js';

const fail = (message) => { throw new Error(`fleet screen: ${message}`); };

function parseArgs(argv) {
  const args = { out: 'fleet-screen-output', minPeers: 10 };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--calibrate') args.calibrate = true;
    else if (key === '--dst-ambiguous') args.dstAmbiguous = true;
    else if (['--sites', '--out', '--thresholds', '--weather', '--min-peers', '--qc-python'].includes(key)) { args[key.slice(2).replace('-p', 'P')] = argv[i + 1]; i += 1; }
    else fail(`unknown option ${key}`);
  }
  if (!args.sites) fail('usage: --sites sites.csv [--out DIR] [--thresholds FILE] [--weather FILE|fetch] [--calibrate] [--dst-ambiguous] [--min-peers N] [--qc-python EXECUTABLE]');
  if (args.qcPython === undefined && process.argv.includes('--qc-python')) fail('--qc-python needs an executable path');
  if (args.calibrate && args.qcPython) fail('--qc-python is for screening, not threshold calibration');
  args.minPeers = Number(args.minPeers);
  return args;
}

async function loadSites(sitesPath) {
  const dir = path.dirname(path.resolve(sitesPath));
  const { rows } = parseCsv(await readFile(sitesPath, 'utf8'));
  if (!rows.length) fail('sites.csv has no rows');
  return Promise.all(rows.map(async (row, index) => {
    for (const column of ['site_id', 'lat', 'lon', 'capacity_kw', 'file']) if (row[column] == null || row[column] === '') fail(`sites.csv row ${index + 1}: missing ${column}`);
    const capacity = Number(row.capacity_kw);
    if (!(capacity > 0)) fail(`sites.csv row ${index + 1}: capacity_kw must be positive`);
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    if (!(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180)) fail(`sites.csv row ${index + 1}: lat must be within -90..90 and lon within -180..180`);
    const offset = row.utc_offset_hours === undefined || row.utc_offset_hours === '' ? 0 : Number(row.utc_offset_hours);
    if (!(Number.isFinite(offset) && Math.abs(offset) <= 14)) fail(`sites.csv row ${index + 1}: utc_offset_hours must be within -14..14`);
    try {
      const raw = await readFile(path.resolve(dir, row.file));
      return {
        id: row.site_id,
        lat,
        lon,
        capacity_kw: capacity,
        utc_offset_hours: offset,
        source_sha256: createHash('sha256').update(raw).digest('hex'),
        intervals: readGenerationCsv(raw.toString('utf8')),
      };
    } catch (error) {
      return fail(`site ${row.site_id}: ${error.message}`);
    }
  }));
}

async function fetchIrradiance(sites) {
  const first = Math.min(...sites.map((s) => s.intervals[0].window_start));
  const last = Math.max(...sites.map((s) => s.intervals.at(-1).window_end));
  const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
  const cells = [...new Set(sites.map((s) => cellOf(s.lat, s.lon)))];
  const out = {};
  for (const cell of cells) {
    const [lat, lon] = cell.split(',');
    const url = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&longitude=${lon}&latitude=${lat}&start=${ymd(first - 86_400_000)}&end=${ymd(last + 86_400_000)}&format=JSON`;
    const response = await fetch(url);
    if (!response.ok) fail(`NASA POWER returned ${response.status} for cell ${cell}`);
    const daily = (await response.json()).properties.parameter.ALLSKY_SFC_SW_DWN;
    out[cell] = Object.fromEntries(Object.entries(daily).filter(([, v]) => v != null && v >= 0));
  }
  return out;
}


/**
 * Optional offline second-opinion adapter. Never silently downgrade a missing,
 * incomplete or mismatched external result into a PASS.
 *
 * The two engines read input files separately. Compare SHA-256 bytes for every
 * site to reject changed inputs or mis-associated output before merging.
 */
function applyExternalQuality(sites, results, manifest, interpreter) {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'policy_lab_pvanalytics_bridge.py');
  let stdout;
  try {
    stdout = execFileSync(interpreter, [script, '--sites', path.resolve(manifest)], {
      encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const reason = String(error.stderr || error.message || error).trim().slice(0, 900);
    fail(`external quality adapter failed: ${reason}`);
  }
  let external;
  try { external = JSON.parse(stdout); }
  catch { fail('external quality adapter returned malformed JSON'); }
  if (external.schema !== 'policylab.external_solar_quality.v1'
      || external.adapter !== 'pvanalytics+pvlib'
      || !Array.isArray(external.sites) || external.sites.length !== sites.length) {
    fail('external quality adapter returned incomplete or unsupported results');
  }
  const found = new Map();
  for (const item of external.sites) {
    if (!item || typeof item.site_id !== 'string' || found.has(item.site_id)) {
      fail('external quality adapter returned duplicate or invalid site IDs');
    }
    if (!['PASS', 'HOLD'].includes(item.status) || !Array.isArray(item.checks)
        || item.checks.length !== 3) fail('external quality adapter returned invalid check results');
    const checks = new Map(item.checks.map((c) => [c.id, c]));
    if (checks.size !== 3 || ['PVA_TIMESTAMP_SPACING', 'PVA_PHYSICAL_LIMIT', 'PVA_DAYLIGHT_STALE']
      .some((id) => !checks.has(id))) fail('external quality adapter omitted required checks');
    for (const check of item.checks) {
      if (!['PASS', 'HOLD'].includes(check.status)
          || !Number.isFinite(check.metric) || typeof check.explanation !== 'string'
          || check.threshold !== 0 || check.metric < 0
          || (check.status === 'PASS') !== (check.metric === 0)) {
        fail('external quality adapter supplied invalid metrics');
      }
    }
    if ((item.status === 'HOLD') !== item.checks.some((c) => c.status === 'HOLD')) {
      fail('external quality adapter site status contradicts its findings');
    }
    found.set(item.site_id, item);
  }
  for (let i = 0; i < sites.length; i += 1) {
    const site = sites[i], result = results[i], item = found.get(site.id);
    if (!item || item.source_sha256 !== site.source_sha256 || result.site_id !== site.id) {
      fail(`external quality adapter source mismatch for site ${site.id}`);
    }
  }
  for (let i = 0; i < sites.length; i += 1) {
    const item = found.get(sites[i].id), result = results[i];
    result.native_status = result.status;
    result.external_quality_status = item.status;
    result.checks.push(...item.checks.map((c) => ({
      id: c.id, status: c.status, metric: c.metric, threshold: c.threshold,
    })));
    result.reasons.push(...item.checks.filter((c) => c.status === 'HOLD')
      .map((c) => c.explanation));
    result.findings.push(...item.checks.filter((c) => c.status === 'HOLD')
      .map((c) => `${c.id}: ${c.explanation}`));
    if (item.status === 'HOLD') result.status = 'HOLD';
    Object.assign(result, withScreenOutcomes(result));
  }
  return external;
}

const csvCell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sites = await loadSites(args.sites);
  await mkdir(args.out, { recursive: true });
  let irradiance = null;
  if (args.weather === 'fetch') {
    irradiance = await fetchIrradiance(sites);
    await writeFile(path.join(args.out, 'irradiance.json'), `${JSON.stringify(irradiance)}\n`);
  } else if (args.weather) irradiance = JSON.parse(await readFile(args.weather, 'utf8'));
  const options = { minPeers: args.minPeers, dstAmbiguous: Boolean(args.dstAmbiguous) };

  if (args.calibrate) {
    const thresholds = calibrateFleet({ sites, irradiance, options });
    await writeFile(path.join(args.out, 'thresholds.json'), `${JSON.stringify(thresholds, null, 2)}\n`);
    console.log(`wrote ${path.join(args.out, 'thresholds.json')}: ${JSON.stringify(thresholds)}`);
    return;
  }

  const thresholds = args.thresholds ? JSON.parse(await readFile(args.thresholds, 'utf8')) : BENCHMARK_DEFAULT_THRESHOLDS;
  try { validateThresholds(thresholds); } catch (error) { fail(`${args.thresholds ?? 'default thresholds'}: ${error.message}`); }
  const results = screenFleet({ sites, irradiance, thresholds, options });
  const thresholdReview = reviewThresholds(thresholds, { minPeers: options.minPeers });
  for (const warning of thresholdReview.warnings) console.error(`warning: ${warning}`);
  const externalQuality = args.qcPython ? applyExternalQuality(sites, results, args.sites, args.qcPython) : null;
  const held = results.filter((r) => r.status === 'HOLD');
  if (externalQuality) await writeFile(path.join(args.out, 'qc.json'), `${JSON.stringify(externalQuality, null, 2)}\n`);
  await writeFile(path.join(args.out, 'screen.json'), `${JSON.stringify({ thresholds, threshold_review: thresholdReview, ...(externalQuality ? { external_quality: { adapter: externalQuality.adapter, versions: externalQuality.versions, configuration: externalQuality.configuration, trust_boundary: externalQuality.trust_boundary } } : {}), results }, null, 2)}\n`);
  // Checks the run was not configured to perform are the same for every site.
  const notRun = results[0]?.not_run ?? [];
  const uncheckedSites = results.filter((r) => r.not_checked.length);
  const checkIds = (items) => [...new Set(items.map((item) => item.split(':')[0]))];
  // New columns go at the end, so a reader that takes the first five by position is unaffected.
  await writeFile(path.join(args.out, 'screen.csv'), [
    'site_id,status,total_kwh,whole_days,reasons,could_not_check,checks_not_run,data_problems_found,data_checks,peer_comparison',
    ...results.map((r) => [r.site_id, r.status, r.total_kwh, r.whole_days, r.reasons.join(' | '), checkIds(r.not_checked).join(' | '), checkIds(r.not_run).join(' | '), r.findings.join(' | '), dataChecksText(r), peerComparisonText(r)].map(csvCell).join(',')),
  ].join('\n') + '\n');
  const report = [
    '# Fleet screen',
    '',
    `${results.length} sites screened; **${held.length} held for review**, ${results.length - held.length} passed.`,
    '',
    `${results.filter(r => r.findings.length).length} sites have a data problem found; ${uncheckedSites.length} have evidence unavailable (checks that could not be checked). These groups can overlap. Unavailable evidence holds a site without diagnosing a data fault.`,
    '',
    `Thresholds: ${thresholds.source ?? 'no source stated'}.`,
    '',
    `Completeness minimum share: 95%. ${DATA_COMPLETENESS_REQUIREMENT}`,
    '',
    '| Site | Overall | Data checks | Peer comparison |',
    '|---|---|---|---|',
    ...results.map(r => `| ${r.site_id.replaceAll('|', '\\|')} | ${r.status} | ${dataChecksText(r)} | ${peerComparisonText(r)} |`),
    '',
    '| Threshold | This run | Default | Warn when looser by |',
    '|---|---|---|---|',
    ...thresholdReview.rows.map((row) => `| \`${row.key}\` | ${row.value_text} | ${row.default_text} | ${row.fixed ? 'fixed' : row.default == null ? 'no default' : `${row.warn_at}x`} |`),
    '',
    ...(thresholdReview.warnings.length ? [...thresholdReview.warnings.map((warning) => `- **Warning:** ${warning}`), ''] : []),
    ...(externalQuality ? [
      `External quality cross-check: ${externalQuality.adapter} (PVAnalytics ${externalQuality.versions.pvanalytics}, pvlib ${externalQuality.versions.pvlib}); all source-file hashes matched the native assessment.`,
      'Combined status is HOLD if either screen holds a site; the two screens are not statistically independent and this does not authenticate measurements.', '',
    ] : []),
    'A hold is a reason to look before paying or minting, not a finding of fraud. These checks use only the files, declared capacity and location, and public weather data; they do not catch forged installation dates or a meter that lies at the source.',
    '',
    ...(held.length ? ['## Held', '', ...held.flatMap((r) => [
      `### ${r.site_id}`, '',
      '**Data problem found**', '',
      ...(r.findings.length ? r.findings.map(reason => `- ${reason}`) : ['None found by the checks that ran.']), '',
      '**Evidence unavailable**', '',
      ...(r.not_checked.length ? r.not_checked.map(reason => `- ${reason}`) : ['None.']), '',
    ])] : ['No site was held.', '']),
    ...(notRun.length ? ['## Checks that did not run', '', 'This screen was not set up to run these checks on any site. A pass above says nothing about them.', '', ...notRun.map((item) => `- ${item}`), ''] : []),
  ].join('\n');
  await writeFile(path.join(args.out, 'SCREEN_REPORT.md'), `${report}\n`);
  console.log(screenTable({ results }));
  console.log(`${results.length} sites, ${held.length} held`
    + `. Data problem found: ${results.filter(r => r.findings.length).length} sites.`
    + ` Evidence unavailable: ${uncheckedSites.length} sites${uncheckedSites.length ? ` (${checkIds(uncheckedSites.flatMap((r) => r.not_checked)).join(', ')} could not be checked)` : ''}.`
    + `${notRun.length ? ` Checks not run: ${checkIds(notRun).join(', ')}.` : ''}`
    + ` Report: ${path.join(args.out, 'SCREEN_REPORT.md')}`);
  // A held site must not look like success to a script that pays when this command succeeds.
  if (held.length) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
