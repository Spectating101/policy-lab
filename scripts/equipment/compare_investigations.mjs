#!/usr/bin/env node
/** Compare two separately ingested DC studies after an explicitly recorded intervention. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { compareInvestigations, investigateBundle } from './engineering_investigation.mjs';

async function main() {
  const { values } = parseArgs({ options: {
    before: { type: 'string' }, after: { type: 'string' },
    'station-design': { type: 'string' }, case: { type: 'string' },
    intervention: { type: 'string' }, out: { type: 'string' },
    help: { type: 'boolean' },
  } });
  if (values.help) {
    console.log('node scripts/equipment/compare_investigations.mjs --before EXISTING_INTAKE --after SECOND_INTAKE --station-design STATION_JSON --case CASE_JSON --intervention RECORD_JSON --out NEW_FILE');
    return;
  }
  for (const key of ['before', 'after', 'station-design', 'case', 'intervention', 'out'])
    if (!values[key]) throw Error('Missing --' + key);
  const [baseline, candidate, interventionBytes] = await Promise.all([
    investigateBundle({ bundle: values.before,
      designPath: values['station-design'], casePath: values.case }),
    investigateBundle({ bundle: values.after,
      designPath: values['station-design'], casePath: values.case }),
    readFile(values.intervention),
  ]);
  if (interventionBytes.length > 65536) throw Error('Intervention description is oversized');
  const result = compareInvestigations(baseline, candidate, JSON.parse(interventionBytes));
  const dest = path.resolve(values.out);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ conditional_change: result.conditional_change,
    causal_effect_established: false, physical_intervention_verified: false, out: dest }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main().catch(error => { console.error(error.message); process.exitCode = 1; });
