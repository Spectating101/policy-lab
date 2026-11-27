// Tests that try to get a bad fleet through the screen. Each one failed before the
// v0.1 release-candidate fixes (stack review 2026-11-13, H8, M3, M5, M6).
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkNightOutput, seriesComparison } from '../src/contextChecks.js';
import { BENCHMARK_DEFAULT_THRESHOLDS, calibrateFleet, readGenerationCsv, screenFleet } from '../src/fleetScreen.js';

const DAY = 86_400_000;
const START = Date.parse('2012-01-09T00:00:00+10:00');

/** Synthetic sites near Sydney: seven days of half-hourly output with daily cloud and site variation. */
function honestFleet(count = 14, days = 7) {
  const cloud = [1, 0.7, 0.95, 0.5, 1, 0.85, 0.9];
  return Array.from({ length: count }, (_, s) => {
    const efficiency = 0.92 + (s % 5) * 0.03;
    const intervals = [];
    for (let d = 0; d < days; d += 1) {
      for (let i = 0; i < 48; i += 1) {
        const sun = i >= 12 && i <= 38 ? Math.sin(((i - 12) / 26) * Math.PI) : 0;
        const kwh = Math.round(2 * 0.5 * sun * cloud[d] * efficiency * (1 + ((s * 7 + d * 3 + i) % 11) / 200) * 1000) / 1000;
        intervals.push({ window_start: START + d * DAY + i * 1_800_000, window_end: START + d * DAY + (i + 1) * 1_800_000, generation_kwh: kwh });
      }
    }
    return { id: `site-${s + 1}`, lat: -33.8 + s * 0.01, lon: 151.1, capacity_kw: 2, utc_offset_hours: 10, intervals };
  });
}

/** The same fleet with the four planted problems of the example fleet. */
function plantedFleet() {
  const fleet = honestFleet();
  const by = (id) => fleet.find((site) => site.id === id);
  by('site-2').intervals = by('site-2').intervals.map((iv, i) => (i >= 96 && i < 144 ? { ...iv, generation_kwh: by('site-2').intervals[i - 48].generation_kwh } : iv));
  by('site-3').intervals = by('site-3').intervals.map((iv, i) => (i % 48 < 6 ? { ...iv, generation_kwh: 0.2 } : iv));
  by('site-4').intervals = by('site-1').intervals.map((iv) => ({ ...iv }));
  by('site-5').intervals = by('site-5').intervals.map((iv) => ({ ...iv, generation_kwh: iv.generation_kwh * 1.8 }));
  return fleet;
}

/** Sum each site's readings to one total per local day. */
function toDaily(fleet) {
  return fleet.map((site) => {
    const days = new Map();
    for (const iv of site.intervals) {
      const day = Math.floor((iv.window_start - START) / DAY);
      days.set(day, (days.get(day) ?? 0) + iv.generation_kwh);
    }
    return { ...site, intervals: [...days].map(([day, kwh]) => ({ window_start: START + day * DAY, window_end: START + (day + 1) * DAY, generation_kwh: kwh })) };
  });
}

const index = (results) => Object.fromEntries(results.map((r) => [r.site_id, r]));
const heldBy = (result) => result.checks.filter((c) => c.status === 'HOLD').map((c) => c.id);
const thresholds = () => calibrateFleet({ sites: honestFleet() });

// --- H8: a check with nothing to check cannot clear a site -------------------

test('H8: daily totals hide the night, repeated-day and copy problems, so no site is cleared', () => {
  const results = index(screenFleet({ sites: toDaily(plantedFleet()), thresholds: thresholds() }));
  for (const [id, result] of Object.entries(results)) assert.equal(result.status, 'HOLD', id);
  assert.ok(heldBy(results['site-3']).includes('NIGHT_OUTPUT'), 'night output could not be checked');
  assert.ok(heldBy(results['site-4']).includes('COPIED_SERIES'), 'copies could not be compared');
  assert.ok(results['site-3'].not_checked.some((text) => /NIGHT_OUTPUT/.test(text)));
  assert.match(results['site-3'].reasons.join(' '), /could not be checked/);
});

test('H8: night output with no night interval examined is not a pass', () => {
  const intervals = [{ window_start: START, window_end: START + DAY, generation_kwh: 12 }];
  const result = checkNightOutput(intervals, [false], { capacityKw: 2, thresholdKwhPerKw: 0.05 });
  assert.equal(result.status, 'NOT_APPLICABLE');
  assert.match(result.explanation, /no night interval/i);
});

test('H8: a copy is not cleared when the two files share too few readings to compare', () => {
  // One day of half-hourly data has 48 shared readings but only 27 with output: too few to call it different.
  const fleet = honestFleet(14, 1);
  fleet[3].intervals = fleet[0].intervals.map((iv) => ({ ...iv }));
  const results = index(screenFleet({ sites: fleet, thresholds: thresholds() }));
  assert.ok(heldBy(results['site-4']).includes('COPIED_SERIES'));
  assert.ok(heldBy(results['site-1']).includes('COPIED_SERIES'), 'the original is not cleared either');
  assert.match(results['site-4'].reasons.join(' '), /could not be compared with site-1/);
  // A site whose readings visibly differ from every other file was compared, and passes this check.
  assert.ok(!heldBy(results['site-6']).includes('COPIED_SERIES'));
  const a = Float64Array.from({ length: 48 }, (_, i) => (i > 20 && i < 30 ? 1 : 0));
  assert.deepEqual(seriesComparison(a, a), { comparable: false, match: false });
});

