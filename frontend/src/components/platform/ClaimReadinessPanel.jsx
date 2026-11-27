import React,{useMemo,useRef,useState} from 'react';
import {ClipboardCheck,Download} from 'lucide-react';
import './ClaimReadinessPanel.css';
import {assessClaimReadiness,renderClaimReadinessMarkdown} from '../../../../packages/constraint-core/src/claimReadiness.js';

const BASES=[
 ['self_consumption','Energy used on site (self-use)'],
 ['export','Energy sent to the grid (export)'],
 ['generation','All energy produced (generation)'],
];
const LABEL={PASS:'Pass',WARNING:'Warning',MISSING_EVIDENCE:'Missing evidence',BLOCK:'Blocked'};

/** Local calendar date (YYYY-MM-DD) as an explicit UTC timestamp at local midnight. */
const dateToIso=value=>value?new Date(`${value}T00:00:00`).toISOString():undefined;

function download(name,text,type){
 const url=URL.createObjectURL(new Blob([text],{type}));
 const a=document.createElement('a');a.href=url;a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),0);
}

/** "Check before you claim": runs the five claim-readiness checks on the file the
 * visitor already checked, plus a few declared facts. Browser-only; nothing uploaded. */
export default function ClaimReadinessPanel({intervals,capacityKw}){
 const span=useMemo(()=>{
  const starts=intervals.map(iv=>Date.parse(iv.window_start)),ends=intervals.map(iv=>Date.parse(iv.window_end));
  return {start:new Date(Math.min(...starts)).toISOString(),end:new Date(Math.max(...ends)).toISOString()};
 },[intervals]);
 const [basis,setBasis]=useState('self_consumption');
 const [kwh,setKwh]=useState('');
 const [installed,setInstalled]=useState('');
 const [connected,setConnected]=useState('');
 const [permit,setPermit]=useState('');
 const [capacityDoc,setCapacityDoc]=useState('');
 const [others,setOthers]=useState('unsure');
 const [otherScheme,setOtherScheme]=useState('');
 const [otherCovers,setOtherCovers]=useState('export');
 const [otherKwh,setOtherKwh]=useState('');
 const [billExport,setBillExport]=useState('');
 const [billImport,setBillImport]=useState('');
 const [meterGeneration,setMeterGeneration]=useState('');
 const [outcome,setOutcome]=useState(null);
 const requestRevision=useRef(0);
 const input=useMemo(()=>({intervals,capacityKw,basis,kwh,installed,connected,permit,capacityDoc,others,
  otherScheme,otherCovers,otherKwh,billExport,billImport,meterGeneration}),
 [intervals,capacityKw,basis,kwh,installed,connected,permit,capacityDoc,others,
  otherScheme,otherCovers,otherKwh,billExport,billImport,meterGeneration]);
 const result=outcome?.input===input?outcome.value:null;
 const error=outcome?.input===input?outcome.error:null;

 async function run(){
  const revision=++requestRevision.current;
  const snapshot=input;
  setOutcome(null);
  try{
   const otherClaims=others==='unsure'?null:others==='none'?[]:[{
    scheme:otherScheme||'other claim',covers:otherCovers,kwh:Number(otherKwh),
    period_start:span.start,period_end:span.end}];
   const records=billExport!==''?[{kind:'utility_bill',period_start:span.start,period_end:span.end,
    export_kwh:Number(billExport),...(billImport!==''?{import_kwh:Number(billImport)}:{})}]:[];
   // A generation or self-use claim needs an independent generation figure: a bill states export and import only.
   if(meterGeneration!=='')records.push({kind:'generation_meter_statement',period_start:span.start,period_end:span.end,
    generation_kwh:Number(meterGeneration)});
   const value=await assessClaimReadiness({
    intervals,
    claim:{basis,kwh:Number(kwh),purpose:'browser readiness check'},
    site:{capacity_kw:capacityKw,commissioning_date:dateToIso(installed),grid_connection_date:dateToIso(connected),
     permit_reference:permit||undefined,capacity_evidence_reference:capacityDoc||undefined},
    other_claims:otherClaims,
    independent_records:records,
   });
   if(revision===requestRevision.current)setOutcome({input:snapshot,value});
  }catch(e){if(revision===requestRevision.current)setOutcome({input:snapshot,error:String(e.message||e)});}
 }

 return <section className="platform-panel claim-readiness" aria-labelledby="claim-readiness-heading">
  <header><span><ClipboardCheck size={15} aria-hidden/> Before you claim or mint</span>
   <h2 id="claim-readiness-heading">Is this file ready to back a claim?</h2></header>
  <p>Answer a few questions about the claim and the site. Policy Lab checks the answers against the file you just loaded: whether the amount is there, whether the energy is already claimed, whether it matches your bill, whether the equipment could produce it, and whether installation records fit. Your answers are declarations; they are recorded, not verified.</p>
  <div className="claim-readiness-grid">
   <label>What are you claiming?
    <select value={basis} onChange={e=>setBasis(e.target.value)}>{BASES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>How much (kWh)?<input type="number" min="0" step="any" value={kwh} onChange={e=>setKwh(e.target.value)}/></label>
   <label>Installation date<input type="date" value={installed} onChange={e=>setInstalled(e.target.value)}/></label>
   <label>Grid connection date<input type="date" value={connected} onChange={e=>setConnected(e.target.value)}/></label>
   <label>Permit, registration or utility contract number<input type="text" value={permit} onChange={e=>setPermit(e.target.value)}/></label>
   <label>Document that states the capacity<input type="text" value={capacityDoc} onChange={e=>setCapacityDoc(e.target.value)} placeholder="e.g. inverter datasheet"/></label>
   <label>Is this energy claimed anywhere else (certificate, feed-in tariff or surplus sale, net metering, token)?
    <select value={others} onChange={e=>setOthers(e.target.value)}>
     <option value="unsure">Not sure</option><option value="none">No, no other claims</option><option value="some">Yes, there is another claim</option>
    </select></label>
   {others==='some'?<>
    <label>What is the other claim?<input type="text" value={otherScheme} onChange={e=>setOtherScheme(e.target.value)} placeholder="e.g. surplus sale to Taipower"/></label>
    <label>Which energy does it cover?
     <select value={otherCovers} onChange={e=>setOtherCovers(e.target.value)}>{BASES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>Its size (kWh) for this period<input type="number" min="0" step="any" value={otherKwh} onChange={e=>setOtherKwh(e.target.value)}/></label>
   </>:null}
   <label>Bill: energy exported in this period (kWh, optional)<input type="number" min="0" step="any" value={billExport} onChange={e=>setBillExport(e.target.value)}/></label>
   <label>Bill: energy imported in this period (kWh, optional)<input type="number" min="0" step="any" value={billImport} onChange={e=>setBillImport(e.target.value)}/></label>
   <label>Separate generation meter: energy generated in this period (kWh, optional)<input type="number" min="0" step="any" value={meterGeneration} onChange={e=>setMeterGeneration(e.target.value)}/></label>
  </div>
  <p className="platform-control-note">Period checked: the whole file, {span.start} to {span.end}. Dates are read as midnight in your time zone.</p>
  <button type="button" className="platform-link-button primary" onClick={run} disabled={kwh===''||!(Number(kwh)>=0)}>Check claim readiness</button>
  <div aria-live="polite">
   {error?<p role="alert" className="platform-error">Could not run the check: {error}</p>:null}
   {result?<div className="claim-readiness-result">
    <h3>Result: {LABEL[result.status]}</h3>
    <p>{result.summary}</p>
    <ul>{result.checks.map(c=><li key={c.id}><strong>{c.title}: {LABEL[c.status]}.</strong> {c.explanation}</li>)}</ul>
    {result.evidence_needed.length?<><h4>What to collect next</h4><ul>{result.evidence_needed.map(x=><li key={x}>{x}</li>)}</ul></>:null}
    <p className="platform-control-note">{result.boundary}</p>
    <div className="claim-readiness-actions">
     <button type="button" className="platform-link-button" onClick={()=>download('claim-readiness.md',renderClaimReadinessMarkdown(result),'text/markdown')}><Download size={15} aria-hidden/> Download readiness report</button>
     <button type="button" className="platform-link-button" onClick={()=>download('claim-readiness.json',JSON.stringify(result,null,2)+'\n','application/json')}><Download size={15} aria-hidden/> Download readiness JSON</button>
    </div>
   </div>:null}
  </div>
 </section>;
}
