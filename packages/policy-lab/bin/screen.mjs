#!/usr/bin/env node
import { readFile, lstat, stat, open, rename, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { screenCsv, screenTable } from '../../constraint-core/src/screenCsv.js';

const HELP = `Usage: policy-lab screen FILE.csv [--out REPORT.json]
  [--lat N --lon N --capacity-kw N --utc-offset-hours N]
  [--unit kwh|kw] [--interval-minutes N]

Long CSV: timestamp,site,kwh (or kw,interval_minutes).
Wide CSV: timestamp,SITE-A,SITE-B (kWh by default).
Timestamps mark interval starts and need Z or an explicit UTC offset.
Context options apply to every site; long-table lat,lon,capacity_kw,
utc_offset_hours columns take precedence. Missing context holds the run.
Writes FILE.csv.screen.json unless --out is given. No data leaves this machine.
Exit: 0 all PASS; 2 any HOLD (report written); 1 bad input or command.
`;

async function distinctOutput(input, output) {
  if (path.resolve(input) === path.resolve(output)) throw new Error('--out must not overwrite the input CSV');
  const source = await stat(input);
  let destination;
  try { destination = await lstat(output); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (destination.isSymbolicLink()) throw new Error('--out must not follow a symbolic link or overwrite the input CSV');
  if (destination.dev === source.dev && destination.ino === source.ino) throw new Error('--out must not overwrite the input CSV through a hard link');
  if (!destination.isFile()) throw new Error('--out must name a regular report file');
}

async function writeReport(input, output, report) {
  await distinctOutput(input, output);
  const temporary = path.join(path.dirname(output), `.${path.basename(output)}.${randomBytes(8).toString('hex')}.tmp`);
  let handle;
  try {
    handle = await open(temporary, 'wx', 0o600);
    await handle.writeFile(JSON.stringify(report, null, 2) + '\n');
    await handle.sync();
    await handle.close();
    handle = null;
    await distinctOutput(input, output);
    await rename(temporary, output);
  } finally {
    await handle?.close();
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

async function main(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) { console.log(HELP); return; }
  const [input, ...args] = argv;
  if (!input || input.startsWith('--')) throw new Error(HELP);
  const options = { defaults: {} };
  let out = `${input}.screen.json`;
  const names = { '--lat': 'lat', '--lon': 'lon', '--capacity-kw': 'capacity_kw', '--utc-offset-hours': 'utc_offset_hours' };
  const seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    if (![...Object.keys(names), '--out', '--unit', '--interval-minutes'].includes(flag)) throw new Error(`unknown option ${flag}\n${HELP}`);
    if (seen.has(flag)) throw new Error(`duplicate option ${flag}`);
    seen.add(flag);
    if (value == null || value.startsWith('--') || value === '') throw new Error(`${flag} needs a value`);
    if (names[flag]) options.defaults[names[flag]] = value;
    else if (flag === '--out') out = value;
    else if (flag === '--unit') options.unit = value;
    else options.intervalMinutes = value;
  }
  await distinctOutput(input, out);
  const report = screenCsv(await readFile(input, 'utf8'), options);
  await writeReport(input, out, report);
  console.log(screenTable(report));
  console.log(`\n${report.boundary}\nJSON report: ${out}`);
  if (report.results.some(r => r.status === 'HOLD')) process.exitCode = 2;
}
main(process.argv.slice(2)).catch(error => {
  console.error(`policy-lab screen: ${error.message}`);
  process.exitCode = 1;
});
