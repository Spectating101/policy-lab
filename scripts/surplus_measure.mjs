#!/usr/bin/env node
// Policy Lab: how much extra energy did people use while power was spare, and how many test coins is that?
//
//   node scripts/surplus_measure.mjs --csv examples/surplus/offered.csv --compare examples/surplus/comparison.csv --out out/
//
// The CSV has one row per interval: timestamp, spare_kwh (or spare: 1/0), then a column of kWh per home.
// --compare is a second file, without the spare column, for homes that got no offer. Use with a usual level earns
// nothing without it. Both files must start at least 28 days before the first spare hour. A machine that is
// normally off needs no comparison.
// Your own file counts as your own word (evidence level 1), which issues nothing. If an independent party
// supplied the records, say so with --spare-level, --use-level and --compare-level (2 or 3) and name the use record:
//
//   ... --spare-level 2 --use-level 2 --use-record "retailer export 2026-05" --kind heat --site "estate 4"
//
// Claiming every month? Keep the earlier months in the file and add --from 2026-05, so they are only used to
// work out what is usual. The levels are what you declare. This tool does not check who signed a record. Needs only Node 22 (writing a mint
// permit also needs the ethers package, from npm ci).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateApplication } from '../packages/policy-foundation/src/index.js';
import { energyClaimRegistry, evidenceFor, SPENDING_KINDS, surplusSpendPolicy } from '../applications/energy-claims/modules.mjs';
import { measureFile } from '../applications/energy-claims/surplus.mjs';

const kwh = (wh) => (wh / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 });
const pct = (x) => `${(100 * x).toFixed(1)}%`;

/** Measure a file and put the claim through the surplus-spend rule. Asks for the most the rule allows. */
export async function decideFile(text, { site = 'my-site', from = null, kind = 'other', useRecord = 'own file', spareLevel = 1, useLevel = 1, others = null, compareRecord = 'own comparison file', compareLevel = 1, evaluatedAt = new Date().toISOString() } = {}) {
  const measured = measureFile(text, { from, others });
  const { claim } = measured;
  const outside = spareLevel >= 2 && useLevel >= 2 && (!measured.comparison || compareLevel >= 2);
  const comparison = measured.comparison ? { homes: measured.comparison.homes.length, record_id: compareRecord, evidence_level: compareLevel, hours: measured.comparison.record } : undefined;
  const evidence = evidenceFor('surplus-spend', { eventId: `surplus:${site}:${claim.start_day}`, subject: site, facts: { site_key: site, ...claim,
    spare_evidence_level: spareLevel, use_evidence_level: useLevel, spending: { kind, record_id: useRecord }, ...(comparison ? { comparison } : {}) } });
  const assessment = await evaluateApplication({ registry: energyClaimRegistry, policy: surplusSpendPolicy(), evidence,
    request: { subject: site, quantity: Math.max(1, outside ? measured.coins : 0) }, evaluated_at: evaluatedAt });
  return { measured, assessment, permit: assessment.decision.decision === 'ADMIT_WITH_LIMIT' ? await permitFor(assessment) : null };
}

/** The mint permit needs the ethers package (npm ci). Measuring and deciding do not. */
async function permitFor(assessment) {
  try { return await (await import('../applications/energy-claims/pipeline.mjs')).surplusPermit(assessment); } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && /'ethers'/.test(error.message)) return { needs_install: true };
    throw error;
  }
}

const VERDICTS = {
  clear: 'Clear: the rise is bigger than anything chance produced on days with nothing spare.',
  within_chance: 'Not clear: chance alone moved this much on days with nothing spare.',
  none: 'No extra use: people used no more than usual.',
  normally_off: 'The meter normally reads zero at these hours, so the test against chance does not apply.',
  not_enough_days: 'There are too few comparable days to say whether this is chance.',
  too_few_homes: 'Too few homes to say whether this is chance. It takes 10 homes with the offer and 20 without.',
  no_spare_hours: 'No spare hour could be judged. Each needs ten earlier days at that hour with nothing spare.',
};

