/** CSV intake with site-scoped missing readings; screenFleet owns screening decisions. */
import { readGenerationCsv, screenFleet, stepOf, BENCHMARK_DEFAULT_THRESHOLDS, reviewThresholds } from './fleetScreen.js';
import { canonicalTimestamp } from './stable.js';
import { withScreenOutcomes, dataChecksText, peerComparisonText, DATA_COMPLETENESS_REQUIREMENT } from './screenOutcomes.js';

// Shared wording for CLI and the offline report page.
export const screenOutcomeText = result => `${dataChecksText(result)} | ${peerComparisonText(result)}`;

export class CsvImportError extends Error {
  constructor(row, column, message) {
    super(`CSV row ${row}, column ${JSON.stringify(column)}: ${message}`);
    this.name = 'CsvImportError';
    this.row = row;
    this.column = column;
  }
}
const bad = (row, column, message) => { throw new CsvImportError(row, column, message); };
const META = ['lat', 'lon', 'capacity_kw', 'utc_offset_hours'];
const CHECKS = ['DATA_COMPLETENESS', 'CAPACITY_BOUND', 'DAYLIGHT_FLATLINE', 'REPEATED_DAYS', 'NIGHT_OUTPUT', 'PEER_YIELD', 'COPIED_SERIES', 'WEATHER_YIELD'];

// A reporting category, NOT permission to clamp energy or relax a screen threshold.
// The May PVDAQ cohort's 90 negatives are all -1e6 kW; it supplies no measured
// standby distribution to calibrate a zero-generation allowance. Label up to
// 50 W (the -0.05 kW standby example) separately, but conservatively omit ALL
// negatives as missing, even at night. AC import/net export is not generation.
// For kWh input compare average power using the original timestamp cadence.
export const SMALL_NEGATIVE_POWER_TOLERANCE_KW = 0.05;

function rowRanges(rows) {
  const ranges = [];
  for (let i = 0; i < rows.length; i += 1) {
    const first = rows[i];
    while (rows[i + 1] === rows[i] + 1) i += 1;
    ranges.push(first === rows[i] ? String(first) : `${first}-${rows[i]}`);
  }
  return ranges.join(', ');
}

// Single physical line per record. Quoted commas and doubled quotes are supported;
// malformed quoting is refused rather than silently shifting cells between columns.
function cellsOf(line, row, headers = []) {
  const cells = [];
  let i = 0;
  while (true) {
    let value = '';
    while (line[i] === ' ' || line[i] === '\t') i += 1;
    const column = headers[cells.length] ?? cells.length + 1;
    if (line[i] === '"') {
      i += 1;
      let closed = false;
      while (i < line.length) {
        if (line[i] !== '"') value += line[i++];
        else if (line[i + 1] === '"') { value += '"'; i += 2; }
        else { i += 1; closed = true; break; }
      }
      if (!closed) bad(row, column, 'unclosed quote; multiline fields are not supported');
      while (line[i] === ' ' || line[i] === '\t') i += 1;
      if (i < line.length && line[i] !== ',') bad(row, column, 'unexpected text after closing quote');
    } else {
      while (i < line.length && line[i] !== ',') {
        if (line[i] === '"') bad(row, column, 'quote must start a field');
        value += line[i++];
      }
    }
    cells.push(value.trim());
    if (i >= line.length) return cells;
    i += 1;
  }
}

function numberAt(raw, row, column, { positive = false } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) bad(row, column, 'value is required (use 0 for measured zero; do not fill missing readings with zero)');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(Number(text))) {
    bad(row, column, 'must be a finite decimal number');
  }
  const value = Number(text);
  if (positive ? value <= 0 : value < 0) bad(row, column, positive ? 'must be positive' : 'must be non-negative');
  return value;
}

/**
 * Long: timestamp,site,kwh (or kw,interval_minutes). Wide: timestamp,SITE-A,SITE-B.
 * Wide values are kWh unless unit='kw'. Timestamps are interval STARTS with zones.
 * Context can be long-table columns or explicit shared options in defaults.
 * Missing context is preserved, never invented. Rows in errors count the header as 1.
 */
