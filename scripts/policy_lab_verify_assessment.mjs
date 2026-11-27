#!/usr/bin/env node
// Policy Lab: independently re-check an assessment folder.
//
//   node scripts/policy_lab_verify_assessment.mjs --dir out/mine
//
// For the second party. Given the folder written by policy_lab_assess.mjs, this
// re-derives the decision from the stored evidence, case, context, provenance and
// policy, then rebuilds the summary, receipt and in-toto statement from that
// decision and compares them with what the folder holds. It needs no access to the
// original CSV.
//
// What a PASS means: the folder is internally consistent, and the decision follows
// from the inputs it contains. What it does not mean:
//   - the data is true;
//   - the inputs are the ones the author started from. Someone who edits the
//     evidence, case or policy AND regenerates the hashes produces a folder that
//     passes. To close that gap, pin what you were promised out of band:
//       --expect-evidence-hash <sha256>   the evidence hash you were told
//       --expect-policy-hash <sha256>     the policy hash you were told
//     or compare source_file.sha256 in assessment.json against the CSV you hold.

import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  buildDecisionReceipt,
  casePolicyById,
  casePolicyManifestBody,
  evaluateCaseDecision,
  hashCasePolicyManifest,
  stableStringify,
  verifyEvidenceEnvelopeHash,
} from '../packages/constraint-core/src/workbench.js';
import { buildStatement } from './lib/policy_lab_attestation.mjs';
import {validateE10NormalizedEvidence} from '../packages/constraint-core/src/evidence-integrity.js';

const USAGE = `Policy Lab verify assessment

Usage:
  node scripts/policy_lab_verify_assessment.mjs --dir <assessment folder> [options]

Options:
  --expect-evidence-hash <sha256>  Fail unless the evidence hash is this value.
  --expect-policy-hash <sha256>    Fail unless the policy manifest hash is this value.
  --json                           Machine-readable output.

Exit status: 0 all checks pass, 1 a check failed, 2 usage error.
`;

const REQUIRED = ['assessment.json', 'decision.json', 'receipt.json', 'evidence-envelope.json', 'policy.json', 'case.json', 'contexts.json', 'provenance.json', 'attestation.intoto.json'];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => stableStringify(a) === stableStringify(b);

