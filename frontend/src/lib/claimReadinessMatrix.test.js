import {describe,it,expect} from 'vitest';
import {makeClaimReadinessMatrix} from './claimReadinessMatrix.js';
import {makeEvidenceCheckBrief} from './e11ProductBrief.js';
import {portableE7Report} from './e7ExternalAssessment.js';
import {assessInverterHourlyCsv} from './e12InverterAssessment.js';
import {assessAusgridGrossMeterCsv} from './valueV2AusgridAssessment.js';
import {assessDirectionalGridRegisterCsv} from './valueV3DirectionalAssessment.js';
import inverterCsv from './rc1PublishedInverterSample.js';

const v2=[
 'customer_id,window_start,window_end,gross_generation_kwh,general_consumption_kwh,controlled_load_kwh',
 'TEST,2010-07-01T00:00:00+10:00,2010-07-01T00:30:00+10:00,0.1,0.3,0.2',
 'TEST,2010-07-01T00:30:00+10:00,2010-07-01T01:00:00+10:00,0.2,0.1,0.3'
].join('\n')+'\n';
const v3=[
 'window_start,window_end,grid_import_kwh,grid_export_kwh,solar_generation_kwh',
 '2025-07-15T00:00:00+00:00,2025-07-15T00:15:00+00:00,0.1,0,0.2',
 '2025-07-15T00:15:00+00:00,2025-07-15T00:30:00+00:00,0,0.3,0.7'
].join('\n')+'\n';

describe('Claim-level reviewer handoff: supported observations do not create energy rights',()=>{
 it('records a bounded inverter generation estimate but refuses invented export and rights',async()=>{
  const r=await assessInverterHourlyCsv({text:inverterCsv,capacityKw:50,utcOffset:'+03:00'});
  const m=makeClaimReadinessMatrix(r);
  expect(m.observation_claims).toHaveLength(1);
  expect(m.observation_claims[0].value_kwh).toBe(366.2526);
  expect(m.observation_claims[0].classification).toBe('SUPPORTED_WITH_SOURCE_LIMITS');
  expect(m.unestablished_claims.map(x=>x.claim)).toContain('INDEPENDENT_GRID_EXPORT');
  expect(m.energy_rights.classification).toBe('BLOCKED_BY_ALL_THREE_RESEARCH_POLICIES');
  expect(m.frozen_research_extract_match).toBe(false);
  const memo=makeEvidenceCheckBrief(r);
  expect(memo).toContain('Claim-by-claim: observable quantities versus unproven rights');
  expect(memo).toContain('366.2526 kWh');
  expect(memo).toContain('Independently metered grid export');
  const report=portableE7Report(r);
  expect(report.claim_readiness).toEqual(m);
  expect(report.original_objects.raw_intervals_withheld_for_privacy).toBe(true);
  expect(JSON.stringify(report)).not.toContain('original_objects":{"evidence":{"intervals"');
 });
 it('keeps gross PV distinct from consumption and from absent export in Ausgrid style inputs',async()=>{
  const r=await assessAusgridGrossMeterCsv({text:v2,capacityKw:2});
  const m=makeClaimReadinessMatrix(r);
  expect(m.observation_claims.map(x=>x.value_kwh)).toEqual([0.3,0.4,0.5]);
  expect(m.unestablished_claims.some(x=>x.claim==='INDEPENDENT_GRID_EXPORT'&&x.value_kwh===null)).toBe(true);
  expect(m.observation_claims.every(x=>x.independently_authenticated===false)).toBe(true);
  expect(makeEvidenceCheckBrief(r)).toContain('Source-labeled controlled load');
 });
 it('explicitly acknowledges directional grid export without upgrading it into a legal entitlement',async()=>{
  const r=await assessDirectionalGridRegisterCsv({text:v3});
  const m=makeClaimReadinessMatrix(r);
  expect(m.observation_claims.map(x=>x.value_kwh)).toEqual([0.3,0.1,0.9]);
  expect(m.observation_claims[0].claim).toBe('DIRECTIONAL_GRID_EXPORT_SOURCE_READING');
  expect(m.unestablished_claims.map(x=>x.claim)).toContain('INDEPENDENTLY_AUTHENTICATED_GRID_EXPORT');
  expect(m.energy_rights.value_kwh).toBe(null);
  const memo=makeEvidenceCheckBrief(r);
  expect(memo).toContain('0.3 kWh');
  expect(memo).toContain('Custodian-authenticated grid export');
  expect(memo).toContain('Certificate issuance, payment or legal entitlement');
  expect(memo).not.toContain('2025-07-15T00:00:00+00:00,0.1');
 });
 it('fails closed on forged model outputs, fake policy admission, missing source proof or invalid numbers',async()=>{
  const r=await assessDirectionalGridRegisterCsv({text:v3});
  const change=(fn)=>{const copy=structuredClone(r);fn(copy);return copy;};
  expect(()=>makeClaimReadinessMatrix(change(x=>{x.support[0].value=Number.NaN}))).toThrow(/invalid observed/);
  expect(()=>makeClaimReadinessMatrix(change(x=>{x.support[0].kind='MADE_UP_EXPORT'}))).toThrow(/missing\/duplicate/);
  expect(()=>makeClaimReadinessMatrix(change(x=>{x.policies[0].result='ADMIT_WITH_LIMIT'}))).toThrow(/unexpected policy admission/);
  expect(()=>makeClaimReadinessMatrix(change(x=>{x.source_record.evidence_hash='nohash'}))).toThrow(/evidence digest/);
  expect(()=>makeClaimReadinessMatrix(change(x=>{x.source_record.frozen_extract_reference={
    reference_id:'EUROPEAN_DIRECTIONAL_V3',frozen_manifest:'fake',source_assurance:'L0',
    exact_extract_bytes_matched:true}}))).toThrow(/byte mismatch/);
 });
 it('unsupported research simulation does not invent a claim-level supported observation',()=>{
  expect(makeClaimReadinessMatrix({source_type:'BROWSER_LOCAL_UNSIGNED_CSV',
   provenance_level:'L0',support:[{kind:'MADE_UP',value:1}]})).toBe(null);
 });
});
