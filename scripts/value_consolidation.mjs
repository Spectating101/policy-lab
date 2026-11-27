#!/usr/bin/env node
/**
 * Policy Lab: evidence-grounded internal value ledger + hypothetical economics.
 * Reads committed frozen research summaries only. Does not re-run raw sources.
 * No scores/ROI/revenue figures from this script constitute market validation.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(scriptDir, '..');

function jsonAt(root, name) {
  return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
}
function verifyPinnedProtocol(root, relativePath, expectedSha) {
  const actual = createHash('sha256')
    .update(fs.readFileSync(path.join(root, relativePath))).digest('hex');
  assert.equal(actual, expectedSha,
    `Protocol SHA-256 mismatch: ${relativePath}. Freeze drift requires a provenance review.`);
}
function approx(a, b, name) {
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-7,
    `Inconsistent numerical evidence: ${name}: ${a} !== ${b}`);
}
function allBlock(decisions, label) {
  assert.equal(decisions.length, 3, `${label}: expected three policies`);
  assert.ok(decisions.every(d => d.result === 'BLOCKED'),
    `${label}: an unexpected admission requires a fresh, reviewed valuation ledger`);
}
function mutationTally(mutations) {
  assert.ok(Array.isArray(mutations) && mutations.every(m => typeof m.rejected === 'boolean'));
  return { rejected: mutations.filter(m => m.rejected).length, total: mutations.length,
    undetected: mutations.filter(m => !m.rejected).map(m => m.name ?? m.mutation ?? m.id) };
}

export function consolidateEvidence(root = defaultRoot) {
  const rc1 = jsonAt(root, 'docs/product/rc1/results.json');
  const v2 = jsonAt(root, 'docs/product/value_benchmark_v2/RESULTS.json');
  const v3 = jsonAt(root, 'docs/product/value_benchmark_v3/RESULTS.json');
  const e17 = jsonAt(root, 'docs/product/positioning_v1/E17_MACHINE_DELIVERY_BENCHMARK.json');

  assert.equal(rc1.schema, 'policylab.rc1_public_source_decision_benchmark.v1');
  assert.equal(v2.schema, 'policylab.ausgrid_independent_source_value_benchmark.v2');
  assert.equal(v3.schema, 'policylab.source_reported_directional_export_benchmark.v3');
  verifyPinnedProtocol(root, 'docs/product/rc1/BENCHMARK_PROTOCOL_FROZEN.json', rc1.frozen_protocol_sha256);
  verifyPinnedProtocol(root, 'docs/product/value_benchmark_v2/FROZEN_PROTOCOL.json', v2.protocol_sha256);
  verifyPinnedProtocol(root, 'docs/product/value_benchmark_v3/FROZEN_PROTOCOL.json', v3.frozen_protocol_sha256);
  assert.equal(rc1.measured_commercial_conversion, false);
  assert.equal(rc1.measured_customer_time_saved, false);
  assert.equal(v2.buyer_willingness_to_pay_measured, false);
  assert.equal(v3.score.measured_commercial_value, false);
  assert.equal(v3.score.measured_human_time_savings, false);

  assert.equal(rc1.site_results.length, 2);
  const rc1Cases = rc1.site_results.map(s => {
    approx(s.baseline.approximate_gross_ac_kwh, s.product.gross_ac_kwh, `RC1 ${s.site}`);
    allBlock(s.product.policy_outcomes, `RC1 ${s.site}`);
    assert.equal(s.independent_grid_export_established, false);
    return { case_id: s.site, gross_ac_kwh: s.product.gross_ac_kwh,
      energy_arithmetic_advantage_observed: false,
      source_custody_authenticated: false, policy_results: '3/3 BLOCKED',
      synthetic_mutations: mutationTally(s.mutations) };
  });

  assert.equal(v2.cases.length, 2);
  const ausgridCases = v2.cases.map(c => {
    approx(c.baseline.gross_gg_kwh, c.policy_lab.gross_generation_kwh,
      `Ausgrid customer ${c.customer_id_deidentified}`);
    allBlock(c.policy_lab.decisions, `Ausgrid customer ${c.customer_id_deidentified}`);
    assert.equal(c.baseline.measured_grid_export_kwh, null);
    assert.equal(c.policy_lab.independently_authenticated_export, false);
    return { case_id: `household_${c.customer_id_deidentified}`,
      gross_generation_kwh: c.policy_lab.gross_generation_kwh, observed_grid_export_kwh: null,
      source_custody_authenticated: false, policy_results: '3/3 BLOCKED',
      synthetic_mutations: mutationTally(c.mutations) };
  });

  approx(v3.careful_spreadsheet_baseline.export_kwh,
    v3.policy_lab.observable_export_measurement.kwh, 'V3 directional export');
  approx(v3.careful_spreadsheet_baseline.import_kwh,
    v3.policy_lab.observed_grid_import_kwh, 'V3 directional import');
  assert.equal(v3.original_register_reconciliation.intervals, 192);
  assert.equal(v3.original_register_reconciliation.field_discrepancies, 0);
  assert.equal(v3.original_register_reconciliation.physical_meter_custody_authenticated, false);
  assert.equal(v3.policy_lab.observable_export_measurement.independent_custodian_signature_verified, false);
  allBlock(v3.policy_lab.policy_outcomes, 'V3 European meter source');
  const v3Mutation = mutationTally(v3.mutations);
  assert.equal(v3Mutation.rejected, v3.score.synthetic_mutations_rejected);
  assert.equal(v3Mutation.total, v3.score.synthetic_mutations_total);
  assert.deepEqual(v3Mutation.undetected, v3.score.undetected);

  assert.equal(e17.classification, 'MEASURED_NONCOMMERCIAL_MACHINE_RESOURCE_ONLY');
  assert.equal(e17.input, 'THREE_HOUR_FICTIONAL_L0_CASE');
  const ledger = {
    schema: 'policylab.internal_value_consolidation.v1',
    evidence_scope: 'Frozen summary recheck; not independent raw-data, source-custody or human validation',
    observed_evidence: {
      external_source_families: 3,
      rc1_inverter: { cases: rc1Cases },
      ausgrid_gross_meter: { cases: ausgridCases },
      european_directional_meter: {
        intervals: 192,
        source_reported_grid_export_kwh: v3.policy_lab.observable_export_measurement.kwh,
        source_reported_grid_import_kwh: v3.policy_lab.observed_grid_import_kwh,
        original_register_discrepancies: 0, source_custody_authenticated: false,
        legal_entitlement_established: false, policy_results: '3/3 BLOCKED',
        synthetic_mutations: v3Mutation
      },
      fictional_dossier_machine_median_seconds: e17.overall_wall_seconds.median
    },
    not_measured: [
      'Buyer/analyst minutes saved compared with a careful incumbent workflow',
      'Independent correct-claim review improvement versus a careful analyst',
      'Avoided real-world financial losses or compliance incidents',
      'Qualified users, repeated voluntary use, price acceptance, customer commitments',
      'Original site/metrology custody or legally eligible certificates/revenue'
    ],
    release_state: 'Research branch; do not infer main merge or public/paid launch',
    warning: 'Mutation numbers use different attacks and sources: do not pool as sensitivity or a general detection rate.'
  };
  return ledger;
}

function finiteNonnegative(x, name) {
  assert.ok(typeof x === 'number' && Number.isFinite(x) && x >= 0, `${name} must be a nonnegative number`);
  return x;
}
export function modelHypothesis(s) {
  for (const key of ['cases_per_month', 'baseline_reviewer_minutes', 'tool_reviewer_minutes',
    'buyer_loaded_ntd_per_hour', 'unmeasured_avoided_rework_ntd_per_case',
    'fee_ntd_per_case', 'seller_staff_minutes_per_case', 'seller_loaded_ntd_per_hour',
    'seller_other_variable_ntd_per_case', 'seller_monthly_fixed_ntd']) {
    finiteNonnegative(s[key], `${s.id}.${key}`);
  }
  if (s.unmeasured_avoided_rework_ntd_per_case !== 0) {
    throw new Error('Unmeasured avoided-rework benefits must remain zero until independently observed.');
  }
  const hypotheticalMinutesSaved = s.baseline_reviewer_minutes - s.tool_reviewer_minutes;
  const hypotheticalBuyerValue = hypotheticalMinutesSaved / 60 * s.buyer_loaded_ntd_per_hour;
  const sellerVariableCost = s.seller_staff_minutes_per_case / 60 * s.seller_loaded_ntd_per_hour +
    s.seller_other_variable_ntd_per_case;
  const contributionPerCase = s.fee_ntd_per_case - sellerVariableCost;
  return {
    id: s.id,
    status: 'HYPOTHESIS_NOT_CUSTOMER_OBSERVATION_OR_QUOTABLE_PRICE',
    cases_per_month_assumed: s.cases_per_month,
    reviewer_minutes_saved_per_case_assumed: hypotheticalMinutesSaved,
    buyer_labor_value_ntd_per_case_assumed: round(hypotheticalBuyerValue),
    fee_ntd_per_case_assumed: s.fee_ntd_per_case,
    buyer_value_less_fee_ntd_per_case_assumed: round(hypotheticalBuyerValue - s.fee_ntd_per_case),
    seller_variable_cost_ntd_per_case_assumed: round(sellerVariableCost),
    seller_contribution_ntd_per_case_assumed: round(contributionPerCase),
    seller_monthly_contribution_after_fixed_ntd_assumed: round(
      contributionPerCase * s.cases_per_month - s.seller_monthly_fixed_ntd),
    break_even_monthly_cases_assumed: contributionPerCase > 0 ?
      Math.ceil(s.seller_monthly_fixed_ntd / contributionPerCase) : null,
    break_even_fee_at_assumed_volume_ntd: s.cases_per_month > 0 ?
      round(sellerVariableCost + s.seller_monthly_fixed_ntd / s.cases_per_month) : null,
    caveat: 'No observed customer time, prices, sales, staff time, monthly volume, or quantified risk avoidance.'
  };
}
function round(x) { return Math.round(x * 100) / 100; }
export function assessOpportunity(root = defaultRoot) {
  const evidence = consolidateEvidence(root);
  const assumptions = jsonAt(root, 'docs/product/value_consolidation_v1/hypotheses.json');
  assert.equal(assumptions.schema, 'policylab.hypothetical_value_sensitivity.v1');
  assert.equal(assumptions.observed_external_paid_cases, null);
  assert.equal(assumptions.observed_customer_time_saved_minutes, null);
  assert.equal(assumptions.observed_repeat_users, null);
  return {
    ...evidence,
    economics: {
      currency: 'NTD', validation: 'NONE',
      scenarios: assumptions.scenarios.map(modelHypothesis),
      enterprise_valuation_ntd: null,
      reconstruction_cost_valuation_ntd: null,
      explanation: 'Neither sunk engineering effort nor modeled revenue identifies enterprise fair value. All modeled inputs are invented sensitivity cases; external demand remains unknown.'
    },
    next_value_gate: 'Independent, consented comparison of complete dossiers versus careful incumbent review, after owner lifts human evaluation hold'
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argRoot = process.argv[2] ? path.resolve(process.argv[2]) : defaultRoot;
  console.log(JSON.stringify(assessOpportunity(argRoot), null, 2));
}
