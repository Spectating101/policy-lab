import assert from 'node:assert/strict';
import test from 'node:test';
import { calibrateFleet, readGenerationCsv, screenFleet } from '../src/fleetScreen.js';

const DAY = 86_400_000;
const START = Date.parse('2012-01-09T00:00:00+10:00');

/** Fourteen synthetic sites near Sydney, seven days of half-hourly output with daily cloud and site variation. */
function honestFleet() {
  const cloud = [1, 0.7, 0.95, 0.5, 1, 0.85, 0.9];
  return Array.from({ length: 14 }, (_, s) => {
    const efficiency = 0.92 + (s % 5) * 0.03;
    const intervals = [];
    for (let d = 0; d < 7; d += 1) {
      for (let i = 0; i < 48; i += 1) {
        const sun = i >= 12 && i <= 38 ? Math.sin(((i - 12) / 26) * Math.PI) : 0;
        const kwh = Math.round(2 * 0.5 * sun * cloud[d] * efficiency * (1 + ((s * 7 + d * 3 + i) % 11) / 200) * 1000) / 1000;
        intervals.push({ window_start: START + d * DAY + i * 1_800_000, window_end: START + d * DAY + (i + 1) * 1_800_000, generation_kwh: kwh });
      }
    }
    return { id: `site-${s + 1}`, lat: -33.8 + s * 0.01, lon: 151.1, capacity_kw: 2, utc_offset_hours: 10, intervals };
  });
}

test('calibrated fleet screen holds each planted problem and passes honest sites', () => {
  const thresholds = calibrateFleet({ sites: honestFleet() });
  assert.equal(thresholds.peer_ratio, 1.397, 'a 14-site fleet falls back to the benchmark floor');
  assert.match(thresholds.source, /floors/);

  const fleet = honestFleet();
  const by = (id) => fleet.find((site) => site.id === id);
  // A copied day: day 3 repeats day 2.
  by('site-2').intervals = by('site-2').intervals.map((iv, i) => (i >= 96 && i < 144 ? { ...iv, generation_kwh: by('site-2').intervals[i - 48].generation_kwh } : iv));
  // Output in the small hours.
  by('site-3').intervals = by('site-3').intervals.map((iv, i) => (i % 48 < 6 ? { ...iv, generation_kwh: 0.2 } : iv));
  // Another site's readings.
  by('site-4').intervals = by('site-1').intervals.map((iv) => ({ ...iv }));
  // Inflated far above the neighbours.
  by('site-5').intervals = by('site-5').intervals.map((iv) => ({ ...iv, generation_kwh: iv.generation_kwh * 1.8 }));

  const results = Object.fromEntries(screenFleet({ sites: fleet, thresholds }).map((r) => [r.site_id, r]));
  const heldBy = (id) => results[id].checks.filter((c) => c.status === 'HOLD').map((c) => c.id);
  assert.deepEqual(heldBy('site-2'), ['REPEATED_DAYS']);
  assert.ok(heldBy('site-3').includes('NIGHT_OUTPUT'));
  assert.ok(heldBy('site-4').includes('COPIED_SERIES'));
  assert.ok(heldBy('site-1').includes('COPIED_SERIES'), 'the original is held too: a person decides which is real');
  assert.deepEqual(heldBy('site-5'), ['CAPACITY_BOUND', 'PEER_YIELD']);
  for (const id of ['site-6', 'site-7', 'site-8', 'site-9', 'site-10']) assert.equal(results[id].status, 'PASS', id);
  assert.match(results['site-3'].reasons[0], /below the horizon/);
});

test('the screen fails closed on trimmed copies, incomplete files and inconsistent interval ends', () => {
  const thresholds = calibrateFleet({ sites: honestFleet() });
  const fleet = honestFleet();
  // A copy of site-1 with the first day removed still matches on the shared days.
  fleet[3].intervals = fleet[0].intervals.slice(48).map((iv) => ({ ...iv }));
  // A file missing two of seven days cannot be cleared.
  fleet[5].intervals = fleet[5].intervals.filter((_, i) => i < 48 * 2 || i >= 48 * 4);
  const results = Object.fromEntries(screenFleet({ sites: fleet, thresholds }).map((r) => [r.site_id, r]));
  const heldBy = (id) => results[id].checks.filter((c) => c.status === 'HOLD').map((c) => c.id);
  assert.ok(heldBy('site-4').includes('COPIED_SERIES'), 'trimmed copy is still caught');
  assert.ok(heldBy('site-4').includes('DATA_COMPLETENESS'), 'and its missing day is held');
  assert.ok(heldBy('site-6').includes('DATA_COMPLETENESS'));
  assert.throws(() => readGenerationCsv('window_start,window_end,generation_kwh\n2012-01-09T10:00:00Z,2012-01-10T10:00:00Z,0.5\n2012-01-09T10:30:00Z,2012-01-09T11:00:00Z,0.6\n2012-01-09T11:00:00Z,2012-01-09T11:30:00Z,0.6\n'), /does not match/);
  assert.throws(() => screenFleet({ sites: [{ ...fleet[0], lat: 999 }], thresholds }), /coordinates/);
});

