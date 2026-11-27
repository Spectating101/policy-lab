/** Generate the public review brief from the same actual E12 Policy Lab assessment.
 * Input already source-hash checked by the RC1 package builder. Not a freehand
 * invented source interpretation or an authenticated meter report.
 */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessInverterHourlyCsv} from '../frontend/src/lib/e12InverterAssessment.js';
import {makeEvidenceCheckBrief} from '../frontend/src/lib/e11ProductBrief.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.join(root,'docs/product/rc1/site_a_frozen_48h.csv');
const protocol=JSON.parse(await readFile(path.join(root,'docs/product/rc1/BENCHMARK_PROTOCOL_FROZEN.json')));
const result=JSON.parse(await readFile(path.join(root,'docs/product/rc1/results.json')));
const published=result.source_manifests.find(x=>x.site==='site_a');
const bytes=await readFile(source);
const digest=createHash('sha256').update(bytes).digest('hex');
assert.equal(digest,published.excerpt_sha256);
const report=await assessInverterHourlyCsv({
 text:bytes.toString('utf8'),capacityKw:protocol.sources[0].capacity_kw,
 utcOffset:protocol.sources[0].offset,filename:'published-site-a-aug-2025.csv',
 evaluatedAt:'2026-10-20T00:00:00.000Z'
});
assert(report.policies.every(x=>x.result==='BLOCKED'));
assert.equal(report.support.find(x=>x.kind==='INVERTER_GENERATION_ESTIMATE_NOT_GRID_EXPORT').value,366.2526);
const header=[
 '> **REAL PUBLISHED-SOURCE EXEMPLAR — NON-CERTIFYING RESEARCH ONLY.**',
 '> Source: Linca et al., PV-Generation-Dataset,',
 '> https://github.com/upb-nlp/PV-Generation-Dataset',
 '> Publisher declares CC BY 4.0; original revision '+protocol.sources[0].revision+'.',
 '> Assessment uses source-pinned 2025-08-18/19 hourly inverter records.',
 '> Nameplate 50 kW and fixed UTC +03:00 are declared assumptions.',
 '> This is not a signed revenue-grade grid meter or custody record.',
 ''
].join('\n');
const brief=header+'\n'+makeEvidenceCheckBrief(report);
if(brief.includes('site_load_kwh=')||brief.includes('eligible_surplus_kwh='))
 throw Error('Unexpected raw interval data in brief');
const dest=path.join(root,'docs/product/rc1/PUBLIC_SITE_A_DECISION_BRIEF.md');
await writeFile(dest,brief);
console.log(JSON.stringify({path:dest,source_sha256:digest,lines:brief.split('\n').length,
 policies:report.policies.map(p=>p.result),bytes:Buffer.byteLength(brief)},null,2));
