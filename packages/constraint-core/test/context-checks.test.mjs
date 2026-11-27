import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkCopiedSeries,
  checkNightOutput,
  checkPeerYield,
  checkRepeatedDays,
  checkWeatherYield,
  nearestRankPercentile,
  nightMask,
  seriesMatch,
  solarElevationDeg,
} from '../src/contextChecks.js';

const SYDNEY = [-33.87, 151.21];

test('solar elevation matches known sun positions in Sydney', () => {
  // Summer solstice, local solar noon is about 01:58 UTC: the sun is near 79.6 degrees.
  const noon = solarElevationDeg(Date.parse('2011-12-22T01:58:00Z'), ...SYDNEY);
  assert.ok(Math.abs(noon - 79.6) < 0.6, `noon elevation ${noon}`);
  // Winter solstice noon: about 32.7 degrees.
  const winter = solarElevationDeg(Date.parse('2011-06-22T01:58:00Z'), ...SYDNEY);
  assert.ok(Math.abs(winter - 32.7) < 0.6, `winter elevation ${winter}`);
  // Local midnight is deep night.
  assert.ok(solarElevationDeg(Date.parse('2011-06-21T14:00:00Z'), ...SYDNEY) < -50);
});

function halfHours(dayIso, values) {
  const start = Date.parse(`${dayIso}T00:00:00+10:00`);
  return values.map((generation_kwh, i) => ({
    window_start: new Date(start + i * 1_800_000).toISOString(),
    window_end: new Date(start + (i + 1) * 1_800_000).toISOString(),
    generation_kwh,
  }));
}

const solarDay = (scale = 1) => Array.from({ length: 48 }, (_, i) => (i >= 14 && i <= 34 ? Math.round(scale * Math.sin(((i - 14) / 20) * Math.PI) * 1000) / 1000 : 0));

test('night mask marks the small hours dark and midday light, allowing for daylight saving', () => {
  const day = halfHours('2012-01-15', solarDay());
  const mask = nightMask(day, ...SYDNEY);
  assert.equal(mask[2], true, '01:00-01:30 is night');
  assert.equal(mask[24], false, '12:00-12:30 is day');
  // 20:00-20:30 local in January is twilight under the +11 clock, so it is not counted as night.
  assert.equal(mask[40], false);
});

test('night output holds generation in the dark and passes a normal day', () => {
  const clean = halfHours('2012-01-15', solarDay());
  const mask = nightMask(clean, ...SYDNEY);
  assert.equal(checkNightOutput(clean, mask, { capacityKw: 2, thresholdKwhPerKw: 0.01 }).status, 'PASS');
  const injected = clean.map((iv, i) => (i < 8 ? { ...iv, generation_kwh: 0.1 } : iv));
  const flagged = checkNightOutput(injected, mask, { capacityKw: 2, thresholdKwhPerKw: 0.01 });
  assert.equal(flagged.status, 'HOLD');
  assert.ok(flagged.metric > 0.3);
});

test('repeated days are held only when productive days are identical', () => {
  const varied = [0.9, 1, 1.1].flatMap((k, d) => halfHours(`2012-01-1${d}`, solarDay(k)));
  assert.equal(checkRepeatedDays(varied, { capacityKw: 1 }).status, 'PASS');
  const copied = [1, 1, 1.1].flatMap((k, d) => halfHours(`2012-01-1${d}`, solarDay(k)));
  const held = checkRepeatedDays(copied, { capacityKw: 1 });
  assert.equal(held.status, 'HOLD');
  assert.equal(held.metric, 1);
  // Dark, empty days are identical but carry no claim, so they are ignored.
  const empty = [0, 0].flatMap((k, d) => halfHours(`2012-01-1${d}`, solarDay(k)));
  assert.equal(checkRepeatedDays(empty, { capacityKw: 1 }).status, 'NOT_APPLICABLE');
});

test('weather and peer yield hold output above their calibrated ratios', () => {
  assert.equal(checkWeatherYield(100, { capacityKw: 2, irradiationKwhM2: 100, thresholdRatio: 0.6 }).status, 'PASS');
  assert.equal(checkWeatherYield(150, { capacityKw: 2, irradiationKwhM2: 100, thresholdRatio: 0.6 }).status, 'HOLD');
  assert.equal(checkWeatherYield(150, { capacityKw: 0, irradiationKwhM2: 100, thresholdRatio: 0.6 }).status, 'NOT_APPLICABLE');
  const peers = Array.from({ length: 12 }, (_, i) => 100 + i);
  assert.equal(checkPeerYield(110, peers, { thresholdRatio: 1.4 }).status, 'PASS');
  assert.equal(checkPeerYield(200, peers, { thresholdRatio: 1.4 }).status, 'HOLD');
  assert.equal(checkPeerYield(200, peers.slice(0, 5), { thresholdRatio: 1.4 }).status, 'NOT_APPLICABLE');
});

test('copied series match another registered claim, not a different home', () => {
  const a = solarDay().concat(solarDay(1.2), solarDay(0.9));
  const b = solarDay(0.8).concat(solarDay(1.1), solarDay(1.3));
  assert.equal(seriesMatch(solarDay(), solarDay()), false, 'one day has too few active intervals to call a match');
  assert.equal(seriesMatch(a, [...a]), true);
  assert.equal(seriesMatch(a, b), false);
  assert.equal(checkCopiedSeries(a, [{ id: 'home-2', generation: b }]).status, 'PASS');
  const held = checkCopiedSeries(a, [{ id: 'home-2', generation: b }, { id: 'home-3', generation: [...a] }]);
  assert.equal(held.status, 'HOLD');
  assert.deepEqual(held.matches, ['home-3']);
  assert.equal(checkCopiedSeries(a, []).status, 'NOT_APPLICABLE');
});

test('nearest-rank percentile', () => {
  const values = Array.from({ length: 200 }, (_, i) => i + 1);
  assert.equal(nearestRankPercentile(values, 99.5), 199);
  assert.equal(nearestRankPercentile([3, 1, 2], 50), 2);
  assert.equal(nearestRankPercentile([], 99), null);
});

test('a constant night reading is still held but described as a likely meter zero offset', () => {
  // Three days so there are at least 24 night intervals; every interval carries a 0.002 kWh offset.
  const days = ['2012-01-15', '2012-01-16', '2012-01-17'].flatMap((d) => halfHours(d, solarDay()));
  const offset = days.map((iv) => ({ ...iv, generation_kwh: iv.generation_kwh + 0.002 }));
  const mask = nightMask(offset, ...SYDNEY);
  const held = checkNightOutput(offset, mask, { capacityKw: 2, thresholdKwhPerKw: 0.01 });
  assert.equal(held.status, 'HOLD');
  assert.equal(held.pattern, 'near_constant_night_reading');
  assert.match(held.explanation, /meter zero offset/);
  // Output injected into part of the night is not constant across it and keeps the plain wording.
  const injected = days.map((iv, i) => (i % 48 < 6 ? { ...iv, generation_kwh: 0.15 } : iv));
  const plain = checkNightOutput(injected, nightMask(injected, ...SYDNEY), { capacityKw: 2, thresholdKwhPerKw: 0.01 });
  assert.equal(plain.status, 'HOLD');
  assert.equal(plain.pattern, undefined);
  assert.match(plain.explanation, /cannot produce in the dark/);
});
