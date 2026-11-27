import { createHash } from 'node:crypto';
export const digest = (content) => createHash('sha256').update(content).digest('hex');
export const QUARTER_MS = 15 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
const madridClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', hourCycle: 'h23',
});
export function madridPeriodKey(timestampMs) {
  if (!Number.isSafeInteger(timestampMs)) throw new Error('Invalid UTC timestamp');
  const x = Object.fromEntries(madridClock.formatToParts(new Date(timestampMs)).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return { date: x.year + '-' + x.month + '-' + x.day, period: Number(x.hour) + 1 };
}
const exactNumber = (value, label) => {
  if (value === '' || value == null || !Number.isFinite(Number(value))) throw new Error('Invalid ' + label);
  return Number(value);
};

/** OMIE historical MARGINALPDBC semicolon file with Portugal in column 5, Spain in 6. */
export function parseOmieDay(body, yyyyMmDd) {
  const lines = body.replace(/\r/g, '').trim().split('\n');
  if (lines.shift() !== 'MARGINALPDBC;') throw new Error('Incorrect OMIE file header');
  const byPeriod = new Map();
  for (const line of lines) {
    if (line === '*') continue;
    const fields = line.split(';');
    if (fields.length !== 7 || fields[6] !== '') throw new Error('Malformed OMIE row');
    const [year, month, day, periodText, portugalPrice, spainPrice] = fields;
    const date = year + '-' + month + '-' + day;
    if (date !== yyyyMmDd) throw new Error('Unexpected OMIE date ' + date);
    const period = Number(periodText);
    if (!Number.isInteger(period) || period < 1 || period > 24 || String(period) !== String(Number(periodText))) throw new Error('Unexpected OMIE period; adapter covers 24-hour days only');
    if (byPeriod.has(period)) throw new Error('Duplicate OMIE period');
    exactNumber(portugalPrice, 'Portuguese price');
    byPeriod.set(period, exactNumber(spainPrice, 'Spanish day-ahead price'));
  }
  if (byPeriod.size !== 24 || Array.from({ length: 24 }, (_, i) => i + 1).some((i) => !byPeriod.has(i))) {
    throw new Error('Incomplete OMIE daily price file for ' + yyyyMmDd);
  }
  return byPeriod;
}

/** Fraunhofer Energy-Charts public_power v2; 15-minute MW -> hourly energy MWh. */
export function hourlySpanishSolar(data, startUtcMs, endUtcMs) {
  if (data.schema_version !== '2.0' || data.endpoint !== 'public_power' || data.country !== 'es' || data.unit !== 'MW' ||
      data.timezone !== 'Europe/Madrid' || data.interval_minutes !== 15 || !Array.isArray(data.data) ||
      !data.series?.some((s) => s.id === 'solar') || !String(data.license).includes('CC BY 4.0')) {
    throw new Error('Unexpected Spanish Energy-Charts response contract');
  }
  const byQuarter = new Map();
  for (const record of data.data) {
    const ms = Date.parse(record.timestamp);
    if (!Number.isSafeInteger(ms) || !/[+-]\d{2}:\d{2}$/.test(record.timestamp) || ms % QUARTER_MS !== 0) throw new Error('Invalid offset-aware 15-minute generation timestamp');
    if (ms < startUtcMs || ms >= endUtcMs) continue;
    if (byQuarter.has(ms)) throw new Error('Duplicate Spanish solar interval');
    const mw = exactNumber(record.values?.solar, 'Spain solar MW');
    if (mw < 0) throw new Error('Negative Spanish solar MW');
    byQuarter.set(ms, mw);
  }
  const result = new Map();
  for (let t = startUtcMs; t < endUtcMs; t += HOUR_MS) {
    let energy = 0;
    for (let q = 0; q < 4; q++) {
      const watt = byQuarter.get(t + q * QUARTER_MS);
      if (watt === undefined) throw new Error('Missing solar 15-minute interval at ' + new Date(t + q * QUARTER_MS).toISOString());
      energy += watt / 4;
    }
    result.set(t, energy);
  }
  if (byQuarter.size !== (endUtcMs - startUtcMs) / QUARTER_MS) throw new Error('Unexpected 15-minute solar interval count');
  return result;
}

export function buildSpainHourlyCsv({ omieDayFiles, energyChartsData, startUtcMs, endUtcMs }) {
  const solarHours = hourlySpanishSolar(energyChartsData, startUtcMs, endUtcMs);
  const parsedDays = new Map(Object.entries(omieDayFiles).map(([date, body]) => [date, parseOmieDay(body, date)]));
  const rows = ['timestamp_utc,day_ahead_eur_mwh,solar_generation_mwh'];
  let observed = 0;
  for (let ms = startUtcMs; ms < endUtcMs; ms += HOUR_MS) {
    const { date, period } = madridPeriodKey(ms);
    const price = parsedDays.get(date)?.get(period);
    if (price === undefined) throw new Error('Missing OMIE price for Spanish civil time ' + date + ' period ' + period);
    rows.push(new Date(ms).toISOString() + ',' + price + ',' + solarHours.get(ms));
    observed++;
  }
  if (observed !== (endUtcMs - startUtcMs) / HOUR_MS) throw new Error('Incomplete UTC price/solar hour join');
  return rows.join('\n') + '\n';
}
