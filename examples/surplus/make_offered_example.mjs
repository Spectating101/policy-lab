// Writes offered.csv and comparison.csv: made-up homes with electric hot water, 1 January to 30 April 2026, hourly.
// 24 homes are told about spare power from 1 March. They then use 25% more in spare hours and 8% less in
// all other hours. 48 homes are told nothing. Everyone uses less as the weather warms.
import { writeFileSync } from 'node:fs';
let seed = 20261226;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const start = Date.UTC(2026, 0, 1);
const offers = Date.UTC(2026, 2, 1);
const end = Date.UTC(2026, 4, 1);
const size = Array.from({ length: 72 }, () => 0.6 + 0.8 * random());
const offered = [`timestamp,spare,${Array.from({ length: 24 }, (_, k) => `home ${k + 1}`).join(',')}`];
const comparison = [`timestamp,${Array.from({ length: 48 }, (_, k) => `other ${k + 1}`).join(',')}`];
let windy = 0;
let right = 0;
let used = 0;
for (let t = start; t < end; t += 3_600_000) {
  const hour = new Date(t).getUTCHours();
  if (hour === 0) windy = t >= offers && random() < 0.3 ? 1 : 0;
  const spare = windy && (hour < 6 || hour >= 22);
  const season = 1.15 - 0.3 * ((t - start) / (end - start));
  const shape = season * (0.25 + (hour >= 6 && hour <= 8 ? 0.45 : 0) + (hour >= 17 && hour <= 21 ? 0.7 : 0) + (hour < 5 ? 0.35 : 0));
  const homes = size.map((scale, k) => {
    const plain = scale * shape * (0.6 + 0.8 * random());
    if (k >= 24 || t < offers) return plain.toFixed(2);
    if (spare) { right += 0.25 * plain; used += 1.25 * plain; }
    return (plain * (spare ? 1.25 : 0.92)).toFixed(2);
  });
  const stamp = `${new Date(t).toISOString().slice(0, 16)}Z`;
  offered.push(`${stamp},${spare ? 1 : 0},${homes.slice(0, 24).join(',')}`);
  comparison.push(`${stamp},${homes.slice(24).join(',')}`);
}
writeFileSync(new URL('offered.csv', import.meta.url), `${offered.join('\n')}\n`);
writeFileSync(new URL('comparison.csv', import.meta.url), `${comparison.join('\n')}\n`);
console.log(`planted: ${right.toFixed(1)} kWh extra out of ${used.toFixed(1)} kWh used in spare hours`);