export function importScreenCsv(text, { unit, intervalMinutes, defaults = {}, allowSparseSites = false } = {}) {
  if (typeof text !== 'string') bad(1, 'CSV', 'input must be text');
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const records = lines.map((line, i) => ({ line, row: i + 1 })).filter(({ line }) => line.trim());
  if (!records.length) bad(1, 'timestamp', 'file is empty; a header and readings are required');
  const headers = cellsOf(records[0].line, records[0].row);
  const keys = headers.map(h => h.toLowerCase());
  for (let i = 0; i < headers.length; i += 1) {
    if (!headers[i]) bad(records[0].row, i + 1, 'header is empty');
    if (keys.indexOf(keys[i]) !== i) bad(records[0].row, headers[i], 'duplicate header');
  }
  const find = (...aliases) => {
    const matches = keys.map((key, i) => aliases.includes(key) ? i : -1).filter(i => i >= 0);
    if (matches.length > 1) bad(records[0].row, headers[matches[1]], `ambiguous columns: ${matches.map(i => headers[i]).join(', ')}`);
    return matches[0] ?? -1;
  };
  const time = find('timestamp', 'window_start');
  if (time < 0) bad(records[0].row, 'timestamp', 'missing timestamp column; add timestamp with ISO 8601 interval starts and Z or a numeric UTC offset');
  const site = find('site', 'site_id');
  const long = site >= 0;
  const energy = long ? find('kwh', 'generation_kwh', 'kw') : -1;
  if (long && energy < 0) bad(records[0].row, 'kwh', 'long tables need kwh or kw; add one interval energy or average power column');
  const interval = find('interval_minutes');
  const metadata = long ? META.map(key => find(key)) : [];
  const valueColumns = long ? [energy] : headers.map((_, i) => i).filter(i => i !== time && i !== interval);
  if (!valueColumns.length) bad(records[0].row, 'site', 'wide table needs at least one site column');
  if (long) {
    const allowed = new Set([time, site, energy, interval, ...metadata]);
    headers.forEach((header, i) => { if (!allowed.has(i)) bad(records[0].row, header, 'unknown long-table column'); });
  }
  const valueUnit = unit ?? (long && keys[energy] === 'kw' ? 'kw' : 'kwh');
  if (!['kw', 'kwh'].includes(valueUnit)) bad(records[0].row, 'unit', 'use kwh or kw');
  if (long && unit && unit !== (keys[energy] === 'kw' ? 'kw' : 'kwh')) bad(records[0].row, headers[energy], 'unit option contradicts the energy column');
  if (valueUnit === 'kw' && interval < 0 && intervalMinutes == null) bad(records[0].row, 'interval_minutes', 'kW needs interval_minutes or --interval-minutes');
  if (records.length < 2) bad(records[0].row + 1, 'timestamp', 'no readings');

  const sites = new Map();
  for (const { line, row } of records.slice(1)) {
    const cells = cellsOf(line, row, headers);
    if (cells.length !== headers.length) bad(row, headers[Math.min(cells.length, headers.length - 1)], `found ${cells.length} cells; expected ${headers.length}; supply one cell per header (keep empty energy cells between commas)`);
    let timestamp;
    try { timestamp = canonicalTimestamp(cells[time], 'timestamp'); }
    catch (error) { bad(row, headers[time], `${error.message}; use a valid ISO 8601 interval start with Z or a numeric UTC offset`); }
    const minutes = interval >= 0 ? numberAt(cells[interval], row, headers[interval], { positive: true })
      : intervalMinutes == null ? null : numberAt(intervalMinutes, row, 'interval_minutes', { positive: true });
    if (interval >= 0 && intervalMinutes != null && minutes !== Number(intervalMinutes)) bad(row, headers[interval], 'conflicts with interval option');
    for (const col of valueColumns) {
      const id = long ? cells[site] : headers[col];
      if (!id) bad(row, headers[site], 'site is required');
      const context = {};
      for (const [index, key] of META.entries()) {
        const raw = long && metadata[index] >= 0 ? cells[metadata[index]] : defaults[key];
        if (raw == null || raw === '') continue;
        if (key === 'capacity_kw') context[key] = numberAt(raw, row, key, { positive: true });
        else {
          // Signed coordinates and fixed UTC offsets, all finite and bounded.
          const value = Number(raw);
          const limit = key === 'lat' ? 90 : key === 'lon' ? 180 : 14;
          if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(raw).trim()) || !Number.isFinite(value) || Math.abs(value) > limit) bad(row, key, `must be within -${limit}..${limit}`);
          context[key] = value;
        }
      }
      if (!sites.has(id)) sites.set(id, { id, ...context, readings: [], seen: new Map(), firstRow: row });
      const item = sites.get(id);
      for (const key of META) if (item[key] !== context[key]) bad(row, key, `conflicting metadata for site ${JSON.stringify(id)}`);
      if (item.seen.has(timestamp)) bad(row, headers[time], `duplicate time for site ${JSON.stringify(id)} (first at row ${item.seen.get(timestamp)})`);
      item.seen.set(timestamp, row);
      let kwh = null, problem = null;
      try {
        kwh = numberAt(cells[col], row, headers[col]);
        if (valueUnit === 'kw') kwh *= minutes / 60;
        if (!Number.isFinite(kwh)) bad(row, headers[col], 'converted kWh is not finite');
      } catch (error) {
        if (!(error instanceof CsvImportError)) throw error;
        problem = error;
        kwh = null; // Never retain a sentinel, NaN, blank or negative as energy.
      }
      item.readings.push({ timestamp, kwh, minutes, row, problem, raw: cells[col] });
    }
  }
  return [...sites.values()].map(({ readings, seen, firstRow, ...item }) => {
    const unusable = readings.filter(r => r.problem);
    const usable = readings.filter(r => !r.problem);
    // Keep the strict low-level importer's existing diagnostics when there is
    // too little usable data. The screen entrypoint instead reports such sites
    // as HOLDs so an empty/damaged site cannot abort its neighbours' checks.
    if (unusable.length && usable.length < 2 && !allowSparseSites) throw unusable[0].problem;
    if (readings.length < 2) {
      if (unusable.length) throw unusable[0].problem;
      bad(firstRow, headers[time], `site ${JSON.stringify(item.id)} needs at least two readings`);
    }
    if (unusable.length) {
      const ordered = [...readings].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      // Infer/validate cadence BEFORE omission: missing cells must not stretch
      // the remaining energy intervals or erase leading/trailing missing time.
      const step = stepOf(ordered.map(r => ({ window_start: Date.parse(r.timestamp) })));
      if (!(step > 0) || 86400000 % step !== 0) bad(firstRow, headers[time], `readings must be evenly spaced in a whole number per day (found a ${step / 60000}-minute spacing); supply the original regular interval timestamps`);
      for (const r of ordered) {
        const end = Date.parse(r.timestamp) + (r.minutes ?? step / 60000) * 60000;
        if (!Number.isFinite(new Date(end).getTime())) bad(r.row, 'interval_minutes', 'interval end is out of range');
        if (Math.abs(end - (Date.parse(r.timestamp) + step)) > 1000) bad(r.row, headers[time], `the interval end does not match the ${step / 60000}-minute spacing; correct interval_minutes or the timestamps`);
      }
      const small = unusable.filter(r => {
        const value = Number(r.raw);
        const power = valueUnit === 'kw' ? value : value / (step / 3600000);
        return power < 0 && power >= -SMALL_NEGATIVE_POWER_TOLERANCE_KW;
      });
      return { ...item, intake: {
        unusable_count: unusable.length, unusable_rows: unusable.map(r => r.row),
        small_negative_rows: small.map(r => r.row),
        step_ms: step, window_start: Date.parse(ordered[0].timestamp),
        window_end: Date.parse(ordered.at(-1).timestamp) + step,
      }, intervals: ordered.filter(r => !r.problem).map(r => ({
        window_start: Date.parse(r.timestamp), window_end: Date.parse(r.timestamp) + step, generation_kwh: r.kwh,
      })) };
    }
    const timed = readings.some(r => r.minutes != null);
    const normalized = ['timestamp,generation_kwh' + (timed ? ',window_end' : ''), ...readings.map(r => {
      const end = r.minutes == null ? '' : new Date(Date.parse(r.timestamp) + r.minutes * 60000);
      if (end && !Number.isFinite(end.getTime())) bad(r.row, 'interval_minutes', 'interval end is out of range');
      return `${r.timestamp},${r.kwh}${timed ? `,${end ? end.toISOString() : ''}` : ''}`;
    })].join('\n');
    try { return { ...item, intervals: readGenerationCsv(normalized) }; }
    catch (error) {
      const source = readings[Number(/row (\d+)/.exec(error.message)?.[1] ?? 1) - 1];
      bad(source.row, headers[time], `site ${JSON.stringify(item.id)}: ${error.message}`);
    }
  });
}

