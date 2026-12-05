// SolarPunk operations for the MCP surface: the same pipeline, bundle check and product standard
// that the command line and the tests use, so an AI agent gets exactly the repository's decisions.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFleetCsv, runPipeline, verifyBundle } from '../../../applications/energy-claims/pipeline.mjs';
import { emptyLedger } from '../../../applications/energy-claims/ledger.mjs';
import { checkProductManifest } from '../../policy-foundation/src/index.js';
import { energyClaimRegistry } from '../../../applications/energy-claims/modules.mjs';
import { PolicyLabMcpError } from './operations.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// Manifests may cite measurements only inside the repository's docs/research.
function readMeasurement(relative) {
  const resolved = path.resolve(REPO, relative);
  if (!resolved.startsWith(path.join(REPO, 'docs/research') + path.sep)) {
    throw new PolicyLabMcpError('MEASUREMENT_OUTSIDE_REPOSITORY', 'cited measurements must be under docs/research', { relative });
  }
  return JSON.parse(readFileSync(resolved, 'utf8'));
}

const solarpunkManifest = () => JSON.parse(readFileSync(path.join(REPO, 'products/solarpunk/product.json'), 'utf8'));

export async function runSpkPipeline({ fleetCsv, claims, workloads = [], matching = 'hourly', ledger, irradiance, attestations = {}, recordIssuers = [], reconciliations = [], storage = [], retailers = [], redemptions = [], evaluatedAt, includeBundle = false }) {
  const sites = loadFleetCsv(fleetCsv);
  if (!sites.length) throw new PolicyLabMcpError('EMPTY_FLEET', 'the fleet CSV has no sites');
  const bundle = await runPipeline({ sites, claims, workloads, matching, ledger: ledger ?? emptyLedger(), irradiance: irradiance ?? null, attestations, recordIssuers, reconciliations, storage, retailers, redemptions, evaluatedAt,
    manifest: solarpunkManifest(), readJson: readMeasurement });
  const check = await verifyBundle(bundle);
  return {
    summary: bundle.summary,
    replays: check.ok,
    permits: bundle.sites.filter((s) => s.permit).map((s) => ({ site_id: s.site_id, evidence_level: s.evidence_level, minted_spk: s.minted_spk, permit: s.permit })),
    boundary: 'Declared meter files, records, claims and workloads are recorded as declared, not authenticated. Nothing is minted or burned by this tool; the permits are what attestors would sign. Pass the ledger to run against earlier runs.',
    ...(includeBundle ? { bundle } : {}),
  };
}

export async function verifySpkBundle({ bundle }) {
  return verifyBundle(bundle);
}

export function checkProduct({ manifest }) {
  return checkProductManifest(manifest ?? solarpunkManifest(), { registry: energyClaimRegistry, readJson: readMeasurement });
}
