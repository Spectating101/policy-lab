import React,{useMemo,useState} from 'react';
import {Download,ClipboardCheck} from 'lucide-react';
import taskBank from '../../../../docs/product/e8_reviewer_packet/tasks.json';
import template from '../../../../docs/product/e8_reviewer_packet/submission-template.json';
import packetManifest from '../../../../docs/product/e8_reviewer_packet/manifest.json';

// The scoring key intentionally stays on the offline evaluator, not in this browser bundle.
// Participants supply only anonymous judgments and two observed DecisionResult identifiers.
const CASE_POLICY={
 e6f:'ENERGY-CASE-STRICT-006',
 csv:'LAB-CASE-OPEN-004'
};
const choices=(task)=>Object.entries(task.options);
const SAMPLE_SHA=packetManifest.files.find(x=>x.file==='sample-unsigned.csv').sha256;
const category=report=>report?.source_type==='BROWSER_LOCAL_UNSIGNED_CSV'
 ? 'csv' : report?.case_id==='e6f'?'e6f':null;
const initialId=()=> 'review-'+Math.random().toString(36).slice(2,12).padEnd(8,'0');

export default function E8ReviewerSession({report,selectedPolicy}){
 const [expanded,setExpanded]=useState(false);
 const [sessionId,setSessionId]=useState(initialId);
 const [sessionKind,setSessionKind]=useState('internal_trial');
 const [answers,setAnswers]=useState(()=>({...template.answers}));
 const [identities,setIdentities]=useState(()=>({...template.artifact_refs}));
 const [unaided,setUnaided]=useState('');
 const [minutes,setMinutes]=useState('');
 const [decisionImproved,setDecisionImproved]=useState('');
 const [wouldReuse,setWouldReuse]=useState('');
 const [paidUse,setPaidUse]=useState('');
 const [decisionContext,setDecisionContext]=useState('');
 const [obstacles,setObstacles]=useState('');
 const [notice,setNotice]=useState(null);

 const activeKind=category(report);
 const capturable=activeKind&&selectedPolicy===CASE_POLICY[activeKind]&&
  (activeKind!=='csv'||report?.source_record?.original_file_sha256===SAMPLE_SHA);
 const captured=Object.values(identities).filter(Boolean).length;
 const attempted=Object.values(answers).filter(Boolean).length;
 const readyToDownload=useMemo(()=>/^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$/.test(sessionId)
  &&(!minutes||Number.isInteger(Number(minutes))&&Number(minutes)>0&&Number(minutes)<=1440),
 [sessionId,minutes]);
 const capture=()=>{
  if(!capturable)return;
  const decision=report.policies.find(x=>x.policy===selectedPolicy);
  if(!/^[a-f0-9]{64}$/.test(decision?.decision_id||'')){
   setNotice('No valid recorded policy decision ID to capture. Re-run this assessment.');return;
  }
  const key=activeKind==='e6f'?'e6f_strict_decision_id':'csv_open_decision_id';
  setIdentities(previous=>({...previous,[key]:decision.decision_id}));
  setNotice('Captured '+(activeKind==='e6f'?'E6f STRICT':'sample CSV OPEN')+' decision ID.');
 };
 const download=()=>{
  if(!readyToDownload){setNotice('Use a 4–64 character anonymous session ID and a valid elapsed time.');return;}
  const record={
   schema:template.schema,protocol_sha256:taskBank.protocol_sha256,
   session_id:sessionId,session_kind:sessionKind,
   answers:{...answers},
   artifact_refs:{...identities},
   self_report:{
    used_browser_interface:true,
    completed_without_author_guidance:unaided===''?null:unaided==='yes',
    elapsed_minutes:minutes===''?null:Number(minutes),
    real_decision_improved:decisionImproved||null,
    would_reuse:wouldReuse||null,
    willing_to_consider_paid_use:paidUse||null,
    decision_context:decisionContext.slice(0,1600),
    obstacles:obstacles.slice(0,1600)
   }
  };
  const data=JSON.stringify(record,null,2)+'\n';
  const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download='policylab-e8-'+sessionId+'-submission.json';
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  setNotice('Anonymous response downloaded locally. Send it only if you consent to participate.');
 };
 return <section className="platform-panel" aria-label="E8 anonymous evaluator response" style={{marginTop:'1.5rem'}}>
  <header><span>Independent reviewer pilot · E8</span><h2>Record your assessment, without sending source data</h2></header>
  <p>Use E7 above to examine all four studies and the fictional CSV. Record what you conclude, capture two exact decision IDs, and download a local anonymous response. Answers are not graded here, and nothing is submitted to a server.</p>
  <button type="button" className="platform-link-button" onClick={()=>setExpanded(x=>!x)} aria-expanded={expanded}>
   <ClipboardCheck size={16}/>{expanded?'Hide reviewer response':'Open reviewer response'} · {attempted}/8 questions, {captured}/2 decision IDs
  </button>
  {expanded?<div>
   <p className="platform-control-note">Protocol {taskBank.protocol_sha256.slice(0,16)}… · Fictional CSV only. This questionnaire does not verify reviewer independence or establish commercial value. Do not include personal identifiers or original meter readings.</p>
   <label htmlFor="e8-session-id">Anonymous session ID (automatically generated; editable)</label>
   <input id="e8-session-id" value={sessionId} maxLength={64} onChange={e=>setSessionId(e.target.value)} />
   <label htmlFor="e8-kind">Session classification (self-declared, not independently authenticated)</label>
   <select id="e8-kind" value={sessionKind} onChange={e=>setSessionKind(e.target.value)}>
    <option value="internal_trial">Internal rehearsal (default)</option>
    <option value="external_candidate">Outside evaluator candidate</option>
   </select>
   <div className="platform-panel" style={{margin:'1rem 0',padding:'1rem'}}>
    <h3>Reproduce the recorded decisions</h3>
    <p className="platform-control-note">Assess E6f and select STRICT, then capture its ID. Next download the <a href="./e8/sample-unsigned.csv" download>fictional E8 sample CSV</a>, upload it above with 5 kW capacity, select OPEN and capture its ID. The built-in E7 demonstration sample is a different file and does not count. Do not use actual site files.</p>
    <button type="button" className="platform-link-button" onClick={capture} disabled={!capturable}>
     Capture {capturable?(activeKind==='e6f'?'E6f STRICT':'CSV OPEN'):'E6f STRICT or sample CSV OPEN'} decision ID
    </button>
    <p className="platform-control-note">E6f STRICT: {identities.e6f_strict_decision_id?'Captured':'Not captured'} · CSV OPEN: {identities.csv_open_decision_id?'Captured':'Not captured'}</p>
   </div>
   {taskBank.tasks.map(task=><div key={task.id} className="platform-panel" style={{margin:'0.75rem 0',padding:'1rem'}}>
    <label htmlFor={'e8-task-'+task.id}><strong>{task.id}.</strong> {task.prompt}</label>
    <select id={'e8-task-'+task.id} value={answers[task.id]||''}
     onChange={e=>setAnswers(prev=>({...prev,[task.id]:e.target.value||null}))}>
     <option value="">Not answered</option>
     {choices(task).map(([id,description])=><option value={id} key={id}>{id}. {description}</option>)}
    </select>
   </div>)}
   <h3>How useful was the actual workflow?</h3>
   <label htmlFor="e8-unaided">Did you complete this without guidance from a Policy Lab developer?</label>
   <select id="e8-unaided" value={unaided} onChange={e=>setUnaided(e.target.value)}>
    <option value="">Not specified</option><option value="yes">Yes</option><option value="no">No</option>
   </select>
   <label htmlFor="e8-minutes">Elapsed time (minutes; optional)</label>
   <input id="e8-minutes" type="number" min="1" max="1440" value={minutes}
    onChange={e=>setMinutes(e.target.value)} />
   {[
    ['decision','Did this improve a real research or analysis decision?',decisionImproved,setDecisionImproved],
    ['reuse','Would you use this workflow again?',wouldReuse,setWouldReuse],
    ['paid','Would you consider paying for a useful version?',paidUse,setPaidUse],
   ].map(([key,label,value,change])=><React.Fragment key={key}>
    <label htmlFor={'e8-'+key}>{label}</label>
    <select id={'e8-'+key} value={value} onChange={e=>change(e.target.value)}>
     <option value="">Not specified</option>
     {['yes','partly','no','unknown'].map(answer=><option key={answer} value={answer}>{answer}</option>)}
    </select>
   </React.Fragment>)}
   <label htmlFor="e8-decision-context">What specific decision became clearer (or did not)?</label>
   <textarea id="e8-decision-context" maxLength={1600} rows={3} value={decisionContext}
    onChange={e=>setDecisionContext(e.target.value)}/>
   <label htmlFor="e8-obstacles">What was unclear, wrong or difficult?</label>
   <textarea id="e8-obstacles" maxLength={1600} rows={3} value={obstacles}
    onChange={e=>setObstacles(e.target.value)}/>
   <button type="button" className="platform-link-button primary" onClick={download} disabled={!readyToDownload}>
    <Download size={16}/> Download anonymous E8 response JSON
   </button>
   <p className="platform-control-note">Incomplete and critical responses remain valid observations. A matching ID proves recorded calculation replay only; it never certifies the source or proves actual value. Returning the exported JSON to the organizer is optional and requires your consent.</p>
   {notice?<p role="status" className="platform-control-note">{notice}</p>:null}
  </div>:null}
 </section>;
}