export function screenCsv(text, options = {}) {
  const sites = importScreenCsv(text, { ...options, allowSparseSites: true });
  const thresholds = BENCHMARK_DEFAULT_THRESHOLDS;
  const missing = sites.flatMap(s => META.filter(key => s[key] == null).map(key => `${s.id}: ${key}`));
  // Never pass invented coordinates/capacity to the engine or silently drop neighbours.
  const results = missing.length ? sites.map(s => ({
    site_id: s.id, status: 'HOLD', total_kwh: Math.round(s.intervals.reduce((sum, iv) => sum + iv.generation_kwh, 0) * 1000) / 1000,
    reasons: [`Screening needs site context: missing ${missing.join('; ')}. Supply long-table metadata columns or shared context options; then rerun the whole fleet.`],
    findings: [],
    not_checked: [`SITE_CONTEXT: missing ${missing.join('; ')}; supply metadata columns or shared context options and rerun the whole fleet. No screening checks ran.`],
    not_run: CHECKS.map(id => `${id}: site context incomplete`), checks: [],
  })) : screenFleet({ sites, thresholds });
  for (const [i, site] of sites.entries()) {
    if (!site.intake) continue;
    const { unusable_count, unusable_rows, small_negative_rows } = site.intake;
    const finding = `DATA_READINGS: ${unusable_count} readings were not usable: negative or placeholder values, blank or non-numeric cells; rows ${rowRanges(unusable_rows)}. These intervals are missing for this site; no energy or zero readings were substituted.`
      + (small_negative_rows.length ? ` Small negative readings (possible inverter standby, up to ${SMALL_NEGATIVE_POWER_TOLERANCE_KW} kW magnitude): ${small_negative_rows.length}, rows ${rowRanges(small_negative_rows)}; also treated as missing, not measured zero generation.` : '');
    results[i].findings.unshift(finding);
    results[i].reasons.unshift(finding);
    // Even outside the fleet's median period, unusable submitted readings need review.
    results[i].status = 'HOLD';
  }
  return {
    schema: 'policylab.csv_screen.v1',
    input: { timestamp_role: 'interval start', unit: options.unit ?? 'from header (wide defaults to kwh)', interval_minutes: options.intervalMinutes ?? 'column or inferred spacing', sites: sites.map(({ intervals, ...context }) => context) },
    thresholds, threshold_review: reviewThresholds(thresholds), results: results.map(r => withScreenOutcomes(r)),
    boundary: 'Research screening of declared inputs only. PASS is not certification; HOLD requests human review. No weather check is configured.',
  };
}

export function screenTable(report) {
  const printable = value => String(value).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
  const rows = [['Site', 'Result', 'kWh', 'Data checks / peer comparison / details'], ...report.results.map(r => [
    printable(r.site_id), r.status, String(r.total_kwh),
    printable(`${screenOutcomeText(r)} | Data problem found: ${r.findings.length ? r.findings.join('; ') : 'none by checks that ran'}`
      + ` | Evidence unavailable: ${r.not_checked.length ? r.not_checked.join('; ') : 'none'}`
      + ` | Checks not run: ${r.not_run.length ? r.not_run.join('; ') : 'none'}`),
  ])];
  const widths = [0, 1, 2].map(i => Math.max(...rows.map(row => row[i].length)));
  return rows.map(row => row.map((cell, i) => i < 3 ? cell.padEnd(widths[i]) : cell).join('  ')).join('\n')
    + `\nCompleteness minimum share: 95%. ${DATA_COMPLETENESS_REQUIREMENT}`;
}
