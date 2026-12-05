#!/usr/bin/env node
// Sign the demo fleet's independent records with a fictional network operator's key, and write the
// registered record issuers (examples/fleet/record_issuers.json).
//
//   node scripts/build_fleet_record_signatures.mjs
//
// Why: a record the claimant typed in proves nothing, since a fabricated site can type one too. Only a
// record signed by a registered utility, grid operator, licensed retailer or metering authority lifts a
// claim above evidence level 1 (screening only). In the demo:
// - SYNTH-03..05, 07 and 12: second-meter statements signed by the fictional network operator DEMO-DNSP
//   (secp256k1, EIP-191);
// - SYNTH-06: a statement signed by the fictional licensed retailer DEMO-RETAILER with a P-256 key
//   (scheme p256-sha256, the ES256 primitive), the kind of PKI key a utility or registry signs with;
// - SYNTH-08: a bill the site owner typed in, unsigned; it matches, but stays at level 1 and mints nothing.
// The key is derived from a public label, so it is a demo key anyone can rebuild, never a secret.
import { createECDH, createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet, getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { recordDigest } from '../applications/energy-claims/pipeline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const claimsPath = path.join(root, 'examples/fleet/claims.json');
const doc = JSON.parse(readFileSync(claimsPath, 'utf8'));
const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
const ISSUER_ID = 'DEMO-DNSP';
const SIGNED = ['SYNTH-03', 'SYNTH-04', 'SYNTH-05', 'SYNTH-07', 'SYNTH-12'];
// A P-256 key derived from a public label (demo only): d = SHA-256(label), public point from ECDH.
const d = createHash('sha256').update('policy-lab public demo record issuer DEMO-RETAILER').digest();
const ecdh = createECDH('prime256v1'); ecdh.setPrivateKey(d);
const point = ecdh.getPublicKey();
const jwk = { kty: 'EC', crv: 'P-256', d: d.toString('base64url'), x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };
const retailerKey = createPrivateKey({ key: jwk, format: 'jwk' });
const retailerPem = createPublicKey(retailerKey).export({ type: 'spki', format: 'pem' });

for (const [siteId, request] of Object.entries(doc.claims)) {
  for (const record of request.independent_records ?? []) {
    for (const field of ['issuer_id', 'signature', 'signature_scheme', 'read_quality', 'meter_id']) delete record[field];
    if (SIGNED.includes(siteId)) {
      Object.assign(record, { issuer_id: ISSUER_ID, read_quality: 'actual', meter_id: `NMI-${siteId}` });
      record.signature = await operator.signMessage(getBytes(recordDigest(record, request.site_key)));
    } else if (siteId === 'SYNTH-06') {
      Object.assign(record, { issuer_id: 'DEMO-RETAILER', signature_scheme: 'p256-sha256', read_quality: 'actual', meter_id: `NMI-${siteId}` });
      record.signature = sign('sha256', Buffer.from(getBytes(recordDigest(record, request.site_key))), { key: retailerKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    }
  }
}
// SYNTH-08 types in its own bill: it matches the file, but nobody independent signed it.
const s08 = doc.claims['SYNTH-08'];
s08.independent_records = [{ kind: 'self_declared_bill', period_start: '2026-05-31T14:00:00Z', period_end: '2026-06-04T14:00:00Z',
  generation_kwh: s08.claim.kwh, reference: 'fictional bill typed in by the SYNTH-08 owner' }];
doc._note = 'Fictional. Claims for the 12 synthetic sites in packages/policy-lab/demo/example.csv (half-hourly, 1-4 June 2026, UTC+10). '
  + 'SYNTH-03..07 add a second-meter statement (actual read) signed by the fictional network operator DEMO-DNSP, or for SYNTH-06 by the fictional retailer DEMO-RETAILER with a P-256 key (evidence level 2); '
  + 'SYNTH-08 adds a bill its owner typed in, unsigned (level 1: screening only, mints nothing); SYNTH-09..11 have no record (level 1); '
  + 'SYNTH-04 also holds a T-REC on the same energy (the green claim; SPK coexists); SYNTH-12 has another token already issued on the same energy (blocks); '
  + 'COPY-DAY and NIGHT-OUTPUT carry planted faults that the fleet screen holds. Signatures: scripts/build_fleet_record_signatures.mjs.';
writeFileSync(claimsPath, `${JSON.stringify(doc, null, 2)}\n`);
writeFileSync(path.join(root, 'examples/fleet/record_issuers.json'), `${JSON.stringify({
  _note: 'Fictional. Registered issuers of independent records. A record counts toward evidence level 2 only if signed by one of these keys. The demo key is derived from a public label (scripts/build_fleet_record_signatures.mjs).',
  issuers: [
    { issuer_id: ISSUER_ID, key_id: 'dnsp-2025', kind: 'grid_operator', address: operator.address, custodian: 'network operator', name: 'fictional distribution network operator', valid_from: '2025-01-01T00:00:00Z' },
    { issuer_id: 'DEMO-RETAILER', key_id: 'retailer-2025', kind: 'licensed_retailer', public_key_pem: retailerPem, custodian: 'licensed retailer', name: 'fictional licensed renewable retailer', valid_from: '2025-01-01T00:00:00Z' },
  ],
}, null, 2)}\n`);
console.log(JSON.stringify({ issuers: [operator.address, 'DEMO-RETAILER (P-256)'], signed: [...SIGNED, 'SYNTH-06'], declared_only: ['SYNTH-08'] }));
