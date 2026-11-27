import React,{useMemo,useState} from 'react';
import report from '../../../../docs/research/data/external_engines/e6f_pvdaq_weather_policy_assessment.json';
import EvidenceLineageFlow from './EvidenceLineageFlow';
import ScrollRegion from '../ScrollRegion';
const fmt=(v,d=2)=>Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const names={
 fixed_loss_reference:'Primary fixed loss (14.0757%)',
 zero_loss_alternative:'Frozen zero-loss alternative',
 weather_time_shift_diagnostic_minus_one_hour:'Timing diagnostic −1 hour',
 weather_time_shift_diagnostic_plus_one_hour:'Timing diagnostic +1 hour'
};
export default function PVDAQWeatherOnlyReview(){
 const [period,setPeriod]=useState('september_unseen_2020');
 const [alternative,setAlternative]=useState('fixed_loss_reference');
 const [policy,setPolicy]=useState('ENERGY-CASE-PILOT-005');
 const [selection,setSelection]=useState('evidence');
 const data=report.comparison[period][alternative];
 const decision=report.policy_decisions.find(x=>x.policy===policy);
 const run=useMemo(()=>({
  evidence:report.evidence,contexts:report.contexts,
  caseManifest:report.case_manifest,
  policy:{id:policy,version:'1.0.0'},
  decision:decision.decision,receipt:decision.receipt
 }),[decision,policy]);
 const objects={evidence:report.evidence,
  context:report.contexts.find(x=>x.context_id.endsWith(period)),
  decision:decision.decision,receipt:decision.receipt};
 const primary=alternative==='fixed_loss_reference';
 return <div className="verification-e6f-weather-only" aria-label="External-weather PVDAQ new-season validation">
  <section className="platform-two-column">
   <article className="platform-panel">
    <header><span>External ERA5 historical weather · PVDAQ System 4</span>
     <h2>New-season weather-only holdout</h2></header>
    <p>No instantaneous on-site POA irradiance, measured module temperature or DC output enters these predictions. Historical ERA5 is an ex-post reanalysis, not a live forecast.</p>
    <label htmlFor="e6f-period">Evaluation period
      <select id="e6f-period" value={period} onChange={e=>setPeriod(e.target.value)}>
       <option value="june_seen_2020">June 10–16, 2020 (previously seen)</option>
       <option value="september_unseen_2020">September 10–16, 2020 (new held-out season)</option>
      </select>
    </label>
    <label htmlFor="e6f-model">Frozen physical variant
      <select id="e6f-model" value={alternative} onChange={e=>setAlternative(e.target.value)}>
       {Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </label>
    <dl className="platform-fact-list">
     <div><dt>Measured AC energy, original scored minutes</dt><dd>{fmt(data.recorded_ac_energy_kwh_on_actual_minutes,3)} kWh</dd></div>
     <div><dt>External ERA5 modeled AC energy, same minutes</dt><dd>{fmt(data.external_weather_model_ac_kwh_on_same_actual_minutes,3)} kWh</dd></div>
     <div><dt>Signed energy bias</dt><dd><strong>{data.signed_energy_bias_pct>0?'+':''}{fmt(data.signed_energy_bias_pct)}%</strong></dd></div>
     <div><dt>Daylight MAE</dt><dd>{fmt(data.daylight_mae_w)} W</dd></div>
     <div><dt>Original source minutes</dt><dd>{data.observed_minute_count.toLocaleString('en-US')} / 10,080 ({fmt(100*data.observed_fraction)}%)</dd></div>
    </dl>
    <p><strong>{data.research_screen.passes?'Research screen: PASS':'Research screen: FAIL'}</strong></p>
    {!primary?<p className="platform-control-note">Diagnostic alternative only. Primary result classification remains determined by the frozen zero-shift, fixed-loss case. Changing selection here does not change the original receipt or promote the holdout to success.</p>:null}
    <p className="platform-control-note"><strong>Primary September weather-only result fails.</strong> September fixed-loss bias is +15.79%, just beyond the frozen ±15% gate. June's +7.38% comparator passes. The temporal shift diagnostics are not permitted to replace the primary test after results are known.</p>
   </article>
   <article className="platform-panel">
    <header><span>Actual Policy Lab assurance</span><h2>Model reliability is not claim authority</h2></header>
    <label htmlFor="e6f-policy">Canonical research-evidence policy
     <select id="e6f-policy" value={policy} onChange={e=>setPolicy(e.target.value)}>
      {report.policy_decisions.map(x=><option value={x.policy} key={x.policy}>{x.policy}</option>)}
     </select>
    </label>
    <div className="platform-decision-mark blocked"><strong>{decision.decision.decision}</strong></div>
    <p>Provenance: <strong>{report.provenance.level}</strong>. Physically eligible energy: <strong>{decision.decision.capacity.admitted_maximum} kWh</strong>.</p>
    <ul>{decision.decision.admission.blocking_rules.map(k=><li key={k}><code>{k}</code></li>)}</ul>
    <p className="platform-control-note">Model input: retrospectively reconstructed external 2020 weather. Original inverter AC is an evaluation target, not an operator-signed revenue meter or contractual sales record.</p>
   </article>
  </section>
  <section className="platform-two-column">
   <article className="platform-panel">
    <header><span>Frozen input and decision relationships</span><h2>Inspect the held-out evidence graph</h2></header>
    <EvidenceLineageFlow run={run} receipt={decision.receipt}
     onSelectObject={key=>setSelection(key==='policy'?'decision':key)}
     onOpenReceipt={()=>setSelection('receipt')}/>
   </article>
   <article className="platform-panel">
    <header><span>Hash-bound public research data</span><h2>Original Policy Lab objects</h2></header>
    <div className="object-selector-list">
     {Object.keys(objects).map(key=><button key={key} type="button" className={selection===key?'active':''}
      onClick={()=>setSelection(key)}>{key}</button>)}
    </div>
    <ScrollRegion as="pre" label="PVDAQ external weather-only result object">{JSON.stringify(objects[selection]||objects.evidence,null,2)}</ScrollRegion>
    <p className="platform-control-note">Weather by Open-Meteo.com; ERA5 reanalysis under data attribution/free API noncommercial conditions. PVDAQ DOE/NLR sensor records from original published object keys. Reproduce from E6f pinned source manifests.</p>
   </article>
  </section>
 </div>;
}
