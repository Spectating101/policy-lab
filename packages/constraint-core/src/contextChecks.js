/**
 * Context checks: free, automatic screens that use public data beside the claimant's file.
 *
 *   REPEATED_DAYS   two productive days with identical interval readings (a copied day)
 *   NIGHT_OUTPUT    generation while the sun is below the horizon at the site
 *   WEATHER_YIELD   more output per kW than the month's sunshine supports
 *   PEER_YIELD      more output per kW than neighbouring sites in the same month
 *   COPIED_SERIES   the same readings as another claim in a shared registry
 *
 * Each returns { id, status: 'PASS' | 'HOLD' | 'NOT_APPLICABLE', metric, threshold, explanation }.
 * HOLD means "do not pay or mint until a person reviews it"; it is not proof of fraud.
 * NOT_APPLICABLE means the check had nothing to examine. It is never a pass: the fleet
 * screen holds a site on any check that could not run.
 * Thresholds for night, weather and peer checks must be calibrated on honest data from the
 * same fleet (claim-readiness benchmark v2 sets them at the 99.5th percentile of one honest year).
 * Locations and weather are inputs; nothing here fetches data.
 */

const DEG = Math.PI / 180;

/** Sun elevation in degrees at a UTC instant (NOAA low-precision algorithm, about 0.01 degree). */
export function solarElevationDeg(utcMillis, latDeg, lonDeg) {
  const n = utcMillis / 86_400_000 + 2_440_587.5 - 2_451_545.0;
  const meanLong = (280.46 + 0.9856474 * n) % 360;
  const anomaly = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const eclLong = (meanLong + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * DEG;
  const obliquity = (23.439 - 0.0000004 * n) * DEG;
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclLong), Math.cos(eclLong));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclLong));
  const gmstHours = (18.697374558 + 24.06570982441908 * n) % 24;
  const hourAngle = (gmstHours * 15 + lonDeg) * DEG - rightAscension;
  const lat = latDeg * DEG;
  const sinElevation = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.asin(Math.max(-1, Math.min(1, sinElevation))) / DEG;
}

const parse = (value) => (typeof value === 'number' ? value : Date.parse(value));

/**
 * Night flags per interval: true when the sun is below `belowDeg` at the interval's start,
 * midpoint and end, for every clock shift given (hours added to the stated time; [0, -1]
 * covers a file whose clock may be on daylight-saving time).
 */
export function nightMask(intervals, latDeg, lonDeg, { belowDeg = -6, clockShiftsHours = [0, -1] } = {}) {
  return intervals.map((interval) => {
    const start = parse(interval.window_start);
    const end = parse(interval.window_end);
    for (const shift of clockShiftsHours) {
      const offset = shift * 3_600_000;
      for (const t of [start, (start + end) / 2, end]) {
        if (solarElevationDeg(t + offset, latDeg, lonDeg) >= belowDeg) return false;
      }
    }
    return true;
  });
}

