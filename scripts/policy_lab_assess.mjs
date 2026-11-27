#!/usr/bin/env node
// Policy Lab: assess your own interval data.
//
//   node scripts/policy_lab_assess.mjs --csv data.csv --capacity-kw 5 --out out/
//
// Takes an interval CSV (generation/load/export in kWh), runs it through the same
// deterministic engine the public workbench uses, and writes a decision, a receipt
// and a plain-language report. Needs only Node 22 (the tested version).
//
// Your data is classified at L0. Policy Lab does not accept a self-declared
// assurance level. The "ladder" in the report shows what the declared policies
// WOULD do at higher levels, so you can see what evidence would change the result.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUILTIN_CASE_POLICIES,
  buildDecisionReceipt,
  buildEvidenceEnvelope,
  casePolicyById,
  casePolicyManifestBody,
  classifyProvenance,
  createDecisionClaimManifest,
  evaluateCaseDecision,
  evaluateSettlement,
  hashCaseManifest,
  hashCasePolicyManifest,
  makeIssuedClaim,
  normalizeGenericCsv,
  stableStringify,
  verifyEvidenceEnvelopeHash,
} from '../packages/constraint-core/src/workbench.js';
import { buildContextManifest } from '../packages/constraint-core/src/context.js';
import { GENERIC_FIELD_ALIASES, autoMapColumns, parseCsv } from '../packages/constraint-core/src/csv.js';
import {validateE10CsvInput,validateE10NormalizedEvidence} from '../packages/constraint-core/src/evidence-integrity.js';
import { buildStatement } from './lib/policy_lab_attestation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4'];
const LEVEL_CONTEXT = {
  L0: {},
  L1: { real_operator_source: true, operator_signed: true },
  L2: { real_operator_source: true, signed: true, live_gateway: true },
  L3: { real_operator_source: true, signed: true, revenue_grade: true, gateway_custody: true },
  L4: { real_operator_source: true, signed: true, revenue_grade: true, gateway_custody: true, external_corroboration: true },
};
const USAGE = `Policy Lab assess

Usage:
  node scripts/policy_lab_assess.mjs --csv <file> --out <dir> [options]

Required:
  --csv <file>              Interval CSV. Needs a timestamp column and either
                            export_kwh or generation_kwh + site_load_kwh.
  --out <dir>               Directory for the results (created if missing).

Options:
  --capacity-kw <number>    Positive nameplate capacity (kW). Required for all
                            physically screened energy CSV assessments.
  --policy <id>             LAB-CASE-OPEN-004 (default), ENERGY-CASE-PILOT-005,
                            ENERGY-CASE-STRICT-006.
  --policy-file <file>      Your own policy manifest (JSON). See examples/policies/.
  --map k=v,k=v             Column mapping, e.g. timestamp=ts,generation_kwh=pv.
                            Fields: ${Object.keys(GENERIC_FIELD_ALIASES).join(', ')}.
  --assume-utc-offset <o>   Offset such as +10:00, used when timestamps carry no
                            zone. Recorded in the report.
  --interval-minutes <n>    Interval length if the CSV has no window_end column.
                            Inferred from timestamp spacing when omitted.
  --settlement-fraction <f> Stress test: settlement capacity as a fraction of the
                            admitted quantity (for example 0.4).
  --case-id <id>            Label for the case. Defaults to LOCAL-<evidence hash>.
  --label <text>            Free-text name shown in the report.
  --help                    Show this text.
`;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) throw new Error(`unexpected argument: ${item}`);
    const body = item.slice(2);
    const eq = body.indexOf('=');
    if (eq >= 0) args[body.slice(0, eq)] = body.slice(eq + 1);
    else if (body === 'help') args.help = true;
    else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`--${body} needs a value`);
      args[body] = next;
      i += 1;
    }
  }
  return args;
}

