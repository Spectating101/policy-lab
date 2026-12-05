#!/usr/bin/env node
// Build the fictional reconciliation statements for the demo fleet (examples/fleet/reconciliations.json).
//
//   node scripts/build_fleet_reconciliations.mjs
//
// The fictional network operator DEMO-DNSP signs two quarterly statements for April-June 2026, issued
// 15 August 2026 (a statement is issued after its period ends):
// - SYNTH-05: confirms the energy claimed, so the SPK held back at mint is released;
// - SYNTH-06: confirms only 50 kWh, less than the 56 SPK already minted, so its holdback is forfeited
//   and the site is flagged (it mints nothing more until reviewed).
// A statement names exactly the claims (readiness IDs) it reconciles, so the IDs come from running the
// demo pipeline first. The signing key is the public demo key of scripts/build_fleet_record_signatures.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet, getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { loadFleetCsv, runPipeline, statementDigest } from '../applications/energy-claims/pipeline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const bundle = await runPipeline({
  sites: loadFleetCsv(readFileSync(path.join(root, 'packages/policy-lab/demo/example.csv'), 'utf8')),
  claims: json('examples/fleet/claims.json').claims, workloads: [], recordIssuers: json('examples/fleet/record_issuers.json').issuers,
  manifest: json('products/solarpunk/product.json'), readJson: json, evaluatedAt: '2026-11-27T00:00:00Z',
});
const operator = new Wallet(keccak256(toUtf8Bytes('policy-lab public demo record issuer DEMO-DNSP')));
const site = (id) => bundle.sites.find((s) => s.site_id === id);
const statement = async (id, generationKwh) => {
  const s = site(id);
  const st = {
    issuer_id: 'DEMO-DNSP',
    site_key: s.site_key,
    meter_id: `NMI-${id}`,
    period_start: '2026-04-01T00:00:00Z',
    period_end: '2026-07-01T00:00:00Z',
    issued_at: '2026-08-15T00:00:00Z',
    read_quality: 'actual',
    readings: [{
      readiness_id: s.readiness.readiness_id,
      period_start: s.readiness.claim.period_start,
      period_end: s.readiness.claim.period_end,
      generation_kwh: generationKwh,
    }],
    reference: `fictional Q2 2026 statement ${id}`,
  };
  return { ...st, signature: await operator.signMessage(getBytes(statementDigest(st))) };
};
const out = {
  _note: 'Fictional. Quarterly (April-June 2026) reconciliation statements, issued 15 August 2026, signed by the fictional network operator DEMO-DNSP (public demo key). SYNTH-05: confirms its claimed energy, so its holdback is released. SYNTH-06: confirms 50 kWh, below the 56 SPK already minted, so its holdback is forfeited and the site flagged. Built by scripts/build_fleet_reconciliations.mjs.',
  reconciliations: [await statement('SYNTH-05', site('SYNTH-05').readiness.claim.kwh), await statement('SYNTH-06', 50)],
};
writeFileSync(path.join(root, 'examples/fleet/reconciliations.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out.reconciliations.map((r) => [r.site_key, r.readings[0].generation_kwh, r.readings[0].readiness_id.slice(0, 12)])));
