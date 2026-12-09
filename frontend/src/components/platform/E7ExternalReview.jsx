import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Download,FileUp,FileCheck2,ShieldAlert,RefreshCw} from 'lucide-react';
import archivedC from '../../../../docs/research/data/external_engines/e6c_weather_policy_decisions.json';
import archivedD from '../../../../docs/research/data/external_engines/e6d_policy_validation.json';
import archivedE from '../../../../docs/research/data/external_engines/e6e_pvdaq_system4_policy_assessment.json';
import archivedF from '../../../../docs/research/data/external_engines/e6f_pvdaq_weather_policy_assessment.json';
import {assessLocalCsv,inspectArchivedExternalCase,CASE_DESCRIPTORS,E7_POLICIES,
 portableE7Report} from '../../lib/e7ExternalAssessment';
import EvidenceLineageFlow from './EvidenceLineageFlow';
import ClaimReadinessPanel from './ClaimReadinessPanel';
import ScrollRegion from '../ScrollRegion';
import E8ReviewerSession from './E8ReviewerSession';
import {makeEvidenceCheckBrief} from '../../lib/e11ProductBrief';
import {assessInverterHourlyCsv} from '../../lib/e12InverterAssessment';
import {assessUtilityDirectionalCsv} from '../../lib/e12UtilityFlowAssessment';
import {assessMappedGenerationCsv,suggestGenerationMapping,timestampsNeedOffset} from '../../lib/mappedGenerationAssessment';
import realInverterSample from '../../lib/e12PublishedSample';
import rc1SiteA from '../../lib/rc1PublishedInverterSample';
import E13CrossSourceCheck from './E13CrossSourceCheck';
import {identifyEnergyCsv,FORMAT_OPTIONS} from '../../lib/e15IdentifyCsv';
import E15PlainResult from './E15PlainResult';

const EXTERNAL={e6c:archivedC,e6d:archivedD,e6e:archivedE,e6f:archivedF};
const SAMPLE='window_start,window_end,generation_kwh,site_load_kwh,meter_id,quality_score\n'
 +'2025-06-01T00:00:00Z,2025-06-01T01:00:00Z,3.0,1.5,DEMO-UNSIGNED,0.9\n'
 +'2025-06-01T01:00:00Z,2025-06-01T02:00:00Z,4.0,2.0,DEMO-UNSIGNED,0.9\n'
 +'2025-06-01T02:00:00Z,2025-06-01T03:00:00Z,2.0,1.0,DEMO-UNSIGNED,0.9\n';
const UTILITY_SAMPLE='window_start,window_end,flow_direction,energy_wh,meter_id\n'
 +'2025-06-10T07:00:00Z,2025-06-10T08:00:00Z,export,3100,FICTIONAL-UTILITY\n'
 +'2025-06-10T07:00:00Z,2025-06-10T08:00:00Z,import,500,FICTIONAL-UTILITY\n'
 +'2025-06-10T08:00:00Z,2025-06-10T09:00:00Z,export,4000,FICTIONAL-UTILITY\n'
 +'2025-06-10T08:00:00Z,2025-06-10T09:00:00Z,import,100,FICTIONAL-UTILITY\n';
const LOCAL_SOURCES=new Set(['csv','inverter','utility','mapped']);
const printNumber=(value,maximumFractionDigits=3)=>typeof value==='number'
 ?value.toLocaleString('en-US',{maximumFractionDigits}):String(value??'—');