test('H8: an incomplete neighbour does not hold the complete sites around it', () => {
  // site-6 sends two of seven days. It is held for that; the others were compared with every complete file.
  const fleet = honestFleet();
  fleet[5].intervals = fleet[5].intervals.slice(0, 40);
  const results = index(screenFleet({ sites: fleet, thresholds: thresholds() }));
  assert.equal(results['site-6'].status, 'HOLD');
  assert.equal(results['site-1'].status, 'PASS');
});

// --- M3: a fleet too small for the peer check --------------------------------

test('M3: in a five-site fleet the inflated site is held, because the peer check could not run', () => {
  const fleet = honestFleet(5);
  fleet[4].intervals = fleet[4].intervals.map((iv) => ({ ...iv, generation_kwh: iv.generation_kwh * 1.8 }));
  const results = index(screenFleet({ sites: fleet, thresholds: thresholds() }));
  assert.equal(results['site-5'].status, 'HOLD');
  assert.ok(heldBy(results['site-5']).includes('PEER_YIELD'));
  assert.ok(results['site-5'].not_checked.some((text) => /PEER_YIELD/.test(text)));
  assert.match(results['site-5'].reasons.join(' '), /PEER_YIELD could not be checked/);
  // The operator can still choose a smaller comparison group on purpose.
  const lowered = index(screenFleet({ sites: fleet, thresholds: thresholds(), options: { minPeers: 4 } }));
  assert.deepEqual(heldBy(lowered['site-5']), ['CAPACITY_BOUND', 'PEER_YIELD']);
  assert.equal(lowered['site-1'].status, 'PASS');
});

// --- M5: checks cannot disappear without notice ------------------------------

test('M5: a thresholds file with null or missing values is rejected, not run with the checks removed', () => {
  const sites = plantedFleet();
  for (const broken of [
    { ...BENCHMARK_DEFAULT_THRESHOLDS, night_kwh_per_kw_per_day: null },
    { ...BENCHMARK_DEFAULT_THRESHOLDS, peer_ratio: null },
    { source: 'empty' },
    { ...BENCHMARK_DEFAULT_THRESHOLDS, peer_ratio: 'high' },
    { ...BENCHMARK_DEFAULT_THRESHOLDS, weather_ratio: 'x' },
  ]) assert.throws(() => screenFleet({ sites, thresholds: broken }), /thresholds/);
});

test('M5: a weather check that does not run is named on every site result', () => {
  const sites = honestFleet();
  const irradiance = { '-33.5,151.5': { 20120109: 6 } };
  const withData = screenFleet({ sites, irradiance, thresholds: BENCHMARK_DEFAULT_THRESHOLDS });
  for (const result of withData) {
    assert.ok(result.not_run.some((text) => /WEATHER_YIELD/.test(text) && /weather_ratio/.test(text)), result.site_id);
  }
  const withoutData = screenFleet({ sites, thresholds: BENCHMARK_DEFAULT_THRESHOLDS });
  assert.ok(withoutData.every((result) => result.not_run.some((text) => /WEATHER_YIELD/.test(text))));
});

test('M5: a requested weather check with no sunshine data for the site holds it', () => {
  const sites = honestFleet();
  const results = screenFleet({ sites, irradiance: {}, thresholds: { ...BENCHMARK_DEFAULT_THRESHOLDS, weather_ratio: 0.2 } });
  assert.ok(results.every((result) => result.status === 'HOLD' && heldBy(result).includes('WEATHER_YIELD')));
});

// --- M6: timestamps must carry a time zone -----------------------------------

test('M6: a timestamp without Z or a UTC offset is rejected by the fleet reader', () => {
  assert.throws(() => readGenerationCsv('timestamp,generation_kwh\n2012-01-09T10:00:00,0.5\n2012-01-09T10:30:00,0.6\n'), /row 1: .*UTC offset/);
  assert.throws(() => readGenerationCsv('timestamp,generation_kwh\n2012-01-09 10:00,0.5\n2012-01-09 10:30,0.6\n'), /UTC offset/);
  assert.throws(() => readGenerationCsv('window_start,window_end,generation_kwh\n2012-01-09T10:00:00Z,2012-01-09T10:30:00,0.5\n2012-01-09T10:30:00Z,2012-01-09T11:00:00,0.6\n'), /row 1: .*UTC offset/);
  const ok = readGenerationCsv('timestamp,generation_kwh\n2012-01-09T10:00:00+10:00,0.5\n2012-01-09T00:30:00Z,0.6\n');
  assert.equal(ok[0].window_start, Date.parse('2012-01-09T00:00:00Z'));
});
