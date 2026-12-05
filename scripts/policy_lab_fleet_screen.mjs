#!/usr/bin/env node
// Policy Lab fleet screen: which of many solar sites to hold for review before paying or minting.
//
//   node scripts/policy_lab_fleet_screen.mjs --sites sites.csv [--out DIR]
//        [--thresholds thresholds.json] [--weather irradiance.json | --weather fetch | --weather open-meteo]
//        [--bounded-gap 0.95]
//        [--calibrate] [--dst-ambiguous] [--min-peers 10]
//
//   Optional offline quality cross-check (separate Python dependencies):
//        [--qc-python /path/to/python-with-pvanalytics]
//   This executes published PVAnalytics + pvlib functions once per fleet,
//   verifies source hashes match the native reader, and adds their findings.
//   No external check authenticates meter custody, claims or certificates.
//
// sites.csv columns: site_id, lat, lon, capacity_kw, file, utc_offset_hours (optional),
// tilt (optional, 0..90 deg or "nan" for tracker, used with --weather open-meteo),
// azimuth (optional, -180..180 deg where 0=South, -90=East, 90=West, or "nan").
// Each file is an interval CSV with window_start (or timestamp), optional window_end, and
// generation_kwh (or common inverter/AMI aliases like PV Yield (kWh), Active Energy (kWh)).
// All sites should cover the same period.
//
// --calibrate writes thresholds.json from this fleet (use a period you trust), instead of screening.
// Without --thresholds the screen uses the claim-readiness benchmark v2 defaults (Australian homes).
// --weather fetch downloads daily irradiance for each 1-degree cell from NASA POWER; --weather open-meteo
// downloads Open-Meteo ERA5 archive irradiance (tilted hourly POA when tilt is given, else daily GHI).
// Nothing else leaves the machine, and no site data is sent anywhere.
//
// Exit code: 0 when no site is held, 2 when at least one site is held (the reports are still
// written), 1 when the screen could not run. A check that could not run on a site holds it.
// Every timestamp needs Z or a UTC offset.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parseCsv } from '../packages/constraint-core/src/csv.js';
import {
  BENCHMARK_DEFAULT_THRESHOLDS, calibrateFleet, reviewThresholds, cellOf, readGenerationCsv, screenFleet, validateThresholds,
} from '../packages/constraint-core/src/fleetScreen.js';
import { withScreenOutcomes, dataChecksText, peerComparisonText, DATA_COMPLETENESS_REQUIREMENT } from '../packages/constraint-core/src/screenOutcomes.js';
import { screenTable } from '../packages/constraint-core/src/screenCsv.js';

const fail = (message) => { throw new Error(`fleet screen: ${message}`); };

export const BOUNDED_GAP_CAUTION = 'With --bounded-gap, missing readings are left out of every check, so a file can omit up to the allowed share, including the readings that would have held it. Do not pay or issue on a pass reached this way.';


function parseArgs(argv) {
  const args = { out: 'fleet-screen-output', minPeers: 10, boundedGapMinShare: null };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--calibrate') args.calibrate = true;
    else if (key === '--dst-ambiguous') args.dstAmbiguous = true;
    else if (key === '--bounded-gap') { args.boundedGapMinShare = Number(argv[i + 1]); i += 1; }
    else if (['--sites', '--out', '--thresholds', '--weather', '--min-peers', '--qc-python'].includes(key)) { args[key.slice(2).replace('-p', 'P')] = argv[i + 1]; i += 1; }
    else fail(`unknown option ${key}`);
  }
  if (!args.sites) fail('usage: --sites sites.csv [--out DIR] [--thresholds FILE] [--weather FILE|fetch|open-meteo] [--bounded-gap SHARE] [--calibrate] [--dst-ambiguous] [--min-peers N] [--qc-python EXECUTABLE]');
  if (args.qcPython === undefined && process.argv.includes('--qc-python')) fail('--qc-python needs an executable path');
  if (args.calibrate && args.qcPython) fail('--qc-python is for screening, not threshold calibration');
  if (args.boundedGapMinShare != null && (!Number.isFinite(args.boundedGapMinShare) || args.boundedGapMinShare <= 0 || args.boundedGapMinShare > 1)) {
    fail('--bounded-gap must be a number in (0, 1], e.g. 0.95');
  }
  args.minPeers = Number(args.minPeers);
  return args;
}