const generationOf = (interval) => Number(interval.generation_kwh) || 0;
const result = (id, status, metric, threshold, explanation, extra = {}) => ({ id, status, metric, threshold, explanation, ...extra });
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** REPEATED_DAYS: productive days (>= minKwhPerKw of capacity) whose readings all match another day. */
export function checkRepeatedDays(intervals, { capacityKw, intervalsPerDay = 48, minKwhPerKw = 0.1, toleranceKwh = 0.0005 } = {}) {
  const id = 'REPEATED_DAYS';
  if (intervalsPerDay <= 1) return result(id, 'NOT_APPLICABLE', null, 0, 'Only one interval per day: equal daily totals cannot establish an identical daily profile. Subdaily readings are needed for this check.');
  const days = [];
  for (let i = 0; i + intervalsPerDay <= intervals.length; i += intervalsPerDay) {
    const values = intervals.slice(i, i + intervalsPerDay).map(generationOf);
    days.push({ values, total: values.reduce((a, b) => a + b, 0), index: days.length });
  }
  const floor = minKwhPerKw * (capacityKw || 0);
  const productive = days.filter((day) => day.total >= floor && day.total > 0);
  // Bucket by rounded total first so the comparison stays near-linear.
  const buckets = new Map();
  let pairs = 0;
  const example = [];
  for (const day of productive) {
    const key = Math.round(day.total * 10);
    for (const candidateKey of [key - 1, key, key + 1]) {
      for (const other of buckets.get(candidateKey) || []) {
        if (day.values.every((value, i) => Math.abs(value - other.values[i]) <= toleranceKwh)) {
          pairs += 1;
          if (example.length < 3) example.push([other.index + 1, day.index + 1]);
        }
      }
    }
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(day);
  }
  // With one productive day there is nothing to compare it with, so the check examined
  // nothing and must not report a pass.
  if (productive.length < 2) return result(id, 'NOT_APPLICABLE', 0, 0, productive.length ? 'Only one productive day, so there is no other day to compare it with.' : 'No productive days to compare.');
  return pairs
    ? result(id, 'HOLD', pairs, 0, `${count(pairs, 'pair of days has', 'pairs of days have')} identical interval readings (for example days ${example.map((p) => p.join(' and ')).join('; ')}). Check the source profiles and export process before relying on these readings.`, { repeated_pairs: example })
    : result(id, 'PASS', 0, 0, 'No two productive days are identical.');
}

/** NIGHT_OUTPUT: generation (kWh per kW) in intervals the night mask marks as dark. */
export function checkNightOutput(intervals, mask, { capacityKw, thresholdKwhPerKw }) {
  const id = 'NIGHT_OUTPUT';
  if (!capacityKw || capacityKw <= 0) return result(id, 'NOT_APPLICABLE', null, thresholdKwhPerKw, 'No declared capacity.');
  let kwh = 0;
  let count = 0;
  const dark = [];
  intervals.forEach((interval, i) => {
    if (mask[i]) { const value = generationOf(interval); kwh += value; count += 1; dark.push(value); }
  });
  const metric = kwh / capacityKw;
  if (count === 0) {
    return result(id, 'NOT_APPLICABLE', null, thresholdKwhPerKw, 'No night interval was examined: no reading lies wholly in the dark at the site (readings too coarse, or a period with no full night).');
  }
  if (metric <= thresholdKwhPerKw) {
    return result(id, 'PASS', metric, thresholdKwhPerKw, `Night-time output is within the calibrated allowance (${count} night intervals checked).`);
  }
  // A meter with a zero offset reads the same small value all night. That is still held,
  // because a constant added to every interval is also a way to inflate a claim, but the
  // reviewer is told what the pattern is. (PVDAQ system 4 reads about 3.3 W in the dark.)
  const sorted = dark.filter((value) => value > 0).sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const nearConstant = count >= 24 && sorted.length >= 0.9 * count && at(0.5) > 0 && (at(0.9) - at(0.1)) / at(0.5) <= 0.5;
  const base = `${kwh.toFixed(3)} kWh was recorded while the sun was below the horizon at the site (${count} night intervals checked).`;
  return nearConstant
    ? result(id, 'HOLD', metric, thresholdKwhPerKw, `${base} Nearly every night interval reads about ${at(0.5).toPrecision(2)} kWh, which is what a meter zero offset looks like. Check the meter's zero, or subtract the offset from every interval, before paying on this file.`, { pattern: 'near_constant_night_reading', typical_interval_kwh: at(0.5) })
    : result(id, 'HOLD', metric, thresholdKwhPerKw, `${base} Solar panels cannot produce in the dark.`);
}

/** WEATHER_YIELD: kWh per (kW x kWh/m2 of sunshine over the period). */
export function weatherYieldMetric(totalKwh, capacityKw, irradiationKwhM2) {
  if (!capacityKw || capacityKw <= 0 || !irradiationKwhM2 || irradiationKwhM2 <= 0) return null;
  return totalKwh / (capacityKw * irradiationKwhM2);
}

