/**
 * Browser-local generation-only CSV adapter with explicit user column mapping.
 *
 * Lets an operator or lab pick their timestamp column, generation/power column,
 * unit (kWh per interval or average kW), and fixed UTC offset when local times
 * carry no timezone. Fails closed on ambiguous dates, non-monotonic timestamps,
 * non-numeric values, or nameplate violations.
 *
 * Generation alone never establishes grid export, site load, or claimable
 * surplus, so all three research policies must remain BLOCKED (L0).
 */
import { parseCsv, normalizeHeader } from '../../../packages/constraint-core/src/csv.js';
import {
  buildContextManifest,
  buildDecisionReceipt,
  buildEvidenceEnvelope,
  canonicalTimestamp,
  casePolicyById,
  classifyProvenance,
  evaluateCaseDecision,
  sha256Hex,
  verifyEvidenceEnvelopeHash,
} from '../../../packages/constraint-core/src/workbench.js';
import { E7_POLICIES, E7_SCHEMA } from './e7ExternalAssessment.js';

const assert = (ok, msg) => { if (!ok) throw new Error(`Mapped generation CSV: ${msg}`); };
const round = (v) => Math.round(v * 1e6) / 1e6;
const offsetRegex = /^([+-])(\d{2}):(\d{2})$/;
const tzSuffixRegex = /(Z|[+-]\d{2}:?\d{2})$/i;
// Unambiguous YYYY-MM-DD or YYYY/MM/DD, with optional HH:mm[:ss] (never guesses MM/DD vs DD/MM).
const localDtRegex = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?)?$/;

const TS_HINT = /^(timestamp|time|datetime|date_time|datetime_local|window_start|start_time|reading_time|recorded_at|interval_start|date)$/i;
const KWH_HINT = /(kwh|energy|yield|generation|gen_kwh|pv_kwh|production|output_kwh)/i;
const KW_HINT = /(^|_)kw($|_)|power|active_power|ac_power|pv_kw|output_kw/i;

/** Suggest timestamp column, output column, and unit from CSV headers without silent commits. */
export function suggestGenerationMapping(headers = []) {
  const cols = headers.map((raw) => ({ raw, norm: normalizeHeader(raw) }));
  const tsMatches = cols.filter((c) => TS_HINT.test(c.norm) || /timestamp|datetime/.test(c.norm));
  const timestampColumn = tsMatches.length === 1 ? tsMatches[0].raw : '';
  const remaining = cols.filter((c) => c.raw !== timestampColumn);
  const kwhMatches = remaining.filter((c) => KWH_HINT.test(c.norm) && !/import|load|consumption|cumulative|lifetime|total_life/.test(c.norm));
  const kwMatches = remaining.filter((c) => KW_HINT.test(c.norm) && !/kwh|import|load|consumption/.test(c.norm));
  let outputColumn = '';
  let unit = '';
  if (kwhMatches.length === 1 && kwMatches.length === 0) {
    outputColumn = kwhMatches[0].raw;
    unit = 'kwh';
  } else if (kwMatches.length === 1 && kwhMatches.length === 0) {
    outputColumn = kwMatches[0].raw;
    unit = 'kw';
  }
  return { timestampColumn, outputColumn, unit };
}

/** Check whether any non-empty timestamp sample in the chosen column lacks an explicit timezone. */
export function timestampsNeedOffset(text, timestampColumn) {
  if (!text || !timestampColumn) return false;
  try {
    const { rows } = parseCsv(text);
    const sample = rows.slice(0, 20).map((r) => String(r[timestampColumn] ?? '').trim()).filter(Boolean);
    if (!sample.length) return false;
    return sample.some((v) => !tzSuffixRegex.test(v));
  } catch {
    return false;
  }
}

