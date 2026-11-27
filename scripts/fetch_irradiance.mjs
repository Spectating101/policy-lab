#!/usr/bin/env node
// Fetch daily solar irradiance (NASA POWER ALLSKY_SFC_SW_DWN, kWh/m2/day) for the fleet screen's
// weather check, in the { '<cell>': { 'YYYYMMDD': value } } form screenFleet expects.
//
//   node scripts/fetch_irradiance.mjs --lat -33.86 --lon 151.2 --start 2026-05-31 --end 2026-06-05 --out FILE
//
// This is the same source and parameter the claim-readiness benchmark v2 used (community RE, SYN1deg
// 1-degree cells). Only the coordinates and dates are sent. NASA POWER marks days not yet available
// with -999; those are left out, so a period missing a day is "could not check", not a pass.
import { writeFile } from 'node:fs/promises';
import { cellOf } from '../packages/constraint-core/src/fleetScreen.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const lat = Number(opt('lat')); const lon = Number(opt('lon'));
const day = (value) => String(value ?? '').replaceAll('-', '');
if (!Number.isFinite(lat) || !Number.isFinite(lon) || !/^\d{8}$/.test(day(opt('start'))) || !/^\d{8}$/.test(day(opt('end'))) || !opt('out')) {
  console.error('usage: fetch_irradiance.mjs --lat N --lon N --start YYYY-MM-DD --end YYYY-MM-DD --out FILE');
  process.exit(2);
}
const url = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&longitude=${lon}&latitude=${lat}&start=${day(opt('start'))}&end=${day(opt('end'))}&format=JSON`;
const response = await fetch(url);
if (!response.ok) throw new Error(`NASA POWER returned ${response.status}`);
const body = await response.json();
const daily = Object.fromEntries(Object.entries(body.properties.parameter.ALLSKY_SFC_SW_DWN).filter(([, v]) => Number.isFinite(v) && v >= 0));
const out = {
  _source: `NASA POWER daily ALLSKY_SFC_SW_DWN (kWh/m2/day), community RE, ${body.header?.api?.version ?? 'unknown version'}, point ${lat},${lon}, fetched ${new Date().toISOString().slice(0, 10)}`,
  [cellOf(lat, lon)]: daily,
};
await writeFile(opt('out'), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ cell: cellOf(lat, lon), days: Object.keys(daily).length, out: opt('out') }));
