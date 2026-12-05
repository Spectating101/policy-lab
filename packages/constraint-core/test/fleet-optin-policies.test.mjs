import test from 'node:test';
import assert from 'node:assert/strict';
import { BENCHMARK_DEFAULT_THRESHOLDS, screenFleet } from '../src/fleetScreen.js';

function makeDayIntervals(startDayUtcMs, days, capacityKw, { dropIndices = new Set(), nightLeakKwh = 0 } = {}) {
  const out = [];
  const step = 1_800_000;
  for (let d = 0; d < days; d += 1) {
    for (let s = 0; s < 48; s += 1) {
      const idx = d * 48 + s;
      if (dropIndices.has(idx)) continue;
      const ws = startDayUtcMs + idx * step;
      // Local solar noon around UTC 02:00 for Sydney (lon 151.2, offset +10)
      const localHour = (s / 2 + 10) % 24;
      let gen = 0;
      if (localHour >= 7 && localHour <= 17) {
        const x = Math.sin(((localHour - 7) / 10) * Math.PI);
        const dayVar = 0.82 + d * 0.023 + Math.sin(d * 2.1 + s * 0.4) * 0.05;
        gen = Number((x * capacityKw * 0.35 * dayVar).toFixed(4));
      } else if (nightLeakKwh > 0 && localHour >= 23) {
        gen = nightLeakKwh;
      }
      out.push({ window_start: ws, window_end: ws + step, generation_kwh: gen });
    }
  }
  return out;
}

function makeIrradiance(startDayUtcMs, days, kwhM2 = 5.0) {
  const daily = {};
  for (let d = -1; d <= days + 1; d += 1) {
    const key = new Date(startDayUtcMs + d * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
    daily[key] = kwhM2;
  }
  return { '-33.5,151.5': daily };
}

const site = (id, intervals) => ({ id, lat: -33.87, lon: 151.21, capacity_kw: 100, utc_offset_hours: 10, intervals });
const check = (result, id) => result.checks.find((c) => c.id === id);
const start = Date.UTC(2024, 3, 1);
const days = 10;
const neighbour = site('neighbour', makeDayIntervals(start, days, 91));
const screen = (target, options) => screenFleet({ sites: [target, neighbour], irradiance: makeIrradiance(start, days), thresholds: { ...BENCHMARK_DEFAULT_THRESHOLDS, weather_ratio: 1.2 }, options })[0];

test('opt-in bounded gap clears small gaps and leaves the strict default and the neighbour check alone', () => {
  const gappy = site('gappy', makeDayIntervals(start, days, 100, { dropIndices: new Set([15, 19, 25, 111, 115, 121]) }));
  assert.equal(check(screen(gappy), 'DATA_COMPLETENESS').status, 'HOLD');
  const optIn = screen(gappy, { boundedGapMinShare: 0.95 });
  assert.equal(check(optIn, 'DATA_COMPLETENESS').status, 'PASS');
  // Too few neighbours still holds: the weather fallback that once cleared it was removed.
  assert.equal(check(optIn, 'PEER_YIELD').status, 'HOLD');
  assert.equal(optIn.status, 'HOLD');
});

test('what the bounded gap costs: deleting the readings that would hold a site clears the check', () => {
  const whole = makeDayIntervals(start, days, 100, { nightLeakKwh: 15 });
  assert.equal(check(screen(site('leaky', whole), { boundedGapMinShare: 0.95 }), 'NIGHT_OUTPUT').status, 'HOLD');
  // 20 of 480 readings (4.2%) carry the night output. Leave them out of the file.
  const trimmed = whole.filter((_, i) => i % 48 !== 26 && i % 48 !== 27);
  const result = screen(site('trimmed', trimmed), { boundedGapMinShare: 0.95 });
  assert.equal(check(result, 'DATA_COMPLETENESS').status, 'PASS');
  assert.equal(check(result, 'NIGHT_OUTPUT').status, 'PASS');
  assert.equal(check(screen(site('trimmed', trimmed)), 'DATA_COMPLETENESS').status, 'HOLD');
});
