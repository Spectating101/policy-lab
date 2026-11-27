import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseHourlyMarketCsv, sha256 } from './lib/renewables_economics.mjs';

const options = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const m = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!m) throw new Error('Use --key=value, got ' + arg);
  return [m[1], m[2]];
}));
async function main() {
  const year = Number(options.year);
  if (!Number.isInteger(year) || year < 2015 || year > 2100 || !options['quarter-dir'] || !options.csv || !options.manifest) {
    throw new Error('Use --year=2025 --quarter-dir=DIR --csv=FILE --manifest=FILE');
  }
  const quarters = [], lines = ['timestamp_utc,day_ahead_eur_mwh,solar_generation_mwh'];
  let expectedTime = Date.UTC(year, 0, 1);
  for (const index of [1, 2, 3, 4]) {
    const file = join(options['quarter-dir'], 'q' + index + '.csv');
    const manifestFile = join(options['quarter-dir'], 'q' + index + '.json');
    const [text, json] = await Promise.all([readFile(file, 'utf8'), readFile(manifestFile, 'utf8')]);
    const manifest = JSON.parse(json);
    if (manifest.schema !== 'policylab.smard_snapshot.v0.1' || sha256(text) !== manifest.csv_sha256) throw new Error('Invalid quarterly snapshot/digest in ' + file);
    const rows = parseHourlyMarketCsv(text);
    if (rows.length !== manifest.row_count || rows[0].timestampMs !== expectedTime) throw new Error('Quarterly time continuity mismatch in ' + file);
    const ending = Date.UTC(year, index * 3, 1);
    if (rows.at(-1).timestampMs + 3_600_000 !== ending) throw new Error('Quarterly end mismatch in ' + file);
    if (manifest.period_start_inclusive_utc !== rows[0].timestamp_utc || manifest.period_end_exclusive_utc !== new Date(ending).toISOString()) throw new Error('Quarterly manifest period mismatch in ' + file);
    lines.push(...text.trim().split(/\r?\n/).slice(1));
    quarters.push({
      quarter: index, start_utc: manifest.period_start_inclusive_utc,
      end_utc: manifest.period_end_exclusive_utc, row_count: rows.length,
      csv_sha256: manifest.csv_sha256, retrieved_at_utc: manifest.retrieved_at_utc,
      price_urls: manifest.sources.market, solar_urls: manifest.sources.solar,
    });
    expectedTime = ending;
  }
  if (expectedTime !== Date.UTC(year + 1, 0, 1)) throw new Error('No full annual coverage');
  const csv = lines.join('\n') + '\n';
  const rows = parseHourlyMarketCsv(csv);
  const total = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3_600_000;
  if (rows.length !== total || lines.length !== total + 1) throw new Error('Annual hourly coverage mismatch');
  const manifest = {
    schema: 'policylab.smard_annual_snapshot.v0.1',
    year,
    publisher: 'Bundesnetzagentur | SMARD.de',
    license: 'CC BY 4.0',
    source_license: 'https://www.smard.de/en/datennutzung',
    market_price_series: 'SMARD filter 4169, DE-LU day-ahead hourly EUR/MWh',
    solar_generation_series: 'SMARD filter 4068, DE German PV generation hourly MWh',
    period_start_inclusive_utc: rows[0].timestamp_utc,
    period_end_exclusive_utc: new Date(Date.UTC(year + 1, 0, 1)).toISOString(),
    row_count: total, csv_sha256: sha256(csv), quarterly_components: quarters,
    classification: 'OBSERVED_PUBLIC_MARKET_DATA; German system aggregate, NOT a site measurement',
    caveats: ['DE-LU wholesale market and German production geography not identical', 'Data may be revised', 'Digest identifies local content but cannot authenticate remote publisher'],
  };
  await mkdir(dirname(options.csv), { recursive: true });
  await mkdir(dirname(options.manifest), { recursive: true });
  await writeFile(options.csv, csv);
  await writeFile(options.manifest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify({ csv: options.csv, hours: total, annual_sha256: manifest.csv_sha256, manifests: quarters.length }, null, 2));
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
