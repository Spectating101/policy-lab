import React,{useMemo,useState} from 'react';
import report from '../../../../docs/research/data/external_engines/e6e_pvdaq_system4_policy_assessment.json';
import EvidenceLineageFlow from './EvidenceLineageFlow';
import ScrollRegion from '../ScrollRegion';

const pretty=(x,n=2)=>Number(x).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n});
export default function PVDAQSystem4Review(){
 const [split,setSplit]=useState('holdout_2020');
 const [model,setModel]=useState('pvwatts_reference_14pct_losses');
 const [policy,setPolicy]=useState('ENERGY-CASE-PILOT-005');
 const [selection,setSelection]=useState('evidence');
 const selected=report.quality[split];
 const result=selected.fixed_models[model];
 const applied=report.policy_decisions.find(x=>x.policy===policy);
 const run=useMemo(()=>({
  caseManifest:report.case_manifest,
  evidence:report.evidence,contexts:report.contexts,
  policy:{id:applied.policy,version:'1.0.0'},
  decision:applied.decision,receipt:applied.receipt
 }),[applied]);
 const objects={evidence:report.evidence,context:report.contexts.find(x=>x.context_id.endsWith(split)),
  decision:applied.decision,receipt:applied.receipt};
 return <div className="verification-e6e-pvdaq" aria-label="PVDAQ original solar equipment and holdout validation">
  <section className="platform-two-column">
   <article className="platform-panel">
    <header><span>E6e · source-documented 1 kW physical installation</span><h2>PVDAQ System 4 — original observations</h2></header>
    <p>NLR/DOE research system in Golden, Colorado: five 200 W Sanyo modules, south facing at 40°. The physical model uses contemporaneous observed plane-of-array irradiance and module temperature, <strong>not forecast weather</strong>.</p>
    <div className="platform-form-grid">
      <label htmlFor="e6e-period">Frozen evaluation period
       <select id="e6e-period" value={split} onChange={e=>setSplit(e.target.value)}>
        <option value="development_2019">2019 June 10–16, diagnostic</option>
        <option value="holdout_2020">2020 June 10–16, held out</option>
       </select>
      </label>
      <label htmlFor="e6e-model">Predefined loss assumption
       <select id="e6e-model" value={model} onChange={e=>setModel(e.target.value)}>
        <option value="pvwatts_reference_14pct_losses">PVWatts, 14.0757% losses</option>
        <option value="pvwatts_zero_loss_optimistic">PVWatts, zero losses</option>
       </select>
      </label>
    </div>
    <dl className="platform-fact-list">
     <div><dt>Actual measured AC energy (available minutes only)</dt><dd>{pretty(result.source_measured_ac_energy_kwh_for_observed_minutes_only,3)} kWh</dd></div>
     <div><dt>Modeled AC energy (same minutes)</dt><dd>{pretty(result.model_ac_energy_kwh_on_same_observed_minutes_only,3)} kWh</dd></div>
     <div><dt>Signed integrated energy bias</dt><dd>{pretty(result.signed_energy_bias_pct)}%</dd></div>
     <div><dt>Daylight mean absolute error</dt><dd>{pretty(result.daylight_mae_w)} W</dd></div>
     <div><dt>Daylight correlation</dt><dd>{pretty(result.daylight_pearson_r,4)}</dd></div>
     <div><dt>Paired measured minutes</dt><dd>{selected.quality.paired_finite_minutes.toLocaleString('en-US')} / {selected.quality.expected_minutes.toLocaleString('en-US')}</dd></div>
    </dl>
    <p><strong>Research screening:</strong> {result.passes_illustrative_research_screen?'CONDITIONAL PASS':'FAIL'} — reference-loss conversion meets the 2020 held-out 15% bias and 15%-nameplate daylight-MAE screens; zero-loss version fails the energy-bias screen.</p>
    <p className="platform-control-note">No 2020 minutes were interpolated. This is only a seven-day, measured-sensor-conditioned conversion experiment; not a plant-independent forecasting model or revenue-grade instrument calibration.</p>
   </article>
   <article className="platform-panel">
    <header><span>Genuine Policy Lab decision engine</span><h2>Physical accuracy does not authorize energy issuance</h2></header>
    <label htmlFor="e6e-policy">Review source assurance policy
      <select id="e6e-policy" value={policy} onChange={e=>setPolicy(e.target.value)}>
       {report.policy_decisions.map(p=><option key={p.policy} value={p.policy}>{p.policy}</option>)}
      </select>
    </label>
    <div className="platform-decision-mark blocked"><strong>{applied.decision.decision}</strong></div>
    <p>Evidence provenance: <strong>{report.provenance.level}</strong>. Eligible source energy: <strong>{applied.decision.capacity.admitted_maximum} kWh</strong>.</p>
    <ul>{applied.decision.admission.blocking_rules.map(code=><li key={code}><code>{code}</code></li>)}</ul>
    <p className="platform-control-note">PVDAQ open data does not provide user-authorized source signatures, eligible export rights, verified PPA cash or project profitability. Conditional modeling accuracy cannot override these missing requirements.</p>
   </article>
  </section>
  <section className="platform-two-column">
   <article className="platform-panel">
    <header><span>Actual evidence and decision identities</span><h2>Inspect the benchmark lineage</h2></header>
    <EvidenceLineageFlow run={run} receipt={applied.receipt}
     onSelectObject={key=>setSelection(key==='policy'?'decision':key)}
     onOpenReceipt={()=>setSelection('receipt')}/>
   </article>
   <article className="platform-panel object-json-panel">
    <header><span>Immutable research specimen</span><h2>Source-hashed decision objects</h2></header>
    <div className="object-selector-list">
      {Object.keys(objects).map(k=><button key={k} type="button"
        className={selection===k?'active':''} onClick={()=>setSelection(k)}>{k}</button>)}
    </div>
    <ScrollRegion as="pre" label="PVDAQ source and policy decision object, scrollable">
      {JSON.stringify(objects[selection]||objects.evidence,null,2)}
    </ScrollRegion>
    <p className="platform-control-note">Original DOE/NLR PVDAQ metadata, all 14 source-file SHA-256 hashes, paired-minute data and the protocol committed before holdout inspection are linked through the research record.</p>
   </article>
  </section>
 </div>;
}
