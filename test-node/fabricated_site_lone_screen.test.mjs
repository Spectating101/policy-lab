import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sunshineScaled } from '../scripts/fabricated_site_benchmark.mjs';
import { mulberry32 } from '../scripts/claim_readiness_benchmark.mjs';
import { screenSmallRun } from '../scripts/fabricated_site_lone_screen.mjs';

const HALF_HOUR = 1_800_000;
const starts = Array.from({ length: 48 * 14 }, (_, i) => Date.UTC(2012, 0, 1) - 10 * 3_600_000 + i * HALF_HOUR);
const irradianceByDay = Object.fromEntries(Array.from({ length: 18 }, (_, d) => [
  new Date(Date.UTC(2011, 11, 30 + d)).toISOString().slice(0, 10).replaceAll('-', ''), 3 + (d % 5),
]));
const invented = (seed, capacityKw) => sunshineScaled({ starts, lat: -33.87, lon: 151.21, capacityKw, irradianceByDay, performanceRatio: 0.75, random: mulberry32(seed) });
const run = (others) => screenSmallRun({
  starts, generation: invented(1, 3), capacityKw: 3, lat: -33.87, lon: 151.21, irradianceByDay,
  weatherRatio: 1.05, nightPerKwPerDay: 0.2 / 30.4, peerRatio: 1.397, others,
});

test('a site invented from public sunshine never passes alone, with or without the fallback', () => {
  const result = run([]);
  assert.equal(result.strictPass, false);
  assert.equal(result.fallbackPass, false);
  assert.deepEqual(result.held, ['COPIED_SERIES']);
});

test('one other file is enough for the fallback to pass the invented site', () => {
  const result = run([{ generation: invented(2, 5), capacityKw: 5 }]);
  assert.equal(result.strictPass, false);
  assert.equal(result.fallbackPass, true);
});

test('the committed results cover every benchmark fake', () => {
  const dir = path.resolve(import.meta.dirname, '../docs/research/fabricated_site_benchmark_v1');
  const results = JSON.parse(readFileSync(path.join(dir, 'LONE_SITE_FALLBACK_RESULTS.json'), 'utf8'));
  const hashes = readFileSync(path.join(dir, 'FAKE_HASHES.csv'), 'utf8').trim().split('\n').length - 1;
  assert.equal(results.fakes_verified_against_FAKE_HASHES, hashes);
  assert.equal(results.settings.alone.fakes_all.weather_fallback.passed, 0);
});