function parseMappedTimestamp(raw, utcOffset, label) {
  const s = String(raw ?? '').trim();
  assert(s.length > 0, `${label} timestamp is blank`);
  if (tzSuffixRegex.test(s)) {
    // Normalize space separator or +/-HHMM to ISO 8601 before canonicalTimestamp
    const normalized = s.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    const iso = canonicalTimestamp(normalized, `${label} timestamp`);
    assert(!Number.isNaN(Date.parse(iso)), `${label} invalid timestamp`);
    return iso;
  }
  const m = localDtRegex.exec(s);
  assert(
    m,
    `${label} timestamp "${s}" must use YYYY-MM-DD [HH:mm[:ss]] (or ISO 8601 with Z / ±HH:MM); ambiguous date formats are rejected`,
  );
  const o = offsetRegex.exec(String(utcOffset ?? '').trim());
  assert(o, 'timestamps have no timezone; enter an explicit fixed UTC offset (e.g. +08:00)');
  const offsetMinutes = Number(o[2]) * 60 + Number(o[3]);
  assert(offsetMinutes <= 14 * 60 && Number(o[3]) < 60, 'invalid UTC offset');
  const hour = m[4] ?? '00';
  const minute = m[5] ?? '00';
  const sec = m[6] ?? '00';
  const iso = canonicalTimestamp(`${m[1]}-${m[2]}-${m[3]}T${hour}:${minute}:${sec}${o[1]}${o[2]}:${o[3]}`, `${label} timestamp`);
  assert(!Number.isNaN(Date.parse(iso)), `${label} invalid calendar date`);
  return iso;
}

