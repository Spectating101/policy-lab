import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { digest, HOUR_MS, buildSpainHourlyCsv, madridPeriodKey } from './lib/renewables_spain_sources.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const m = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!m) throw new Error('Expected --key=value: ' + arg);
  return [m[1], m[2]];
}));
function dateMs(input, key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input || '')) throw new Error('Required --' + key + '=YYYY-MM-DD');
  const value = Date.parse(input + 'T00:00:00.000Z');
  if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 10) !== input) throw new Error('Invalid UTC date ' + input);
  return value;
}
const DATE_WINDOW_LIMIT = 31 * 24 * HOUR_MS;
async function getText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { Accept: '*/*', 'User-Agent': 'PolicyLabResearch/0.1 academic-market-reproduction' } });
  if (!response.ok) throw new Error('GET ' + url + ' returned HTTP ' + response.status);
  return response.text();
}
async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(40000), headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('GET ' + url + ' returned HTTP ' + response.status);
  return { text: await response.text(), url };
}
async function main() {
  const start = dateMs(args.start, 'start'), end = dateMs(args.end, 'end');
  if (end <= start || end - start > DATE_WINDOW_LIMIT) throw new Error('Period must be 1–31 consecutive UTC days');
  if (!args.csv || !args.manifest) throw new Error('Required --csv=... --manifest=...');
  const localDates = new Set();
  for (let t = start; t < end; t += HOUR_MS) localDates.add(madridPeriodKey(t).date);
  const dates = [...localDates].sort();
  if (dates.length > 33) throw new Error('Unexpected local-day count');
  const dailyFiles = {};
  const omieSources = [];
  // Small batches reduce rate pressure on the official market archive.
  for (let i = 0; i < dates.length; i += 4) {
    const items = await Promise.all(dates.slice(i, i + 4).map(async (day) => {
      const url = 'https://www.omie.es/en/file-download?parents=marginalpdbc&filename=marginalpdbc_' + day.replace(/-/g, '') + '.1';
      const text = await getText(url);
      if (!text.startsWith('MARGINALPDBC;')) throw new Error('Unexpected OMIE file content for ' + day);
      return { day, url, text };
    }));
    for (const { day, url, text } of items) {
      dailyFiles[day] = text;
      omieSources.push({ local_date: day, url, sha256: digest(text), bytes: Buffer.byteLength(text) });
    }
  }
  const energyChartsUrl = 'https://api.energy-charts.info/v2/public_power?country=es&start=' +
    encodeURIComponent(new Date(start).toISOString().replace('.000', '')) + '&end=' +
    encodeURIComponent(new Date(end).toISOString().replace('.000', ''));
  const energyResponse = await getJson(energyChartsUrl);
  const solar = JSON.parse(energyResponse.text);
  const csv = buildSpainHourlyCsv({ omieDayFiles: dailyFiles, energyChartsData: solar, startUtcMs: start, endUtcMs: end });
  const manifest = {
    schema: 'policylab.spain_market_snapshot.v0.1',
    retrieval_utc: new Date().toISOString(),
    period_start_inclusive_utc: new Date(start).toISOString(),
    period_end_exclusive_utc: new Date(end).toISOString(),
    row_count: (end - start) / HOUR_MS,
    csv_sha256: digest(csv),
    price: {
      publisher: 'OMIE (Operador del Mercado Ibérico de Energía)',
      market: 'ES day-ahead, local Europe/Madrid, 24 1-based market-hour periods per non-DST day',
      unit: 'EUR/MWh',
      column: 'sixth semicolon-delimited field (Spain, following Portuguese price)',
      urls_and_raw_sha256: omieSources,
      reuse_terms: 'Review OMIE site data reuse terms independently before republishing original files',
    },
    solar: {
      publisher: 'Fraunhofer ISE, Energy-Charts',
      source: energyResponse.url,
      source_sha256: digest(energyResponse.text),
      source_bytes: Buffer.byteLength(energyResponse.text),
      source_generated_at: solar.generated_at,
      license: solar.license,
      series_id: 'solar',
      definition: 'Aggregate solar production, not independently established photovoltaic-only production or revenue-grade metering',
      source_unit: 'MW',
      converted_unit: 'MWh per hourly interval',
      conversion: 'four quarter-hourly MW observations integrated as sum(MW * 0.25 hour)',
    },
    utc_join: 'Madrid civil date and hour mapped from each UTC hour, 15-minute solar aggregated to hourly MWh; 100% non-null coverage required',
    evidence_limit: 'Public-system aggregates, not plant-level energy, PPA/CfD transactions, or proved market settlement',
  };
  await mkdir(dirname(args.csv), { recursive: true });
  await mkdir(dirname(args.manifest), { recursive: true });
  await writeFile(args.csv, csv);
  await writeFile(args.manifest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify({ files: [args.csv, args.manifest], hours: manifest.row_count, local_file_days: dates.length, csv_sha256: manifest.csv_sha256, solar_source_sha256: manifest.solar.source_sha256 }, null, 2));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