function parseOptionalAngle(raw, label, min, max) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const text = String(raw).trim().toLowerCase();
  if (text === 'nan') return 'nan';
  const num = Number(text);
  if (!Number.isFinite(num) || num < min || num > max) fail(`${label} must be within ${min}..${max} or "nan"`);
  return num;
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
    const tilt = parseOptionalAngle(row.tilt, `sites.csv row ${index + 1}: tilt`, 0, 90);
    const azimuth = parseOptionalAngle(row.azimuth, `sites.csv row ${index + 1}: azimuth`, -180, 180);
    try {
      const raw = await readFile(path.resolve(dir, row.file));
      return {
        id: row.site_id,
        lat,
        lon,
        capacity_kw: capacity,
        utc_offset_hours: offset,
        ...(tilt != null ? { tilt } : {}),
        ...(azimuth != null ? { azimuth } : {}),
        source_sha256: createHash('sha256').update(raw).digest('hex'),
        intervals: readGenerationCsv(raw.toString('utf8')),
      };
    } catch (error) {
      return fail(`site ${row.site_id}: ${error.message}`);
    }
  }));
}

/** Aggregate Open-Meteo hourly global_tilted_irradiance (W/m2) into { YYYYMMDD: kWh/m2 }. */
export function parseOpenMeteoTiltedHourly(payload) {
  const times = payload?.hourly?.time;
  const gti = payload?.hourly?.global_tilted_irradiance;
  if (!Array.isArray(times) || !Array.isArray(gti) || times.length !== gti.length) {
    throw new Error('Open-Meteo hourly response missing aligned time and global_tilted_irradiance');
  }
  const byDay = new Map();
  for (let i = 0; i < times.length; i += 1) {
    const val = gti[i];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) continue;
    const day = String(times[i]).slice(0, 10).replaceAll('-', '');
    const entry = byDay.get(day) ?? { sumWh: 0, count: 0 };
    entry.sumWh += val;
    entry.count += 1;
    byDay.set(day, entry);
  }
  const out = {};
  for (const [day, { sumWh, count }] of byDay.entries()) {
    if (count >= 20) out[day] = Math.round((sumWh / 1000) * 10000) / 10000;
  }
  return out;
}