function medianPositive(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export async function assessMappedGenerationCsv({
  text,
  capacityKw,
  timestampColumn,
  outputColumn,
  unit,
  utcOffset = '',
  filename = 'mapped_generation.csv',
  evaluatedAt = '2026-10-20T00:00:00Z',
} = {}) {
  assert(typeof text === 'string' && text.length > 0, 'source CSV required');
  const size = new TextEncoder().encode(text).length;
  assert(size <= 5_000_000, 'browser file limit is 5 MB');
  const { headers, rows } = parseCsv(text);
  assert(rows.length >= 2 && rows.length <= 40000, 'CSV must contain between 2 and 40,000 rows');
  assert(headers.includes(timestampColumn), `timestamp column "${timestampColumn}" not found in CSV`);
  assert(headers.includes(outputColumn), `output column "${outputColumn}" not found in CSV`);
  assert(timestampColumn !== outputColumn, 'timestamp and output columns must be different');
  assert(unit === 'kwh' || unit === 'kw', 'choose whether the output column is in kWh or kW');
  const capacity = Number(capacityKw);
  assert(Number.isFinite(capacity) && capacity > 0 && capacity <= 1_000_000, 'declare a positive system capacity in kW (at most 1,000,000)');
  assert(typeof filename === 'string' && filename.length <= 200, 'invalid filename');

  const parsed = [];
  for (let i = 0; i < rows.length; i += 1) {
    const label = `row ${i + 2}`;
    const startIso = parseMappedTimestamp(rows[i][timestampColumn], utcOffset, label);
    const startMs = Date.parse(startIso);
    if (i > 0) assert(startMs > parsed[i - 1].startMs, `${label} timestamps must be strictly increasing`);
    const rawVal = String(rows[i][outputColumn] ?? '').trim();
    assert(rawVal !== '', `${label} ${outputColumn} must not be blank`);
    const val = Number(rawVal);
    assert(Number.isFinite(val) && val >= 0, `${label} ${outputColumn} must be a non-negative finite number`);
    parsed.push({ startIso, startMs, val, label });
  }

  const diffs = [];
  for (let i = 1; i < parsed.length; i += 1) diffs.push(parsed[i].startMs - parsed[i - 1].startMs);
  const stepMs = medianPositive(diffs);
  assert(stepMs >= 60_000 && stepMs <= 86_400_000, 'interval cadence must be between 1 minute and 24 hours');

  let gapCount = 0;
  const intervals = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const cur = parsed[i];
    const nextDiff = i + 1 < parsed.length ? parsed[i + 1].startMs - cur.startMs : stepMs;
    if (nextDiff > stepMs) gapCount += 1;
    const durMs = Math.min(nextDiff, stepMs);
    const durHours = durMs / 3_600_000;
    const genKwh = unit === 'kw' ? round(cur.val * durHours) : round(cur.val);
    assert(
      genKwh <= capacity * durHours * 1.1 + 1e-9,
      `${cur.label} output (${genKwh} kWh over ${round(durHours * 60)} min) exceeds declared ${capacity} kW nameplate with 10% tolerance`,
    );
    intervals.push({
      meter_id: null,
      site_id: null,
      window_start: cur.startIso,
      window_end: new Date(cur.startMs + durMs).toISOString(),
      generation_kwh: genKwh,
      site_load_kwh: null,
      export_kwh: null,
      curtailed_kwh: 0,
      eligible_surplus_kwh: 0,
      surplus_basis: 'insufficient_surplus_basis',
      surplus_basis_ok: false,
      quality_score: null,
      source: 'unverified_user_mapped_generation_csv',
    });
  }

  const fileSha = await sha256Hex(text);
  const totalKwh = round(intervals.reduce((acc, r) => acc + r.generation_kwh, 0));
  const diagnostics = [
    {
      code: 'no_independent_export_or_site_load',
      status: 'WARNING',
      detail: 'User-mapped generation alone does not establish metered grid export or net surplus.',
    },
    ...(gapCount > 0 ? [{
      code: 'non_uniform_timestamp_gaps',
      status: 'WARNING',
      detail: `${gapCount} interval gap(s) exceeded the median cadence (${round(stepMs / 60_000)} min); each interval was bounded to the median step rather than extrapolated across gaps.`,
    }] : []),
  ];

  const normalized = {
    schema: 'solarpunk.constraint.normalized_evidence.v1',
    adapter: { id: 'mapped-generation-csv-v1', version: '1.0.0' },
    source: {
      kind: 'user_mapped_generation_only',
      source_file_sha256: fileSha,
      source_file_bytes: size,
      local_only: true,
      source_authenticated: false,
      no_site_meter_or_grid_export: true,
      mapped_columns: { timestamp: timestampColumn, output: outputColumn, unit },
    },
    intervals,
    diagnostics,
    capabilities: {
      browser_local: true,
      signed: false,
      operator_signed: false,
      external_corroboration: false,
      identity: false,
      complete_energy_balance: false,
    },
    summary: {
      interval_count: intervals.length,
      total_eligible_surplus_kwh: 0,
      blocker_count: 0,
      warning_count: diagnostics.length,
    },
  };

  const evidence = await buildEvidenceEnvelope(normalized, {
    source_label: 'Unsigned user-mapped generation CSV (not grid export)',
    public_source: false,
  });
  await verifyEvidenceEnvelopeHash(evidence);
  const provenance = classifyProvenance(evidence, {});
  assert(provenance.level === 'L0', 'user-mapped source must stay L0');

  const caseId = `MAPPED-GEN-${evidence.evidence_hash.slice(0, 16)}`;
  const context = await buildContextManifest({
    context_id: `resource:${caseId}:nameplate`,
    context_type: 'resource_model',
    label: 'Unverified declared nameplate screening bound',
    source: { provider: 'user declaration', source_kind: 'nameplate_physical_upper_bound', formula: 'capacity_kw * 24 * 365' },
    spatial_identity: null,
    temporal_semantics: { kind: 'PHYSICAL_UPPER_BOUND', observed_case_window: false, expected_generation_model: false },
    values: { annual_ac_kwh: capacity * 24 * 365, system_capacity_kw: capacity },
    boundary: 'Nameplate capacity is user-declared, not independently inspected.',
  });

  const caseManifest = {
    schema: 'solarpunk.constraint.case_manifest.v1',
    case_id: caseId,
    subject: 'Unsigned user-mapped generation CSV, no grid export or site load',
    case_type: 'energy_site',
    spatial_identity: null,
    measurement_window: { start: intervals[0].window_start, end: intervals.at(-1).window_end },
    evidence_refs: [evidence.evidence_hash],
    context_refs: [context.context_id],
    default_policy_ref: { id: E7_POLICIES[1], version: '1.0.0' },
    boundaries: [
      'Column mapping, units, and nameplate capacity were declared locally and not independently verified.',
      'Generation alone does not prove grid export or eligible surplus.',
      'No legal energy issuance, certificate, or financial settlement is established.',
    ],
  };

  const policies = [];
  const decisions = [];
  for (const id of E7_POLICIES) {
    const decision = await evaluateCaseDecision({
      caseManifest,
      evidenceByHash: { [evidence.evidence_hash]: evidence },
      contextsById: { [context.context_id]: context },
      provenance,
      policy: casePolicyById(id),
    });
    assert(decision.decision === 'BLOCKED' && decision.capacity.admitted_maximum === 0, 'generation-only source must remain BLOCKED');
    const receipt = buildDecisionReceipt({
      decision,
      evaluated_at: evaluatedAt,
      runtime: { package: '@solarpunk/constraint-core', package_version: '0.1.0-alpha.1', source_revision: 'mapped-generation.v1' },
      data_boundary: 'Unsigned user-mapped generation CSV; absent grid-export meter and site load.',
      raw_evidence_included: false,
    });
    policies.push({
      policy: id,
      result: decision.decision,
      admitted_maximum_kwh: 0,
      blocking_rules: decision.admission.blocking_rules,
      decision_id: decision.decision_id,
      receipt,
    });
    decisions.push({ policy: id, decision, receipt });
  }

  return {
    schema: E7_SCHEMA,
    source_type: 'BROWSER_LOCAL_MAPPED_GENERATION_CSV',
    case_id: caseId,
    title: 'User-mapped solar generation CSV — export and load not available',
    question: 'What does this generation file show, and can it support an export or surplus claim without utility meter evidence?',
    source_record: {
      filename: filename.split(/[/\\]/).pop(),
      original_file_sha256: fileSha,
      evidence_hash: evidence.evidence_hash,
      evidence_intervals: rows.length,
      source_type: 'UNAUTHENTICATED_USER_MAPPED_GENERATION',
      observation: `User-mapped columns: "${timestampColumn}" (time) and "${outputColumn}" (${unit === 'kw' ? 'average kW' : 'kWh per interval'}), median cadence ${round(stepMs / 60_000)} min.`,
      source_bytes_independently_authenticated: false,
      signed_operator_proven: false,
      original_eligible_surplus_kwh: 0,
    },
    support: [
      {
        label: `Source-labeled gross generation from mapped column (${outputColumn})`,
        value: totalKwh,
        unit: 'kWh',
        kind: 'MAPPED_GENERATION_ESTIMATE_NOT_GRID_EXPORT',
      },
    ],
    not_established: [
      'Net surplus and grid export are UNKNOWN; generation alone cannot be treated as grid export.',
      'Column semantics, units, timestamps, site identity, and meter custody were user-declared and not independently authenticated.',
    ],
    next_evidence: [
      'Utility or independent revenue-meter statement for the same period',
      'Measured site consumption or directional grid-export intervals',
      'Signed issuer attestation or attested meter record before any issuance',
    ],
    model_validation: 'PRODUCTION_ONLY_NO_SURPLUS_BASIS',
    input_integrity_screen: {
      schema: 'policylab.mapped_generation_context.v1',
      rows_checked: rows.length,
      nominal_capacity_kw: capacity,
      cadence_minutes: round(stepMs / 60_000),
      non_uniform_gaps: gapCount,
      mapped_columns: { timestamp: timestampColumn, output: outputColumn, unit },
      source_assurance: 'L0_NOT_AUTHENTICATED',
    },
    provenance_level: 'L0',
    policies,
    decision_summary: 'All 3 policies block because generation alone has zero eligible surplus basis.',
    reproduction: {
      policy_core_replay_passed: true,
      envelope_and_model_context_hashes_verified: true,
      original_csv_sha256: fileSha,
    },
    original_objects: {
      evidence,
      contexts: [context],
      case_manifest: caseManifest,
      provenance,
      policy_decisions: decisions,
    },
    boundary: 'Unsigned user-mapped generation file. No grid export, site ownership, certificate issuance, or financial claim is established.',
  };
}
