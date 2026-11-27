#!/usr/bin/env node
// Build the fictional signed-meter evidence for the demo fleet (examples/fleet/attestations.json).
//
//   node scripts/build_fleet_meter_attestation.mjs
//
// Two meters sign every half-hour reading of their site for 1-4 June 2026:
// - SYNTH-03: a witness meter whose declared custodian is the network operator, not the claimant,
//   with a site verification record. This is evidence level 3's "signed meter the claimant does not
//   control, with site verification".
// - SYNTH-07: a meter the site owner controls. Its signatures verify, but it cannot lift the level.
// The signing keys are derived from public labels, so they are demo keys anyone can rebuild, never
// secrets. A real meter keeps its key in its own hardware (an HS witness node, a utility meter).
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet, getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { payloadHash, readingPayload } from '../packages/constraint-core/src/attestation.js';
import { loadFleetCsv } from '../applications/energy-claims/pipeline.mjs';
import { readFileSync } from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sites = loadFleetCsv(readFileSync(path.join(root, 'packages/policy-lab/demo/example.csv'), 'utf8'));
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

async function attest(siteId, { custodian, hardware, verification }) {
  const site = sites.find((s) => s.id === siteId);
  const wallet = new Wallet(keccak256(toUtf8Bytes(`policy-lab public demo meter key ${siteId}`)));
  const meterId = `METER-${siteId}`;
  const readings = [];
  for (const [index, iv] of site.intervals.entries()) {
    const g = Math.round(iv.generation_kwh * 10_000) / 10_000;
    const reading = { meter_id: meterId, site_id: siteId, window_start: iso(iv.window_start), window_end: iso(iv.window_end),
      generation_kwh: g, site_load_kwh: g, export_kwh: 0, curtailed_kwh: 0, quality_score: 0.99, source: hardware, nonce: `${meterId}-${index}` };
    const hash = payloadHash(readingPayload(reading));
    readings.push({ ...reading, payload_hash: hash, signature: await wallet.signMessage(getBytes(hash)) });
  }
  return {
    registry: { schema: 'solarpunk.meter_registry.v1', meters: [{ meter_id: meterId, site_id: siteId, device_address: wallet.address,
      capacity_kw: site.capacity_kw, active_after: '2025-07-01T00:00:00Z', custodian, hardware }] },
    payload: { schema: 'solarpunk.signed_meter_readings.v1', batch_id: `${siteId}-2026-06-01`, readings },
    site_verification: verification,
  };
}

const out = {
  _note: 'Fictional. Signed half-hour readings for two fleet sites, built by scripts/build_fleet_meter_attestation.mjs with public demo keys. SYNTH-03: witness meter held by the network operator, with a site verification record (evidence level 3). SYNTH-07: meter controlled by the site owner (cannot lift the level).',
  attestations: {
    'SYNTH-03': await attest('SYNTH-03', { custodian: 'network operator', hardware: 'demo witness meter (HS witness node class)',
      verification: { inspector: 'fictional accredited installer', date: '2026-05-20', reference: 'fictional site inspection SYNTH-03', checked: ['meter seal', 'CT orientation', 'inverter nameplate'] } }),
    'SYNTH-07': await attest('SYNTH-07', { custodian: 'site owner', hardware: 'owner-installed monitoring meter',
      verification: { inspector: 'fictional accredited installer', date: '2026-05-20', reference: 'fictional site inspection SYNTH-07', checked: ['inverter nameplate'] } }),
  },
};
await writeFile(path.join(root, 'examples/fleet/attestations.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify({ sites: Object.keys(out.attestations), readings: Object.values(out.attestations).map((a) => a.payload.readings.length) }));
