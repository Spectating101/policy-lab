import {describe,it,expect} from 'vitest';
import {evidenceFlowGraph} from './evidenceFlowGraph';

const fixture={
  evidence:{evidence_hash:'sha256-observed-unconfirmed-123'},
  contexts:[{context_id:'MODELED-COST-V1'},{context_id:'MODELED-PRICE-V2'}],
  policy:{id:'ENERGY-CASE-PILOT-005',version:'v1'},
  decision:{decision_id:'receipt-decision-123',decision:'BLOCKED'},
  receipt:{decision_id:'receipt-decision-123'},
};
describe('React Flow evidence projection',()=>{
 it('connects every source/context and policy to the real decision/receipt',()=>{
  const v=evidenceFlowGraph(fixture);
  expect(v.nodes).toHaveLength(6);
  expect(v.edges).toHaveLength(5);
  expect(v.nodes.map(x=>x.data.objectKey)).toEqual(['evidence',null,null,'policy','decision','receipt']);
  expect(v.edges.map(x=>x.source+'>'+x.target)).toContain('decision>receipt');
  expect(v.scope).toContain('NOT_PHYSICAL_PROVENANCE');
 });
 it('is a read-only rendering and does not modify the existing receipt object',()=>{
  const source=JSON.stringify(fixture);
  const a=evidenceFlowGraph(fixture);
  const b=evidenceFlowGraph(fixture);
  expect(a).toEqual(b);
  expect(JSON.stringify(fixture)).toBe(source);
  expect(a.nodes.every(x=>x.draggable===false)).toBe(true);
 });
 it('rejects incomplete evidence rather than fabricating a graph',()=>{
  expect(()=>evidenceFlowGraph({...fixture,evidence:null})).toThrow();
  expect(()=>evidenceFlowGraph({...fixture,decision:null})).toThrow();
 });
});
