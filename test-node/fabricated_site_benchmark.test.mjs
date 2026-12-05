import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkCopiedSeries, checkNightOutput, nightMask } from '../packages/constraint-core/src/contextChecks.js';
import { mulberry32, fnv1a } from '../scripts/claim_readiness_benchmark.mjs';
import { clearSky, clusterBootstrap, frontier, historicalReplay, neighbourBlend, neighbourTemplate, sunshineScaled, sunShape, weatherCoherence, wilson } from '../scripts/fabricated_site_benchmark.mjs';

const START = Date.UTC(2012, 0, 1) - 10 * 3_600_000; // local midnight, UTC+10
const starts = Array.from({ length: 31 * 48 }, (_, i) => START + i * 1_800_000);
const SYD = { lat: -33.87, lon: 151.21 };
const irr = Object.fromEntries(Array.from({ length: 31 }, (_, d) => [`201201${String(d + 1).padStart(2, '0')}`, 5 + (d % 7) * 0.4]));
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('the protocol was frozen and names every generator the runner builds', () => {
  const p = JSON.parse(readFileSync(new URL('../docs/research/fabricated_site_benchmark_v1/FROZEN_PROTOCOL.json', import.meta.url)));
  assert.match(p.status, /^FROZEN/);
  assert.deepEqual(Object.keys(p.generators).sort(), ['G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY']);
  assert.deepEqual(Object.keys(p.predictions), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7']);
});

test('forgers produce plausible, bounded, night-free months', () => {
  const capacityKw = 2;
  const random = mulberry32(fnv1a('t'));
  const g1 = clearSky({ starts, ...SYD, capacityKw, dailyYieldPerKw: 4 });
  assert.ok(Math.abs(sum(g1) - 4 * 2 * 31) < 1, 'G1 hits the target monthly energy');
  const g2 = sunshineScaled({ starts, ...SYD, capacityKw, irradianceByDay: irr, performanceRatio: 0.75, random });
  assert.ok(Math.abs(sum(g2) - sum(Object.values(irr)) * 2 * 0.75) / sum(g2) < 0.05, 'G2 follows sunshine x capacity x PR');
  for (const g of [g1, g2]) {
    assert.ok(g.every((v) => v >= 0 && v <= capacityKw * 0.5), 'never above capacity');
    const mask = nightMask(starts.map((s) => ({ window_start: s, window_end: s + 1_800_000 })), SYD.lat, SYD.lon);
    assert.equal(checkNightOutput(starts.map((s, i) => ({ window_start: s, window_end: s + 1_800_000, generation_kwh: g[i] })), mask, { capacityKw, thresholdKwhPerKw: 0.2 }).status, 'PASS');
  }
});

test('templated forgers escape the exact-match copy check but stay close to their source', () => {
  const random = mulberry32(fnv1a('copy'));
  const source = sunShape(starts, SYD.lat, SYD.lon).map((s) => Math.round(s * 0.8 * 1000) / 1000);
  const g3 = neighbourTemplate({ source, sourceCapacityKw: 2, capacityKw: 2, random });
  const g4 = neighbourBlend({ a: source, aCapacityKw: 2, b: source.map((v) => v * 0.9), bCapacityKw: 2, capacityKw: 2, random });
  for (const g of [g3, g4]) {
    assert.equal(checkCopiedSeries(Float64Array.from(g), [{ id: 'src', generation: Float64Array.from(source) }]).status, 'PASS');
    assert.ok(Math.abs(sum(g) / sum(source) - 1) < 0.2);
  }
  // An exact copy is caught, so the check itself works.
  assert.equal(checkCopiedSeries(Float64Array.from(source), [{ id: 'src', generation: Float64Array.from(source) }]).status, 'HOLD');
  const g5 = historicalReplay({ starts, old: source, oldStarts: starts, oldCapacityKw: 2, capacityKw: 2, irradianceByDay: irr, random });
  assert.ok(Math.abs(sum(g5) / sum(source) - 1) < 0.05, 'same days, same sunshine: replay keeps the energy');
});

test('Wilson and month-clustered bootstrap intervals bracket the observed rate', () => {
  assert.deepEqual(wilson(0, 0), [null, null]);
  const [lo, hi] = wilson(90, 100);
  assert.ok(lo < 0.9 && hi > 0.9 && lo > 0.8);
  const records = Array.from({ length: 240 }, (_, i) => ({ month: `m${i % 24}`, pass: i % 24 < 12 }));
  const [blo, bhi] = clusterBootstrap(records, (r) => r.pass);
  assert.ok(blo < 0.5 && bhi > 0.5);
  // Clustering widens the interval when months differ: wider than Wilson on the same counts.
  const [wlo, whi] = wilson(120, 240);
  assert.ok(bhi - blo > whi - wlo);
});

test('weather coherence sees shared clouds and not a weather-blind curve; the sweep holds honest sites at its target', () => {
  const shape = sunShape(starts, SYD.lat, SYD.lon);
  const random = mulberry32(fnv1a('clouds'));
  const clouds = Array.from({ length: starts.length }, () => 0.4 + random() * 0.6);
  const neighbours = shape.map((s, i) => s * clouds[i]);
  const sameWeather = shape.map((s, i) => s * clouds[i] * (0.95 + random() * 0.1));
  const blind = clearSky({ starts, ...SYD, capacityKw: 1, dailyYieldPerKw: 4 });
  assert.ok(weatherCoherence(sameWeather, neighbours) > 0.8);
  assert.ok(Math.abs(weatherCoherence(blind, neighbours)) < 0.2);
  const honest = Array.from({ length: 100 }, (_, i) => ({ coherence: i / 100, tiers: { F1P: false } }));
  const fakes = { G: [{ coherence: 0.001, tiers: { F1P: false } }, { coherence: 0.9, tiers: { F1P: false } }] };
  const [row] = frontier(honest, fakes, 'coherence', { suspiciousWhen: 'low', targets: [0.05] });
  assert.equal(row.honest_held_with_existing_checks, 0.05);
  assert.equal(row.fake_pass.G, 0.5);
});
