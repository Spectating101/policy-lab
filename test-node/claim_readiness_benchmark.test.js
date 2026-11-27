import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const dir = new URL('../docs/research/claim_readiness_benchmark_v1/', import.meta.url);
const read = (name) => readFile(new URL(name, dir));

test('committed benchmark results belong to the frozen protocol and cover every scenario', async () => {
  const protocolBytes = await read('FROZEN_PROTOCOL.json');
  const protocol = JSON.parse(protocolBytes);
  const results = JSON.parse(await read('RESULTS.json'));
  assert.equal(results.protocol_sha256, createHash('sha256').update(protocolBytes).digest('hex'));
  assert.equal(results.limited_run, null, 'only a full run may be committed');
  assert.deepEqual(results.source_annual_files_verified, protocol.source.annual_files);

  const scenarios = ['CLEAN', 'SPLIT_CLAIM_OK', 'UNDECLARED_OTHER_CLAIMS', ...Object.keys(protocol.faults)];
  assert.deepEqual(Object.keys(results.summary).sort(), [...scenarios].sort());
  let assessments = 0;
  for (const name of scenarios) {
    for (const condition of ['R0_NO_RECORD', 'R1_RECORD']) {
      const cell = results.summary[name][condition];
      assert.ok(cell.n > 0, `${name} ${condition} has cases`);
      assert.equal(Object.values(cell.status).reduce((a, b) => a + b, 0), cell.n);
      assert.equal(cell.blocked_rate, Number((cell.status.BLOCK / cell.n).toFixed(6)));
      assessments += cell.n;
    }
  }
  assert.equal(results.assessments, assessments);
  for (const name of scenarios.filter((s) => s !== 'CROSS_SITE_SPLICE')) {
    assert.equal(results.summary[name].R0_NO_RECORD.n, results.customer_months_included, name);
  }
  assert.deepEqual(Object.keys(results.predictions), Object.keys(protocol.predictions));
  for (const [id, entry] of Object.entries(results.predictions)) {
    assert.equal(entry.prediction, protocol.predictions[id]);
    assert.equal(typeof entry.confirmed, 'boolean');
  }
});

test('committed benchmark files carry hashes and aggregates, never raw meter rows', async () => {
  const results = JSON.parse(await read('RESULTS.json'));
  const text = JSON.stringify(results);
  assert.doesNotMatch(text, /window_start|generation_kwh"\s*:\s*\[/);
  const hashes = (await read('CASE_HASHES.csv')).toString('utf8').trim().split('\n');
  assert.equal(hashes[0], 'customer,month,row_quality,derived_csv_sha256');
  assert.equal(hashes.length - 1, results.customer_months_included);
  for (const line of hashes.slice(1)) assert.match(line, /^\d{1,3},20\d\d-\d\d,(ACTUAL|NON_ACTUAL),[0-9a-f]{64}$/);
});
