import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintExportIntervals } from '../packages/constraint-core/src/claimReadiness.js';
import { normalizeGenericCsv } from '../packages/constraint-core/src/adapters.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/policy_lab_readiness.mjs');
const CSV = path.join(ROOT, 'examples/readiness/fictional-rooftop-2026-03-01.csv');
const REQUEST = path.join(ROOT, 'examples/readiness/request-self-use-ready.json');

function run(args) {
  return spawnSync(process.execPath, [CLI, '--csv', CSV, '--request', REQUEST, ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 10_000, maxBuffer: 2e6,
  });
}

function makeRecord(exportKwh = 15.2, siteId = 'S-DEMO-1') {
  return {
    schema: 'policylab.signed_reviewer_records.v1',
    issuer_id: 'fictional-reviewer-for-test-only',
    site_id: siteId,
    records: [{
      kind: 'signed_reviewer_register',
      period_start: '2026-03-01T00:00:00+08:00',
      period_end: '2026-03-02T00:00:00+08:00',
      export_kwh: exportKwh,
      generation_kwh: 26.1,
      import_kwh: 6.8,
      reference: 'fictional registry row',
    }],
  };
}

async function setup(tmp, record = makeRecord()) {
  const keys = generateKeyPairSync('ed25519');
  const wrong = generateKeyPairSync('ed25519');
  const recordPath = path.join(tmp, 'reviewer-record.json');
  const signaturePath = path.join(tmp, 'reviewer-record.sig');
  const keyPath = path.join(tmp, 'trusted-public.pem');
  const wrongKeyPath = path.join(tmp, 'wrong-public.pem');
  const bytes = Buffer.from(JSON.stringify(record, null, 2) + '\n');
  await writeFile(recordPath, bytes);
  await writeFile(signaturePath, sign(null, bytes, keys.privateKey).toString('base64') + '\n');
  await writeFile(keyPath, keys.publicKey.export({ format: 'pem', type: 'spki' }));
  await writeFile(wrongKeyPath, wrong.publicKey.export({ format: 'pem', type: 'spki' }));
  return {
    recordPath, signaturePath, keyPath, wrongKeyPath,
    args: ['--signed-record', recordPath, '--signature', signaturePath, '--trusted-key', keyPath],
  };
}

test('signed reviewer record overrides a self-declared matching record with disagreement', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-disagree-'));
  try {
    const unsigned = run([]);
    assert.equal(unsigned.status, 0, unsigned.stderr);
    assert.match(unsigned.stdout, /Result: Pass/);
    const signers = await setup(tmp, makeRecord(1));
    const out = path.join(tmp, 'out');
    const report = run([...signers.args, '--out', out]);
    assert.equal(report.status, 2, report.stderr); // exit 2: blocked
    assert.match(report.stdout, /Result: Blocked/);
    assert.match(report.stdout, /Signature: Ed25519 VALID/);
    const json = JSON.parse(await readFile(path.join(out, 'readiness.json')));
    assert.equal(json.status, 'BLOCK');
    assert.equal(json.source_authentication.status, 'SIGNATURE_VALID');
    assert.equal(json.source_authentication.claimant_declared_records_ignored, true);
    assert.match(json.review_binding_id, /^[a-f0-9]{64}$/);
    assert.match(json.source_authentication.claimant_csv_sha256, /^[a-f0-9]{64}$/);
    assert(json.checks.some(c => c.id === 'MATCHES_INDEPENDENT_RECORD' && c.status === 'BLOCK'));
    assert.match(await readFile(path.join(out, 'readiness.md'), 'utf8'), /does not verify that the signer represents a utility/);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});

test('a matching signed document passes with an explicit limited trust boundary', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-pass-'));
  try {
    const signers = await setup(tmp);
    const out = path.join(tmp, 'out');
    const report = run([...signers.args, '--out', out]);
    assert.equal(report.status, 0, report.stderr);
    assert.match(report.stdout, /Result: Pass/);
    const json = JSON.parse(await readFile(path.join(out, 'readiness.json')));
    assert.equal(json.source_authentication.signature_algorithm, 'Ed25519');
    assert.equal(json.source_authentication.signed_record_count, 1);
    assert.match(json.source_authentication.trust_boundary, /nor measurement truth/);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});

test('altered signed content, mismatched key, different site and missing arguments all fail closed', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-negative-'));
  try {
    const signers = await setup(tmp);
    const badKey = run(['--signed-record', signers.recordPath, '--signature', signers.signaturePath,
      '--trusted-key', signers.wrongKeyPath]);
    assert.notEqual(badKey.status, 0);
    assert.match(badKey.stderr, /signature verification failed/);

    const original = await readFile(signers.recordPath, 'utf8');
    await writeFile(signers.recordPath, original.replace('15.2', '12.2'));
    const altered = run(signers.args);
    assert.notEqual(altered.status, 0);
    assert.match(altered.stderr, /signature verification failed/);

    const missing = run(['--signed-record', signers.recordPath]);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /must all be supplied together/);

    const otherDir = path.join(tmp, 'other');
    await mkdir(otherDir, { recursive: true });
    const otherSite = await setup(otherDir, makeRecord(15.2, 'S-DEMO-2'));
    const wrongSite = run(otherSite.args);
    assert.notEqual(wrongSite.status, 0);
    assert.match(wrongSite.stderr, /site_id does not match/);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});


