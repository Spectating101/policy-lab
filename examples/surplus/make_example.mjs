// Writes homes.csv: six made-up homes with electric hot water, 15 February to 30 April 2026, hourly.
// Homes 1 to 4 use about 40% more when power is spare. Homes 5 and 6 change nothing.
import { writeFileSync } from 'node:fs';
let seed = 20261225;
// mulberry32: small, repeatable, and good enough that neighbouring draws are unrelated.
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const start = Date.UTC(2026, 1, 15);
const end = Date.UTC(2026, 4, 1);
const lines = ['timestamp,spare_kwh,home 1,home 2,home 3,home 4,home 5,home 6'];
let windy = 0;
for (let t = start; t < end; t += 3_600_000) {
  const hour = new Date(t).getUTCHours();
  if (hour === 0) windy = random() < 0.4 ? 1 : 0;
  const spare = windy && (hour < 6 || hour >= 22) ? 12 + Math.round(random() * 80) / 10 : 0;
  const shape = 0.25 + (hour >= 6 && hour <= 8 ? 0.45 : 0) + (hour >= 17 && hour <= 21 ? 0.7 : 0) + (hour < 5 ? 0.35 : 0);
  const homes = [0.9, 1.3, 1, 0.8, 1.1, 1.2].map((size, k) => (size * shape * (0.6 + 0.8 * random()) * (spare && k < 4 ? 1.4 : 1)).toFixed(3));
  lines.push(`${new Date(t).toISOString().slice(0, 16)}Z,${spare ? spare.toFixed(1) : 0},${homes.join(',')}`);
}
writeFileSync(new URL('homes.csv', import.meta.url), `${lines.join('\n')}\n`);
