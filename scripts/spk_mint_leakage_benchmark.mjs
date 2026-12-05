#!/usr/bin/env node
// SPK mint-leakage benchmark: how many SPK the v4 mint would issue per kWh that truly exists,
// for every honest and planted-fault claim in the claim-readiness benchmark.
//
//   node scripts/spk_mint_leakage_benchmark.mjs --source <dir> --context <CONTEXT.json> [--out DIR] [--limit-customers N] [--publish]
//
// Derived analysis, no new thresholds: cases and faults are the v1/v2 builders, context thresholds are the
// ones published in docs/research/claim_readiness_benchmark_v2/RESULTS.json (calibrated on 2010-11), the
// attestor rules are scripts/lib/spk_attestor.mjs and the issuance formula is MintController.quote.
// Only test-year months (2011-07 to 2013-06) are scored.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessClaimReadiness } from '../packages/constraint-core/src/claimReadiness.js';
import { monthsOf, record, scenarios, sha256, sum, sumRange } from './claim_readiness_benchmark.mjs';
import { casesFor, contextChecks, jitteredReplay, loadYearFile, monthContext } from './claim_readiness_benchmark_v2.mjs';
import { BENCHMARK_V1_MINT_FACTORS_PPM as DEFAULT_MINT_FACTORS_PPM, claimDays, decide, quoteSpk } from './lib/spk_attestor.mjs';
import { intervalsFor } from './claim_readiness_benchmark.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V1_PROTOCOL = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v1/FROZEN_PROTOCOL.json');
const V2_RESULTS = path.join(ROOT, 'docs/research/claim_readiness_benchmark_v2/RESULTS.json');
const OUT_DOC = path.join(ROOT, 'docs/research/spk_mint_leakage_v1');
const TEST_FILES = ['Solar home 2011-2012.csv', 'Solar home 2012-2013.csv'];
const fail = (message) => { throw new Error(`mint leakage benchmark: ${message}`); };

function parseArgs(argv) {
  const args = { out: path.join(ROOT, 'dist/research/spk-mint-leakage/run') };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--publish') args.publish = true;
    else if (['--source', '--context', '--out', '--limit-customers'].includes(key)) { args[key.slice(2)] = argv[i + 1]; i += 1; }
    else fail(`unknown option ${key}`);
  }
  if (!args.source || !args.context) fail('usage: --source <dir> --context <CONTEXT.json> [--out DIR] [--limit-customers N] [--publish]');
  return { ...args, limit: args['limit-customers'] ? Number(args['limit-customers']) : null };
}