function option(argv, name) {
  const index = argv.indexOf(name);
  if (index < 0) return null;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help')) { process.stdout.write(USAGE); return; }
  let dir = null;
  let expectEvidence = null;
  let expectPolicy = null;
  try {
    dir = option(argv, '--dir');
    expectEvidence = option(argv, '--expect-evidence-hash');
    expectPolicy = option(argv, '--expect-policy-hash');
  } catch (error) {
    process.stderr.write(`${USAGE}\nerror: ${error.message}\n`);
    process.exitCode = 2;
    return;
  }
  if (!dir) {
    process.stderr.write(`${USAGE}\nerror: --dir is required\n`);
    process.exitCode = 2;
    return;
  }
  const asJson = argv.includes('--json');
  const root = path.resolve(dir);
  const checks = [];
  const record = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
  // Every check runs inside this wrapper so a malformed file becomes a FAIL row, not a crash.
  const attempt = async (name, fn) => {
    try {
      const result = await fn();
      if (result === true) record(name, true);
      else if (result && typeof result === 'object') record(name, result.pass, result.detail);
      else record(name, false);
    } catch (error) {
      record(name, false, error.message);
    }
  };

  const loaded = {};
  let missing = false;
  for (const file of REQUIRED) {
    try {
      loaded[file] = JSON.parse(await readFile(path.join(root, file), 'utf8'));
    } catch (error) {
      missing = true;
      record(`read ${file}`, false, error.code === 'ENOENT' ? 'file is missing' : `not valid JSON: ${error.message}`);
    }
  }
  const optional = async (file) => readFile(path.join(root, file)).catch(() => null);

  if (!missing) {
    const assessment = loaded['assessment.json'];
    const stored = loaded['decision.json'];
    const envelope = loaded['evidence-envelope.json'];
    const receipt = loaded['receipt.json'];
    const statement = loaded['attestation.intoto.json'];
    const caseManifest = loaded['case.json'];
    const provenance = loaded['provenance.json'];
    let policy = null;
    let recomputed = null;

    await attempt('evidence envelope hash matches its contents', async () => { await verifyEvidenceEnvelopeHash(envelope); return true; });
    const envelopeBytes = await optional('evidence-envelope.json');
    await attempt('evidence file bytes match the attestation subject', async () => statement.subject?.[1]?.digest?.sha256 === sha256(envelopeBytes));
    await attempt('evidence hash named by the case is the envelope hash', async () => caseManifest.evidence_refs?.length === 1 && caseManifest.evidence_refs[0] === envelope.evidence_hash);

    let envelopeWindow = null;
    await attempt('case measurement window equals the evidence window', async () => {
      let first = Infinity;
      let last = -Infinity;
      for (const iv of envelope.intervals) {
        first = Math.min(first, Date.parse(iv.window_start));
        last = Math.max(last, Date.parse(iv.window_end));
      }
      envelopeWindow = { start: new Date(first).toISOString(), end: new Date(last).toISOString() };
      return same(caseManifest.measurement_window, envelopeWindow);
    });

    await attempt('assurance is L0 and no operator context is asserted', async () => provenance.level === 'L0'
      && provenance.trusted_operator_context === false
      && assessment.assurance?.actual_level === 'L0');

    await attempt('policy file is a valid manifest', async () => { policy = casePolicyManifestBody(loaded['policy.json']); return true; });
    if (policy) {
      await attempt('policy hash matches the assessment', async () => {
        const hash = await hashCasePolicyManifest(policy);
        return { pass: hash === assessment.policy?.manifest_hash, detail: hash };
      });
      await attempt('a built-in policy id carries the built-in contents', async () => {
        const builtIn = casePolicyById(policy.id);
        if (!builtIn) return true;
        return await hashCasePolicyManifest(builtIn) === await hashCasePolicyManifest(policy);
      });
      await attempt('case names the policy that was applied', async () => caseManifest.default_policy_ref?.id === policy.id
        && caseManifest.default_policy_ref?.version === policy.version);
      if (expectPolicy) {
        await attempt('policy hash equals the pinned value', async () => await hashCasePolicyManifest(policy) === expectPolicy.toLowerCase());
      }
    }
    if (expectEvidence) {
      await attempt('evidence hash equals the pinned value', async () => envelope.evidence_hash === expectEvidence.toLowerCase());
    }

    let contextsById = null;
    await attempt('contexts are well formed and nameplate bounds are consistent', async () => {
      const list = loaded['contexts.json'];
      if (!Array.isArray(list)) throw new Error('contexts.json must be an array');
      contextsById = Object.fromEntries(list.map((c) => [c.context_id, c]));
      for (const c of list) {
        if (c.source?.source_kind === 'nameplate_physical_upper_bound') {
          const { annual_ac_kwh: annual, system_capacity_kw: kw } = c.values || {};
          if (!(Number.isFinite(annual) && Number.isFinite(kw) && Math.abs(annual - kw * 24 * 365) < 1e-6)) {
            return { pass: false, detail: `context ${c.context_id} annual_ac_kwh is not capacity x 24 x 365` };
          }
        }
      }
      return same([...caseManifest.context_refs].sort(), Object.keys(contextsById).sort());
    });

    // Recheck even legacy bundles that predate the E18 screening metadata.
    // This ensures an old internally reproducible but implausible bundle FAILS
    // the modern verifier. Missing capacity context is a failure, not a bypass.
    await attempt('stored evidence passes shared E10 physical integrity and matches screen when present',async()=>{
      const capacities=Object.values(contextsById||{}).filter(c=>c.source?.source_kind==='nameplate_physical_upper_bound')
        .map(c=>c.values?.system_capacity_kw);
      if(capacities.length!==1)throw Error('expected exactly one declared nameplate resource context');
      const actual=validateE10NormalizedEvidence({intervals:envelope.intervals,capacityKw:capacities[0]});
      return !assessment.input_integrity_screen||same(actual,assessment.input_integrity_screen);
    });

    if (policy && contextsById) {
      await attempt('decision re-derived from the stored inputs is identical', async () => {
        recomputed = await evaluateCaseDecision({
          caseManifest,
          evidenceByHash: { [envelope.evidence_hash]: envelope },
          contextsById,
          provenance,
          policy,
        });
        return { pass: recomputed.decision_id === stored.decision_id && same(recomputed, stored), detail: `recomputed ${recomputed.decision_id}` };
      });
    }

    if (recomputed) {
      const expectedSummary = {
        ...assessment,
        case_id: caseManifest.case_id,
        policy: { id: policy.id, version: policy.version, manifest_hash: await hashCasePolicyManifest(policy) },
        assurance: { ...assessment.assurance, actual_level: provenance.level },
        evidence: { ...assessment.evidence, evidence_hash: envelope.evidence_hash, eligible_surplus_kwh: envelope.summary.total_eligible_surplus_kwh },
        decision: {
          ...assessment.decision,
          result: recomputed.decision,
          decision_id: recomputed.decision_id,
          admitted_maximum: recomputed.capacity.admitted_maximum,
          unit: recomputed.capacity.unit,
          blocking_rules: recomputed.admission.blocking_rules,
          binding_constraints: recomputed.capacity.binding_constraints,
        },
      };

      await attempt('assessment summary agrees with the re-derived decision and evidence', async () => same(assessment, expectedSummary)
        && assessment.window?.intervals === envelope.summary.interval_count
        && same({ start: assessment.window?.start, end: assessment.window?.end }, envelopeWindow));

      await attempt('receipt agrees with the decision and carries no raw evidence', async () => {
        const expected = buildDecisionReceipt({
          decision: recomputed,
          evaluated_at: receipt.evaluated_at,
          runtime: receipt.runtime,
          data_boundary: receipt.data_boundary,
          raw_evidence_included: false,
        });
        return same(expected, receipt) && receipt.evidence.every((item) => item.raw_included === false);
      });

      await attempt('attestation equals the statement rebuilt from the re-derived decision', async () => {
        const expected = buildStatement({ summary: expectedSummary, receipt, envelopeFileSha256: sha256(envelopeBytes) });
        return { pass: same(expected, statement) && statement.signatures === undefined, detail: 'any added, removed or edited field fails' };
      });

      await attempt('report headline and identifiers match the decision', async () => {
        const report = (await optional('report.md'))?.toString('utf8');
        if (report == null) return { pass: false, detail: 'report.md is missing' };
        const headline = recomputed.decision === 'ADMIT_WITH_LIMIT'
          ? `**Admitted, up to ${recomputed.capacity.admitted_maximum} ${recomputed.capacity.unit}.**`
          : '**Blocked.**';
        const other = recomputed.decision === 'ADMIT_WITH_LIMIT' ? '**Blocked.**' : '**Admitted, up to';
        return report.includes(headline) && !report.includes(other)
          && report.includes(recomputed.decision_id)
          && report.includes(envelope.evidence_hash)
          && report.includes(await hashCasePolicyManifest(policy));
      });

      await attempt('settlement file matches the decision, or is correctly absent', async () => {
        const file = await optional('settlement.json');
        if (!assessment.settlement) return file === null ? true : { pass: false, detail: 'settlement.json exists but the assessment records no settlement' };
        if (file === null) return { pass: false, detail: 'assessment records a settlement but settlement.json is missing' };
        const body = JSON.parse(file.toString('utf8'));
        const { claim_id: claimId, ...rest } = body;
        return same(rest, assessment.settlement)
          && typeof claimId === 'string'
          && rest.outstanding_claim_quantity === recomputed.capacity.admitted_maximum
          && Math.abs(rest.covered_quantity + rest.shortfall_quantity - rest.outstanding_claim_quantity) < 1e-6;
      });
    }
  }

  const failed = checks.filter((c) => !c.pass);
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ folder: root, pass: failed.length === 0, checks }, null, 2)}\n`);
  } else {
    for (const c of checks) process.stdout.write(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}${c.pass || !c.detail ? '' : `: ${c.detail}`}\n`);
    process.stdout.write(failed.length
      ? `\n${failed.length} check(s) failed. Do not rely on this folder.\n`
      : `\nAll checks passed. The decision follows from the inputs stored in this folder.\nThis does not show the data is true, and it does not show the inputs are the author's originals unless you pinned them (--expect-evidence-hash, --expect-policy-hash).\n`);
  }
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((error) => {
  process.stderr.write(`error: ${error.message}\n`);
  process.exitCode = 1;
});
