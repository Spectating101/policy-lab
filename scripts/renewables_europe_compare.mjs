import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildEuropeanComparison, renderEuropeanComparison } from './lib/renewables_europe_compare.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!match) throw new Error('Expected --key=value: ' + arg);
  return [match[1], match[2]];
}));
const locations = {
  de: args.de || 'docs/research/data/smard_de_2025_06_hourly.csv',
  deManifest: args['de-manifest'] || 'docs/research/data/smard_de_2025_06_manifest.json',
  es: args.es || 'docs/research/data/omie_energycharts_es_2025_06_hourly.csv',
  esManifest: args['es-manifest'] || 'docs/research/data/omie_energycharts_es_2025_06_manifest.json',
  out: args.out || 'docs/research/data/europe_de_es_2025_06_outputs',
};
try {
  const [germanyCsv, de, spainCsv, es] = await Promise.all([
    readFile(locations.de, 'utf8'), readFile(locations.deManifest, 'utf8'),
    readFile(locations.es, 'utf8'), readFile(locations.esManifest, 'utf8'),
  ]);
  const result = buildEuropeanComparison({
    germanyCsv, germanyManifest: JSON.parse(de),
    spainCsv, spainManifest: JSON.parse(es),
  });
  await mkdir(locations.out, { recursive: true });
  await writeFile(join(locations.out, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  await writeFile(join(locations.out, 'report.md'), renderEuropeanComparison(result));
  console.log(JSON.stringify({
    hours: result.synchronized_hours,
    prices: Object.fromEntries(Object.entries(result.markets).map(([key, val]) => [key, val.observed])),
    both_negative_hours: result.synchronized_price_descriptives.both_negative_price_hours,
    output: locations.out,
  }, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