test('signed export-only statement cannot clear a self-consumption claim', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-scope-'));
  try {
    const exportOnly = makeRecord(14.9);
    delete exportOnly.records[0].generation_kwh;
    const signed = await setup(tmp, exportOnly);
    const out = path.join(tmp, 'out');
    const runResult = run([...signed.args, '--out', out]);
    assert.equal(runResult.status, 3, runResult.stderr); // exit 3: missing evidence
    assert.doesNotMatch(runResult.stdout, /Result: Pass/);
    const result = JSON.parse(await readFile(path.join(out, 'readiness.json')));
    const scope = result.checks.find(c => c.id === 'SIGNED_RECORD_SCOPE');
    assert.equal(scope.status, 'MISSING_EVIDENCE');
    assert.equal(result.status, 'MISSING_EVIDENCE');
    assert.match(scope.explanation, /export-only/);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});

test('signed generation-only statement cannot clear self-consumption, and shortened period cannot clear full claim', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-period-'));
  try {
    const generationOnly = makeRecord(14.9);
    delete generationOnly.records[0].export_kwh;
    const signed = await setup(tmp, generationOnly);
    const out = path.join(tmp, 'out');
    const resultRun = run([...signed.args, '--out', out]);
    assert.equal(resultRun.status, 3, resultRun.stderr); // exit 3: missing evidence
    const result = JSON.parse(await readFile(path.join(out, 'readiness.json')));
    assert.equal(result.checks.find(c => c.id === 'SIGNED_RECORD_SCOPE').status, 'MISSING_EVIDENCE');

    const halfDay = makeRecord(14.9);
    halfDay.records[0].period_end = '2026-03-01T12:00:00+08:00';
    const next = path.join(tmp, 'short');
    await mkdir(next);
    const shorter = await setup(next, halfDay);
    const runShort = run([...shorter.args, '--out', path.join(next, 'out')]);
    // The half-day record also disagrees with the file over its own period, so the claim is Blocked (exit 2).
    assert.equal(runShort.status, 2, runShort.stderr);
    assert.equal(JSON.parse(await readFile(path.join(next, "out/readiness.json"))).status, "BLOCK");
    const shortResult = JSON.parse(await readFile(path.join(next, 'out/readiness.json')));
    assert.equal(shortResult.checks.find(c => c.id === 'SIGNED_RECORD_SCOPE').status, 'MISSING_EVIDENCE');
  } finally { await rm(tmp, { recursive: true, force: true }); }
});


test('signed interval digest catches a changed export timeline even when totals and signed scalar checks match', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-interval-'));
  try {
    const originalText = await readFile(CSV, 'utf8');
    const evidence = normalizeGenericCsv(originalText);
    assert.equal(evidence.diagnostics.filter(x => x.status === 'BLOCK').length, 0);
    const digest = await fingerprintExportIntervals(evidence.intervals);
    assert.match(digest, /^[a-f0-9]{64}$/);
    const record = makeRecord(14.9);
    record.records[0].interval_export_sha256 = digest;
    const signed = await setup(tmp, record);
    const originalOut = path.join(tmp, 'original');
    const accepted = run([...signed.args, '--out', originalOut]);
    assert.equal(accepted.status, 0, accepted.stderr);
    const original = JSON.parse(await readFile(path.join(originalOut, 'readiness.json')));
    assert.equal(original.checks.find(x => x.id === 'SIGNED_EXPORT_INTERVALS').status, 'PASS');
    assert.equal(original.status, 'PASS');

    // Permute entire physically plausible readings between timestamps, not their
    // sum. The existing generic numerical checks still agree on the totals.
    const lines = originalText.trimEnd().split('\n');
    const head = lines[0].split(',');
    const fields = ['generation_kwh','site_load_kwh','export_kwh'].map(x => head.indexOf(x));
    assert(fields.every(x => x >= 0));
    const rows = lines.slice(1).map(x => x.split(','));
    for (const col of fields) [rows[4][col], rows[8][col]] = [rows[8][col], rows[4][col]];
    const alteredPath = path.join(tmp, 'same-total-permuted.csv');
    await writeFile(alteredPath, [lines[0], ...rows.map(x => x.join(','))].join('\n')+'\n');
    const mutatedOut = path.join(tmp, 'mutated');
    const mutated = spawnSync(process.execPath, [CLI, '--csv', alteredPath, '--request', REQUEST,
      ...signed.args, '--out', mutatedOut], {cwd:ROOT,encoding:'utf8',timeout:10_000,maxBuffer:2e6});
    assert.equal(mutated.status, 2, mutated.stderr); // exit 2: blocked
    const result = JSON.parse(await readFile(path.join(mutatedOut, 'readiness.json')));
    assert.equal(result.checks.find(x => x.id === 'MATCHES_INDEPENDENT_RECORD').status, 'PASS');
    assert.equal(result.checks.find(x => x.id === 'SIGNED_RECORD_SCOPE').status, 'PASS');
    assert.equal(result.checks.find(x => x.id === 'SIGNED_EXPORT_INTERVALS').status, 'BLOCK');
    assert.equal(result.status, 'BLOCK');
    assert.notEqual(result.source_authentication.claimant_csv_sha256,
      original.source_authentication.claimant_csv_sha256);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});


test('malformed signed interval digest is rejected even when the signature is valid', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'policy-signed-invalid-hash-'));
  try {
    const rec = makeRecord(14.9);
    rec.records[0].interval_export_sha256 = 'claimant says trustworthy';
    const bundle = await setup(tmp, rec);
    const runResult = run(bundle.args);
    assert.notEqual(runResult.status, 0);
    assert.match(runResult.stderr, /interval_export_sha256 must be a lowercase SHA-256/);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});
