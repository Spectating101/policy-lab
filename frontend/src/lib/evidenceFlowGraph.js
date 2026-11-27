// Read-only, deterministic visual projection of an existing Policy Lab receipt.
// This does not make a new evidence claim or modify the decision's identity.
const short = s => String(s || '').slice(0, 16);
export function evidenceFlowGraph(run, receipt) {
  if (!run?.evidence?.evidence_hash || !run?.decision?.decision_id ||
      !run?.policy?.id || !Array.isArray(run?.contexts)) {
    throw new Error('Evidence Flow requires a resolved immutable workbench run.');
  }
  const contexts = run.contexts;
  const lowerY = contexts.length * 105 + 30;
  const nodes = [
    {id:'evidence',position:{x:0,y:0},type:'default',data:{label:'Evidence · '+short(run.evidence.evidence_hash),objectKey:'evidence'},draggable:false},
    ...contexts.map((c,i)=>({
      id:'context-'+i,position:{x:220,y:i*105},type:'default',
      data:{label:'Modeled · '+String(c.context_id),objectKey:null},draggable:false,
    })),
    {id:'policy',position:{x:220,y:lowerY},type:'default',
     data:{label:'Policy · '+run.policy.id,objectKey:'policy'},draggable:false},
    {id:'decision',position:{x:440,y:lowerY},type:'output',
     data:{label:'Decision · '+run.decision.decision,objectKey:'decision'},draggable:false},
    {id:'receipt',position:{x:640,y:lowerY},type:'output',
     data:{label:'Receipt · '+short((receipt || run.receipt)?.decision_id || run.decision.decision_id),objectKey:'receipt'},draggable:false}
  ];
  const edge=(id,source,target)=>({id,source,target,animated:false,type:'smoothstep'});
  const edges=[
    edge('evidence-policy','evidence','policy'),
    ...contexts.map((_,i)=>edge('context-'+i+'-policy','context-'+i,'policy')),
    edge('policy-decision','policy','decision'),
    edge('decision-receipt','decision','receipt')
  ];
  const ids=new Set(nodes.map(x=>x.id));
  if(ids.size!==nodes.length || edges.some(e=>!ids.has(e.source)||!ids.has(e.target)))
    throw new Error('Evidence graph contains broken references.');
  return {nodes,edges,scope:'IDENTITY_AND_MODELED_CONTEXT_ONLY_NOT_PHYSICAL_PROVENANCE_CERTIFICATION'};
}
