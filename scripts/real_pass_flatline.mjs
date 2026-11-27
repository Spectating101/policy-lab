// Pinpoint the existing flatline check's rounded bucket, retaining evidence locally.
import fs from 'node:fs';
import { importScreenCsv } from '../packages/constraint-core/src/screenCsv.js';
import { solarElevationDeg } from '../packages/constraint-core/src/contextChecks.js';

const pre = JSON.parse(fs.readFileSync('docs/real-pass-check/PRE_SCREEN.json'));
const meta = pre.families.flatMap(f => f.systems).find(s => s.system_id === 4903);
const [site] = importScreenCsv(fs.readFileSync(meta.mapped_path, 'utf8'), { allowSparseSites: true });
const runs = [];
let run = [], lastKey = null, lastEnd = null;
for (const iv of site.intervals) {
  const power = iv.generation_kwh / ((iv.window_end - iv.window_start) / 3600000);
  const active = power >= site.capacity_kw * .05 && power < site.capacity_kw * .9
    && solarElevationDeg((iv.window_start + iv.window_end) / 2, site.lat, site.lon) > 10;
  const key = Math.round(iv.generation_kwh * 1000);
  if (!active || iv.window_start !== lastEnd || key !== lastKey) {
    if (run.length >= 6) runs.push(run);
    run = [];
  }
  if (active) run.push({ time: new Date(iv.window_start).toISOString(), kw: power, kwh: iv.generation_kwh, key });
  lastKey = active ? key : null;
  lastEnd = active ? iv.window_end : null;
}
if (run.length >= 6) runs.push(run);
runs.sort((a, b) => b.length - a.length);
fs.writeFileSync('downloads/real-pass-check/flatline-evidence.json', JSON.stringify(runs, null, 2) + '\n');
console.log(`Located ${runs.length} rounded runs; longest ${runs[0]?.length ?? 0} readings. Raw excerpts remain ignored.`);