async function fetchOpenMeteoIrradiance(sites) {
  const first = Math.min(...sites.map((s) => s.intervals[0].window_start));
  const last = Math.max(...sites.map((s) => s.intervals.at(-1).window_end));
  const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
  const startDate = isoDate(first - 86_400_000);
  const endDate = isoDate(last + 86_400_000);
  const out = {};
  const cellCache = new Map();

  for (const site of sites) {
    if (site.tilt != null) {
      const azimuth = site.azimuth ?? 0;
      const url = new URL('https://archive-api.open-meteo.com/v1/archive');
      url.searchParams.set('latitude', String(site.lat));
      url.searchParams.set('longitude', String(site.lon));
      url.searchParams.set('start_date', startDate);
      url.searchParams.set('end_date', endDate);
      url.searchParams.set('hourly', 'global_tilted_irradiance');
      url.searchParams.set('tilt', String(site.tilt));
      url.searchParams.set('azimuth', String(azimuth));
      url.searchParams.set('timezone', 'UTC');
      const response = await fetch(url);
      if (!response.ok) fail(`Open-Meteo returned ${response.status} for tilted site ${site.id}`);
      out[site.id] = parseOpenMeteoTiltedHourly(await response.json());
    } else {
      const cell = cellOf(site.lat, site.lon);
      if (cellCache.has(cell)) continue;
      const [lat, lon] = cell.split(',');
      const url = new URL('https://archive-api.open-meteo.com/v1/archive');
      url.searchParams.set('latitude', lat);
      url.searchParams.set('longitude', lon);
      url.searchParams.set('start_date', startDate);
      url.searchParams.set('end_date', endDate);
      url.searchParams.set('daily', 'shortwave_radiation_sum');
      url.searchParams.set('timezone', 'UTC');
      const response = await fetch(url);
      if (!response.ok) fail(`Open-Meteo returned ${response.status} for cell ${cell}`);
      const json = await response.json();
      const times = json?.daily?.time ?? [];
      const sums = json?.daily?.shortwave_radiation_sum ?? [];
      const daily = {};
      for (let i = 0; i < times.length; i += 1) {
        const mj = sums[i];
        if (typeof mj === 'number' && Number.isFinite(mj) && mj >= 0) {
          daily[String(times[i]).replaceAll('-', '')] = Math.round((mj / 3.6) * 10000) / 10000;
        }
      }
      cellCache.set(cell, daily);
      out[cell] = daily;
    }
  }
  return out;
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
const escHtml = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function renderHtmlReport({ results, thresholds, thresholdReview, options, externalQuality = null }) {
  const held = results.filter((r) => r.status === 'HOLD');
  const passed = results.length - held.length;
  const totalKwh = results.reduce((sum, r) => sum + (Number(r.total_kwh) || 0), 0);
  const findingsCount = results.filter((r) => r.findings.length).length;
  const uncheckedCount = results.filter((r) => r.not_checked.length).length;
  const notRun = results[0]?.not_run ?? [];
  const modeTags = [];
  if (options.boundedGapMinShare != null) modeTags.push(`Opt-in bounded gap >= ${(options.boundedGapMinShare * 100).toFixed(1)}%`);
  else modeTags.push('Strict zero-gap completeness');
  modeTags.push(`Strict peer check (min ${options.minPeers} neighbours)`);

  const siteRows = results.map((r) => `
    <tr>
      <td><strong>${escHtml(r.site_id)}</strong></td>
      <td><span class="badge ${r.status === 'PASS' ? 'pass' : 'hold'}">${escHtml(r.status)}</span></td>
      <td class="num">${(Number(r.total_kwh) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
      <td>${escHtml(dataChecksText(r))}</td>
      <td>${escHtml(peerComparisonText(r))}</td>
    </tr>`).join('');

  const thrRows = thresholdReview.rows.map((row) => `
    <tr>
      <td><code>${escHtml(row.key)}</code></td>
      <td class="num">${escHtml(row.value_text)}</td>
      <td class="num">${escHtml(row.default_text)}</td>
      <td>${escHtml(row.fixed ? 'fixed' : row.default == null ? 'no default' : `${row.warn_at}x`)}</td>
    </tr>`).join('');

  const heldBlocks = held.length ? held.map((r) => `
    <div class="card">
      <h3>${escHtml(r.site_id)} <span class="badge hold">HOLD</span></h3>
      <p class="sub">Total screened energy: ${(Number(r.total_kwh) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} kWh · Whole days: ${escHtml(r.whole_days)}</p>
      <h4>Data problems found</h4>
      <ul>${r.findings.length ? r.findings.map((f) => `<li>${escHtml(f)}</li>`).join('') : '<li>None found by the checks that ran.</li>'}</ul>
      <h4>Evidence unavailable</h4>
      <ul>${r.not_checked.length ? r.not_checked.map((n) => `<li>${escHtml(n)}</li>`).join('') : '<li>None.</li>'}</ul>
    </div>`).join('') : '<p>No site was held for review.</p>';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Policy Lab Fleet Screen Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1a1f24; background: #f6f8fa; margin: 0; padding: 24px; line-height: 1.5; }
    main { max-width: 1080px; margin: 0 auto; background: #fff; border: 1px solid #d0d7de; border-radius: 10px; padding: 28px 32px; }
    h1 { margin: 0 0 6px; font-size: 1.65rem; }
    h2 { margin-top: 28px; font-size: 1.15rem; border-bottom: 1px solid #eaeef2; padding-bottom: 6px; }
    h3 { margin: 0 0 6px; font-size: 1rem; }
    h4 { margin: 12px 0 4px; font-size: 0.9rem; color: #57606a; }
    .meta, .sub { color: #57606a; font-size: 0.9rem; margin: 4px 0 12px; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 18px 0; }
    .kpi { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 8px; padding: 12px 14px; }
    .kpi .label { font-size: 0.8rem; color: #57606a; text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi .val { font-size: 1.4rem; font-weight: 700; margin-top: 2px; }
    .pills { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0 16px; }
    .pill { background: #eef2ff; color: #1e40af; border: 1px solid #c7d2fe; border-radius: 999px; padding: 3px 10px; font-size: 0.8rem; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 0.9rem; }
    th, td { border-bottom: 1px solid #eaeef2; text-align: left; padding: 8px 10px; vertical-align: top; }
    th { background: #f6f8fa; font-weight: 600; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    .badge.pass { background: #dafbe1; color: #116329; }
    .badge.hold { background: #ffebe9; color: #a40e26; }
    .note { background: #fff8c5; border: 1px solid #d4a72c; border-radius: 8px; padding: 12px 14px; font-size: 0.88rem; margin: 16px 0; }
    .card { border: 1px solid #d0d7de; border-radius: 8px; padding: 14px 16px; margin: 12px 0; background: #fcfcfd; }
    code { background: #f0f2f5; padding: 1px 5px; border-radius: 4px; font-size: 0.85em; }
    ul { margin: 4px 0 8px 20px; padding: 0; }
  </style>
</head>
<body>
  <main>
    <h1>Policy Lab — Solar Fleet Integrity Pre-Screen</h1>
    <p class="meta">Thresholds: ${escHtml(thresholds.source ?? 'no source stated')}</p>
    <div class="pills">${modeTags.map((t) => `<span class="pill">${escHtml(t)}</span>`).join('')}</div>
    <div class="kpis">
      <div class="kpi"><div class="label">Sites Screened</div><div class="val">${results.length}</div></div>
      <div class="kpi"><div class="label">Passed</div><div class="val">${passed}</div></div>
      <div class="kpi"><div class="label">Held for Review</div><div class="val">${held.length}</div></div>
      <div class="kpi"><div class="label">Data Findings / Unchecked</div><div class="val">${findingsCount} / ${uncheckedCount}</div></div>
      <div class="kpi"><div class="label">Total Screened kWh</div><div class="val">${totalKwh.toLocaleString('en-US', { maximumFractionDigits: 1 })}</div></div>
    </div>
    <div class="note">
      ${options.boundedGapMinShare != null ? `<strong>Caution:</strong> ${escHtml(BOUNDED_GAP_CAUTION)}<br>` : ''}<strong>Scope &amp; limits:</strong> A <code>HOLD</code> is a reason to inspect before paying or issuing certificates, not proof of fraud. A <code>PASS</code> means configured checks found no reason to hold; it does not certify revenue meters, verify installation dates, or authorize issuance without an independent signed record.
    </div>
    ${thresholdReview.warnings.length ? `<div class="note"><strong>Threshold warnings:</strong><ul>${thresholdReview.warnings.map((w) => `<li>${escHtml(w)}</li>`).join('')}</ul></div>` : ''}
    ${externalQuality ? `<p class="meta">External quality cross-check: ${escHtml(externalQuality.adapter)} (PVAnalytics ${escHtml(externalQuality.versions.pvanalytics)}, pvlib ${escHtml(externalQuality.versions.pvlib)}).</p>` : ''}
    <h2>Site Summary</h2>
    <table>
      <thead><tr><th>Site</th><th>Overall</th><th class="num">kWh</th><th>Data Checks</th><th>Peer Comparison</th></tr></thead>
      <tbody>${siteRows}</tbody>
    </table>
    <h2>Threshold Review</h2>
    <table>
      <thead><tr><th>Threshold</th><th class="num">This Run</th><th class="num">Default</th><th>Warn Looser By</th></tr></thead>
      <tbody>${thrRows}</tbody>
    </table>
    <h2>Held Sites (${held.length})</h2>
    ${heldBlocks}
    ${notRun.length ? `<h2>Checks Not Run</h2><ul>${notRun.map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>` : ''}
  </main>
</body>
</html>
`;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const sites = await loadSites(args.sites);
  await mkdir(args.out, { recursive: true });
  let irradiance = null;
  if (args.weather === 'fetch') {
    irradiance = await fetchIrradiance(sites);
    await writeFile(path.join(args.out, 'irradiance.json'), `${JSON.stringify(irradiance)}\n`);
  } else if (args.weather === 'open-meteo') {
    irradiance = await fetchOpenMeteoIrradiance(sites);
    await writeFile(path.join(args.out, 'irradiance.json'), `${JSON.stringify(irradiance)}\n`);
  } else if (args.weather) {
    const rawIrr = JSON.parse(await readFile(args.weather, 'utf8'));
    irradiance = rawIrr.cells ?? rawIrr;
  }
  const options = {
    minPeers: args.minPeers,
    dstAmbiguous: Boolean(args.dstAmbiguous),
    boundedGapMinShare: args.boundedGapMinShare,
  };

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
  if (options.boundedGapMinShare != null) console.error(`warning: ${BOUNDED_GAP_CAUTION}`);
  const externalQuality = args.qcPython ? applyExternalQuality(sites, results, args.sites, args.qcPython) : null;
  const held = results.filter((r) => r.status === 'HOLD');
  if (externalQuality) await writeFile(path.join(args.out, 'qc.json'), `${JSON.stringify(externalQuality, null, 2)}\n`);
  await writeFile(path.join(args.out, 'screen.json'), `${JSON.stringify({ thresholds, threshold_review: thresholdReview, policy_options: { boundedGapMinShare: options.boundedGapMinShare }, ...(externalQuality ? { external_quality: { adapter: externalQuality.adapter, versions: externalQuality.versions, configuration: externalQuality.configuration, trust_boundary: externalQuality.trust_boundary } } : {}), results }, null, 2)}\n`);
  // Checks the run was not configured to perform are the same for every site.
  const notRun = results[0]?.not_run ?? [];
  const uncheckedSites = results.filter((r) => r.not_checked.length);
  const checkIds = (items) => [...new Set(items.map((item) => item.split(':')[0]))];
  // New columns go at the end, so a reader that takes the first five by position is unaffected.
  await writeFile(path.join(args.out, 'screen.csv'), [
    'site_id,status,total_kwh,whole_days,reasons,could_not_check,checks_not_run,data_problems_found,data_checks,peer_comparison',
    ...results.map((r) => [r.site_id, r.status, r.total_kwh, r.whole_days, r.reasons.join(' | '), checkIds(r.not_checked).join(' | '), checkIds(r.not_run).join(' | '), r.findings.join(' | '), dataChecksText(r), peerComparisonText(r)].map(csvCell).join(',')),
  ].join('\n') + '\n');
  const completenessLine = options.boundedGapMinShare != null
    ? `Completeness mode: opt-in bounded gap (regular spacing, minimum share ${(options.boundedGapMinShare * 100).toFixed(1)}%, missing intervals excluded from totals).`
    : `Completeness minimum share: 95%. ${DATA_COMPLETENESS_REQUIREMENT}`;
  const report = [
    '# Fleet screen',
    '',
    `${results.length} sites screened; **${held.length} held for review**, ${results.length - held.length} passed.`,
    '',
    `${results.filter(r => r.findings.length).length} sites have a data problem found; ${uncheckedSites.length} have evidence unavailable (checks that could not be checked). These groups can overlap. Unavailable evidence holds a site without diagnosing a data fault.`,
    '',
    `Thresholds: ${thresholds.source ?? 'no source stated'}.`,
    '',
    completenessLine,
    ...(options.boundedGapMinShare != null ? ['', `**Caution:** ${BOUNDED_GAP_CAUTION}`] : []),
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
  await writeFile(path.join(args.out, 'SCREEN_REPORT.html'), renderHtmlReport({ results, thresholds, thresholdReview, options, externalQuality }));
  console.log(screenTable({ results }));
  console.log(`${results.length} sites, ${held.length} held`
    + `. Data problem found: ${results.filter(r => r.findings.length).length} sites.`
    + ` Evidence unavailable: ${uncheckedSites.length} sites${uncheckedSites.length ? ` (${checkIds(uncheckedSites.flatMap((r) => r.not_checked)).join(', ')} could not be checked)` : ''}.`
    + `${notRun.length ? ` Checks not run: ${checkIds(notRun).join(', ')}.` : ''}`
    + ` Report: ${path.join(args.out, 'SCREEN_REPORT.md')} (+ SCREEN_REPORT.html)`);
  // A held site must not look like success to a script that pays when this command succeeds.
  if (held.length) process.exitCode = 2;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
