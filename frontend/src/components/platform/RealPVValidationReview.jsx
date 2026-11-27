import React,{useMemo,useState} from 'react';
import report from '../../../../docs/research/data/external_engines/e6d_policy_validation.json';
import EvidenceLineageFlow from './EvidenceLineageFlow';
import ScrollRegion from '../ScrollRegion';

/** External inverter benchmark. Frozen data, true blocking policies.
 * Browsing predeclared scenarios is NOT parameter optimization/calibration.
 */
export default function RealPVValidationReview(){
 const [site,setSite]=useState('a');
 const [array,setArray]=useState('generic_fixed_20deg_south');
 const [month,setMonth]=useState('2025-06');
 const [policy,setPolicy]=useState('ENERGY-CASE-PILOT-005');
 const [object,setObject]=useState('evidence');
 const match=report.comparison_metrics.find(x=>x.site===site&&x.scenario===array&&x.month===month);
 const active=report.policy_decisions.find(x=>x.policy===policy);
 const run=useMemo(()=>({
   caseManifest:report.case_manifest,
   evidence:report.evidence,contexts:report.contexts,
   policy:{id:active.policy,version:'1.0.0'},
   decision:active.decision,receipt:active.receipt
 }),[active]);
 const viewer={
   evidence:report.evidence,context:report.contexts.find(x=>x.values.site===site),
   decision:active.decision,receipt:active.receipt
 };
 const fixed=(n,digits=1)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:digits,minimumFractionDigits:digits});
 const dl=match.source_daily_counter_check;
 return <div className="verification-e6d-model-failure" aria-label="External measured-solar comparison and failed physical-model validation">
  <section className="platform-two-column">
   <article className="platform-panel">
    <header><span>Independent third-party published data · 2025</span><h2>Actual inverter records versus PVWatts</h2></header>
    <p>Two anonymized Romanian Huawei solar installations (about 50 kWp each), whose owners and exact coordinates have not been independently verified. The dataset authors publish raw 5-minute exports and hourly weather-joined inverter measurements.</p>
    <p><strong>Validation outcome: model fit failed.</strong> The generic PVWatts calculations materially underpredict the source-reported AC output. Do not use these model assumptions for project financing.</p>
    <div className="platform-form-grid">
     <label htmlFor="e6d-site">Published system
      <select id="e6d-site" value={site} onChange={e=>setSite(e.target.value)}>
       <option value="a">Site A</option><option value="b">Site B</option>
      </select>
     </label>
     <label htmlFor="e6d-assumption">Predeclared fixed array
      <select id="e6d-assumption" value={array} onChange={e=>setArray(e.target.value)}>
       <option value="generic_fixed_20deg_south">20° south-facing, generic</option>
       <option value="generic_fixed_30deg_south">30° south-facing, generic</option>
      </select>
     </label>
     <label htmlFor="e6d-month">Complete measured month
      <select id="e6d-month" value={month} onChange={e=>setMonth(e.target.value)}>
       <option value="2025-06">June 2025</option><option value="2025-09">September 2025</option>
      </select>
     </label>
    </div>
    <dl className="platform-fact-list">
     <div><dt>Measured/source inverter AC energy</dt><dd>{fixed(match.measured_kwh,2)} kWh</dd></div>
     <div><dt>PySAM PVWatts modeled energy</dt><dd>{fixed(match.modeled_kwh,2)} kWh</dd></div>
     <div><dt>Aggregate model bias</dt><dd><strong>{fixed(match.energy_bias_pct,2)}%</strong></dd></div>
     <div><dt>Daylight mean absolute error</dt><dd>{fixed(match.daylight_mae_kw,2)} kW</dd></div>
     <div><dt>Complete source hours</dt><dd>{match.source_daily_counter_check.comparable_days} days × 24 h = 720 h</dd></div>
     <div><dt>Median AC power vs daily inverter counter deviation</dt><dd>{fixed(dl.median_absolute_power_vs_register_pct,2)}% (same source)</dd></div>
    </dl>
    <p className="platform-control-note">Acceptance research diagnostics: absolute monthly production bias ≤15%, daylight MAE ≤10% of 50 kW nameplate. All 8 site/month/scenario checks fail these transparent, post-hoc research diagnostics (not preregistered or operator-certified). Unknown array tilt, DC sizing and timestamps may contribute; **nothing has been secretly fitted to these measured targets**.</p>
   </article>
   <article className="platform-panel">
    <header><span>External model validation, not payment verification</span><h2>Policy Lab refuses to promote unverified data</h2></header>
    <label htmlFor="e6d-policy">Source-assurance policy
     <select id="e6d-policy" value={policy} onChange={e=>setPolicy(e.target.value)}>
      {report.policy_decisions.map(r=><option value={r.policy} key={r.policy}>{r.policy}</option>)}
     </select>
    </label>
    <div className="platform-decision-mark blocked"><strong>{active.decision.decision}</strong></div>
    <p>Evidence level: <strong>{report.provenance.level}</strong>. Physical eligible quantity: <strong>{active.decision.capacity.admitted_maximum} kWh</strong>.</p>
    <ul>{active.decision.admission.blocking_rules.map(c=><li key={c}><code>{c}</code></li>)}</ul>
    <p className="platform-control-note">Source CSVs are attributed CC BY 4.0 under <a href={report.upstream.url} target="_blank" rel="noreferrer">the authors' repository</a>. This does not authenticate inverter owner, equipment configuration, revenue-grade meter signatures or commercial electricity receipts. Joined weather has separate source conditions.</p>
   </article>
  </section>
  <section className="platform-two-column">
    <article className="platform-panel">
      <header><span>Source → constraints → decision</span><h2>Inspect the model validation evidence</h2></header>
      <EvidenceLineageFlow run={run} receipt={active.receipt}
       onSelectObject={key=>setObject(key==='policy'?'decision':key)}
       onOpenReceipt={()=>setObject('receipt')}/>
    </article>
    <article className="platform-panel">
      <header><span>Original source-pinned objects</span><h2>Validation and decision audit</h2></header>
      <div className="object-selector-list">
       {Object.keys(viewer).map(key=><button key={key} type="button"
        className={object===key?'active':''} onClick={()=>setObject(key)}>{key}</button>)}
      </div>
      <ScrollRegion as="pre" label="Original real-PV validation and blocked decision records">{JSON.stringify(viewer[object]||viewer.evidence,null,2)}</ScrollRegion>
      <p className="platform-control-note">This is a frozen third-party 2025 benchmark, not a live operator feed. Model-run replay and source hashes are available in E6d research scripts.</p>
    </article>
  </section>
 </div>;
}