const csvEscape = (value) => {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const jsonText = (value) => `${JSON.stringify(value, null, 2)}\n`;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function parseMap(text) {
  const map = {};
  for (const part of String(text).split(',').filter(Boolean)) {
    const [key, ...rest] = part.split('=');
    const value = rest.join('=');
    if (!key || !value || !(key in GENERIC_FIELD_ALIASES)) {
      throw new Error(`--map entry "${part}" is not field=column with a field from: ${Object.keys(GENERIC_FIELD_ALIASES).join(', ')}`);
    }
    map[key] = value;
  }
  return map;
}

function hasZone(text) {
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(String(text).replace(/\s+/g, ''));
}

// Prepares the CSV the engine will see: applies a declared time-zone offset where
// timestamps have none and fills window_end. Every change is returned so the report
// can state it.
function prepareCsv(csvText, mapping, options) {
  const { headers, rows } = parseCsv(csvText);
  const map = { ...autoMapColumns(headers), ...mapping };
  const notes = [];
  if (!map.timestamp) {
    throw new Error(`no timestamp column found. Columns are: ${headers.join(', ')}. Use --map timestamp=<column>.`);
  }
  if (!map.export_kwh && !(map.generation_kwh && map.site_load_kwh)) {
    throw new Error(`need export_kwh, or generation_kwh and site_load_kwh. Columns are: ${headers.join(', ')}. Use --map to point at them.`);
  }
  // Values the reader would silently drop are refused here instead, so a typo such as
  // "E" or "85%" in a quality column cannot quietly count as an unscored interval.
  const numericColumns = ['generation_kwh', 'site_load_kwh', 'export_kwh', 'curtailed_kwh', 'cumulative_kwh', 'quality_score']
    .filter((field) => map[field]);
  const unreadable = [];
  for (const [index, row] of rows.entries()) {
    for (const field of numericColumns) {
      const cell = String(row[map[field]] ?? '').trim();
      if (cell !== '' && !Number.isFinite(Number(cell))) {
        unreadable.push(`row ${index + 2}, column "${map[field]}": "${cell}" is not a number`);
      }
    }
  }
  if (unreadable.length) {
    throw new Error(`${unreadable.length} value(s) are not numbers. First: ${unreadable.slice(0, 5).join('; ')}. Leave a cell empty if the value is missing.`);
  }

  const offset = options.offset;
  const zoneColumns = [map.timestamp, ...(map.window_end ? [map.window_end] : [])];
  let unzoned = 0;
  let firstUnzoned = null;
  for (const row of rows) {
    for (const column of zoneColumns) {
      const cell = String(row[column] ?? '').trim();
      if (cell && !hasZone(cell)) {
        unzoned += 1;
        firstUnzoned ??= cell;
      }
    }
  }
  if (unzoned > 0 && !offset) {
    throw new Error(`${unzoned} timestamp(s) have no time zone (first: "${firstUnzoned}"). Add Z or an offset to the data, or pass --assume-utc-offset +HH:MM so the choice is recorded.`);
  }
  const withZone = (value) => {
    const text = String(value ?? '').trim();
    if (!text || hasZone(text)) return text;
    return `${text.replace(' ', 'T')}${offset}`;
  };
  if (unzoned > 0) notes.push(`${unzoned} timestamp(s) had no time zone; treated as UTC${offset} as instructed. A single fixed offset is wrong across a daylight-saving change: use per-row offsets in the data instead.`);

  const startKey = map.timestamp;
  let endKey = map.window_end;
  const out = rows.map((row) => ({ ...row, [startKey]: withZone(row[startKey]), ...(endKey ? { [endKey]: withZone(row[endKey]) } : {}) }));

  if (!endKey) {
    let minutes = options.intervalMinutes;
    if (minutes == null) {
      const times = out.map((row) => Date.parse(row[startKey])).filter(Number.isFinite).sort((a, b) => a - b);
      const gaps = [];
      for (let i = 1; i < times.length; i += 1) if (times[i] > times[i - 1]) gaps.push((times[i] - times[i - 1]) / 60000);
      gaps.sort((a, b) => a - b);
      minutes = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
      if (!minutes) throw new Error('could not infer the interval length; pass --interval-minutes.');
      notes.push(`no window_end column; interval length inferred as ${minutes} minutes from timestamp spacing (override with --interval-minutes).`);
    } else {
      notes.push(`no window_end column; interval length set to ${minutes} minutes as instructed.`);
    }
    endKey = 'window_end';
    for (const row of out) {
      const start = Date.parse(row[startKey]);
      row[endKey] = Number.isFinite(start) ? new Date(start + minutes * 60000).toISOString() : '';
    }
    map.window_end = endKey;
  }

  const outHeaders = headers.includes(endKey) ? headers : [...headers, endKey];
  const text = [outHeaders.join(','), ...out.map((row) => outHeaders.map((h) => csvEscape(row[h])).join(','))].join('\n');
  return { csv: `${text}\n`, mapping: map, notes };
}

async function loadPolicy(args) {
  if (args['policy-file']) {
    const text = await readFile(path.resolve(args['policy-file']), 'utf8').catch(() => {
      throw new Error(`cannot read policy file ${args['policy-file']}`);
    });
    const policy = casePolicyManifestBody(JSON.parse(text));
    const builtIn = casePolicyById(policy.id);
    if (builtIn && await hashCasePolicyManifest(builtIn) !== await hashCasePolicyManifest(policy)) {
      throw new Error(`policy file uses the id of built-in ${policy.id} but its contents differ. Give your policy its own id so a report cannot be mistaken for the built-in.`);
    }
    return policy;
  }
  const id = args.policy || 'LAB-CASE-OPEN-004';
  const policy = casePolicyById(id);
  if (!policy) throw new Error(`unknown policy ${id}. Built-in: ${BUILTIN_CASE_POLICIES.map((p) => p.id).join(', ')}.`);
  return policy;
}

function sourceRevision() {
  try {
    const run = (...gitArgs) => execFileSync('git', gitArgs, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const head = run('rev-parse', 'HEAD');
    return run('status', '--porcelain', '--untracked-files=no') ? `${head}+uncommitted-changes` : head;
  } catch {
    return 'unknown';
  }
}

const decisionLine = (d) => (d.decision === 'ADMIT_WITH_LIMIT'
  ? `admit up to ${d.capacity.admitted_maximum} ${d.capacity.unit}`
  : `blocked (${d.admission.blocking_rules.join(', ')})`);

async function envelopeFor(normalizedBase, capabilities, label) {
  const normalized = {
    ...normalizedBase,
    capabilities: { ...normalizedBase.capabilities, ...capabilities },
  };
  return buildEvidenceEnvelope(normalized, { source_label: label, public_source: false });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (!args.csv || !args.out) {
    process.stderr.write(`${USAGE}\nerror: --csv and --out are required\n`);
    process.exitCode = 2;
    return;
  }

  const csvPath = path.resolve(args.csv);
  const csvBytes = await readFile(csvPath).catch(() => {
    throw new Error(`cannot read ${csvPath}`);
  });
  const policy = await loadPolicy(args);
  const needsCapacity = policy.quantity_rules.some((rule) => rule.calculator_id === 'RESOURCE_CONTEXT_CAPACITY');
  const capacityKw = args['capacity-kw'] == null ? null : Number(args['capacity-kw']);
  if (capacityKw != null && !(Number.isFinite(capacityKw) && capacityKw > 0)) throw new Error('--capacity-kw must be a positive number');
  if (needsCapacity && capacityKw == null) {
    throw new Error(`policy ${policy.id} caps the claim by a physical upper bound, so it needs --capacity-kw (nameplate kW of the system).`);
  }
  const intervalMinutes = args['interval-minutes'] == null ? null : Number(args['interval-minutes']);
  if (intervalMinutes != null && !(Number.isFinite(intervalMinutes) && intervalMinutes > 0)) throw new Error('--interval-minutes must be a positive number');
  if (args['assume-utc-offset'] && !/^[+-]\d{2}:\d{2}$/.test(args['assume-utc-offset'])) throw new Error('--assume-utc-offset must look like +10:00');
  const settlementFraction = args['settlement-fraction'] == null ? null : Number(args['settlement-fraction']);
  if (settlementFraction != null && !(Number.isFinite(settlementFraction) && settlementFraction >= 0)) throw new Error('--settlement-fraction must be a non-negative number');

  const prepared = prepareCsv(csvBytes.toString('utf8'), args.map ? parseMap(args.map) : {}, {
    offset: args['assume-utc-offset'] || null,
    intervalMinutes,
  });

  // E18: same E10 physical plausibility screen as the browser BEFORE policy
  // execution, source-hash construction, receipts or output creation.
  // Validate the already prepared time-zoned/intervalized data (including explicit
  // --map aliases); retain the original file SHA-256 and documented preparation.
  // No skip/bypass flag is provided for a paid or custom-policy workflow.
  if (capacityKw == null) {
    throw new Error('--capacity-kw is required for the shared physical evidence integrity gate, even for a custom policy.');
  }
  const screened = parseCsv(prepared.csv);
  const inputIntegrity=validateE10CsvInput({headers:screened.headers,rows:screened.rows,
    mapping:prepared.mapping,capacityKw});
  const normalized = normalizeGenericCsv(prepared.csv, prepared.mapping);
  if (normalized.intervals.length !== screened.rows.length ||
      normalized.diagnostics.some(d=>d.status==='BLOCK'||d.status==='ERROR')) {
    throw new Error('E18 evidence integrity: normalized rows were dropped or blocking diagnostic present; revise the source.');
  }
  const storedIntegrity=validateE10NormalizedEvidence({intervals:normalized.intervals,capacityKw});
  if (storedIntegrity.rows_checked!==inputIntegrity.rows_checked ||
      storedIntegrity.source_channels!==inputIntegrity.source_channels) {
    throw new Error('E18 evidence integrity: normalized intervals differ from screened source in count or channel identity');
  }
  normalized.source = {
    kind: 'user_supplied_interval_csv',
    local_only: true,
    source_file_sha256: sha256(csvBytes),
    source_file_bytes: csvBytes.length,
  };
  normalized.capabilities = {
    ...normalized.capabilities,
    signed: false,
    operator_signed: false,
    cryptographically_verified: false,
    external_corroboration: false,
  };

  const actualEnvelope = await envelopeFor(normalized, {}, args.label || path.basename(csvPath));
  await verifyEvidenceEnvelopeHash(actualEnvelope);
  const caseId = args['case-id'] || `LOCAL-${actualEnvelope.evidence_hash.slice(0, 12)}`;

  const contexts = {};
  if (capacityKw != null) {
    const context = await buildContextManifest({
      schema: 'solarpunk.constraint.context_manifest.v1',
      context_id: `resource:${caseId}:nameplate-upper-bound-v1`,
      context_type: 'resource_model',
      label: 'Declared nameplate physical upper bound',
      source: {
        provider: 'user declaration',
        source_kind: 'nameplate_physical_upper_bound',
        input: '--capacity-kw',
        formula: 'capacity_kw * 24 * 365',
      },
      spatial_identity: null,
      temporal_semantics: { kind: 'PHYSICAL_UPPER_BOUND', observed_case_window: false, expected_generation_model: false },
      values: { annual_ac_kwh: capacityKw * 24 * 365, system_capacity_kw: capacityKw },
      boundary: 'Transparent non-predictive nameplate upper bound declared by the user. It is not expected or observed generation.',
    });
    contexts[context.context_id] = context;
  }

  let firstStart = Infinity;
  let lastEnd = -Infinity;
  for (const iv of actualEnvelope.intervals) {
    firstStart = Math.min(firstStart, Date.parse(iv.window_start));
    lastEnd = Math.max(lastEnd, Date.parse(iv.window_end));
  }
  const windowStart = new Date(firstStart).toISOString();
  const windowEnd = new Date(lastEnd).toISOString();
  if (!(Date.parse(windowEnd) > Date.parse(windowStart))) {
    throw new Error('the measurement window has zero length; check window_end or --interval-minutes.');
  }

  const caseFor = (envelope, policyRef) => ({
    schema: 'solarpunk.constraint.case_manifest.v1',
    case_id: caseId,
    subject: args.label || `Interval data from ${path.basename(csvPath)}`,
    case_type: 'energy_site',
    spatial_identity: null,
    measurement_window: { start: windowStart, end: windowEnd },
    evidence_refs: [envelope.evidence_hash],
    context_refs: Object.keys(contexts),
    default_policy_ref: { id: policyRef.id, version: policyRef.version },
    boundaries: [
      'User-supplied data processed locally; source custody, meter identity and operator identity are not established.',
      'Assurance is L0 because no signed, operator-attributed or corroborated source exists in this run.',
    ],
  });
  const decide = async (envelope, thePolicy, provenance) => {
    const manifest = caseFor(envelope, thePolicy);
    await hashCaseManifest(manifest);
    return {
      manifest,
      decision: await evaluateCaseDecision({
        caseManifest: manifest,
        evidenceByHash: { [envelope.evidence_hash]: envelope },
        contextsById: contexts,
        provenance,
        policy: thePolicy,
      }),
    };
  };

  const l0 = classifyProvenance(actualEnvelope, {});
  const main = await decide(actualEnvelope, policy, l0);
  const { decision } = main;

  // Reproduction: a second, independent evaluation must give the identical decision.
  const again = (await decide(actualEnvelope, policy, l0)).decision;
  const reproduced = again.decision_id === decision.decision_id;

  // Ladder: what the declared policies would do at each assurance level.
  const signedEnvelope = await envelopeFor(normalized, { signed: true, operator_signed: true }, 'what-if signed');
  const corroboratedEnvelope = await envelopeFor(normalized, { signed: true, operator_signed: true, external_corroboration: true }, 'what-if corroborated');
  const ladderPolicies = [...BUILTIN_CASE_POLICIES.map((p) => casePolicyById(p.id))];
  if (!ladderPolicies.some((p) => p.id === policy.id)) ladderPolicies.push(policy);
  const ladder = [];
  for (const p of ladderPolicies) {
    const row = { policy_id: p.id, levels: {} };
    for (const level of LEVELS) {
      const provenance = classifyProvenance(actualEnvelope, LEVEL_CONTEXT[level]);
      if (provenance.level !== level) throw new Error(`internal: what-if context for ${level} classified as ${provenance.level}`);
      const envelope = level === 'L0' ? actualEnvelope : level === 'L4' ? corroboratedEnvelope : signedEnvelope;
      try {
        const result = (await decide(envelope, p, provenance)).decision;
        row.levels[level] = {
          decision: result.decision,
          admitted_maximum: result.capacity.admitted_maximum,
          blocking_rules: result.admission.blocking_rules,
          binding_constraints: result.capacity.binding_constraints,
        };
      } catch (error) {
        row.levels[level] = { error: error.message };
      }
    }
    ladder.push(row);
  }

  let settlement = null;
  let claimId = null;
  if (settlementFraction != null && decision.decision === 'ADMIT_WITH_LIMIT' && decision.capacity.admitted_maximum > 0) {
    const claim = await createDecisionClaimManifest({ decision, subject: `${caseId} bounded research claim` });
    claimId = claim.claim_id;
    settlement = evaluateSettlement({
      claim: makeIssuedClaim(claim),
      settlement_capacity: Number((decision.capacity.admitted_maximum * settlementFraction).toFixed(6)),
    });
  }

  const receipt = buildDecisionReceipt({
    decision,
    runtime: { package: '@solarpunk/constraint-core', package_version: '0.1.0-alpha.1', source_revision: sourceRevision() },
    data_boundary: 'Local run on user-supplied data. Raw intervals are excluded from the receipt; the evidence envelope file beside it contains them.',
    raw_evidence_included: false,
  });

  const diagnostics = actualEnvelope.diagnostics || [];
  const qualityRule = policy.quantity_rules.find((rule) => rule.calculator_id === 'QUALITY_FILTERED_CAPACITY');
  const qualityThreshold = qualityRule ? Number(qualityRule.parameters.min_quality ?? 0.5) : 0.5;
  const lowQuality = actualEnvelope.intervals.filter((iv) => iv.quality_score != null && Number(iv.quality_score) < qualityThreshold);
  const summary = {
    schema: 'policylab.local_assessment.v1',
    label: args.label || null,
    case_id: caseId,
    source: { file: path.basename(csvPath), sha256: sha256(csvBytes), bytes: csvBytes.length },
    input_preparation: prepared.notes,
    input_integrity_screen:storedIntegrity,
    column_mapping: prepared.mapping,
    window: { start: windowStart, end: windowEnd, intervals: actualEnvelope.summary.interval_count },
    evidence: {
      evidence_hash: actualEnvelope.evidence_hash,
      eligible_surplus_kwh: actualEnvelope.summary.total_eligible_surplus_kwh,
      rows_rejected: diagnostics.filter((d) => d.code === 'row_rejected').length,
      diagnostics: diagnostics.map((d) => ({ code: d.code, status: d.status, detail: d.detail })),
      quality_scored_intervals: actualEnvelope.intervals.filter((iv) => iv.quality_score != null).length,
      low_quality_intervals: lowQuality.length,
      low_quality_surplus_kwh: Number(lowQuality.reduce((total, iv) => total + Number(iv.eligible_surplus_kwh || 0), 0).toFixed(6)),
      quality_threshold: qualityThreshold,
      policy_applies_quality_filter: Boolean(qualityRule) && qualityThreshold > 0,
    },
    policy: { id: policy.id, version: policy.version, manifest_hash: await hashCasePolicyManifest(policy) },
    assurance: { actual_level: l0.level, reasons: l0.reasons, missing_for_next_level: l0.missing_for_next_level },
    decision: {
      result: decision.decision,
      decision_id: decision.decision_id,
      admitted_maximum: decision.capacity.admitted_maximum,
      unit: decision.capacity.unit,
      blocking_rules: decision.admission.blocking_rules,
      binding_constraints: decision.capacity.binding_constraints,
      reproduced,
    },
    ladder,
    settlement,
    boundary: 'Research decision under declared evidence, context and policy. Not a certificate, not issuance authority, not proof the meter data is true.',
  };

  const outDir = path.resolve(args.out);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'assessment.json'), jsonText(summary));
  await writeFile(path.join(outDir, 'decision.json'), jsonText(decision));
  await writeFile(path.join(outDir, 'receipt.json'), jsonText(receipt));
  const envelopeText = jsonText(actualEnvelope);
  await writeFile(path.join(outDir, 'evidence-envelope.json'), envelopeText);
  await writeFile(path.join(outDir, 'policy.json'), jsonText(policy));
  await writeFile(path.join(outDir, 'case.json'), jsonText(main.manifest));
  await writeFile(path.join(outDir, 'contexts.json'), jsonText(Object.values(contexts)));
  await writeFile(path.join(outDir, 'provenance.json'), jsonText(l0));
  await writeFile(path.join(outDir, 'attestation.intoto.json'), jsonText(buildStatement({
    summary,
    receipt,
    envelopeFileSha256: sha256(Buffer.from(envelopeText)),
  })));
  // A re-run into the same folder must not leave a settlement from an earlier run beside new results.
  if (settlement) await writeFile(path.join(outDir, 'settlement.json'), jsonText({ claim_id: claimId, ...settlement }));
  else await rm(path.join(outDir, 'settlement.json'), { force: true });
  await writeFile(path.join(outDir, 'report.md'), renderReport({
    summary, decision, policy, ladder, settlement, caseId, settlementRequested: settlementFraction != null,
  }));

  const headline = decisionLine(decision);
  process.stdout.write(`${headline}\ndeterminism check: ${reproduced ? 'second evaluation gave the identical decision id' : 'DECISION IDS DIFFERED'}\nwritten to ${outDir}\n`);
}

