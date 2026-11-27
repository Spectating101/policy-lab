import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const dir = new URL('../docs/research/claim_readiness_benchmark_v2/', import.meta.url);
const read = (name) => readFile(new URL(name, dir));

test('v2 results were produced under the frozen protocol and context pins', async () => {
  const protocolBytes = await read('FROZEN_PROTOCOL.json');
  const protocol = JSON.parse(protocolBytes);
  const results = JSON.parse(await read('RESULTS.json'));
  assert.equal(results.protocol_sha256, createHash('sha256').update(protocolBytes).digest('hex'));
  assert.equal(results.context_json_sha256, protocol.context_data.context_json_sha256);
  assert.equal(results.limited_run, null);
  assert.deepEqual(results.customer_months, { calibration: 3600, test: 7197 });
  assert.deepEqual(Object.keys(results.predictions), Object.keys(protocol.predictions));
});

test('the write-up reports the two failed predictions and the headline numbers', async () => {
  const results = JSON.parse(await read('RESULTS.json'));
  const failed = Object.entries(results.predictions).filter(([, p]) => !p.confirmed).map(([id]) => id);
  assert.deepEqual(failed, ['V7', 'V11']);
  const readme = (await read('README.md')).toString();
  for (const id of failed) assert.match(readme, new RegExp(`${id} \\|[^\\n]*\\*\\*Failed`));
  const t = results.test_summary;
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  assert.ok(readme.includes(pct(t.CROSS_SITE_SPLICE.detection.F1P)));
  assert.ok(readme.includes(pct(t.REPLAY_JITTERED.detection.F1)));
  assert.ok(readme.includes(pct(t.SCALE_1_25.detection.F1)));
  assert.equal(results.value.F1.undetected_inflation_margin, 1.25);
});
