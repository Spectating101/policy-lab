import React, {useMemo} from 'react';
import {ReactFlow, Background, Controls} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {evidenceFlowGraph} from '../../lib/evidenceFlowGraph';
import './EvidenceLineageFlow.css';

export default function EvidenceLineageFlow({run, receipt, onSelectObject, onOpenReceipt}) {
  const graph=useMemo(()=>evidenceFlowGraph(run,receipt),[run,receipt]);
  const handleClick=(_,node)=>{
    if(node.data.objectKey==='receipt')onOpenReceipt?.();
    else if(node.data.objectKey)onSelectObject?.(node.data.objectKey);
  };
  return (
    <div className="policy-evidence-flow" role="group" aria-label="Evidence to policy decision graph">
      <ReactFlow
        nodes={graph.nodes} edges={graph.edges} fitView fitViewOptions={{padding:0.3,minZoom:0.35}}
        nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false}
        elementsSelectable zoomOnScroll={false} panOnScroll
        onNodeClick={handleClick} attributionPosition="bottom-right"
        proOptions={{hideAttribution:false}}
      >
        <Background />
        <Controls showInteractive={false}/>
      </ReactFlow>
      <p className="platform-control-note">
        Lineage shows identities and declared dependencies, not independently proven physical source truth.
        Select a node to inspect the original evaluation object.
      </p>
    </div>
  );
}
