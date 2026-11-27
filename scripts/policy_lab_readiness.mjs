#!/usr/bin/env node
// Policy Lab: claim readiness ("check before you claim or mint").
//
//   node scripts/policy_lab_readiness.mjs --csv data.csv --request request.json [--out dir]
//
// Runs five checks on an interval CSV and a small JSON request describing the claim,
// the site, other claims on the same output and any independent records (bills):
//   1. the claimed amount is in the file
//   2. the energy is not already claimed somewhere else
//   3. the file agrees with an independent record (catches swapped channels)
//   4. readings are within what the declared equipment can produce
//   5. installation, grid-connection and permit records are present and consistent
//
// Prints a plain-language report. With --out, also writes readiness.json and readiness.md.
// Exit code: 0 for Pass or Warning, 2 for Blocked, 3 for Missing evidence (the report is
// still printed and written), 1 when the check could not run.
// Everything except the CSV is a declaration: this is a screening, not a certificate.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { assessClaimReadiness, normalizeGenericCsv, renderClaimReadinessMarkdown } from '../packages/constraint-core/src/index.js';

const USAGE = `Policy Lab claim readiness

Usage:
  node scripts/policy_lab_readiness.mjs --csv <file> --request <file> [--out <dir>] [--map k=v,...]
  node scripts/policy_lab_readiness.mjs --csv <file> --request <file>
    --signed-record <reviewer.json> --signature <reviewer.sig> --trusted-key <reviewer-ed25519-public.pem>
    [--out <dir>]

  --csv <file>      Interval CSV with explicit timestamps (Z or UTC offset), and
                    export_kwh and/or generation_kwh (+ site_load_kwh).
  --request <file>  JSON: { "claim": {...}, "site": {...}, "other_claims": [...],
                    "independent_records": [...], "record_tolerance": 0.05 }
                    record_tolerance may be at most 0.1 and is ignored with --signed-record.
                    See examples/readiness/ for a complete example.
  --out <dir>       Also write readiness.json and readiness.md here.
  --map k=v,...     Column mapping, e.g. timestamp=ts,export_kwh=feed_in.
  --signed-record <file>  Signed external record; overrides self-declared request.independent_records.
  --signature <file>      Base64 Ed25519 signature of the exact signed-record file bytes.
  --trusted-key <file>    Pre-trusted reviewer Ed25519 public key (verifier-controlled).
  --source-report <file>  ESPI importer manifest. Bind exact CSV hash, then HOLD
                          unresolved utility identity / customer authorization.
  --help            Show this text.

Exit code: 0 Pass or Warning; 2 Blocked; 3 Missing evidence; 1 the check could not run.
`;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--help' || key === '-h') args.help = true;
    else if (['--csv', '--request', '--out', '--map', '--signed-record', '--signature', '--trusted-key', '--source-report'].includes(key)) {
      const value = argv[i + 1];
      if (value == null || value.startsWith('--')) throw new Error(`${key} needs a value`);
      args[key.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
      i += 1;
    } else throw new Error(`unknown option ${key}`);
  }
  return args;
}

function parseMap(text) {
  if (!text) return null;
  return Object.fromEntries(text.split(',').map((pair) => {
    const [key, value] = pair.split('=').map((part) => part.trim());
    if (!key || !value) throw new Error(`invalid --map entry: ${pair}`);
    return [key, value];
  }));
}

/**
 * Independent-of-request record *signature*, not independent proof of meter truth.
 * Public key trust is configured by the reviewer/operator out of band, never
 * taken from the claimant's request or the signed document.
 */
