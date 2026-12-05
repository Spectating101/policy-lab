import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deviations, maxPeerCorrelation, pearson } from '../scripts/fabricated_site_correlation.mjs';

const wave = (phase, scale = 1) => Array.from({ length: 48 * 6 }, (_, i) => scale * (1 + Math.sin((i % 48) / 8)) * (1 + 0.3 * Math.sin(Math.floor(i / 48) * 1.7 + phase)));

test('deviations ignore the daily sun curve and the size of the system', () => {
  const small = deviations(wave(0, 1), 1);
  const large = deviations(wave(0, 5), 5);
  assert.ok(Math.abs(pearson(small, large) - 1) < 1e-9);
  const sameCurveEveryDay = Array.from({ length: 96 }, (_, i) => i % 48);
  assert.ok(deviations(sameCurveEveryDay, 1).every((v) => Math.abs(v) < 1e-9));
});

test('a copy is found only while the copied file is among the neighbours', () => {
  const neighbours = new Map([['source', deviations(wave(0), 1)], ['other', deviations(wave(2), 1)]]);
  const copy = deviations(wave(0, 3), 3);
  assert.ok(maxPeerCorrelation(copy, neighbours) > 0.999);
  assert.ok(maxPeerCorrelation(copy, neighbours, new Set(['source'])) < 0.9);
  assert.equal(maxPeerCorrelation(copy, neighbours, new Set(['source', 'other'])), null);
});

test('committed results: the check catches the benchmark copier and not a noisier or outside one', () => {
  const r = JSON.parse(readFileSync(new URL('../docs/research/fabricated_site_benchmark_v1/CORRELATION_CHECK_RESULTS.json', import.meta.url)));
  assert.equal(r.fakes_verified_against_FAKE_HASHES, 3600);
  const g3 = r.primary.by_generator.G3_NEIGHBOUR_TEMPLATE;
  assert.ok(g3.source_in_scheme.pass_rate < 0.1);
  assert.equal(g3.source_outside.pass_rate, g3.without.pass_rate);
  for (const noisier of r.noisier_one_neighbour_forger.slice(1)) assert.ok(noisier.source_in_scheme.pass_rate > 0.95);
});
