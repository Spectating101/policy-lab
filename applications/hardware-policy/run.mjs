#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { evaluateHardwarePolicy, parseJsonBytes, sha256, verifyHardwareReview } from './review.mjs';

const USAGE = `Policy Lab hardware review (finite local commands)
  node applications/hardware-policy/run.mjs review --evidence HS.json --policy policy.json --sha256 HASH --out DIR
    [--project-id ID --revision N --run-id ID] [--job-id ID --workspace DIR]
  node applications/hardware-policy/run.mjs verify --review DIR/review.json --evidence HS.json
  node applications/hardware-policy/run.mjs result --job-id ID --workspace DIR
  node applications/hardware-policy/run.mjs receipt --job-id ID --workspace DIR

Review writes review.json and report.md. Exit 0 means digital targets admitted;
2 means a retained BLOCKED review; 1 means invalid input or verification failure.
No hardware is operated, no job is enqueued in HS and no credit or payment is issued.
Use a new job ID for changed inputs or a new evaluation with changed code.
`;

export function renderHardwareReview(review) {
  const binding = review.source_binding;
  const lines = ['# HS and Policy Lab design review', '',
    `**${review.decision}** under policy ${review.policy.id} (${review.policy.version}).`, '',
    `HS project: \`${binding.project_id}\`, revision ${binding.revision}, run \`${binding.run_id}\`.`,
    `Original evidence SHA-256: \`${binding.evidence_sha256}\`.`, '',
    '| Design target | Modeled value | Required value | Result |', '|---|---:|---:|---|',
    ...review.target_results.map((row) => `| ${row.fact} | ${row.actual === null ? 'Missing' : `${row.actual} ${row.unit}`} | ${row.operator} ${row.value} ${row.unit} | ${row.passed ? 'Pass' : row.reason} |`),
    '', '## Engineering feedback', '',
    ...(review.unmet_constraints.length ? review.unmet_constraints.map((item) => `- ${item.explanation}`) : ['All declared digital targets and the archived HS engineering checks passed.']),
    '', 'Proposed HS requirement overrides (a proposal only):', '',
    '```json', JSON.stringify(review.revision_requirements, null, 2), '```', '',
    '## Evidence scope', '', review.boundary, '',
    'HS checked the stored artifacts and package before export. This consumer checks the exact export bytes, revision identity, numeric projection and declared policy. It does not rerun native CAD or authenticate physical hardware.', '',
    'The expected hash must come from the intended export. A hash proves byte identity, not the source’s independence or the truth of modeled assumptions.', '',
    `Decision ID: \`${review.assessment.decision.decision_id}\`.`, '',
  ];
  return lines.join('\n');
}

async function withStore(workspace, callback) {
  const { openJobStore } = await import('../owned-jobs/store.mjs');
  const directory = path.resolve(workspace, 'hardware-policy-jobs');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const store = openJobStore(path.join(directory, 'jobs.sqlite'));
  try { return await callback(store); } finally { store.close(); }
}

export async function main(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true,
    options: Object.fromEntries(['evidence', 'policy', 'sha256', 'out', 'review', 'project-id', 'revision', 'run-id', 'job-id', 'workspace']
      .map((name) => [name, { type: 'string' }]).concat([['help', { type: 'boolean' }]])),
  });
  if (values.help) { process.stdout.write(USAGE); return 0; }
  if (positionals.length !== 1) throw new Error(USAGE);
  const action = positionals[0];
  if (action === 'verify') {
    if (!values.review || !values.evidence) throw new Error('Verification requires --review and the original --evidence file.');
    const [reviewBytes, evidenceBytes] = await Promise.all([readFile(values.review), readFile(values.evidence)]);
    // The receipt names the exact review bytes it replayed, so it cannot vouch for another review.
    const result = { ...await verifyHardwareReview(parseJsonBytes(reviewBytes), evidenceBytes), review_sha256: sha256(reviewBytes) };
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return 0;
  }
  if (action === 'result' || action === 'receipt') {
    if (!values['job-id'] || !values.workspace) throw new Error('Saved results require --job-id and --workspace.');
    await withStore(values.workspace, async (store) => {
      const saved = store.read(values['job-id']);
      if (!saved) throw new Error('No saved hardware review for this job ID.');
      process.stdout.write(action === 'result' ? saved.result : JSON.stringify(saved.receipt, null, 2) + '\n');
    });
    return 0;
  }
  if (action !== 'review' || !values.evidence || !values.policy || !values.sha256 || !values.out) throw new Error(USAGE);
  if (Boolean(values['job-id']) !== Boolean(values.workspace)) throw new Error('Use --job-id and --workspace together.');
  const expectedSource = {};
  if (values['project-id']) expectedSource.project_id = values['project-id'];
  if (values['run-id']) expectedSource.run_id = values['run-id'];
  if (values.revision) {
    if (!/^[1-9][0-9]*$/.test(values.revision)) throw new Error('Expected revision must be a positive integer.');
    expectedSource.revision = Number(values.revision);
    if (!Number.isSafeInteger(expectedSource.revision)) throw new Error('Expected revision is too large.');
  }
  const [evidenceBytes, policyBytes] = await Promise.all([readFile(values.evidence), readFile(values.policy)]);
  const evaluate = async () => evaluateHardwarePolicy({ evidenceBytes, policy: parseJsonBytes(policyBytes),
    expectedSha256: values.sha256, expectedSource });
  let review;
  let receipt = null;
  if (values['job-id']) {
    const { validateJobId } = await import('../owned-jobs/store.mjs');
    validateJobId(values['job-id']);
    const input = Buffer.from(JSON.stringify({ schema: 'policylab.hardware_review_request.v1',
      evidence_base64: evidenceBytes.toString('base64'), policy_base64: policyBytes.toString('base64'),
      expected_sha256: values.sha256, expected_source: expectedSource }));
    await withStore(values.workspace, async (store) => {
      receipt = await store.run({ jobId: values['job-id'], action: 'hardware-policy-review', input }, evaluate);
      review = parseJsonBytes(store.read(values['job-id']).result);
      await verifyHardwareReview(review, evidenceBytes);
    });
  } else review = await evaluate();
  const directory = path.resolve(values.out);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(path.join(directory, 'review.json'), JSON.stringify(review, null, 2) + '\n', { mode: 0o600 });
  await writeFile(path.join(directory, 'report.md'), renderHardwareReview(review), { mode: 0o600 });
  if (receipt) await writeFile(path.join(directory, 'job-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  process.stdout.write(JSON.stringify({ decision: review.decision, source_binding: review.source_binding,
    unmet_constraints: review.unmet_constraints.map((item) => item.id), revision_requirements: review.revision_requirements,
    review: path.join(directory, 'review.json'), ...(receipt ? { job: receipt } : {}) }, null, 2) + '\n');
  return review.decision === 'BLOCKED' ? 2 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = await main(); } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