export function report({ measured: m, assessment, permit }) {
  const blocked = assessment.decision.admission.blocking_rules ?? [];
  const c = m.comparison;
  const verdict = c && m.verdict === 'clear' ? 'Clear: it stays above zero when the homes on both sides are redrawn.' : c && m.verdict === 'within_chance' ? 'Not clear: with other homes like these it could have been zero.' : VERDICTS[m.verdict];
  const out = [`# Extra use while power was spare`, '',
    `Period: ${m.claim.start_day} up to ${m.claim.end_day} (UTC), ${m.homes.length} home(s) or machine(s) added together.`, '',
    `**${kwh(Math.max(0, m.total.net_wh))} kWh more than usual**${m.extra_share === null ? '' : ` (${pct(m.extra_share)})`}. ${verdict}`, ''];
  if (c) out.push(`Against their own recent days it is ${kwh(c.own_net_wh)} kWh. Against ${c.homes.length} homes that got no offer, starting from ${c.before_days} days before the offers, it is ${kwh(c.group_net_wh)} kWh. Each month counts the smaller.`, '');
  if (c?.redraw) out.push(`Redrawn ${c.redraw.draws} times, 19 in 20 answers lie between ${pct(c.redraw.shares[Math.floor(0.025 * c.redraw.draws)])} and ${pct(c.redraw.shares[Math.ceil(0.975 * c.redraw.draws) - 1])}.`, '');
  if (!c && m.blank_shares.length) out.push(`On days with nothing spare the same sum gave ${pct(Math.min(...m.blank_shares))} to ${pct(Math.max(...m.blank_shares))} (${m.blank_shares.length} tries). It would have paid for ${pct(m.paid_by_chance)} of use by mistake.`, '');
  if (!c && m.verdict === 'clear' && m.homes.length === 1 && m.extra.months.length < 12) out.push('With one home and less than a year, up to 9 in 100 homes that changed nothing also come out clear. Measure a group or a full year to be surer.', '');
  out.push('| Month | Spare hours judged | Used kWh | Usual kWh | Extra kWh |', '| --- | ---: | ---: | ---: | ---: |',
    ...m.extra.months.map((x) => `| ${x.month} | ${x.hours} | ${kwh(x.used_wh)} | ${kwh(x.usual_wh)} | ${kwh(x.net_wh)} |`), '');
  if (m.extra.unknownHours) out.push(`${m.extra.unknownHours} spare hour(s) had too little earlier record to judge and count for nothing.`, '');
  if (m.left_out.length) out.push(`Left out because of missing readings: ${m.left_out.map((x) => `${x.name} (${x.missing})`).join(', ')}.`, '');
  out.push(permit ? `Coins allowed: **${assessment.entitlement.toLocaleString('en-US')}** test SPK, on the evidence levels you declared.`
    : `Coins allowed: **0**. ${blocked.some((rule) => /compared-with-others$/.test(rule)) ? 'People can use less on ordinary days once they are in a scheme, which makes spare hours look better. Add homes that got no offer with --compare.' : blocked.some((rule) => /evidenced$/.test(rule)) ? `The records rest on your own word. With independent records it would be ${m.coins.toLocaleString('en-US')} test SPK.` : `Stopped by: ${blocked.join(', ')}.`}`,
  '', 'SPK is a test unit. It has no monetary value and is not for sale.', '');
  return out.join('\n');
}

async function main(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!/^--(csv|compare|out|site|from|kind|use-record|compare-record|spare-level|use-level|compare-level)$/.test(argv[i]) || argv[i + 1] === undefined) throw new Error(`unknown or incomplete option: ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  if (!args.csv) throw new Error('usage: node scripts/surplus_measure.mjs --csv readings.csv [--compare others.csv] [--out folder] [--from 2026-05] [--spare-level 2 --use-level 2 --use-record NAME --kind heat --site NAME]');
  const level = (name) => { const value = Number(args[name] ?? 1); if (![0, 1, 2, 3].includes(value)) throw new Error(`--${name} must be 0, 1, 2 or 3`); return value; };
  if (args.kind && !SPENDING_KINDS.includes(args.kind)) throw new Error(`--kind must be one of ${SPENDING_KINDS.join(', ')}. Stored energy does not count until it is used.`);
  const result = await decideFile(readFileSync(args.csv, 'utf8'), { site: args.site, from: args.from, kind: args.kind, useRecord: args['use-record'], spareLevel: level('spare-level'), useLevel: level('use-level'),
    others: args.compare ? readFileSync(args.compare, 'utf8') : null, compareRecord: args['compare-record'], compareLevel: level('compare-level') });
  const text = report(result);
  console.log(text);
  if (args.out) {
    mkdirSync(args.out, { recursive: true });
    writeFileSync(path.join(args.out, 'report.md'), text);
    writeFileSync(path.join(args.out, 'decision.json'), `${JSON.stringify(result.assessment, null, 2)}\n`);
    if (result.permit?.needs_install) console.error('No mint permit written: it needs the ethers package. Run npm ci first.');
    else if (result.permit) writeFileSync(path.join(args.out, 'permit.json'), `${JSON.stringify(result.permit, null, 2)}\n`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