function renderReport({ summary, decision, policy, ladder, settlement, caseId, settlementRequested }) {
  const lines = [];
  const d = summary.decision;
  lines.push(`# Policy Lab assessment${summary.label ? `: ${summary.label}` : ''}`, '');
  lines.push(`Case \`${caseId}\`. Policy \`${policy.id}\` v${policy.version}. Assurance **${summary.assurance.actual_level}**.`, '');

  lines.push('## Result', '');
  if (d.result === 'ADMIT_WITH_LIMIT') {
    lines.push(`**Admitted, up to ${d.admitted_maximum} ${d.unit}.** The binding limit is ${d.binding_constraints.join(' and ')}.`, '');
  } else {
    lines.push(`**Blocked.** ${d.blocking_rules.join(', ')} stopped the claim before any quantity was set.`, '');
  }
  lines.push(`Determinism check: ${d.reproduced ? 'a second evaluation in this run gave the identical decision id' : 'the decision id differed between two evaluations; treat this result as unreliable'}. To re-derive it independently from the stored inputs, run \`policy_lab_verify_assessment.mjs\`.`, '');

  lines.push('## What went in', '');
  lines.push(`- File \`${summary.source.file}\`, SHA-256 \`${summary.source.sha256}\``);
  lines.push(`- ${summary.window.intervals} intervals from ${summary.window.start} to ${summary.window.end}`);
  lines.push(`- Eligible surplus found in the data: ${summary.evidence.eligible_surplus_kwh} kWh`);
  if (summary.evidence.rows_rejected) lines.push(`- Rows rejected by the reader: ${summary.evidence.rows_rejected} (see diagnostics below)`);
  lines.push(`- Rows carrying a quality score: ${summary.evidence.quality_scored_intervals}`);
  for (const note of summary.input_preparation) lines.push(`- Preparation: ${note}`);
  lines.push('');

  lines.push('## Why', '');
  lines.push('| Rule | Kind | Status | What it says |', '|---|---|---|---|');
  for (const item of [...decision.admission.evaluations, ...decision.capacity.evaluations]) {
    const cap = item.capacity != null ? ` (${item.capacity})` : '';
    lines.push(`| ${item.calculator_id} | ${item.constraint_class === 'ADMISSION_GATE' ? 'gate' : 'ceiling'} | ${item.status}${cap} | ${item.explanation.replaceAll('|', '/')} |`);
  }
  lines.push('');
  const warned = [...decision.admission.evaluations, ...decision.capacity.evaluations].filter((e) => e.warnings?.length);
  if (warned.length) {
    lines.push('Warnings:', '');
    for (const e of warned) for (const w of e.warnings) lines.push(`- ${e.calculator_id}: ${w}`);
    lines.push('');
  }
  if (summary.input_preparation.some((n) => /treated as UTC/.test(n)) && summary.evidence.diagnostics.some((x) => x.code === 'duplicate_window')) {
    lines.push('Hint: duplicate windows appeared after a fixed offset was applied. If your data is local wall-clock time across a daylight-saving change, the repeated hour collides. Supply timestamps with their real per-row offsets instead of `--assume-utc-offset`.', '');
  }
  if (summary.evidence.diagnostics.length) {
    lines.push('Diagnostics from the data reader:', '');
    for (const diag of summary.evidence.diagnostics.slice(0, 10)) lines.push(`- ${diag.status} ${diag.code}: ${diag.detail}`);
    if (summary.evidence.diagnostics.length > 10) lines.push(`- ... and ${summary.evidence.diagnostics.length - 10} more (see assessment.json)`);
    lines.push('');
  }

  if (!summary.evidence.quality_scored_intervals) {
    lines.push('Data quality: no row carries a quality score, so no policy can tell measured values from estimated ones. If some rows are estimates or substitutes, add a `quality_score` column (0 to 1) and use a policy with `QUALITY_FILTERED_CAPACITY` (see `examples/policies/`).', '');
  } else if (summary.evidence.low_quality_intervals && !summary.evidence.policy_applies_quality_filter) {
    lines.push(`Data quality: ${summary.evidence.low_quality_intervals} interval(s) carry a quality score below ${summary.evidence.quality_threshold}, worth ${summary.evidence.low_quality_surplus_kwh} kWh of surplus. This policy ignores quality scores, so that surplus is counted at full weight. A policy with \`QUALITY_FILTERED_CAPACITY\` would exclude it (see \`examples/policies/\`).`, '');
  }

  lines.push('## What would change the result', '');
  lines.push('Your data is treated as **L0**. Policy Lab does not accept a self-declared level. This table shows what each declared policy would do at higher levels, if that evidence existed. It is a what-if, not an upgrade.', '');
  lines.push(`| Policy | ${LEVELS.join(' | ')} |`, `|---|${LEVELS.map(() => '---').join('|')}|`);
  for (const row of ladder) {
    const cells = LEVELS.map((level) => {
      const cell = row.levels[level];
      if (cell.error) return `error: ${cell.error}`.replaceAll('|', '/');
      return cell.decision === 'ADMIT_WITH_LIMIT' ? `admit ${cell.admitted_maximum}` : `blocked: ${cell.blocking_rules.join(', ')}`;
    });
    lines.push(`| ${row.policy_id} | ${cells.join(' | ')} |`);
  }
  lines.push('');
  lines.push('To reach the next level you would need:', '');
  for (const item of summary.assurance.missing_for_next_level) lines.push(`- ${item}`);
  lines.push('');

  if (!settlement && settlementRequested) {
    lines.push('## Settlement stress', '', 'Not run: a settlement fraction was given but the decision admitted no quantity to stress.', '');
  }
  if (settlement) {
    lines.push('## Settlement stress', '');
    lines.push(`If only ${settlement.settlement_capacity} of the ${settlement.outstanding_claim_quantity} admitted could be settled: **${settlement.result}**, ${settlement.covered_quantity} covered, ${settlement.shortfall_quantity} short.`, '');
  }

  lines.push('## What this does not mean', '');
  lines.push('- It is not proof the meter data is true. Custody, meter identity and operator identity are not established.');
  lines.push('- It is not a certificate or legal issuance authority, and it does not value the claim in money.');
  const haircut = policy.quantity_rules.find((rule) => rule.calculator_id === 'PROVENANCE_POLICY_CAPACITY');
  if (haircut) {
    const table = haircut.parameters.capacity_multiplier_by_level || {};
    lines.push(`- This policy's assurance multipliers (${Object.entries(table).map(([level, m]) => `${level} ${m}`).join(', ')}) are authored policy numbers, not calibrated error rates.`);
  } else {
    lines.push('- This policy applies no assurance haircut, so a higher level would not change the quantity it admits.');
  }
  lines.push('- The admitted quantity bounds a past, observed window. It is not a forecast of future delivery.');
  lines.push('');

  lines.push('## Files and privacy', '');
  lines.push('- `assessment.json` machine-readable summary; `decision.json`; `receipt.json` (no raw data); `policy.json`; `evidence-envelope.json`.');
  lines.push('- `case.json`, `contexts.json`, `provenance.json` are the inputs a second party needs to re-run the decision: `node scripts/policy_lab_verify_assessment.mjs --dir <this folder>`.');
  lines.push('- `attestation.intoto.json` an unsigned in-toto Statement (no raw data) that existing attestation tooling can sign and carry. This tool signs nothing.');
  lines.push('- `evidence-envelope.json` **contains your interval data**. Keep it private unless you intend to share it.');
  lines.push('- `report.md`, `assessment.json` and the in-toto statement carry the source file name and case id as you supplied them. Rename them first if they identify a person.');
  lines.push('- Run the same command on the same file to get the same decision id.', '');
  lines.push(`Policy hash \`${summary.policy.manifest_hash}\`. Evidence hash \`${summary.evidence.evidence_hash}\`. Decision id \`${d.decision_id}\`.`, '');
  return `${lines.join('\n')}\n`;
}

main().catch((error) => {
  process.stderr.write(`error: ${error.message}\n`);
  process.exitCode = 1;
});
