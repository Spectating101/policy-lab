import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  buildContextManifest,
  buildEvidenceEnvelope,
  casePolicyById,
  casePolicyManifestBody,
  classifyProvenance,
  evaluateCaseDecision,
  hashCaseManifest,
  hashCasePolicyManifest,
  normalizeGenericCsv,
} from '../src/workbench.js';

const FROZEN_POLICY_HASHES = {
  'LAB-CASE-OPEN-004': '223dbb9a41e9362dc898fbf5d0ccffca8f1ac263279e1fbaa379c30b78c1aca8',
  'ENERGY-CASE-PILOT-005': '5d2037af61021d4fe9560389793975d633e13ad07c21743ab92e4bd6abf3cd5d',
  'ENERGY-CASE-STRICT-006': '2e77e159bcddd9bf1791f5651634dd2e3ee9f0512bf162769051a84069e2bf13',
};

const examplePolicy = async () => casePolicyManifestBody(JSON.parse(await readFile(
  new URL('../../../examples/policies/EXAMPLE-QUALITY-FILTER-001.json', import.meta.url),
  'utf8',
)));

function csv(rows, withQuality = true) {
  const header = withQuality
    ? 'window_start,window_end,generation_kwh,site_load_kwh,export_kwh,meter_id,site_id,quality_score'
    : 'window_start,window_end,generation_kwh,site_load_kwh,export_kwh,meter_id,site_id';
  const lines = rows.map(([hour, gen, load, quality]) => {
    const start = `2026-01-01T${String(hour).padStart(2, '0')}:00:00Z`;
    const end = `2026-01-01T${String(hour).padStart(2, '0')}:30:00Z`;
    const exported = Math.max(gen - load, 0);
    const base = `${start},${end},${gen},${load},${exported},M1,S1`;
    return withQuality ? `${base},${quality}` : base;
  });
  return `${header}\n${lines.join('\n')}\n`;
}

async function decide(csvText, policy) {
  const normalized = normalizeGenericCsv(csvText, {
    timestamp: 'window_start',
    window_end: 'window_end',
    generation_kwh: 'generation_kwh',
    site_load_kwh: 'site_load_kwh',
    export_kwh: 'export_kwh',
    meter_id: 'meter_id',
    site_id: 'site_id',
    ...(csvText.includes('quality_score') ? { quality_score: 'quality_score' } : {}),
  });
  const evidence = await buildEvidenceEnvelope(normalized, { source_label: 'test', public_source: true });
  const context = await buildContextManifest({
    schema: 'solarpunk.constraint.context_manifest.v1',
    context_id: 'resource:test:nameplate',
    context_type: 'resource_model',
    label: 'test nameplate',
    source: { provider: 'test', source_kind: 'nameplate_physical_upper_bound', input: 'kw', formula: 'kw*24*365' },
    spatial_identity: null,
    temporal_semantics: { kind: 'PHYSICAL_UPPER_BOUND', observed_case_window: false, expected_generation_model: false },
    values: { annual_ac_kwh: 100 * 24 * 365, system_capacity_kw: 100 },
    boundary: 'test only',
  });
  const caseManifest = {
    schema: 'solarpunk.constraint.case_manifest.v1',
    case_id: 'TEST-QUALITY-001',
    subject: 'test',
    case_type: 'energy_site',
    spatial_identity: null,
    measurement_window: {
      start: evidence.intervals[0].window_start,
      end: evidence.intervals[evidence.intervals.length - 1].window_end,
    },
    evidence_refs: [evidence.evidence_hash],
    context_refs: [context.context_id],
    default_policy_ref: { id: policy.id, version: policy.version },
    boundaries: ['test'],
  };
  await hashCaseManifest(caseManifest);
  return evaluateCaseDecision({
    caseManifest,
    evidenceByHash: { [evidence.evidence_hash]: evidence },
    contextsById: { [context.context_id]: context },
    provenance: classifyProvenance(evidence, {}),
    policy,
  });
}

test('frozen built-in policy manifests keep their published hashes', async () => {
  for (const [id, expected] of Object.entries(FROZEN_POLICY_HASHES)) {
    assert.equal(await hashCasePolicyManifest(casePolicyById(id)), expected, `${id} manifest changed`);
  }
});

test('quality filter excludes surplus from intervals scored below the threshold', async () => {
  const policy = await examplePolicy();
  const decision = await decide(csv([
    [6, 3, 1, 1], // surplus 2, kept
    [7, 4, 1, 1], // surplus 3, kept
    [8, 5, 1, 0], // surplus 4, estimated -> excluded
  ]), policy);
  assert.equal(decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(decision.capacity.admitted_maximum, 5);
  const filtered = decision.capacity.evaluations.find((item) => item.calculator_id === 'QUALITY_FILTERED_CAPACITY');
  assert.equal(filtered.status, 'PASS');
  assert.equal(filtered.observed_inputs.excluded_surplus_kwh, 4);
  assert.equal(filtered.observed_inputs.excluded_interval_count, 1);
});

test('the open built-in policy ignores the same quality labels, which is the gap this rule closes', async () => {
  const decision = await decide(csv([[6, 3, 1, 1], [7, 4, 1, 1], [8, 5, 1, 0]]), casePolicyById('LAB-CASE-OPEN-004'));
  assert.equal(decision.capacity.admitted_maximum, 9);
});

test('with no quality scores the filter warns and changes nothing', async () => {
  const policy = await examplePolicy();
  const decision = await decide(csv([[6, 3, 1], [7, 4, 1]], false), policy);
  assert.equal(decision.capacity.admitted_maximum, 5);
  const filtered = decision.capacity.evaluations.find((item) => item.calculator_id === 'QUALITY_FILTERED_CAPACITY');
  assert.equal(filtered.status, 'WARNING');
  assert.match(filtered.warnings.join(' '), /no interval carries a quality_score/i);
});

test('unscored intervals can be excluded by policy', async () => {
  const policy = await examplePolicy();
  const strict = {
    ...policy,
    quantity_rules: policy.quantity_rules.map((rule) => (rule.calculator_id === 'QUALITY_FILTERED_CAPACITY'
      ? { ...rule, parameters: { ...rule.parameters, unscored: 'exclude' } }
      : rule)),
  };
  const decision = await decide(csv([[6, 3, 1], [7, 4, 1]], false), strict);
  assert.equal(decision.decision, 'ADMIT_WITH_LIMIT');
  assert.equal(decision.capacity.admitted_maximum, 0);
});

test('invalid quality parameters are rejected', async () => {
  const policy = await examplePolicy();
  const bad = {
    ...policy,
    quantity_rules: policy.quantity_rules.map((rule) => (rule.calculator_id === 'QUALITY_FILTERED_CAPACITY'
      ? { ...rule, parameters: { ...rule.parameters, min_quality: 2 } }
      : rule)),
  };
  await assert.rejects(() => decide(csv([[6, 3, 1, 1]]), bad), /min_quality/);
});