async function loadSignedReviewerRecord(args, normalized) {
  const paths = ['signedRecord', 'signature', 'trustedKey'];
  const count = paths.filter((key) => args[key] != null).length;
  if (!count) return null;
  if (count !== 3) {
    throw new Error('--signed-record, --signature and --trusted-key must all be supplied together');
  }
  const documentBytes = await readFile(args.signedRecord);
  if (documentBytes.length > 1024 * 1024) {
    throw new Error('signed reviewer record exceeds the 1 MiB research gate limit');
  }
  const signatureText = (await readFile(args.signature, 'utf8')).trim();
  if (!/^[A-Za-z0-9+/]{86}==?$/.test(signatureText)) {
    throw new Error('signature must be base64-encoded Ed25519 (64 raw bytes)');
  }
  const signature = Buffer.from(signatureText, 'base64');
  if (signature.length !== 64 || signature.toString('base64') !== signatureText) {
    throw new Error('signature base64 is invalid');
  }
  const publicKey = createPublicKey(await readFile(args.trustedKey));
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('trusted key must be an Ed25519 public key');
  }
  if (!verify(null, documentBytes, publicKey, signature)) {
    throw new Error('signed reviewer record signature verification failed: record was altered or key is untrusted');
  }
  const doc = JSON.parse(documentBytes.toString('utf8'));
  if (doc?.schema !== 'policylab.signed_reviewer_records.v1') {
    throw new Error('signed reviewer record schema is unsupported');
  }
  if (typeof doc.issuer_id !== 'string' || !doc.issuer_id.trim()
      || typeof doc.site_id !== 'string' || !doc.site_id.trim()
      || !Array.isArray(doc.records) || doc.records.length === 0 || doc.records.length > 256) {
    throw new Error('signed reviewer record requires issuer_id, site_id and a nonempty records array');
  }
  const sites = new Set(normalized.intervals.map((item) => item.site_id).filter(Boolean));
  if (sites.size !== 1 || !sites.has(doc.site_id)) {
    throw new Error('signed reviewer record site_id does not match unique interval-data site_id');
  }
  const keyPin = createHash('sha256')
    .update(publicKey.export({ format: 'der', type: 'spki' })).digest('hex');
  const sourceHash = createHash('sha256').update(documentBytes).digest('hex');
  return {
    records: doc.records,
    authentication: {
      schema: 'policylab.reviewed_record_authentication.v1',
      status: 'SIGNATURE_VALID',
      signature_algorithm: 'Ed25519',
      issuer_id_as_declared_in_signed_record: doc.issuer_id,
      site_id: doc.site_id,
      reviewer_key_spki_sha256: keyPin,
      signed_document_sha256: sourceHash,
      signed_record_count: doc.records.length,
      signed_interval_fingerprints: doc.records.filter((r) => r?.interval_export_sha256 != null).length,
      claimant_declared_records_ignored: true,
      trust_boundary: 'The pinned key signed these exact bytes. Neither signer independence, '
        + 'issuer authority, original meter custody nor measurement truth has been authenticated by this signature.',
    },
  };
}

