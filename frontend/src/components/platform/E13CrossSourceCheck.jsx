import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,Download,FileCheck2,ShieldAlert} from 'lucide-react';
import publishedInverter from '../../lib/e12PublishedSample';
import fictionalUtility from '../../lib/e13FictionalUtilitySample';
import {reconcileInverterAndUtility,portableE13Report,makeE13Brief} from '../../lib/e13Reconciliation';

function saveDownload(body,filename,mime){
 const url=URL.createObjectURL(new Blob([body],{type:mime}));
 const link=document.createElement('a');link.href=url;link.download=filename;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function pretty(value){return typeof value==='number'?value.toLocaleString('en-US',{maximumFractionDigits:4}):String(value);}
export default function E13CrossSourceCheck({onBack=()=>{},showBack=true}){
 const [inverter,setInverter]=useState('');
 const [utility,setUtility]=useState('');
 const [inverterName,setInverterName]=useState('');
 const [utilityName,setUtilityName]=useState('');
 const [capacity,setCapacity]=useState('50');
 const [offset,setOffset]=useState('');
 const [declaredSameSite,setDeclaredSameSite]=useState(false);
 const [report,setReport]=useState(null);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [details,setDetails]=useState(false);
 const [includeWindows,setIncludeWindows]=useState(false);
 const resultRef=useRef(null);
 useEffect(()=>{if(report)resultRef.current?.scrollIntoView?.({behavior:'smooth',block:'start'});},[report]);
 const reset=()=>{setReport(null);setError('');setDeclaredSameSite(false);};
 const choose=field=>async event=>{
  const file=event.target.files?.[0];event.target.value='';
  reset();
  if(!file)return;
  if(file.size>2_000_000){setError('Each local source is limited to 2 MB. Split the export without altering intervals.');return;}
  try{
   const text=await file.text();
   if(field==='inverter'){setInverter(text);setInverterName(file.name);}
   else{setUtility(text);setUtilityName(file.name);}
  }catch(e){setError(String(e.message||e));}
 };
 const demo=()=>{
  setInverter(publishedInverter);setInverterName('PUBLISHED_ROMANIAN_SITE_A_inverter.csv');
  setUtility(fictionalUtility);setUtilityName('FICTIONAL_UTILITY_NOT_INDEPENDENT.csv');
  setCapacity('50');setOffset('+03:00');setDeclaredSameSite(true);
  setReport(null);setError('');setIncludeWindows(false);
 };
 const run=async()=>{
  setError('');setReport(null);setBusy(true);
  try{
   const result=await reconcileInverterAndUtility({
    inverterText:inverter,utilityText:utility,capacityKw:capacity,utcOffset:offset,
    assumedSameInstallation:declaredSameSite,
    inverterFilename:inverterName,utilityFilename:utilityName
   });
   setReport(result);
  }catch(e){setError(e.message||String(e));}
  finally{setBusy(false);}
 };
 return <main className="platform-page e7-external-review" aria-label="E13 cross-source energy reconciliation">
  {showBack?<button type="button" className="platform-link-button" onClick={onBack}><ArrowLeft size={15}/> Back to one-file checker</button>:null}
  <section className="platform-two-column e11-two-source">
   <article className="platform-panel">
    <header><span>Step 1 · Compare two files</span><h2>Does your meter export match your inverter?</h2></header>
    <p>Load inverter readings and an electricity meter export. We check whether the hours line up and flag differences. Your files stay in the browser. Agreement is not proof that either source is authentic.</p>
    <button type="button" className="platform-link-button e14-sample-button" onClick={demo}>Try the example (real inverter + fictional meter)</button>
    <label htmlFor="e13-inverter">1. Hourly inverter AC production + counters (CSV)</label>
    <input id="e13-inverter" type="file" accept=".csv,text/csv" onChange={choose('inverter')}/>
    <p className="platform-control-note">{inverterName?inverterName+' · '+new TextEncoder().encode(inverter).length+' bytes':'No inverter source loaded'}</p>
    <label htmlFor="e13-utility">2. Utility export/import directions in Wh (CSV)</label>
    <input id="e13-utility" type="file" accept=".csv,text/csv" onChange={choose('utility')}/>
    <p className="platform-control-note">{utilityName?utilityName+' · '+new TextEncoder().encode(utility).length+' bytes':'No utility source loaded'}</p>
    <label htmlFor="e13-capacity">Solar system size (kW, as declared by you)</label>
    <input id="e13-capacity" type="number" min="0.001" max="1000000" value={capacity} onChange={e=>{setCapacity(e.target.value);setReport(null);}}/>
    <label htmlFor="e13-offset">Inverter time-zone offset (e.g. +03:00)</label>
    <input id="e13-offset" type="text" value={offset} placeholder="+03:00" onChange={e=>{setOffset(e.target.value);setReport(null);}}/>
    <label className="platform-control-note" style={{display:'flex',gap:9,alignItems:'flex-start'}}>
     <input type="checkbox" checked={declaredSameSite} onChange={e=>{setDeclaredSameSite(e.target.checked);setReport(null);}}/>
     I confirm for this comparison that both files refer to the same installation and I am assuming solar-only export (no storage or other generators). Policy Lab cannot verify this declaration.
    </label>
    <button type="button" className="platform-link-button primary" onClick={run}
     disabled={busy||!inverter||!utility||!declaredSameSite||!offset}>
     <FileCheck2 size={16}/> {busy?'Reconciling local files…':'Compare both sources'}
    </button>
    {error?<p role="alert" className="platform-control-note"><ShieldAlert size={15}/> {error}</p>:null}
   </article>
   <article className="platform-panel e14-secondary-info">
    <header><span>What you get</span><h2>A clear comparison, not a certificate.</h2></header>
    <ol>
     <li>Hours missing from either file.</li>
     <li>Export larger than inverter production under the solar-only assumption.</li>
     <li>A readable downloadable report with both source fingerprints.</li>
    </ol>
    <p className="platform-control-note"><strong>The example's meter is fictional.</strong> Its exported quantities are calculated as 70% of the published inverter output. Agreement between them is expected and is not independent corroboration.</p>
    <details><summary>How the comparison works</summary>
     <p>The tool matches exact UTC start and end times, never fills missing data, and retains the underlying separate Policy Lab decisions. This screening cannot verify original instruments, installation identity, storage configuration or issuance rights.</p>
    </details>
   </article>
  </section>
  {report?<section ref={resultRef} aria-label="E13 reconciliation outcome" className="platform-panel e14-result-summary" style={{marginTop:20}}>
   <header><span>Research result · L0 and source relationship unverified</span><h2>{report.summary.status.replaceAll('_',' ')}</h2></header>
   <p><strong>{report.summary.compared_intervals}</strong> exactly aligned UTC windows across <strong>{report.summary.inverter_intervals}</strong> inverter and <strong>{report.summary.utility_intervals}</strong> utility intervals. <strong>{report.summary.screen_conflict_windows}</strong> PV-only export/generation conflicts; <strong>{report.summary.missing_utility_windows}</strong> missing utility windows; <strong>{report.summary.unmatched_utility_windows}</strong> unmatched utility windows.</p>
   <p>Inverter AC generation in comparable windows: <strong>{pretty(report.summary.compared_inverter_generation_kwh)} kWh</strong>. Claimed directional grid export: <strong>{pretty(report.summary.compared_utility_export_kwh)} kWh</strong>.</p>
   <p className="platform-control-note">{report.boundary}</p>
   <p className="platform-control-note"><strong>No provenance promotion:</strong> L0. No joint claim/issuance decision is executed. Single-source policies are preserved: inverter {report.single_source_policy_decisions.inverter.map(x=>x.result).join(' / ')}; utility {report.single_source_policy_decisions.utility.map(x=>x.result).join(' / ')}.</p>
   <div style={{display:'flex',flexWrap:'wrap',gap:10,marginTop:14}}>
    <button type="button" className="platform-link-button primary" onClick={()=>saveDownload(makeE13Brief(report),'policylab-'+report.assessment_id+'-reconciliation.md','text/markdown')}><Download size={15}/> Download readable comparison</button>
    <button type="button" className="platform-link-button" onClick={()=>saveDownload(JSON.stringify(portableE13Report(report,{includeWindows}),null,2)+'\n','policylab-'+report.assessment_id+'-reconciliation.json','application/json')}><Download size={15}/> Export reproducibility JSON</button>
    <button type="button" className="platform-link-button" onClick={()=>setDetails(v=>!v)} aria-expanded={details}>{details?'Hide exceptions':'Inspect alignment exceptions'}</button>
   </div>
   <label className="platform-control-note" style={{display:'flex',alignItems:'center',gap:8,marginTop:12}}>
    <input type="checkbox" checked={includeWindows} onChange={e=>setIncludeWindows(e.target.checked)}/>
    Include derived per-hour quantities in JSON (off by default to protect potentially sensitive usage data).
   </label>
   {details?<div>
    <h3>Source diagnostics</h3>
    <ul>{report.diagnostics.map((x,i)=><li key={i}>{x.severity}: {x.code} ({x.count})</li>)}</ul>
    <h3>Example windows requiring attention</h3>
    {report.window_checks.filter(x=>x.classification!=='WITHIN_DECLARED_SCREEN').slice(0,15).map((x,i)=><p key={i} className="platform-control-note">{x.window_start} · {x.classification} · inverter {pretty(x.inverter_generation_kwh)} kWh / utility {pretty(x.utility_export_kwh)} kWh</p>)}
    {!report.window_checks.some(x=>x.classification!=='WITHIN_DECLARED_SCREEN')?<p>No modeled export/generation conflicts under the declared assumptions. This does not prove physical consistency or independent source origin.</p>:null}
   </div>:null}
  </section>:null}
 </main>;
}