test('generation CSV reader accepts generation-only files and infers the interval end', () => {
  const intervals = readGenerationCsv('timestamp,generation_kwh\n2012-01-09T10:00:00+10:00,0.5\n2012-01-09T10:30:00+10:00,0.6\n');
  assert.equal(intervals.length, 2);
  assert.equal(intervals[0].window_end - intervals[0].window_start, 1_800_000);
  assert.throws(() => readGenerationCsv('timestamp,export_kwh\n2012-01-09T10:00:00Z,1\n2012-01-09T10:30:00Z,1\n'), /generation_kwh/);
});


test('one missing internal half-hour and a positive daytime flatline are held; honest source passes', () => {
  const fleet = honestFleet();
  const thresholds = calibrateFleet({ sites: fleet });
  const original = screenFleet({ sites: fleet, thresholds }).find((r) => r.site_id === 'site-1');
  assert.equal(original.status, 'PASS');

  const missing = honestFleet();
  missing[0].intervals.splice(22, 1);  // one midday timestamp missing, otherwise 99.7% complete
  const lost = screenFleet({ sites: missing, thresholds }).find((r) => r.site_id === 'site-1');
  assert.equal(lost.status, 'HOLD');
  assert.ok(lost.checks.some((c) => c.id === 'DATA_COMPLETENESS' && c.status === 'HOLD'));
  assert.match(lost.reasons.join(' '), /missing/);

  const stale = honestFleet();
  for (let i = 20; i <= 26; i += 1) stale[0].intervals[i].generation_kwh = 0.5;
  const frozen = screenFleet({ sites: stale, thresholds }).find((r) => r.site_id === 'site-1');
  assert.equal(frozen.status, 'HOLD');
  assert.ok(frozen.checks.some((c) => c.id === 'DAYLIGHT_FLATLINE' && c.status === 'HOLD'));
});

test('S2: a copied partial day is held; honest partial days and clipped output are not', async () => {
  const { findPartialDayCopies } = await import('../src/fleetScreen.js');
  // Every file stops 20 readings early on day 7, so day 7 is partial for the whole fleet and the
  // whole-day comparison cannot see it.
  const cut = (site) => ({ ...site, intervals: site.intervals.slice(0, -20) });
  const fleet = honestFleet().map(cut);
  const thresholds = calibrateFleet({ sites: honestFleet() });
  const honest = screenFleet({ sites: fleet, thresholds });
  assert.deepEqual(honest.filter((r) => r.status === 'HOLD').map((r) => r.site_id), [], 'honest partial days do not hold');
  // site-2's partial day 7 copies day 6 reading for reading.
  const s2 = fleet[1];
  s2.intervals = s2.intervals.map((iv, i) => (i >= 6 * 48 ? { ...iv, generation_kwh: s2.intervals[i - 48].generation_kwh } : iv));
  const result = screenFleet({ sites: fleet, thresholds }).find((r) => r.site_id === 'site-2');
  assert.equal(result.status, 'HOLD');
  assert.ok(result.findings.some((f) => f.startsWith('REPEATED_DAYS') && /partial day/.test(f)), result.findings.join(' | '));
  // Output flattened at the inverter limit repeats honestly: it is not evidence of a copy.
  const flat = (d, n) => Array.from({ length: n }, (_, i) => ({ window_start: START + d * DAY + (20 + i) * 1_800_000, window_end: START + d * DAY + (21 + i) * 1_800_000, generation_kwh: 1 }));
  assert.deepEqual(findPartialDayCopies([...flat(0, 10), ...flat(1, 8)], { utcOffsetHours: 10, step: 1_800_000, capacityKw: 2 }), []);
});