async function validateEsPiSourceReport(args, claimantBytes) {
  if (!args.sourceReport) return null;
  const sourceReport = path.resolve(args.sourceReport);
  const report = JSON.parse(await readFile(sourceReport, 'utf8'));
  if (report?.schema !== 'policylab.green_button_espi_offline.v1'
      || report.source_authenticated_by_original_utility !== false
      || report.customer_consent_or_api_authorization_verified !== false
      || report.certificate_or_grid_export_right_verified !== false
      || !/^[a-f0-9]{64}$/.test(report.source_file_sha256)
      || !Array.isArray(report.channels)) {
    throw new Error('invalid or unsupported ESPI source report (not an authenticated utility record)');
  }
  const csvPath = path.resolve(args.csv);
  const sourceDir = path.dirname(sourceReport);
  const matches = report.channels.filter((item) => {
    if (typeof item?.relative_csv !== 'string' || !/^channel-\d{2}-(?:grid_import|grid_export)\.csv$/.test(item.relative_csv)) {
      throw new Error('ESPI source report contains invalid channel file name');
    }
    return path.resolve(sourceDir, item.relative_csv) === csvPath;
  });
  if (matches.length !== 1) {
    throw new Error('ESPI source report does not uniquely bind the chosen CSV path');
  }
  const channel = matches[0];
  if (channel.direction !== 'grid_export' || channel.column !== 'export_kwh') {
    throw new Error('ESPI grid import/consumption must not be used as solar export');
  }
  if (!/^[a-f0-9]{64}$/.test(channel.derived_csv_sha256)
      || channel.derived_csv_sha256 !== createHash('sha256').update(claimantBytes).digest('hex')) {
    throw new Error('ESPI source report does not match the supplied CSV bytes');
  }
  return {
    schema: report.schema,
    direction: 'grid_export',
    source_authenticated_by_original_utility: false,
    certificate_or_grid_export_right_verified: false,
    source_file_sha256: report.source_file_sha256,
    derived_csv_sha256: channel.derived_csv_sha256,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (!args.csv || !args.request) throw new Error('--csv and --request are required (see --help)');

  const claimantSourceBytes = await readFile(args.csv);
  const espiSource = await validateEsPiSourceReport(args, claimantSourceBytes);
  const normalized = normalizeGenericCsv(claimantSourceBytes.toString('utf8'), parseMap(args.map));
  const blockers = normalized.diagnostics.filter((item) => item.status === 'BLOCK');
  if (blockers.length) {
    const lines = blockers.map((item) => `  - ${item.detail}${item.row_index ? ` (row ${item.row_index})` : ''}`);
    throw new Error(`the CSV has ${blockers.length} problem(s) to fix before any claim can be checked:\n${lines.join('\n')}`);
  }
  const request = JSON.parse(await readFile(args.request, 'utf8'));
  const signedRecord = await loadSignedReviewerRecord(args, normalized);
  // In this mode, claimant-provided records cannot override or augment the
  // signed reviewer corpus. Absence of the signature is a hard command error.
  const result = await assessClaimReadiness({
    ...request,
    intervals: normalized.intervals,
    // The claimant's request cannot set the comparison tolerance either: a signed
    // record is always compared at the default.
    ...(signedRecord ? { independent_records: signedRecord.records, strict_signed_record_scope: true, record_tolerance: undefined } : {}),
    ...(espiSource ? { espi_source_provenance: espiSource } : {}),
  });
  const authentication = signedRecord ? { ...signedRecord.authentication,
    claimant_csv_sha256: createHash('sha256').update(claimantSourceBytes).digest('hex') } : null;
  const boundResult = authentication
    ? { ...result, source_authentication: authentication,
        review_binding_id: createHash('sha256').update(
          JSON.stringify([result.readiness_id, authentication.reviewer_key_spki_sha256,
            authentication.signed_document_sha256,
            authentication.claimant_csv_sha256])).digest('hex') }
    : result;
  const markdown = renderClaimReadinessMarkdown(result)
    + (authentication ? [
      '## Signed reviewer-record check',
      '',
      'Signature: Ed25519 VALID against the separately supplied trusted public key.',
      `Reviewer public-key fingerprint (SHA-256 SPKI): \`${authentication.reviewer_key_spki_sha256}\``,
      `Signed record SHA-256: \`${authentication.signed_document_sha256}\``,
      `Claimant CSV SHA-256: \`${authentication.claimant_csv_sha256}\``,
      `Combined decision binding: \`${boundResult.review_binding_id}\``,
      '',
      '**Trust boundary:** This proves the record bytes were signed by the pinned key. '
      + 'It does not verify that the signer represents a utility or that the physical readings are authentic.',
      `Signed interval export fingerprints supplied: ${authentication.signed_interval_fingerprints}.`,
      'An aggregate-only signed statement cannot prove individual interval readings unchanged.',
      'Claimant-declared independent records and any claimant-set record_tolerance were ignored for this mode.',
      '',
    ].join('\n') : '');
  process.stdout.write(markdown);

  if (args.out) {
    await mkdir(args.out, { recursive: true });
    await writeFile(path.join(args.out, 'readiness.json'), `${JSON.stringify(boundResult, null, 2)}\n`);
    await writeFile(path.join(args.out, 'readiness.md'), markdown);
    process.stdout.write(`\nWrote ${path.join(args.out, 'readiness.json')} and readiness.md\n`);
  }
  // A claim that is not ready must not look like success to a script that pays or mints
  // when this command succeeds.
  process.exitCode = { PASS: 0, WARNING: 0, BLOCK: 2, MISSING_EVIDENCE: 3 }[result.status] ?? 1;
}

main().catch((error) => {
  process.stderr.write(`policy_lab_readiness: ${error.message}\n`);
  process.exitCode = 1;
});