export default function E7ExternalReview({simplified=false,autoDemo=false,autoPublished=false}={}){
 const [source,setSource]=useState(autoPublished?'inverter':autoDemo||simplified?'csv':'e6f');
 const [filename,setFilename]=useState(autoPublished?'rc1_published_inverter_site_a_2025_08_18_19.csv':autoDemo?'example_unauthenticated_meter.csv':'no-file-selected.csv');
 const [csv,setCsv]=useState(autoPublished?rc1SiteA:autoDemo?SAMPLE:'');
 const [capacity,setCapacity]=useState(autoPublished?'50':autoDemo||!simplified?'5':'');
 const [formatHint,setFormatHint]=useState(null);
 const [formatConfirmed,setFormatConfirmed]=useState(autoPublished);
 const [utcOffset,setUtcOffset]=useState(autoPublished?'+03:00':'');
 const [csvHeaders,setCsvHeaders]=useState([]);
 const [mappedTsCol,setMappedTsCol]=useState('');
 const [mappedOutCol,setMappedOutCol]=useState('');
 const [mappedUnit,setMappedUnit]=useState('');
 const [selectedPolicy,setSelectedPolicy]=useState('ENERGY-CASE-PILOT-005');
 const [report,setReport]=useState(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState(null);
 const [selectedObject,setSelectedObject]=useState('evidence');
 const [expandedGraph,setExpandedGraph]=useState(false);
 const [includeRaw,setIncludeRaw]=useState(false);
 const [uploadedAt,setUploadedAt]=useState(autoPublished?'PUBLIC ANONYMIZED INVERTER / NOT AN AUTHENTICATED UTILITY METER':autoDemo?'BUNDLED FIXTURE / NOT A REAL SITE':null);
 const [showDetails,setShowDetails]=useState(!simplified);
 const resultRef=useRef(null);
 useEffect(()=>{if(report&&simplified)resultRef.current?.scrollIntoView?.({behavior:'smooth',block:'start'});},[report,simplified]);
 useEffect(()=>{
  if(!autoDemo)return undefined;
  let active=true;
  assessLocalCsv({text:SAMPLE,capacityKw:5,filename:'example_unauthenticated_meter.csv'})
   .then(result=>{if(active){setReport(result);setSelectedPolicy('LAB-CASE-OPEN-004');}})
   .catch(e=>{if(active)setError(e?.message||String(e));});
  return ()=>{active=false;};
 },[autoDemo]);
 useEffect(()=>{
  if(!autoPublished)return undefined;
  let live=true;
  assessInverterHourlyCsv({text:rc1SiteA,capacityKw:50,utcOffset:'+03:00',
   filename:'rc1_published_site_a_aug_2025.csv'})
   .then(r=>{if(live){setReport(r);setSelectedPolicy('ENERGY-CASE-PILOT-005');}})
   .catch(e=>{if(live)setError(e?.message||String(e));});
  return ()=>{live=false;};
 },[autoPublished]);
 const objects=report?.original_objects||null;
 const active=report?.policies?.find(x=>x.policy===selectedPolicy)||null;
 const originalRow=objects?.policy_decisions?.find(x=>x.policy===selectedPolicy)||null;
 const run=useMemo(()=>objects&&originalRow?{
  caseManifest:objects.case_manifest,
  evidence:objects.evidence,
  contexts:objects.contexts,
  policy:{id:selectedPolicy,version:'1.0.0'},
  decision:originalRow.decision,
  receipt:originalRow.receipt
 }:null,[objects,originalRow,selectedPolicy]);
 const jsonObjects=objects&&originalRow?{
  evidence:objects.evidence,context:objects.contexts,
  policy:run.policy,decision:originalRow.decision,receipt:originalRow.receipt}:null;
 const mappedNeedsOffset=useMemo(()=>source==='mapped'&&timestampsNeedOffset(csv,mappedTsCol),[source,csv,mappedTsCol]);
 const changeSource=(value)=>{
  setSource(value);setReport(null);setError(null);setCsv('');setFilename('no-file-selected.csv');
  setUploadedAt(null);setUtcOffset('');setFormatHint(null);setFormatConfirmed(false);
  setCsvHeaders([]);setMappedTsCol('');setMappedOutCol('');setMappedUnit('');
  setExpandedGraph(false);setSelectedObject('evidence');
 };
 const chooseFile=async event=>{
  const file=event.target.files?.[0];event.target.value='';
  setReport(null);setError(null);setCsv('');
  if(!file)return;
  if(file.size>5_000_000){setError('CSV limit is 5 MB (2 MB for strict preset formats). Use the offline Node assessment CLI for larger files.');return;}
  try{const text=await file.text();setCsv(text);setFilename(file.name);setUploadedAt('LOCAL USER FILE');
   const detection=identifyEnergyCsv(text);
   const cols=detection.columns||[];
   setCsvHeaders(cols);
   const sug=suggestGenerationMapping(cols);
   setMappedTsCol(sug.timestampColumn);setMappedOutCol(sug.outputColumn);setMappedUnit(sug.unit);
   if(simplified){
    setFormatHint(detection);
    setFormatConfirmed(detection.status==='detected');
    setSource(detection.format||'csv');
    setCapacity('');setUtcOffset('');
   }
  }
  catch(e){setError(e?.message||String(e));}
 };
 const useSample=()=>{
  changeSource('csv');setCsv(SAMPLE);setCapacity('5');setFormatConfirmed(true);
  setFilename('example_unauthenticated_meter.csv');
  setUploadedAt('BUNDLED FIXTURE / NOT A REAL SITE');
 };
 const usePublishedInverter=()=>{
  changeSource('inverter');setCsv(realInverterSample);setFilename('site_a_2025_06_10_11.csv');
  setCapacity('50');setUtcOffset('+03:00');setFormatConfirmed(true);
  setUploadedAt('THIRD-PARTY PUBLISHED SITE A / NOT A SIGNED GRID METER');
 };
 const useUtilitySample=()=>{
  changeSource('utility');setCsv(UTILITY_SAMPLE);setFilename('fictional_directional_utility_wh.csv');
  setCapacity('5');setFormatConfirmed(true);setUploadedAt('FICTIONAL UTILITY FLOW / NOT OPERATOR-SIGNED');
 };
 const evaluate=async()=>{
  setBusy(true);setError(null);setReport(null);setExpandedGraph(false);
  try{
   const args={text:csv,capacityKw:capacity,filename,evaluatedAt:new Date().toISOString()};
   const result=source==='csv'
    ?await assessLocalCsv(args)
    :source==='inverter'?await assessInverterHourlyCsv({...args,utcOffset})
    :source==='utility'?await assessUtilityDirectionalCsv(args)
    :source==='mapped'?await assessMappedGenerationCsv({...args,timestampColumn:mappedTsCol,outputColumn:mappedOutCol,unit:mappedUnit,utcOffset})
    :await inspectArchivedExternalCase(EXTERNAL[source],source);
   setReport(result);setSelectedPolicy('ENERGY-CASE-PILOT-005');
  }catch(e){setError(e?.message||String(e));}
  finally{setBusy(false);}
 };
 const exportBrief=()=>{
  if(!report)return;
  const data=makeEvidenceCheckBrief(report);
  const url=URL.createObjectURL(new Blob([data],{type:'text/markdown'}));
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download='policylab-'+report.case_id+'-decision-brief.md';
  anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const exportReport=()=>{
  if(!report)return;
  const data=JSON.stringify(portableE7Report(report,{includeEvidence:includeRaw}),null,2)+'\n';
  const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download='policylab-e7-'+report.case_id+'-assessment.json';
  anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const manualFormat=(value)=>{
  if(value==='reconcile')return changeSource('reconcile');
  if(simplified){setSource(value);setReport(null);setError(null);setFormatConfirmed(true);
   if(csv)setFormatHint({status:'manual',format:value,message:'You selected this format manually. The strict validator will check its columns and units; file origin is not verified.'});}
  else changeSource(value);
 };
 if(source==='reconcile')return <E13CrossSourceCheck showBack={!simplified} onBack={()=>changeSource('csv')}/>;
 return <main className="platform-page e7-external-review" aria-label="E7 end-to-end external evidence assessment">
  {!autoDemo?<section className="platform-two-column">
   <article className="platform-panel">
    <header><span>{simplified?'Step 1 · Load your file':'External evidence assessment · E7'}</span><h2>{simplified?'What data would you like to check?':'Bring evidence, get a decision and its limits'}</h2></header>
    <p>{simplified?'Choose a CSV first. We will suggest its type and show what else is needed. No file is sent to a server.':'Inspect a source-pinned public research example, or analyze an unsigned energy interval CSV locally. This uses the same constraint-core that generates Policy Lab\'s policy decisions and receipts.'}</p>
    {simplified?<div className="e15-file-first">
      <label htmlFor="e7-file">1 · Choose a CSV to check (up to 5 MB for mapped CSVs, 2 MB for strict presets)</label>
      <input id="e7-file" type="file" accept=".csv,text/csv" onChange={chooseFile}/>
      {formatHint?<p className={'e15-format-message '+(formatHint.status==='detected'?'detected':'needs-review')} role="status">{formatHint.message}</p>
       :<p className="platform-control-note">We can recognize supported interval, inverter and meter formats from their column names. You will still confirm your system size.</p>}
      <p className="platform-control-note">{csv?filename+' · '+new TextEncoder().encode(csv).length.toLocaleString('en-US')+' bytes':'No file selected'} · Your source stays in this browser.</p>
     </div>:null}
    <label htmlFor="e7-source">{simplified?'2 · File type (automatically suggested; change if needed)':'Choose your source'}</label>
    <select id="e7-source" value={source} onChange={e=>manualFormat(e.target.value)}>
     {!simplified?<optgroup label="Research archive examples">{Object.entries(CASE_DESCRIPTORS).map(([id,c])=><option key={id} value={id}>{id.toUpperCase()} · {c.title}</option>)}</optgroup>:null}
     {FORMAT_OPTIONS.map(option=><option value={option.value} key={option.value}>{option.label}</option>)}
     {!simplified?<option value="reconcile">Compare inverter and meter CSVs · two files</option>:null}
    </select>
    {simplified&&csv&&!formatConfirmed?<div style={{display:'flex',flexWrap:'wrap',gap:'0.5rem',marginTop:'0.5rem'}}>
      <button type="button" className="platform-link-button" onClick={()=>setFormatConfirmed(true)}>Confirm this file format manually</button>
      {csvHeaders.length>=2?<button type="button" className="platform-link-button" onClick={()=>manualFormat('mapped')}>Map my CSV columns (timestamp + kWh/kW)</button>:null}
     </div>:null}
    {simplified?<button type="button" className="platform-link-button e15-compare-link" onClick={()=>changeSource('reconcile')}>Have two separate files? Compare inverter and meter readings <FileUp size={15}/></button>:null}
    {LOCAL_SOURCES.has(source)?<div className="platform-panel" style={{padding:'1rem',marginTop:'.75rem'}}>
      {!simplified?<><label htmlFor="e7-file">Choose a CSV file (2 MB limit, 10,000 rows)</label>
      <input id="e7-file" type="file" accept=".csv,text/csv" onChange={chooseFile}/></>:null}
      <label htmlFor="e7-capacity">Solar system size (kW, as declared by you)</label>
      <input id="e7-capacity" type="number" min="0.001" max="1000000"
       value={capacity} onChange={e=>{setCapacity(e.target.value);setReport(null);}}/>
      {simplified?<p className="platform-control-note">Enter the nameplate kW for this installation, not a default. This is a screening input, not independently verified.</p>:null}
      {source==='csv'?<><p className="platform-control-note">Required columns: timestamp/window_start and window_end with explicit Z or UTC offset, plus export_kwh OR generation_kwh and site_load_kwh. One meter/site channel. E10 rejects conflicting headers, blank readings, implausible kWh and contradictory generation/export. A 10% nameplate tolerance is only a research plausibility screen.</p>
      <button type="button" className="platform-link-button" onClick={useSample}>Use clearly labeled unsigned sample data</button></>:null}
      {source==='inverter'?<><label htmlFor="e7-offset">Inverter local timestamp UTC offset (explicit; e.g. +03:00)</label>
      <input id="e7-offset" type="text" placeholder="+03:00" value={utcOffset} onChange={e=>{setUtcOffset(e.target.value);setReport(null);}} />
      <p className="platform-control-note">Huawei-style hourly source: datetime_local, active_power_kw, daily_energy_kwh, cumulative_energy_kwh. Power means approximate AC generation over the hour, NEVER measured grid export. Use a fixed offset for a single DST period; split records that cross a clock change. All three policies block without export/load evidence.</p>
      <button type="button" className="platform-link-button" onClick={usePublishedInverter}>Load published Romanian inverter Site A sample (48 hours)</button></>:null}
      {source==='utility'?<><p className="platform-control-note">Utility interval: window_start, window_end, flow_direction (exact import/export), energy_wh (Wh, NOT kWh), optional meter_id. Every interval requires explicit export direction. Import is NOT site load. Direction labels are self-declared and cannot authenticate a meter. OPEN is only a simulated research policy.</p>
      <button type="button" className="platform-link-button" onClick={useUtilitySample}>Load fictional utility import/export sample (Wh)</button></>:null}
      {source==='mapped'?<>
       {csvHeaders.length>=2?<>
        <label htmlFor="e7-ts-col">Timestamp column</label>
        <select id="e7-ts-col" value={mappedTsCol} onChange={e=>{setMappedTsCol(e.target.value);setReport(null);}}>
         <option value="">Choose timestamp column</option>
         {csvHeaders.map(h=><option key={h} value={h}>{h}</option>)}
        </select>
        <label htmlFor="e7-out-col">Generation / power column</label>
        <select id="e7-out-col" value={mappedOutCol} onChange={e=>{setMappedOutCol(e.target.value);setReport(null);}}>
         <option value="">Choose output column</option>
         {csvHeaders.map(h=><option key={h} value={h}>{h}</option>)}
        </select>
        <label htmlFor="e7-out-unit">Output unit</label>
        <select id="e7-out-unit" value={mappedUnit} onChange={e=>{setMappedUnit(e.target.value);setReport(null);}}>
         <option value="">Choose unit (kWh or kW)</option>
         <option value="kwh">kWh per interval (energy)</option>
         <option value="kw">Average kW over interval (power)</option>
        </select>
        {mappedNeedsOffset?<>
         <label htmlFor="e7-mapped-offset">Local timestamp UTC offset (explicit; e.g. +08:00)</label>
         <input id="e7-mapped-offset" type="text" placeholder="+08:00" value={utcOffset} onChange={e=>{setUtcOffset(e.target.value);setReport(null);}}/>
        </>:null}
       </>:<p className="platform-control-note">Choose a CSV with at least two columns (timestamp and generation/power) to map its columns here.</p>}
       <p className="platform-control-note">Maps standard single-offset solar generation CSVs (15-min, 30-min, hourly, or daily; up to 40,000 rows / 5 MB) locally in your browser. Files crossing a daylight-saving fall-back clock change must include explicit UTC offsets or be split. Double-check kWh vs. average kW—selecting kW multiplies each interval by its duration. Generation alone does not prove grid export, so surplus policies stay blocked while the five claim-readiness checks run on your readings.</p>
      </>:null}
      {!simplified?<p className="platform-control-note">{csv?filename+' · '+new TextEncoder().encode(csv).length.toLocaleString('en-US')+' bytes · '+uploadedAt:'No local CSV loaded yet.'} Files are read in the browser; this view does not transmit their contents to a model service.</p>:null}
     </div>:<p className="platform-control-note">Source: {CASE_DESCRIPTORS[source].observation} Original author/source-byte rechecks and external Python model re-execution must be run separately via the documented research CLI; the browser replays core object hashes and policy decisions.</p>}
    <button type="button" className="platform-link-button primary" onClick={evaluate} disabled={busy||LOCAL_SOURCES.has(source)&&!csv||(source==='mapped'&&(!mappedTsCol||!mappedOutCol||mappedTsCol===mappedOutCol||!mappedUnit||(mappedNeedsOffset&&!utcOffset)))||(simplified&&(!formatConfirmed||!(Number(capacity)>0)||(source==='inverter'&&!utcOffset)))}>
     <FileCheck2 size={17}/> {busy?'Checking your file…':simplified?'Check this evidence':'Assess evidence against actual policies'}
    </button>
    {error?<p role="alert" className="platform-control-note"><ShieldAlert size={16} aria-hidden/> {error}</p>:null}
   </article>
   <article className="platform-panel">
    <header><span>{simplified?'What happens next':'What the assessment checks'}</span><h2>{simplified?'A result you can understand and keep':'Five connected stages'}</h2></header>
    {simplified?<ol>
      <li>We inspect what your file contains and flag problems.</li>
      <li>We explain what the research rules permit or block.</li>
      <li>You download a short report or detailed data record.</li>
     </ol>:<ol>
     <li>Declared source and evidence identity</li>
     <li>Model results and actual validation boundaries</li>
     <li>Actual provenance level and admissibility rules</li>
     <li>Deterministic Policy Lab DecisionResult and receipt</li>
     <li>Missing evidence and portable reviewer report</li>
    </ol>}
    <p className="platform-control-note">An archived model result may be mathematically reproducible yet inaccurate or economically unsupported. Likewise, the open demonstration policy may admit an unsigned CSV as a simulated research quantity, not a real issued energy instrument.</p>
   </article>
  </section>:null}
  {autoPublished&&report?<div className="e11-published-replay-handoff">
    <strong>Need calculation replay rather than a summary?</strong>
    <p>This published-source generation-only dossier contains the source CSV, the computed assessment and a verifier. It confirms the same three blocked policies but does not authenticate a meter or grid export.</p>
    <a href="./kits/policy-lab-public-inverter-full-replay.zip" download>Download the public-source local replay ZIP</a>
   </div>:null}
  {report?<div>
    {simplified?<E15PlainResult report={report} containerRef={resultRef}
      onBrief={exportBrief} onJSON={exportReport} detailsOpen={showDetails}
      onToggleDetails={()=>setShowDetails(v=>!v)}/>:null}
    {simplified&&LOCAL_SOURCES.has(source)&&report.original_objects?.evidence?.intervals?.length
      ?<ClaimReadinessPanel key={report.original_objects.evidence.evidence_hash||filename}
        intervals={report.original_objects.evidence.intervals} capacityKw={Number(capacity)}/>:null}
    {(!simplified||showDetails)?    <section className="platform-two-column" aria-label={simplified?"Detailed policy outcome":"Assessment outcome"}>
     <article className="platform-panel">
      <header><span>Research findings · {report.source_type}</span><h2>{report.title}</h2></header>
      <p><strong>Question:</strong> {report.question}</p>
      <p><strong>Observed or uploaded source:</strong> {report.source_record.observation||'Unsigned browser-local energy interval CSV.'}</p>
      <p><strong>Validation classification:</strong> {report.model_validation.replaceAll('_',' ')}</p>
      {report.native_format_screen?<p className="platform-control-note"><strong>Directional utility screen:</strong> {report.native_format_screen.exported_interval_count} explicit export windows checked, Wh converted to kWh. Import measurements are not site load, and utility custody remains unauthenticated.</p>:null}
      {report.input_integrity_screen?<p className="platform-control-note"><strong>Unsigned {report.source_type==='BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT'?'inverter generation':'CSV plausibility'} screen:</strong> {report.input_integrity_screen.rows_checked} intervals examined against a user-declared {printNumber(report.input_integrity_screen.nominal_capacity_kw)} kW nameplate bound (10% tolerance); the source remains L0 and no actual plant or instrument was authenticated.</p>:null}
      <dl className="platform-fact-list">
       {report.support.map(row=><div key={row.label}><dt>{row.label} <span className="platform-control-note">({row.kind.replaceAll('_',' ').toLowerCase()})</span></dt>
        <dd>{printNumber(row.value)} {row.unit}</dd></div>)}
      </dl>
      <p className="platform-control-note">These findings are specific to the source and assumptions. They do not establish verified revenue, legal issuance authority or universal model accuracy.</p>
     </article>
     <article className="platform-panel">
      <header><span>Actual source assurance and policy result</span><h2>What can be admitted?</h2></header>
      <label htmlFor="e7-policy">Inspect a canonical policy</label>
      <select id="e7-policy" value={selectedPolicy} onChange={e=>{setSelectedPolicy(e.target.value);setSelectedObject('decision');}}>
       {E7_POLICIES.map(id=><option key={id} value={id}>{id}</option>)}
      </select>
      <div className={'platform-decision-mark '+(active.result==='BLOCKED'?'blocked':'admitted')}>
       <strong>{active.result}</strong>
      </div>
      <p>Provenance: <strong>{report.provenance_level}</strong>. Evaluated quantity: <strong>{printNumber(active.admitted_maximum_kwh)} energy claim units</strong>, research-policy only.</p>
      <p><strong>Blocking reasons:</strong></p>
      <ul>{active.blocking_rules.length
       ?active.blocking_rules.map(reason=><li key={reason}><code>{reason}</code></li>)
       :<li>No blocking admission rules under this research-only policy. This does not certify a meter.</li>}</ul>
      <p className="platform-control-note">Decision ID: <code>{active.decision_id}</code>. Independent policy replay: {report.reproduction.policy_core_replay_passed?'PASS':'NOT VERIFIED'}.</p>
     </article>
    </section>:null}
    {false?<div className="e11-outcome-actions">
      <button type="button" className="platform-link-button primary" onClick={exportBrief}><Download size={16}/> Download readable decision brief</button>
      <button type="button" className="platform-link-button primary" onClick={exportReport}><Download size={16}/> Download my research assessment JSON</button>
      <button type="button" className="platform-link-button" onClick={()=>setShowDetails(v=>!v)} aria-expanded={showDetails}>{showDetails?'Hide technical trace':'Inspect technical evidence, rules and receipts'}</button>
      <p>Research output only. A simulated OPEN decision is not an authenticated meter or permission to issue energy, settle transactions, or claim revenue.</p>
    </div>:null}
    {showDetails?<React.Fragment>
    <section className="platform-two-column">
     <article className="platform-panel">
      <header><span>Evidence boundaries</span><h2>What this does not establish</h2></header>
      <ul>{report.not_established.map(x=><li key={x}>{x}</li>)}</ul>
      <header><span>Proof requirements</span><h2>What would change the assessment?</h2></header>
      <ol>{report.next_evidence.map(x=><li key={x}>{x}</li>)}</ol>
     </article>
     <article className="platform-panel">
      <header><span>Reproduction and portability</span><h2>Independent decision replay</h2></header>
      <dl className="platform-fact-list">
       <div><dt>Canonical object identities</dt><dd>{report.reproduction.envelope_and_model_context_hashes_verified?'Verified':'Not verified'}</dd></div>
       <div><dt>Policy calculator replay</dt><dd>{report.reproduction.policy_core_replay_passed?'Verified':'Not verified'}</dd></div>
       <div><dt>Physical source independently attested</dt><dd>Not established</dd></div>
       <div><dt>Actual project revenue</dt><dd>Not established</dd></div>
      </dl>
      <p className="platform-control-note">{report.reproduction.detailed_method||'For original CSV verification, retain the exact source file and run Policy Lab’s existing Node assessment CLI independently.'}</p>
      <label><input type="checkbox" checked={includeRaw} onChange={e=>setIncludeRaw(e.target.checked)}/> Include original evidence objects {source==='csv'?'(contains your interval measurements)':'(archived source assessment)'}</label>
      <button type="button" className="platform-link-button primary" onClick={exportReport}><Download size={16}/> Download research assessment JSON</button>
      <p className="platform-control-note">The default export excludes uploaded raw intervals. Exporting the full objects may disclose private meter readings. No PDF, signed certificate or monetary right is produced.</p>
     </article>
    </section>
    <section className="platform-two-column">
     <article className="platform-panel lineage-trace-panel">
      <header><span>Exact recorded evaluation objects</span><h2>Evidence → policy → decision → receipt</h2></header>
      <button type="button" className="platform-link-button" onClick={()=>setExpandedGraph(x=>!x)}
        aria-expanded={expandedGraph}>{expandedGraph?'Hide':'Explore'} interactive evidence graph</button>
      {expandedGraph&&run?<EvidenceLineageFlow run={run} receipt={originalRow.receipt}
        onSelectObject={x=>setSelectedObject(x==='policy'?'policy':x)}
        onOpenReceipt={()=>setSelectedObject('receipt')}/>:null}
      <p className="platform-control-note">Evidence and model-context hashes were checked against the original runtime. No new source-signing authority was granted by this report.</p>
     </article>
     <article className="platform-panel object-json-panel">
      <header><span>Inspectable original artifacts</span><h2>Audit object browser</h2></header>
      <div className="object-selector-list">
       {['evidence','context','policy','decision','receipt'].map(name=><button type="button" key={name}
        className={selectedObject===name?'active':''} onClick={()=>setSelectedObject(name)}>{name}</button>)}
      </div>
      <ScrollRegion as="pre" label="E7 evidence and decision object JSON">
       {JSON.stringify(jsonObjects?.[selectedObject]||jsonObjects?.evidence,null,2)}
      </ScrollRegion>
     </article>
    </section>
    <p className="platform-control-note"><strong>Non-issuance boundary:</strong> {report.boundary}</p>
    </React.Fragment>:null}
   </div>:null}
  {!simplified?<E8ReviewerSession report={report} selectedPolicy={selectedPolicy}/>:null}
 </main>;
}
