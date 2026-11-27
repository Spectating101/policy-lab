import {describe,it,expect} from 'vitest';
import {assessAusgridGrossMeterCsv} from './valueV2AusgridAssessment';
import {makeEvidenceCheckBrief} from './e11ProductBrief';
const header=['customer_id','window_start','window_end','gross_generation_kwh',
 'general_consumption_kwh','controlled_load_kwh'].join(',');
const sample=[header,
 'TEST-1,2010-07-01T00:00:00+10:00,2010-07-01T00:30:00+10:00,0,0.5,0.3',
 'TEST-1,2010-07-01T00:30:00+10:00,2010-07-01T01:00:00+10:00,0.2,0.2,0.1',
 'TEST-1,2010-07-01T01:00:00+10:00,2010-07-01T01:30:00+10:00,0.4,0.3,0',
 'TEST-1,2010-07-01T01:30:00+10:00,2010-07-01T02:00:00+10:00,0.1,0.4,0',
 ''].join('\n');
describe('Ausgrid typed-channel decision adapter',()=>{
 it('preserves GG, GC and CL separately, blocks 3 policies and keeps assurance L0',async()=>{
  const r=await assessAusgridGrossMeterCsv({text:sample,capacityKw:2});
  expect(r.support.map(x=>x.value)).toEqual([0.7,1.4,0.4]);
  expect(r.support[0].kind).toContain('NOT_NET_EXPORT');
  expect(r.source_type).toBe('AUSGRID_STYLE_GROSS_METER_CHANNELS_L0_UNVERIFIED');
  expect(r.policies).toHaveLength(3);
  expect(r.policies.every(p=>p.result==='BLOCKED')).toBe(true);
  expect(r.provenance_level).toBe('L0');
  expect(r.original_objects.evidence.intervals.every(x=>
   x.export_kwh===null && x.site_load_kwh===null && x.eligible_surplus_kwh===0)).toBe(true);
  expect(r.next_evidence.join(' ')).toMatch(/grid-export meter/);
  const brief=makeEvidenceCheckBrief(r);
  expect(brief).toContain('0.7 kWh');
  expect(brief).toContain('3 of 3 research policies BLOCK');
  expect(brief).toContain('GC and CL');
  expect(brief).toContain('net export');
  expect(brief).not.toContain('2010-07-01T00:00:00+10:00,');
 });
 it('rejects broken interval edges, mixed site IDs, physical impossibility and contradictory schemas',async()=>{
  const cases=[
   sample.replace('2010-07-01T01:00:00+10:00,2010-07-01T01:30:00+10:00',
    '2010-07-01T01:30:00+10:00,2010-07-01T02:00:00+10:00'),
   sample.replace('TEST-1,2010-07-01T00:30','TEST-2,2010-07-01T00:30'),
   sample.replace('0.4,0.3,0','15,0.3,0'),
   sample.replace('gross_generation_kwh','export_kwh'),
   sample.replace('0.2,0.2,0.1','-0.2,0.2,0.1')
  ];
  for(const text of cases)await expect(assessAusgridGrossMeterCsv({text,capacityKw:2})).rejects.toThrow();
 });
 it('a plausible swap remains an admitted research limitation, not invented detection',async()=>{
  const validSwap=sample.split('\n').map((line,i)=>{
   if(i===0||!line)return line;
   const c=line.split(',');[c[3],c[4]]=[c[4],c[3]];return c.join(',');
  }).join('\n');
  const r=await assessAusgridGrossMeterCsv({text:validSwap,capacityKw:2});
  expect(r.policies.every(x=>x.result==='BLOCKED')).toBe(true);
  expect(r.support[0].value).toBe(1.4);
  expect(r.source_record.signed_operator_proven).toBe(false);
 });
});
