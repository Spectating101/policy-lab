import {describe,it,expect} from 'vitest';
import {assessDirectionalGridRegisterCsv} from './valueV3DirectionalAssessment.js';
import {makeEvidenceCheckBrief} from './e11ProductBrief.js';
const h='window_start,window_end,grid_import_kwh,grid_export_kwh,solar_generation_kwh';
const rows=[
 '2025-07-15T00:00:00+00:00,2025-07-15T00:15:00+00:00,0.1,0,0.2',
 '2025-07-15T00:15:00+00:00,2025-07-15T00:30:00+00:00,0,0.3,0.7',
 '2025-07-15T00:30:00+00:00,2025-07-15T00:45:00+00:00,0.08,0,0.1',
 '2025-07-15T00:45:00+00:00,2025-07-15T01:00:00+00:00,0.1,0,0',
];
const data=h+'\n'+rows.join('\n')+'\n';
describe('V3 real directional register observation versus certified right',()=>{
 it('records positive measured export while keeping all eligibility policies blocked',async()=>{
  const r=await assessDirectionalGridRegisterCsv({text:data});
  expect(r.source_type).toBe('FLUVIUS_STYLE_DIRECTIONAL_GRID_SOURCE_REPORTED_L0');
  expect(r.support.map(x=>x.value)).toEqual([0.3,0.28,1]);
  expect(r.policies).toHaveLength(3);
  expect(r.policies.every(p=>p.result==='BLOCKED')).toBe(true);
  expect(r.provenance_level).toBe('L0');
  expect(r.original_objects.evidence.intervals[1].export_kwh).toBe(0.3);
  expect(r.original_objects.evidence.intervals.every(x=>x.eligible_surplus_kwh===0&&x.site_load_kwh===null)).toBe(true);
  const memo=makeEvidenceCheckBrief(r);
  expect(memo).toContain('0.3 kWh');
  expect(memo).toContain('source-reported positive export');
  expect(memo).toContain('3 of 3 research policies BLOCK');
  expect(memo).not.toContain('2025-07-15T00:00:00+00:00,');
 });
 it('rejects bad timestamp, unmeasured export, missing PV, negative quantities',async()=>{
  const mutations=[
   data.replace('grid_export_kwh','eligible_surplus_kwh'),
   data.replace('0,0.3,0.7','0,-0.3,0.7'),
   data.replace('0,0.3,0.7','0,0.3,'),
   data.replace(rows[1],rows[0]),
   data.replace('2025-07-15T00:30:00+00:00,0,0.3','2025-07-15T00:45:00+00:00,0,0.3')
  ];
  for(const text of mutations) await expect(assessDirectionalGridRegisterCsv({text})).rejects.toThrow();
 });
 it('preserves documented blind spots for plausible swapped channel labels',async()=>{
  const swapped=[h,...rows.map(r=>{
   const a=r.split(',');[a[2],a[3]]=[a[3],a[2]];return a.join(',');
  })].join('\n')+'\n';
  const r=await assessDirectionalGridRegisterCsv({text:swapped});
  expect(r.support.map(x=>x.value)).toEqual([0.28,0.3,1]);
  expect(r.policies.every(x=>x.result==='BLOCKED')).toBe(true);
  expect(r.source_record.signed_operator_proven).toBe(false);
 });
});
