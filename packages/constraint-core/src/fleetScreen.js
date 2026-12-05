/**
 * Fleet screen: run the context checks over many sites' generation files for one period,
 * and say which sites to hold for review and why.
 *
 * Built for whoever pays or mints against many small solar sites (a token project, a
 * certificate aggregator, an installer filing claims). It needs only each site's file,
 * declared capacity and location, plus optional daily irradiance per 1-degree cell.
 * A HOLD is a reason to look before paying, not a finding of fraud.
 *
 * A site is cleared only by checks that ran. A check that had nothing to examine (too
 * few neighbours, no night readings, too few shared readings to compare) holds the site
 * and is listed in `not_checked`. A check the screen was not configured to run (the
 * weather check without calibrated thresholds) is listed in `not_run` on every result.
 */
import {
  checkNightOutput,
  checkPeerYield,
  checkRepeatedDays,
  checkWeatherYield,
  nearestRankPercentile,
  nightMask,
  solarElevationDeg,
  weatherYieldMetric,
} from './contextChecks.js';
import { autoMapColumns, parseCsv } from './csv.js';
import { seriesComparison } from './contextChecks.js';
import { canonicalTimestamp } from './stable.js';
import { withScreenOutcomes, screenCheckSummary, DATA_COMPLETENESS_REQUIREMENT } from './screenOutcomes.js';

/**
 * Thresholds measured on 300 Australian homes (claim-readiness benchmark v2, calibration
 * year 2010-11, 99.5th percentile of honest months). Night allowance is per day of data.
 * Weather thresholds depend on panel tilt and latitude and are not transferable, so the
 * weather check runs only when the caller supplies its own calibrated thresholds.
 */
export const BENCHMARK_DEFAULT_THRESHOLDS = Object.freeze({
  source: 'claim-readiness benchmark v2 calibration (300 Ausgrid homes, 2010-11, 99.5th percentile of honest months); calibrate on your own fleet for production use',
  // 0.20 kWh per kW per month of honest night-time output (it includes clock and daylight-saving slop), per day.
  night_kwh_per_kw_per_day: 0.2 / 30.4,
  // Honest homes reached up to 1.397 times the median monthly output per kW of their neighbours.
  peer_ratio: 1.397,
  weather_ratio: null,
});

// Below this many honest comparisons a fleet cannot estimate a 0.5% tail; the benchmark value is the floor.
export const MIN_CALIBRATION_SAMPLES = 200;

export const cellOf = (lat, lon) => `${Math.floor(lat) + 0.5},${Math.floor(lon) + 0.5}`;

const DAY_MS = 86_400_000;