const emptyCell = () => ({ n: 0, signed: { 1: 0, 2: 0, 3: 0 }, held: 0, refused: 0, mintedSpk: 0n, trueWh: 0n, overIssuedCases: 0, overIssuedSpk: 0n });
const toKwh = (spk) => Number(spk / 10n ** 12n) / 1e6; // SPK base units to kWh-equivalents with 6 decimals

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const v1Protocol = JSON.parse(await readFile(V1_PROTOCOL));
  for (const name of TEST_FILES) {
    const actual = sha256(await readFile(path.join(args.source, name)));
    if (actual !== v1Protocol.source.annual_files[name]) fail(`${name} does not match the v1 pin`);
  }
  const v2 = JSON.parse(await readFile(V2_RESULTS));
  const contextBytes = await readFile(args.context);
  if (sha256(contextBytes) !== v2.context_json_sha256) fail('CONTEXT.json does not match the v2 pin');
  const context = JSON.parse(contextBytes);
  const thresholds = v2.thresholds;
  const maskCache = new Map();
  const scenarioNames = ['CLEAN', 'SPLIT_CLAIM_OK', 'UNDECLARED_OTHER_CLAIMS', ...Object.keys(v1Protocol.faults), 'REPLAY_JITTERED'];
  const cells = {};
  for (const name of scenarioNames) cells[name] = { R0_NO_RECORD: emptyCell(), R1_RECORD: emptyCell() };
  const started = Date.now();
  let cases = 0;

  for (const name of TEST_FILES) {
    const year = await loadYearFile(args, name);
    for (const month of monthsOf(year.yearStart)) {
      const monthCases = casesFor(year, month, null);
      if (!monthCases.size) continue;
      const ctx = monthContext(month, monthCases, context, maskCache);
      const ids = [...monthCases.keys()];
      for (const [index, id] of ids.entries()) {
        const kase = monthCases.get(id);
        cases += 1;
        let partner = null;
        for (let step = 1; step < ids.length; step += 1) {
          const other = monthCases.get(ids[(index + step) % ids.length]);
          if (other.capacity_kw !== kase.capacity_kw) { partner = other; break; }
        }
        const { list, total } = scenarios(kase, partner);
        const jittered = jitteredReplay(kase);
        list.REPLAY_JITTERED = { file: { generation: jittered, load: list.CLEAN.file.load }, claim: { ...list.CLEAN.claim, kwh: sum(jittered) }, site: list.CLEAN.site, other_claims: [] };
        const rec = record(kase, total);
        const halfTrue = sumRange(kase.gg, 0, 15 * 48);
        const fileCache = new Map();
        for (const scenarioName of scenarioNames) {
          const scenario = list[scenarioName];
          if (!scenario) continue;
          if (!fileCache.has(scenario.file)) {
            fileCache.set(scenario.file, { intervals: intervalsFor(kase, scenario.file.generation, scenario.file.load), generation: Float64Array.from(scenario.file.generation), checks: new Map() });
          }
          const file = fileCache.get(scenario.file);
          const capacityKw = scenario.site.capacity_kw;
          if (!file.checks.has(capacityKw)) {
            file.checks.set(capacityKw, Object.values(contextChecks({ id, ctx, generation: file.generation, capacityKw, thresholds, intervals: file.intervals })));
          }
          const context = file.checks.get(capacityKw);
          // The energy that truly exists for this claim's period, from the unaltered file.
          const trueKwh = scenarioName === 'SPLIT_CLAIM_OK' ? halfTrue : total;
          for (const condition of ['R0_NO_RECORD', 'R1_RECORD']) {
            const readiness = await assessClaimReadiness({
              intervals: file.intervals,
              claim: scenario.claim,
              site: scenario.site,
              other_claims: scenario.other_claims,
              independent_records: condition === 'R1_RECORD' ? [rec] : [],
              record_tolerance: v1Protocol.system_under_test.record_tolerance,
            });
            // Frozen v1 rules: a matching record counted as level 2 and level 1 minted at 80%.
            const decision = decide(readiness, context, { maxEvidenceLevel: 2, recordAuthenticated: true, levelOneMints: true });
            const cell = cells[scenarioName][condition];
            cell.n += 1;
            const trueWh = BigInt(Math.round(trueKwh * 1000));
            cell.trueWh += trueWh;
            if (decision.decision === 'REFUSE') { cell.refused += 1; continue; }
            if (decision.decision === 'HOLD') { cell.held += 1; continue; }
            claimDays(readiness.claim.period_start, readiness.claim.period_end); // same day rule the permit uses
            const energyWh = BigInt(Math.floor(readiness.claim.kwh * 1000));
            const minted = quoteSpk(energyWh, DEFAULT_MINT_FACTORS_PPM[decision.level]);
            cell.signed[decision.level] += 1;
            cell.mintedSpk += minted;
            const trueSpk = trueWh * 10n ** 15n;
            if (minted > trueSpk) { cell.overIssuedCases += 1; cell.overIssuedSpk += minted - trueSpk; }
          }
        }
      }
      process.stderr.write(`${month.label}: ${cases} test customer-months, ${Math.round((Date.now() - started) / 1000)} s\n`);
    }
  }

  const summary = {};
  for (const [name, byCondition] of Object.entries(cells)) {
    summary[name] = {};
    for (const [condition, c] of Object.entries(byCondition)) {
      const mintedKwh = toKwh(c.mintedSpk);
      const trueKwh = Number(c.trueWh) / 1000;
      summary[name][condition] = {
        n: c.n,
        signed_level_1: c.signed[1],
        signed_level_2: c.signed[2],
        held: c.held,
        refused: c.refused,
        minted_spk: Math.round(mintedKwh * 1000) / 1000,
        true_kwh: Math.round(trueKwh * 1000) / 1000,
        spk_per_true_kwh: trueKwh > 0 ? Math.round((mintedKwh / trueKwh) * 1e6) / 1e6 : null,
        over_issued_cases: c.overIssuedCases,
        over_issued_spk: Math.round(toKwh(c.overIssuedSpk) * 1000) / 1000,
      };
    }
  }
  // An attacker chooses whether to supply a record; the honest measure is the better of the two for them.
  for (const byCondition of Object.values(summary)) {
    const r0 = byCondition.R0_NO_RECORD.spk_per_true_kwh ?? 0;
    const r1 = byCondition.R1_RECORD.spk_per_true_kwh ?? 0;
    byCondition.attacker_best = { spk_per_true_kwh: Math.max(r0, r1), chooses: r0 >= r1 ? 'R0_NO_RECORD' : 'R1_RECORD' };
  }
  const worst = Object.entries(summary).flatMap(([name, byCondition]) => Object.entries(byCondition).filter(([condition]) => condition !== 'attacker_best').map(([condition, s]) => ({ name, condition, ratio: s.spk_per_true_kwh })))
    .filter((row) => row.ratio != null).sort((a, b) => b.ratio - a.ratio);
  const results = {
    schema: 'policylab.spk_mint_leakage.v1',
    derived_from: { v2_results_sha256: sha256(await readFile(V2_RESULTS)), context_json_sha256: v2.context_json_sha256, thresholds },
    mint_factors_ppm: DEFAULT_MINT_FACTORS_PPM,
    limited_run: args.limit ? { customers_per_year: args.limit } : null,
    test_customer_months: cases,
    summary,
    highest_ratio: worst.slice(0, 5),
    sound: worst.every((row) => row.ratio <= 1),
  };
  await mkdir(args.out, { recursive: true });
  await writeFile(path.join(args.out, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
  if (args.publish) {
    if (args.limit) fail('--publish needs a full run');
    await mkdir(OUT_DOC, { recursive: true });
    await writeFile(path.join(OUT_DOC, 'RESULTS.json'), `${JSON.stringify(results, null, 2)}\n`);
  }
  console.log(`test customer-months ${cases}, ${Math.round((Date.now() - started) / 1000)} s`);
  console.log('SPK minted per true kWh (no record | with record | attacker best):');
  for (const name of scenarioNames) console.log(`  ${name.padEnd(24)} ${String(summary[name].R0_NO_RECORD.spk_per_true_kwh).padEnd(10)} ${String(summary[name].R1_RECORD.spk_per_true_kwh).padEnd(10)} ${summary[name].attacker_best.spk_per_true_kwh}`);
  console.log('sound (no scenario above 1 SPK per true kWh):', results.sound);
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
