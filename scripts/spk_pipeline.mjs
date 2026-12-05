#!/usr/bin/env node
// SolarPunk pipeline: a fleet of meter files to minted, pooled and retired SPK, as one replayable
// bundle, run against a persistent ledger.
//
//   node scripts/spk_pipeline.mjs run --claims FILE [--fleet FILE] [--workloads FILE] [--irradiance FILE] [--attestations FILE] [--record-issuers FILE] [--reconciliations FILE] [--storage FILE] [--retailers FILE] [--ledger FILE]
//        [--matching hourly|daily|annual] [--at ISO_TIME] --out DIR
//   node scripts/spk_pipeline.mjs run --csv FILE --request FILE --site-key KEY --lat N --lon N ...
//        (one site's own meter file, as a fleet of one; the fleet screen holds a lone site)
//   node scripts/spk_pipeline.mjs verify --bundle FILE [--claims FILE --fleet FILE --workloads FILE --ledger-before FILE]
//   node scripts/spk_pipeline.mjs ledger --ledger FILE        (verify every entry and print the state)
//
// --claims is { fleet_csv?, claims: { <site id>: readiness request } }; --fleet defaults to its fleet_csv.
// With --ledger, the run reads the ledger, then appends its entry and stores the bundle beside it
// (bundles/<sha256>.json). `npm run spk:pipeline:demo` runs the fictional fleet in examples/fleet;
// `npm run spk:pipeline:chain` mints and burns the result on the SPK mint v4 contracts (local Hardhat).
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendBundle, bundleDigest, emptyLedger, ledgerState, verifyLedger } from '../applications/energy-claims/ledger.mjs';
import { loadFleetCsv, parseIntervalsCsv, runPipeline, verifyBundle } from '../applications/energy-claims/pipeline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const command = args[0];
const opt = (name) => { const i = args.indexOf(`--${name}`); return i > 0 ? args[i + 1] : undefined; };
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const print = (value) => console.log(JSON.stringify(value, null, 2));

async function writeAtomic(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  await writeFile(temp, text);
  await rename(temp, file);
}

const loadLedger = (file) => (file && existsSync(file) ? readJson(file) : emptyLedger());

/** Inputs from the command line: a fleet with claims, or one site's file as a fleet of one. */
export function loadInputs() {
  const workloadsFile = opt('workloads');
  const workloads = workloadsFile ? readJson(workloadsFile).workloads ?? [] : [];
  const common = {
    workloads,
    irradiance: opt('irradiance') ? readJson(opt('irradiance')) : null,
    attestations: opt('attestations') ? readJson(opt('attestations')).attestations ?? {} : {},
    recordIssuers: opt('record-issuers') ? readJson(opt('record-issuers')).issuers ?? [] : [],
    reconciliations: opt('reconciliations') ? readJson(opt('reconciliations')).reconciliations ?? [] : [],
    storage: opt('storage') ? readJson(opt('storage')).storage ?? [] : [],
    ...(opt('retailers') ? (({ retailers, redemptions }) => ({ retailers: retailers ?? [], redemptions: redemptions ?? [] }))(readJson(opt('retailers'))) : {}),
    manifest: readJson(path.join(root, 'products/solarpunk/product.json')),
    readJson: (relative) => readJson(path.join(root, relative)),
  };
  if (opt('claims')) {
    const file = readJson(opt('claims'));
    const fleet = opt('fleet') ?? (file.fleet_csv && path.join(root, file.fleet_csv));
    if (!fleet) throw new Error('--fleet is required when the claims file names no fleet_csv');
    return { ...common, sites: loadFleetCsv(readFileSync(fleet, 'utf8')), claims: file.claims ?? {} };
  }
  if (opt('csv') && opt('request')) {
    const request = readJson(opt('request'));
    const id = opt('site-key') ?? 'SITE';
    const lat = Number(opt('lat')); const lon = Number(opt('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('a single site needs --lat and --lon for the fleet screen');
    const site = { id, lat, lon, capacity_kw: request.site?.capacity_kw, intervals: parseIntervalsCsv(readFileSync(opt('csv'), 'utf8')) };
    return { ...common, sites: [site], claims: { [id]: { site_key: id, ...request } } };
  }
  return null;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (!isMain) {
  // Imported, not run: nothing to do.
} else if (command === 'run') {
  const inputs = loadInputs();
  const out = opt('out');
  if (!inputs || !out) throw new Error('run needs --claims (or --csv, --request, --lat, --lon) and --out');
  const ledgerFile = opt('ledger');
  const ledger = loadLedger(ledgerFile);
  const bundle = await runPipeline({ ...inputs, ledger, matching: opt('matching') ?? 'hourly',
    evaluatedAt: opt('at') ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') });
  const check = await verifyBundle(bundle, { ...inputs, ledger });
  await writeAtomic(path.join(out, 'bundle.json'), `${JSON.stringify(bundle, null, 2)}\n`);
  await writeAtomic(path.join(out, 'summary.json'), `${JSON.stringify(bundle.summary, null, 2)}\n`);
  await writeAtomic(path.join(out, 'ledger-before.json'), `${JSON.stringify(ledger, null, 2)}\n`);
  let ledgerNote = 'no ledger (pass --ledger FILE to keep state between runs)';
  if (ledgerFile && check.ok) {
    const sha = bundleDigest(bundle);
    await writeAtomic(path.join(path.dirname(ledgerFile), 'bundles', `${sha}.json`), `${JSON.stringify(bundle, null, 2)}\n`);
    await writeAtomic(ledgerFile, `${JSON.stringify(appendBundle(ledger, bundle), null, 2)}\n`);
    ledgerNote = `appended entry ${ledger.entries.length + 1} to ${ledgerFile}`;
  }
  print({ ...bundle.summary, bundle: path.join(out, 'bundle.json'), verified: check.ok, problems: check.problems, ledger: ledgerNote });
  process.exit(check.ok ? 0 : 1);
} else if (command === 'verify') {
  const file = opt('bundle');
  if (!file) throw new Error('verify needs --bundle');
  const bundle = readJson(file);
  const inputs = loadInputs();
  const ledgerBefore = opt('ledger-before') ? readJson(opt('ledger-before')) : emptyLedger();
  const check = await verifyBundle(bundle, inputs ? { ...inputs, ledger: ledgerBefore } : undefined);
  print(check);
  process.exit(check.ok ? 0 : 1);
} else if (command === 'ledger') {
  const file = opt('ledger');
  if (!file || !existsSync(file)) throw new Error('ledger needs --ledger FILE');
  const ledger = readJson(file);
  const bundles = path.join(path.dirname(file), 'bundles');
  const check = await verifyLedger(ledger, async (sha) => JSON.parse(await readFile(path.join(bundles, `${sha}.json`), 'utf8')), (bundle) => verifyBundle(bundle));
  const state = ledgerState(ledger);
  print({ ...check, entries: ledger.entries.length, minted_spk: state.minted_spk, retired_spk: state.retired_spk,
    circulating_spk: state.minted_spk - state.retired_spk, claims: state.claims.length, pool_hours: state.pools.length,
    covered_records: Object.keys(state.record_covered).length });
  process.exit(check.ok ? 0 : 1);
} else {
  console.error('usage: spk_pipeline.mjs run|verify|ledger (see the header of this file)');
  process.exit(2);
}
