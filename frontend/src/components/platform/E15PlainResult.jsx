import React from 'react';
import {Download,ArrowRight,ShieldAlert,CheckCircle2} from 'lucide-react';
import {makeClaimReadinessMatrix} from '../../lib/claimReadinessMatrix.js';
const POLICY_LABEL={
 'LAB-CASE-OPEN-004': ['Exploratory','Permissive research scenario only'],
 'ENERGY-CASE-PILOT-005':['Pilot','Requires stronger source evidence'],
 'ENERGY-CASE-STRICT-006':['Strict','Requires strict corroboration and provenance']
};
const specialExplanation={
 BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT:'Inverter generation is not independently measured grid export or eligible surplus.',
 BROWSER_LOCAL_MAPPED_GENERATION_CSV:'User-mapped generation columns are not independently measured grid export or eligible surplus.',
 BROWSER_LOCAL_UTILITY_DIRECTIONAL_WH:'Utility direction labels and meter custody have not been independently verified.',
 BROWSER_LOCAL_INTERVAL_CSV:'This CSV was supplied locally; its original source and meter custody were not independently verified.',
 BROWSER_LOCAL_UNSIGNED_CSV:'This CSV came from your browser; its original meter and operator identity have not been independently authenticated.'
};
export default function E15PlainResult({
 report,onBrief,onJSON,detailsOpen=false,onToggleDetails,containerRef
}){
 const blocked=report.policies.filter(x=>x.result==='BLOCKED').length;
 const accepted=report.policies.length-blocked;
 const readiness=makeClaimReadinessMatrix(report);
 const sourceLimit=specialExplanation[report.source_type]||
  'This source is a research input; physical measurements and ownership are not independently certified.';
 return <section className="e15-result" ref={containerRef} aria-label="Assessment outcome" role="status">
  <p className="e15-eyebrow"><ShieldAlert size={15}/> Research evidence check · not certified</p>
  <h2>{accepted===0?'The evidence is not sufficient for an energy claim':'Some research rules permit a simulation — the evidence is still unverified'}</h2>
  <p className="e15-result-intro">{sourceLimit} Of the three research rules, <strong>{blocked} block</strong> an energy claim. Any permissive result below is a hypothetical calculation, not permission to issue or sell energy.</p>
  {readiness?<div className="e15-next-step" aria-label="Supported observations and unresolved claims">
   <h3>What the file actually supports</h3>
   <ul>{readiness.observation_claims.map(x=><li key={x.claim}>
    {x.label}: <strong>{x.value_kwh} kWh</strong> (source-labeled; not independently authenticated)
   </li>)}</ul>
   <p><strong>Still not established:</strong> {readiness.unestablished_claims.map(x=>x.label).join('; ')}.
    Certificate issuance and financial entitlement remain blocked under all three research policies.</p>
  </div>:null}
  <div className="e15-policy-grid" aria-label="Three policy decisions">
   {report.policies.map(p=>{
    const [label,subtitle]=POLICY_LABEL[p.policy]||[p.policy,'Research policy'];
    const blocked=p.result==='BLOCKED';
    return <div className="e15-policy" key={p.policy}>
     <strong>{label}</strong>
     <span className={blocked?'e15-policy-blocked':'e15-policy-open'}>{blocked?'Claim blocked':'Simulation permitted'}</span>
     <small>{subtitle}</small>
    </div>;
   })}
  </div>
  <div className="e15-next-step">
   <h3>What would make this evidence stronger?</h3>
   <ul>{(report.next_evidence||[]).slice(0,2).map((x,i)=><li key={i}>{x}</li>)}</ul>
   <p>Original evidence must still be independently authenticated. No financial settlement, site ownership, or verified revenue is established.</p>
  </div>
  <div className="e15-result-actions">
   <button className="platform-link-button primary" type="button" onClick={onBrief}><Download size={16}/> Download plain-language report</button>
   <button className="platform-link-button" type="button" onClick={onJSON}><Download size={16}/> Download technical JSON</button>
   <button className="platform-link-button" type="button" onClick={onToggleDetails} aria-expanded={detailsOpen}>{detailsOpen?'Hide technical details':'See exact rules, amounts and receipts'} <ArrowRight size={15}/></button>
  </div>
 </section>;
}