/** The reading interval: the median gap between consecutive readings. */
export function stepOf(intervals) {
  const gaps = [];
  for (let i = 1; i < intervals.length; i += 1) gaps.push(intervals[i].window_start - intervals[i - 1].window_start);
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/**
 * A reading time in UTC milliseconds. A time without Z or a UTC offset is refused:
 * Date.parse would read it in the machine's local zone, and the night and day checks
 * would then give different answers on different machines.
 */
function zonedMillis(raw, label) {
  try {
    return Date.parse(canonicalTimestamp(raw, label));
  } catch (error) {
    throw new Error(/UTC offset/.test(error.message) ? `${error.message} (found '${raw}')` : `${label}: unreadable time '${raw}'`);
  }
}

/** Check a thresholds object before screening: a missing or null value must not silently remove a check. */
export function validateThresholds(thresholds) {
  if (!thresholds || typeof thresholds !== 'object') throw new Error('thresholds must be an object with night_kwh_per_kw_per_day and peer_ratio');
  const night = thresholds.night_kwh_per_kw_per_day;
  const peer = thresholds.peer_ratio;
  const weather = thresholds.weather_ratio;
  if (typeof night !== 'number' || !Number.isFinite(night) || night < 0) throw new Error('thresholds.night_kwh_per_kw_per_day must be a non-negative number; the night-output check cannot be switched off');
  if (typeof peer !== 'number' || !Number.isFinite(peer) || peer <= 0) throw new Error('thresholds.peer_ratio must be a positive number; the peer check cannot be switched off');
  if (weather != null && (typeof weather !== 'number' || !Number.isFinite(weather) || weather <= 0)) throw new Error('thresholds.weather_ratio must be a positive number, or null to leave the weather check out');
  return thresholds;
}

/** A threshold this many times looser than its default, or more, is called out in the report. */
export const LOOSE_THRESHOLD_FACTOR = 10;
/**
 * Tighter per-threshold factors. peer_ratio 3.0 (2.1x the default 1.397) already clears a
 * site producing 80% more than its peers, so ten times would never warn in time (N6.a).
 */
export const LOOSE_THRESHOLD_FACTORS = { peer_ratio: 1.5 };
export const DEFAULT_MIN_PEERS = 10;
// Fixed screening margin for declared DC/AC capacity differences, not a calibrated
// yield allowance or evidence that the declared nameplate/measurements are true.
export const DC_AC_CAPACITY_MARGIN = 1.5;

/**
 * Every threshold the screen runs with, beside its default, and a warning for each one
 * looser than the default by its warning factor or more (LOOSE_THRESHOLD_FACTORS, else
 * LOOSE_THRESHOLD_FACTOR). Looser means a higher night
 * or peer limit, or fewer peers required. A valid but extreme value (say 1e9) switches a
 * check off in effect, so the report must show it rather than only the file's own label.
 */
export function reviewThresholds(thresholds, { minPeers = DEFAULT_MIN_PEERS } = {}) {
  const fmt = (value) => (value == null ? 'not set' : String(Number(value.toPrecision(4))));
  const rows = [
    { key: 'night_kwh_per_kw_per_day', value: thresholds.night_kwh_per_kw_per_day, default: BENCHMARK_DEFAULT_THRESHOLDS.night_kwh_per_kw_per_day, looser: 'higher' },
    { key: 'peer_ratio', value: thresholds.peer_ratio, default: BENCHMARK_DEFAULT_THRESHOLDS.peer_ratio, looser: 'higher' },
    { key: 'dc_ac_capacity_margin', value: DC_AC_CAPACITY_MARGIN, default: DC_AC_CAPACITY_MARGIN, looser: 'higher', fixed: true, effect: 'interval energy is bounded by declared capacity_kw × interval hours × this fixed DC/AC margin' },
    { key: 'weather_ratio', value: thresholds.weather_ratio ?? null, default: BENCHMARK_DEFAULT_THRESHOLDS.weather_ratio, looser: 'higher' },
    { key: 'min_peers', value: minPeers, default: DEFAULT_MIN_PEERS, looser: 'lower', effect: 'the peer check may compare a site with too few neighbours to mean anything' },
  ].map((row) => {
    let factor = null;
    if (row.value != null && row.default != null) {
      factor = row.looser === 'higher' ? row.value / row.default : (row.value > 0 ? row.default / row.value : Infinity);
    }
    const warnAt = LOOSE_THRESHOLD_FACTORS[row.key] ?? LOOSE_THRESHOLD_FACTOR;
    return { ...row, value_text: fmt(row.value), default_text: row.default == null ? 'none (calibrate on your own fleet)' : fmt(row.default), looser_factor: factor, warn_at: warnAt };
  });
  // At the factor counts (x10 exactly used to be silent, N6.d); the small relative slack
  // only absorbs floating-point error in default x factor.
  const warnings = rows
    .filter((row) => row.looser_factor != null && row.looser_factor >= row.warn_at * (1 - 1e-9))
    .map((row) => `${row.key} is ${Number.isFinite(row.looser_factor) ? fmt(row.looser_factor) : 'infinitely many'} times looser than the default (${row.value_text} against ${row.default_text}); ${row.effect ?? 'the check it controls can hardly hold a site'}.`);
  return { factor: LOOSE_THRESHOLD_FACTOR, rows, warnings };
}

/** Read a generation-only or generation+load interval CSV into ordered intervals. */
export function readGenerationCsv(text) {
  const { headers, rows } = parseCsv(text);
  const map = autoMapColumns(headers);
  if (!map.timestamp || !map.generation_kwh) throw new Error('the file needs a window_start (or timestamp) column and a generation_kwh column');
  const intervals = rows.map((row, index) => {
    const start = zonedMillis(row[map.timestamp], `row ${index + 1}: time`);
    const generation = Number(row[map.generation_kwh]);
    if (!Number.isFinite(generation) || generation < 0) throw new Error(`row ${index + 1}: generation must be a non-negative number`);
    const rawEnd = map.window_end ? row[map.window_end] : '';
    const end = rawEnd ? zonedMillis(rawEnd, `row ${index + 1}: end time`) : null;
    return { start, end, generation_kwh: generation, row: index + 1 };
  }).sort((a, b) => a.start - b.start);
  if (intervals.length < 2) throw new Error('the file needs at least two readings');
  for (let i = 1; i < intervals.length; i += 1) {
    if (intervals[i].start === intervals[i - 1].start) throw new Error(`two readings start at ${new Date(intervals[i].start).toISOString()}`);
  }
  const step = stepOf(intervals.map((iv) => ({ window_start: iv.start })));
  if (!(step > 0) || DAY_MS % step !== 0) throw new Error(`readings must be evenly spaced in a whole number per day (found a ${step / 60_000}-minute spacing)`);
  // Interval ends are not trusted for lengths: every reading covers exactly one step.
  for (const iv of intervals) {
    if (iv.end != null && Math.abs(iv.end - (iv.start + step)) > 1000) throw new Error(`row ${iv.row}: the interval end does not match the ${step / 60_000}-minute spacing`);
  }
  return intervals.map((iv) => ({ window_start: iv.start, window_end: iv.start + step, generation_kwh: iv.generation_kwh }));
}

/** Whole local days only, in order, so repeated-day comparison lines readings up. */
function fullDays(intervals, utcOffsetHours, step = stepOf(intervals)) {
  const perDay = Math.round(DAY_MS / step);
  const days = new Map();
  for (const iv of intervals) {
    const key = new Date(iv.window_start + utcOffsetHours * 3_600_000).toISOString().slice(0, 10);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(iv);
  }
  const whole = [...days.values()].filter((day) => day.length === perDay);
  return { intervals: whole.flat(), perDay, wholeDays: whole.length, partialDays: days.size - whole.length, step };
}

/**
 * S2: REPEATED_DAYS compares whole local days only, so a copied partial day (the first or last day
 * of a file, or a day with a gap) slipped through. Compare each partial day with every other day on
 * the local time-of-day slots both have. A pair counts as a copy when every shared slot matches
 * within the tolerance and at least `minSlots` shared slots carry output below the clipping level
 * (output flattened at the inverter limit can repeat honestly, so it is not counted as evidence).
 */
export function findPartialDayCopies(intervals, { utcOffsetHours = 0, step = stepOf(intervals), capacityKw, toleranceKwh = 0.0005, minSlots = 6 } = {}) {
  const perDay = Math.round(DAY_MS / step);
  const clip = 0.98 * (capacityKw || Infinity) * (step / 3_600_000);
  const days = new Map();
  for (const iv of intervals) {
    const local = iv.window_start + utcOffsetHours * 3_600_000;
    const key = new Date(local).toISOString().slice(0, 10);
    const slot = Math.floor((((local % DAY_MS) + DAY_MS) % DAY_MS) / step);
    if (!days.has(key)) days.set(key, new Map());
    days.get(key).set(slot, iv.generation_kwh);
  }
  const list = [...days.entries()].map(([key, slots]) => ({ key, slots }));
  const pairs = [];
  for (const day of list.filter((d) => d.slots.size < perDay)) {
    for (const other of list) {
      if (other === day) continue;
      let evidence = 0;
      let same = true;
      for (const [slot, value] of day.slots) {
        if (!other.slots.has(slot)) continue;
        const theirs = other.slots.get(slot);
        if (Math.abs(value - theirs) > toleranceKwh) { same = false; break; }
        if (value > toleranceKwh && value < clip) evidence += 1;
      }
      if (same && evidence >= minSlots) pairs.push([other.key, day.key, evidence]);
    }
  }
  return pairs;
}

function periodOnLattice(step, period, anchor) {
  const onLattice = time => anchor + Math.round((time - anchor) / step) * step;
  return { start: onLattice(period.start), end: onLattice(period.end) };
}

// Use the same period and lattice boundaries for completeness and peer yields.
// Missing readings never shorten the peer denominator; energy outside that
// period never enters its numerator. Retain the observed-duration night allowance.
function prepareFleet(sites, { boundedGapMinShare = null } = {}) {
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const period = {
    start: median(sites.map(s => s.intake?.window_start ?? s.intervals[0].window_start)),
    end: median(sites.map(s => s.intake?.window_end ?? s.intervals.at(-1).window_end)),
  };
  return sites.map(site => {
    const offset = Number(site.utc_offset_hours ?? 0);
    const days = fullDays(site.intervals, offset, site.intake?.step_ms ?? stepOf(site.intervals));
    const anchor = site.intake?.window_start ?? site.intervals[0]?.window_start;
    const span = periodOnLattice(days.step, period, anchor);
    const spanDays = (span.end - span.start) / DAY_MS;
    let total = 0, periodKwh = 0;
    for (const iv of site.intervals) {
      total += iv.generation_kwh;
      if (iv.window_start >= span.start && iv.window_start < span.end) periodKwh += iv.generation_kwh;
    }
    return { ...site, offset, days, total, spanDays, span,
      observedDays: site.intervals.length * days.step / DAY_MS,
      cell: cellOf(site.lat, site.lon),
      specificYield: site.intervals.length >= 2 && spanDays > 0 ? periodKwh / site.capacity_kw / spanDays : null,
      byStart: new Map(site.intervals.map(iv => [iv.window_start, iv.generation_kwh])),
      completeness: checkDataCompleteness(site.intervals, days.step, period, { anchor, boundedGapMinShare }),
    };
  });
}

const peerYields = (site, prepared) => prepared
  .filter(other => other !== site && other.cell === site.cell && other.completeness.status === 'PASS' && Number.isFinite(other.specificYield))
  .map(other => other.specificYield);

/**
 * DATA_COMPLETENESS: a screen that only sees part of a file cannot clear it. Hold when readings
 * are missing, spacing is irregular, or the file does not cover the fleet's screening period
 * on its own interval lattice. Round each period boundary to the nearest lattice boundary
 * (ties go later); observations and their energy stay at their original timestamps.
 */
export function checkDataCompleteness(intervals, step, period, { minShare = 0.95, anchor = intervals[0]?.window_start ?? period.start, boundedGapMinShare = null } = {}) {
  const id = 'DATA_COMPLETENESS';
  let irregular = 0;
  let missingInside = 0;
  for (let i = 1; i < intervals.length; i += 1) {
    const gap = intervals[i].window_start - intervals[i - 1].window_start;
    if (gap === step) continue;
    if (gap > step && gap % step === 0) missingInside += gap / step - 1;
    else irregular += 1;
  }
  const { start, end } = periodOnLattice(step, period, anchor);
  const expected = Math.round((end - start) / step);
  const present = intervals.filter((iv) => iv.window_start >= start && iv.window_start < end).length;
  const share = expected > 0 ? present / expected : 0;
  const effectiveMinShare = boundedGapMinShare != null ? boundedGapMinShare : minShare;
  const problems = [];
  if (irregular) problems.push(`${irregular} readings have irregular timestamp spacing`);
  if (boundedGapMinShare == null) {
    if (missingInside) problems.push(`${missingInside} internal interval readings are missing`);
    const otherMissing = Math.max(0, expected - present - missingInside);
    if (otherMissing) problems.push(`${otherMissing} interval readings are absent from the fleet's common period on this site's interval lattice`);
  }
  if (share < effectiveMinShare) problems.push(`only ${(share * 100).toFixed(1)}% of the screening period's readings are present`);
  if (problems.length) {
    return { id, status: 'HOLD', metric: share, threshold: effectiveMinShare, requirement: DATA_COMPLETENESS_REQUIREMENT, explanation: `The file is incomplete: ${problems.join('; ')}. Checks on missing readings cannot clear them.` };
  }
  if (boundedGapMinShare != null && present < expected) {
    return {
      id,
      status: 'PASS',
      metric: share,
      threshold: effectiveMinShare,
      requirement: `Opt-in bounded-gap mode: regular spacing and at least ${(effectiveMinShare * 100).toFixed(1)}% period coverage are required; missing intervals remain excluded from totals.`,
      explanation: `Opt-in bounded-gap pass: regular spacing with ${present}/${expected} readings (${(share * 100).toFixed(1)}% >= ${(effectiveMinShare * 100).toFixed(1)}% floor); ${expected - present} missing intervals are excluded from energy totals.`,
    };
  }
  return { id, status: 'PASS', metric: share, threshold: effectiveMinShare, requirement: DATA_COMPLETENESS_REQUIREMENT, explanation: `The file covers the screening period at regular spacing on this site's interval lattice (${present}/${expected} readings).` };
}

/** Interval energy above declared capacity times cadence times a fixed DC/AC margin. */
export function checkCapacityBound(intervals, { capacityKw, step }) {
  // Use original cadence, not a gap after omission or a claimed interval end.
  const hours = step / 3_600_000;
  const limitKwh = capacityKw * hours * DC_AC_CAPACITY_MARGIN;
  const over = intervals.filter(iv => iv.generation_kwh > limitKwh);
  const metric = intervals.reduce((max, iv) => Math.max(max, iv.generation_kwh / (capacityKw * hours)), 0);
  return { id: 'CAPACITY_BOUND', status: over.length ? 'HOLD' : 'PASS', metric, threshold: DC_AC_CAPACITY_MARGIN,
    explanation: over.length
      ? `${over.length} readings exceed declared capacity (${capacityKw} kW) × interval hours (${hours}) × the fixed DC/AC margin ${DC_AC_CAPACITY_MARGIN} (${limitKwh} kWh per interval). Check energy/power units, declared capacity and source readings before relying on this file; this is a review finding, not proof of fraud.`
      : `No reading exceeds declared capacity × interval hours × the fixed DC/AC margin ${DC_AC_CAPACITY_MARGIN}. This does not verify the declared capacity or physical measurements.` };
}

/**
 * DAYLIGHT_FLATLINE: long identical readings while the sun is clearly above the horizon.
 * A hold is only a request for human inspection. Legitimate inverter clipping can be flat;
 * avoid treating power near the declared nameplate as evidence of a frozen sensor.
 */
export function checkDaylightFlatline(intervals, { lat, lon, capacityKw, minConsecutive = 6 } = {}) {
  const id = 'DAYLIGHT_FLATLINE';
  let longest = 0, run = 0, previousKey = null, previousEnd = null;
  for (const iv of intervals) {
    const start = iv.window_start, end = iv.window_end;
    const hours = (end - start) / 3_600_000;
    const kwh = Number(iv.generation_kwh);
    const power = kwh / hours;
    const active = hours > 0 && Number.isFinite(power) && power >= capacityKw * 0.05
      && power < capacityKw * 0.90
      && solarElevationDeg((start + end) / 2, lat, lon) > 10;
    if (!active) { run = 0; previousKey = null; previousEnd = null; continue; }
    // Compare the parsed energy without quantizing it. At regular cadence the kW
    // conversion preserves changes in the source; 1 Wh buckets hid 60 W changes
    // in one-minute data. No source-resolution tolerance has been calibrated.
    const key = kwh;
    run = previousEnd === start && previousKey === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    previousKey = key; previousEnd = end;
  }
  return longest >= minConsecutive
    ? { id, status: 'HOLD', metric: longest, threshold: minConsecutive,
        explanation: `${longest} consecutive productive daytime readings have exactly equal parsed interval energy. Check for a frozen sensor, export truncation or legitimate inverter clipping before relying on the file; this is not proof of fraud.` }
    : { id, status: 'PASS', metric: longest, threshold: minConsecutive,
        explanation: 'No prolonged positive daytime flatline found by this heuristic.' };
}

/** Compare two sites reading by reading on the timestamps they share. */
function alignedComparison(a, b, options = {}) {
  const shared = [];
  const other = [];
  for (const [start, value] of a) {
    if (b.has(start)) { shared.push(value); other.push(b.get(start)); }
  }
  return seriesComparison(Float64Array.from(shared), Float64Array.from(other), options);
}

/**
 * Shared readings with output needed to compare a site with an incomplete neighbour.
 * A cut-short original shares fewer than the usual 48 with its own copy, so the pair
 * is compared on what it shares; fewer than this many is "could not check".
 */
const MIN_ACTIVE_WITH_INCOMPLETE = 12;

function periodIrradiation(daily, intervals, utcOffsetHours) {
  if (!daily) return null;
  const dates = new Set(intervals.map((iv) => new Date(iv.window_start + utcOffsetHours * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '')));
  let total = 0;
  for (const date of dates) {
    const value = daily[date];
    if (value == null) return null;
    total += value;
  }
  return total;
}

/**
 * @param {object} input
 * @param {Array} input.sites [{ id, lat, lon, capacity_kw, utc_offset_hours?, intervals }]
 * @param {object} [input.irradiance] { '<cell>': { 'YYYYMMDD': kWh/m2 } }
 * @param {object} input.thresholds { night_kwh_per_kw_per_day, peer_ratio, weather_ratio? }; the first two are required
 * @param {object} [input.options] { minPeers = 10, dstAmbiguous = false }
 */
export function screenFleet({ sites, irradiance = null, thresholds, options = {} }) {
  const { minPeers = 10, dstAmbiguous = false, boundedGapMinShare = null } = options;
  validateThresholds(thresholds);
  if (boundedGapMinShare != null && (typeof boundedGapMinShare !== 'number' || !Number.isFinite(boundedGapMinShare) || boundedGapMinShare <= 0 || boundedGapMinShare > 1)) {
    throw new Error('options.boundedGapMinShare must be a number in (0, 1], or null for strict zero-gap mode');
  }
  // Checks this run is not configured to perform. They hold nothing, but every result names them.
  const notRun = [];
  if (thresholds.weather_ratio == null) {
    notRun.push(irradiance
      ? 'WEATHER_YIELD: sunshine data was supplied but the thresholds have no weather_ratio, so the data was not used. Calibrate on your own fleet with weather data to set it.'
      : 'WEATHER_YIELD: no calibrated weather_ratio and no sunshine data were supplied.');
  } else if (!irradiance) {
    notRun.push('WEATHER_YIELD: the thresholds have a weather_ratio but no sunshine data was supplied.');
  }
  for (const site of sites) {
    if (!(Number.isFinite(site.lat) && Math.abs(site.lat) <= 90 && Number.isFinite(site.lon) && Math.abs(site.lon) <= 180)) throw new Error(`site ${site.id}: latitude and longitude must be valid coordinates`);
    if (!(Number.isFinite(site.capacity_kw) && site.capacity_kw > 0)) throw new Error(`site ${site.id}: capacity_kw must be finite and positive`);
  }
  // CSV intake retains the original cadence/span when unusable cells are omitted.
  const prepared = prepareFleet(sites, { boundedGapMinShare });

  return prepared.map((site) => {
    const peers = peerYields(site, prepared);
    const checks = [site.completeness];
    if (site.intervals.length) checks.push(checkCapacityBound(site.intervals, { capacityKw: site.capacity_kw, step: site.days.step }));
    if (site.intervals.length < 2) {
      const why = site.intervals.length ? 'only 1 usable reading remains' : 'no usable readings remain';
      const reason = `Screening cannot examine site ${site.id}: ${why}. Supply measured readings and rerun; missing energy has not been filled with zero.`;
      return withScreenOutcomes({
        site_id: site.id, status: 'HOLD', total_kwh: Math.round(site.total * 1000) / 1000,
        whole_days: 0, partial_days: site.days.partialDays,
        reasons: [...checks.filter(c => c.status === 'HOLD').map(c => c.explanation), reason],
        findings: checks.filter(c => c.status === 'HOLD').map(c => `${c.id}: ${c.explanation}`),
        not_checked: [reason],
        not_run: [...notRun, ...[...(!site.intervals.length ? ['CAPACITY_BOUND'] : []), 'DAYLIGHT_FLATLINE', 'REPEATED_DAYS', 'NIGHT_OUTPUT', 'PEER_YIELD', 'COPIED_SERIES'].map(id => `${id}: ${why}`)],
        checks: checks.map(screenCheckSummary),
      }, { neighbours: peers.filter(Number.isFinite).length, required: minPeers });
    }
    checks.push(checkDaylightFlatline(site.intervals, { lat: site.lat, lon: site.lon, capacityKw: site.capacity_kw }));
    {
      const repeated = checkRepeatedDays(site.days.intervals, { capacityKw: site.capacity_kw, intervalsPerDay: site.days.perDay });
      const partial = repeated.status === 'HOLD' || site.days.perDay <= 1 ? []
        : findPartialDayCopies(site.intervals, { utcOffsetHours: site.offset, step: site.days.step, capacityKw: site.capacity_kw });
      if (partial.length) {
        const [from, to, slots] = partial[0];
        checks.push({ ...repeated, status: 'HOLD', metric: partial.length,
          explanation: `A partial day repeats another day reading for reading: ${to} matches ${from} on all ${slots} shared readings with output${partial.length > 1 ? ` (${partial.length} such pairs)` : ''}.` });
      } else {
        checks.push(repeated);
      }
    }
    {
      const mask = nightMask(site.intervals, site.lat, site.lon, { clockShiftsHours: dstAmbiguous ? [0, -1] : [0] });
      checks.push(checkNightOutput(site.intervals, mask, { capacityKw: site.capacity_kw, thresholdKwhPerKw: thresholds.night_kwh_per_kw_per_day * site.observedDays }));
    }
    if (thresholds.weather_ratio != null && irradiance) {
      const irr = periodIrradiation(irradiance[site.id] ?? irradiance[site.cell], site.intervals, site.offset);
      checks.push(checkWeatherYield(site.total, { capacityKw: site.capacity_kw, irradiationKwhM2: irr, thresholdRatio: thresholds.weather_ratio }));
    }
    {
      checks.push(checkPeerYield(site.specificYield ?? NaN, peers, { thresholdRatio: thresholds.peer_ratio, minPeers }));
    }
    // Copies are compared reading by reading on shared timestamps, so trimming or padding a file does not hide one.
    const others = prepared.filter((other) => other !== site && other.intervals.length >= 2);
    const compared = others.map((other) => {
      const full = alignedComparison(site.byStart, other.byStart);
      if (full.comparable || (site.completeness.status === 'PASS' && other.completeness.status === 'PASS')) return { other, ...full };
      // One file is incomplete, so the pair shares few readings: compare on those it shares.
      // An exact copy beside its own cut-short original is caught here; an honest incomplete
      // neighbour differs on its shared readings and does not hold the complete site.
      return { other, ...alignedComparison(site.byStart, other.byStart, { minActive: MIN_ACTIVE_WITH_INCOMPLETE }) };
    });
    const matches = compared.filter((item) => item.match).map((item) => item.other.id);
    // Too few shared readings with output to tell a copy from a coincidence: could not check.
    const uncompared = compared.filter((item) => !item.comparable).map((item) => item.other.id);
    const names = (ids) => `${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ` and ${ids.length - 3} more` : ''}`;
    if (matches.length) {
      checks.push({ id: 'COPIED_SERIES', status: 'HOLD', metric: matches.length, threshold: 0, explanation: `Identical series: check whether these are the same installation (${names(matches)}). Matching readings alone do not establish their physical cause.` });
    } else if (!others.length) {
      checks.push({ id: 'COPIED_SERIES', status: 'NOT_APPLICABLE', metric: 0, threshold: 0, explanation: 'No other sites to compare with.' });
    } else if (uncompared.length) {
      checks.push({ id: 'COPIED_SERIES', status: 'NOT_APPLICABLE', metric: 0, threshold: 0, explanation: `The readings could not be compared with ${names(uncompared)}: the files share too few readings with output (fewer than 48, or ${MIN_ACTIVE_WITH_INCOMPLETE} beside an incomplete file) to tell a copy from a coincidence.` });
    } else {
      checks.push({ id: 'COPIED_SERIES', status: 'PASS', metric: 0, threshold: 0, explanation: `The readings match none of the ${others.length} other sites they were compared with.` });
    }
    // A check that returns a non-number cannot clear a site.
    for (const check of checks) {
      if (check.status === 'PASS' && check.metric != null && !Number.isFinite(check.metric)) {
        check.status = 'HOLD';
        check.explanation = `${check.id} could not be computed from this file, so it cannot clear it.`;
      }
    }
    // Neither can a check that had nothing to examine: "could not check" is a hold, not a pass.
    const notChecked = [];
    for (const check of checks) {
      if (check.status !== 'NOT_APPLICABLE') continue;
      notChecked.push(`${check.id}: ${check.explanation}`);
      check.status = 'HOLD';
      check.could_not_check = true;
      check.explanation = `Evidence unavailable: ${check.id} could not be checked, so it cannot clear this site. ${check.explanation}`;
    }
    const held = checks.filter((check) => check.status === 'HOLD');
    return withScreenOutcomes({
      site_id: site.id,
      status: held.length ? 'HOLD' : 'PASS',
      reasons: held.map((check) => check.explanation),
      findings: held.filter(check => !check.could_not_check).map(check => `${check.id}: ${check.explanation}`),
      total_kwh: Math.round(site.total * 1000) / 1000,
      whole_days: site.days.wholeDays,
      partial_days: site.days.partialDays,
      // S3: the screen examined this period only; a claim outside it has not been screened.
      screened_period: { start: new Date(site.span.start).toISOString(), end: new Date(site.span.end).toISOString() },
      not_checked: notChecked,
      not_run: [...notRun],
      checks: checks.map(screenCheckSummary),
    }, { neighbours: peers.filter(Number.isFinite).length, required: minPeers });
  });
}

/**
 * Calibrate thresholds on a period the operator trusts: each threshold is the given
 * percentile (default 99.5) of the honest sites' metric, so about 0.5% of honest sites hold.
 */
export function calibrateFleet({ sites, irradiance = null, percentile = 99.5, options = {} }) {
  const { dstAmbiguous = false, minPeers = 10 } = options;
  const night = [];
  const weather = [];
  const peer = [];
  const prepared = prepareFleet(sites);
  for (const site of prepared) {
    const mask = nightMask(site.intervals, site.lat, site.lon, { clockShiftsHours: dstAmbiguous ? [0, -1] : [0] });
    let darkKwh = 0;
    site.intervals.forEach((iv, i) => { if (mask[i]) darkKwh += iv.generation_kwh; });
    if (site.observedDays > 0) night.push(darkKwh / site.capacity_kw / site.observedDays);
    if (irradiance) {
      const w = weatherYieldMetric(site.total, site.capacity_kw, periodIrradiation(irradiance[site.id] ?? irradiance[site.cell], site.intervals, Number(site.utc_offset_hours ?? 0)));
      if (w != null) weather.push(w);
    }
    const peers = peerYields(site, prepared).sort((a, b) => a - b);
    if (site.completeness.status === 'PASS' && peers.length >= minPeers) {
      const mid = Math.floor(peers.length / 2);
      const median = peers.length % 2 ? peers[mid] : (peers[mid - 1] + peers[mid]) / 2;
      if (median > 0) peer.push(site.specificYield / median);
    }
  }
  const floor = (values, measured, benchmark) => (values.length < MIN_CALIBRATION_SAMPLES && benchmark != null ? Math.max(measured ?? benchmark, benchmark) : measured);
  const nightMeasured = Math.max(0.0003, nearestRankPercentile(night, percentile) ?? 0.0003);
  const small = night.length < MIN_CALIBRATION_SAMPLES || peer.length < MIN_CALIBRATION_SAMPLES;
  return {
    source: `calibrated on ${sites.length} sites at the ${percentile}th percentile${small ? `; fewer than ${MIN_CALIBRATION_SAMPLES} comparisons, so benchmark values are used as floors` : ''}`,
    night_kwh_per_kw_per_day: floor(night, nightMeasured, BENCHMARK_DEFAULT_THRESHOLDS.night_kwh_per_kw_per_day),
    peer_ratio: floor(peer, nearestRankPercentile(peer, percentile), BENCHMARK_DEFAULT_THRESHOLDS.peer_ratio),
    weather_ratio: weather.length >= MIN_CALIBRATION_SAMPLES ? nearestRankPercentile(weather, percentile) : null,
    counts: { sites: sites.length, peer_comparisons: peer.length, weather_comparisons: weather.length },
  };
}