export function checkWeatherYield(totalKwh, { capacityKw, irradiationKwhM2, thresholdRatio }) {
  const id = 'WEATHER_YIELD';
  const metric = weatherYieldMetric(totalKwh, capacityKw, irradiationKwhM2);
  if (metric == null) return result(id, 'NOT_APPLICABLE', null, thresholdRatio, 'Capacity or sunshine data is missing.');
  return metric > thresholdRatio
    ? result(id, 'HOLD', metric, thresholdRatio, `The file shows ${metric.toFixed(3)} kWh per kW for each kWh/m2 of sunshine, above the calibrated maximum of ${thresholdRatio.toFixed(3)}. Either the output is overstated or the declared capacity is too small.`)
    : result(id, 'PASS', metric, thresholdRatio, 'Output is consistent with the period\'s sunshine and the declared capacity.');
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** PEER_YIELD: this site's kWh per kW against the median of neighbouring sites in the same period. */
export function checkPeerYield(specificYield, peerSpecificYields, { thresholdRatio, minPeers = 10 }) {
  const id = 'PEER_YIELD';
  const peers = peerSpecificYields.filter((value) => Number.isFinite(value));
  if (peers.length < minPeers) return result(id, 'NOT_APPLICABLE', null, thresholdRatio, `Only ${peers.length} neighbouring sites to compare with (at least ${minPeers} needed).`);
  const reference = median(peers);
  if (!(reference > 0)) return result(id, 'NOT_APPLICABLE', null, thresholdRatio, 'Neighbouring homes produced nothing this period.');
  const metric = specificYield / reference;
  return metric > thresholdRatio
    ? result(id, 'HOLD', metric, thresholdRatio, `This site produced ${metric.toFixed(2)} times the median output per kW of ${peers.length} neighbouring sites, above the calibrated maximum of ${thresholdRatio.toFixed(2)}.`, { peers: peers.length })
    : result(id, 'PASS', metric, thresholdRatio, `Output per kW is in line with ${peers.length} neighbouring sites.`, { peers: peers.length });
}

/**
 * Compare two aligned generation series. `comparable` is false when they share too few
 * readings with output to tell a copy from a coincidence; that is not a finding that
 * they differ, so a caller must not treat it as a pass.
 */
export function seriesComparison(a, b, { toleranceKwh = 0.0005, minActive = 48, agreeShare = 0.9 } = {}) {
  const different = { comparable: true, match: false };
  if (a.length !== b.length) return different;
  // Active intervals can never exceed the series length, so once disagreements pass
  // (1 - agreeShare) of the length a match is impossible: stop early, same answer.
  const maxDisagree = (1 - agreeShare) * a.length;
  let active = 0;
  let agree = 0;
  let disagree = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] > 0 || b[i] > 0) {
      active += 1;
      if (Math.abs(a[i] - b[i]) <= toleranceKwh) agree += 1;
      else if ((disagree += 1) > maxDisagree) return different;
    }
  }
  if (active < minActive) return { comparable: false, match: false };
  return agree / active >= agreeShare ? { comparable: true, match: true } : different;
}

/** COPIED_SERIES: generation readings that match another claim already in a shared registry. */
export function seriesMatch(a, b, options = {}) {
  return seriesComparison(a, b, options).match;
}

export function checkCopiedSeries(generation, registry, options = {}) {
  const id = 'COPIED_SERIES';
  if (!registry.length) return result(id, 'NOT_APPLICABLE', 0, 0, 'No other claims in the registry for this period.');
  const matches = registry.filter((entry) => seriesMatch(generation, entry.generation, options)).map((entry) => entry.id);
  return matches.length
    ? result(id, 'HOLD', matches.length, 0, `Identical series: check whether these are the same installation (${matches.slice(0, 3).join(', ')}${matches.length > 3 ? ` and ${matches.length - 3} more` : ''}). Matching readings alone do not establish their physical cause.`, { matches })
    : result(id, 'PASS', 0, 0, `The readings match none of the ${count(registry.length, 'other claim', 'other claims')} in the registry for this period.`);
}

/** Nearest-rank percentile, used to calibrate thresholds on honest data. */
export function nearestRankPercentile(values, p) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}
