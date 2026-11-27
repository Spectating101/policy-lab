import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const FILTERS = [
  { id: 4169, region: 'DE-LU', label: 'Day-ahead market price (EUR/MWh)' },
  { id: 4068, region: 'DE', label: 'Actual photovoltaic generation (MWh per hour)' },
];
const periodMs = 3_600_000;
const sha256 = (v) => createHash('sha256').update(v).digest('hex');
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const m = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!m) throw new Error(`Expected --option=value, got ${arg}`);
  return [m[1], m[2]];
}));
const parseDate = (s, label) => {
  if (!/^\d{4}-\d\d-\d\d$/.test(s || '')) throw new Error(`Expected --${label}=YYYY-MM-DD`);
  const ms = Date.parse(s + 'T00:00:00.000Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== s) throw new Error(`Invalid ${label}`);
  return ms;
};
async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.json();
  } finally { clearTimeout(timer); }
}
async function getSeries(filter, startMs, endMs) {
  const prefix = `https://www.smard.de/app/chart_data/${filter.id}/${filter.region}`;
  const indexUrl = `${prefix}/index_hour.json`;
  const index = await fetchJson(indexUrl);
  const stamps = index.timestamps;
  if (!Array.isArray(stamps) || stamps.length === 0 || stamps.some((t, i) => !Number.isSafeInteger(t) || (i && t <= stamps[i - 1]))) throw new Error(`Invalid SMARD index ${indexUrl}`);
  const selected = stamps.filter((stamp, i) => stamp < endMs && (stamps[i + 1] ?? Infinity) > startMs);
  if (!selected.length) throw new Error(`SMARD has no coverage: ${filter.label}`);
  const urls = [indexUrl];
  const values = new Map();
  for (const stamp of selected) {
    const url = `${prefix}/${filter.id}_${filter.region}_hour_${stamp}.json`;
    const data = await fetchJson(url);
    urls.push(url);
    if (!Array.isArray(data.series)) throw new Error(`Malformed series at ${url}`);
    for (const point of data.series) {
      if (!Array.isArray(point) || point.length !== 2) throw new Error(`Malformed observation at ${url}`);
      const [ts, value] = point;
      if (!Number.isSafeInteger(ts) || ts % periodMs !== 0) throw new Error(`Unexpected timestamp at ${url}`);
      if (ts < startMs || ts >= endMs) continue;
      if (value === null || !Number.isFinite(value)) throw new Error(`Missing/invalid published observation at ${new Date(ts).toISOString()} in ${url}`);
      if (values.has(ts)) throw new Error(`Overlapping published intervals at ${new Date(ts).toISOString()}`);
      values.set(ts, value);
    }
  }
  return { values, urls };
}
async function main() {
  const start = parseDate(args.start, 'start'), end = parseDate(args.end, 'end');
  if (!(end > start) || end - start > 93 * 24 * periodMs) throw new Error('Range must be positive and <= 93 UTC days');
  if (!args.csv || !args.manifest) throw new Error('Use --csv=FILE --manifest=FILE');
  const [price, solar] = await Promise.all(FILTERS.map((f) => getSeries(f, start, end)));
  const csv = ['timestamp_utc,day_ahead_eur_mwh,solar_generation_mwh'];
  for (let t = start; t < end; t += periodMs) {
    if (!price.values.has(t) || !solar.values.has(t)) throw new Error(`Missing synchronized hour: ${new Date(t).toISOString()}`);
    if (solar.values.get(t) < 0) throw new Error(`Negative PV generation at ${new Date(t).toISOString()}`);
    csv.push(`${new Date(t).toISOString()},${price.values.get(t)},${solar.values.get(t)}`);
  }
  const content = csv.join('\n') + '\n';
  const manifest = {
    schema: 'policylab.smard_snapshot.v0.1',
    publisher: 'Bundesnetzagentur | SMARD.de',
    license: 'CC BY 4.0',
    retrieved_at_utc: new Date().toISOString(),
    license_url: 'https://www.smard.de/en/datennutzung',
    source_api_documentation: 'https://github.com/bundesAPI/smard-api/blob/main/openapi.yaml',
    market_price_series: FILTERS[0],
    pv_generation_series: FILTERS[1],
    period_start_inclusive_utc: new Date(start).toISOString(),
    period_end_exclusive_utc: new Date(end).toISOString(),
    resolution: 'hour',
    interval_energy_unit: 'MWh',
    price_unit: 'EUR/MWh',
    row_count: csv.length - 1,
    csv_sha256: sha256(content),
    sources: { market: price.urls, solar: solar.urls },
    warning: 'Joined DE-LU bidding-zone wholesale price with DE aggregate solar generation; system data, not an individual plant; data can be revised by publisher.',
  };
  await mkdir(dirname(args.csv), { recursive: true });
  await mkdir(dirname(args.manifest), { recursive: true });
  await writeFile(args.csv, content);
  await writeFile(args.manifest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify({ csv: args.csv, manifest: args.manifest, hours: manifest.row_count, sha256: manifest.csv_sha256 }, null, 2));
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
