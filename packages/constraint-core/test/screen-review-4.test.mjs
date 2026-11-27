import assert from 'node:assert/strict';
import test from 'node:test';
import { screenCsv } from '../src/screenCsv.js';
import { evidence, example, reviewCases } from './fixtures/screen-review-4.mjs';

test('review L0: bundled example remains 10 PASS / 2 HOLD', t => {
  const report = screenCsv(example);
  t.diagnostic(JSON.stringify(evidence(report, 'SYNTH-03')));
  assert.equal(report.results.filter(r => r.status === 'PASS').length, 10);
  assert.deepEqual(report.results.filter(r => r.status === 'HOLD').map(r => [r.site_id, r.findings.map(f => f.split(':')[0])]), [
    ['COPY-DAY', ['REPEATED_DAYS']], ['NIGHT-OUTPUT', ['NIGHT_OUTPUT']],
  ]);
});

for (const fixture of reviewCases()) test(`review ${fixture.id}: ${fixture.target} must HOLD (${fixture.check})`, t => {
  const report = screenCsv(fixture.csv);
  const result = report.results.find(r => r.site_id === fixture.target);
  t.diagnostic(JSON.stringify(evidence(report, fixture.target)));
  assert.equal(result.status, 'HOLD');
  if (fixture.check === 'PEER_YIELD') {
    const peer = result.checks.find(c => c.id === fixture.check);
    assert.equal(peer.status, 'HOLD');
    assert.equal(peer.could_not_check, true);
    assert.equal(peer.threshold, 1.397);
    assert.equal(result.peer_comparison.neighbours, fixture.peers);
    assert.equal(result.peer_comparison.required, 10);
    assert(result.not_checked.some(text => text.startsWith('PEER_YIELD:')));
    assert.equal(result.checks.find(c => c.id === 'DATA_COMPLETENESS').status, 'PASS');
  } else if (fixture.check === 'CAPACITY_BOUND') {
    const targets = fixture.id === 'C5.d' ? report.results : [result];
    for (const target of targets) {
      assert.equal(target.status, 'HOLD');
      const bound = target.checks.find(c => c.id === fixture.check);
      assert.equal(bound.status, 'HOLD');
      assert.equal(bound.threshold, 1.5);
      assert(target.findings.some(text => /^CAPACITY_BOUND:.*declared capacity.*1\.5.*units/i.test(text)));
    }
  } else {
    // Outside the median period: completeness alone still passes, but bad intake cannot clear.
    assert.equal(result.checks.find(c => c.id === 'DATA_COMPLETENESS').status, 'PASS');
    assert(result.findings.some(text => /^DATA_READINGS: 1 readings/.test(text)));
    assert.equal(result.data_checks.status, 'findings');
  }
  for (const passed of report.results.filter(r => r.status === 'PASS')) {
    assert.deepEqual(passed.findings, []);
    assert.deepEqual(passed.reasons, []);
    assert.deepEqual(passed.not_checked, []);
    assert(passed.checks.every(c => c.status === 'PASS' && !c.could_not_check));
  }
});
