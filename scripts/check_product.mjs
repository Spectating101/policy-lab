#!/usr/bin/env node
// Check a product manifest against the Policy Lab product standard.
//   node scripts/check_product.mjs products/solarpunk/product.json
//   node scripts/check_product.mjs <manifest> --registry <module path>#<export name>
// The registry holds the product's modules; it defaults to the energy-claims registry.
// Exits 0 when every principle passes, 1 otherwise. See docs/standard/POLICY_LAB_PRODUCT_STANDARD.md.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProductManifest } from '../packages/policy-foundation/src/index.js';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const file = args.find((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--registry') ?? 'products/solarpunk/product.json';
const registryArg = args.includes('--registry') ? args[args.indexOf('--registry') + 1] : 'applications/energy-claims/modules.mjs#energyClaimRegistry';
const [registryPath, registryExport = 'registry'] = registryArg.split('#');
const registry = (await import(pathToFileURL(path.resolve(root, registryPath)).href))[registryExport];
if (!registry) throw new Error(`${registryPath} has no export ${registryExport}`);
const manifest = JSON.parse(readFileSync(path.resolve(root, file), 'utf8'));
const result = checkProductManifest(manifest, {
  registry,
  readJson: (relative) => JSON.parse(readFileSync(path.join(root, relative), 'utf8')),
});
if (args.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`${result.product}: ${result.conforms ? 'conforms to' : 'does not conform to'} the Policy Lab product standard`);
  for (const p of result.principles) {
    console.log(`  ${p.status === 'PASS' ? 'pass' : 'FAIL'}  ${p.number.padEnd(3)} ${p.id}`);
    for (const reason of p.reasons) console.log(`         ${reason}`);
  }
}
process.exit(result.conforms ? 0 : 1);
