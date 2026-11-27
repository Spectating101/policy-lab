import {describe,it,expect} from 'vitest';
import {assessInverterHourlyCsv} from './e12InverterAssessment';
import {makeEvidenceCheckBrief} from './e11ProductBrief';
import sample from './rc1PublishedInverterSample';

describe('Evidence Readiness analyst memo',()=>{
 it('generates a source-scoped, readable real-data decision without claiming export or certification',async()=>{
  const report=await assessInverterHourlyCsv({
   text:sample,capacityKw:50,utcOffset:'+03:00',
   filename:'published-site-a.csv',
   evaluatedAt:'2026-10-20T00:00:00.000Z'
  });
  const brief=makeEvidenceCheckBrief(report);
  expect(brief).toContain('NOT READY — all research policies block this claim');
  expect(brief).toContain('366.2526 kWh');
  expect(brief).toContain('3 of 3 research policies BLOCK');
  expect(brief).toContain('POSITIVE_SURPLUS');
  expect(brief).toContain('SIGNED_EVIDENCE');
  expect(brief).toContain('Utility grid-export meter');
  expect(brief).toContain(report.source_record.original_file_sha256);
  expect(brief).toContain(report.case_id);
  expect(brief).toContain('native inverter-power-only CSV');
  expect(brief).toContain('same gross production estimate');
  expect(brief).toContain('NOT independently authenticated');
  expect(brief).not.toContain('2025-08-18 00:00:00,');
  expect(brief).not.toContain('2025-08-19 23:00:00,');
  expect(brief).not.toContain('grid export is proved');
  for(const p of report.policies)expect(brief).toContain(p.decision_id);
 });
 it('labels permissive results as hypothetical, never as certificates or real entitlements',()=>{
  const simulated={source_type:'BROWSER_LOCAL_UNSIGNED_CSV',title:'Fictional L0 data',
   question:'Can unsigned input support a research scenario?',case_id:'FAKE-CASE',
   source_record:{evidence_hash:'0'.repeat(64)},
   provenance_level:'L0',model_validation:'EXPLORATORY_ONLY',
   policies:[
    {policy:'LAB-CASE-OPEN-004',result:'ADMIT_WITH_LIMIT',admitted_maximum_kwh:4.5,blocking_rules:[],decision_id:'a'},
    {policy:'ENERGY-CASE-PILOT-005',result:'BLOCKED',admitted_maximum_kwh:0,blocking_rules:['SIGNED_EVIDENCE'],decision_id:'b'},
    {policy:'ENERGY-CASE-STRICT-006',result:'BLOCKED',admitted_maximum_kwh:0,blocking_rules:['MIN_PROVENANCE'],decision_id:'c'}
   ],support:[{label:'Declared generation',value:7,unit:'kWh',kind:'TEST'}],
   next_evidence:['Independently authenticated source']};
  const brief=makeEvidenceCheckBrief(simulated);
  expect(brief).toContain('RESEARCH SIMULATION ONLY');
  expect(brief).toContain('4.5 claim units (simulation)');
  expect(brief).toContain('2 of 3 research policies BLOCK');
  expect(brief).toContain('permission to issue or sell energy');
  expect(brief).not.toMatch(/\| LAB-CASE-OPEN-004 \| CERTIFIED \|/);
 });
 it('rejects partial assessment input rather than inventing a policy outcome',()=>{
  expect(()=>makeEvidenceCheckBrief({policies:[]})).toThrow(/requires three/);
  expect(()=>makeEvidenceCheckBrief(null)).toThrow(/requires three/);
 });
});
