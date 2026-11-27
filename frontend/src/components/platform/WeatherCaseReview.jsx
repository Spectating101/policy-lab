import React,{useMemo,useState} from 'react';
import result from '../../../../docs/research/data/external_engines/e6c_weather_policy_decisions.json';
import EvidenceLineageFlow from './EvidenceLineageFlow';
import ScrollRegion from '../ScrollRegion';

const display=(v,digits=2)=>Number(v).toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});

/** Read-only source-pinned ERA5 model + local illustrative PPA sensitivity.
 * The interactive local PPA calculation NEVER mutates the frozen decision
 * or receipts, and has NO unearned source/financial assurance.
 */
export function localHypotheticalOfftake(price,model=result){
  if(!Number.isFinite(price)||price<0||price>250)throw Error('Illustrative price must be between 0 and 250 EUR/MWh');
  const energy_mwh=model.inspection.solar.pv_energy_kwh/1000;
  const gross_eur=energy_mwh*price;
  const annualized_fcr_eur=model.inspection.finance.annualized_simple_fcr_capex_plus_fixed_om_eur;
  return {price_eur_mwh:price,gross_eur,modeled_gross_less_fcr_eur:gross_eur-annualized_fcr_eur,
    claim_status:'UNVERIFIED_LOCAL_MODEL_SENSITIVITY_NOT_REAL_PPA_OR_PROFIT'};
}
export default function WeatherCaseReview(){
 const [policy,setPolicy]=useState('ENERGY-CASE-PILOT-005');
 const [selectedObject,setSelectedObject]=useState('evidence');
 const [price,setPrice]=useState('55');
 const current=result.evaluated_policies.find(p=>p.policy===policy)||result.evaluated_policies[1];
 const run=useMemo(()=>({
  caseManifest:result.case_manifest,evidence:result.source_evidence,contexts:result.contexts,
  policy:{id:current.policy,version:'1.0.0'},decision:current.decision,receipt:current.receipt
 }),[current]);
 const objects={evidence:result.source_evidence,contexts:result.contexts,decision:current.decision,
  receipt:current.receipt};
 const p=Number(price);
 const scenario=Number.isFinite(p)&&price.trim()!==''&&p>=0&&p<=250
  ?localHypotheticalOfftake(p):null;
 return <div className="verification-e6c-weather">
   <section className="platform-two-column">
    <article className="platform-panel">
      <header><span>E6c · historical reconstructed 2025 weather</span><h2>Modeled 1 MW German solar generation</h2></header>
      <p>Real 2025 German day-ahead prices paired with ERA5 weather reanalysis at an arbitrary 50°N, 10°E grid point. No actual plant meter or installed configuration was supplied.</p>
      <dl className="platform-fact-list">
       <div><dt>Modeled 2025 generation</dt><dd>{display(result.inspection.solar.pv_energy_kwh/1e6,3)} GWh</dd></div>
       <div><dt>Modeled PV-weighted spot price</dt><dd>€{display(result.inspection.solar.pv_price_weighted_eur_mwh)}/MWh</dd></div>
       <div><dt>Simple fixed-charge cost</dt><dd>€{display(result.inspection.finance.simple_fcr_cost_eur_mwh)}/MWh</dd></div>
       <div><dt>Modeled negative-price-hour energy share</dt><dd>{display(100*result.inspection.solar.negative_hour_modeled_energy_fraction)}%</dd></div>
       <div><dt>Cost/year under assumed FCR and O&amp;M</dt><dd>€{display(result.inspection.finance.annualized_simple_fcr_capex_plus_fixed_om_eur,0)}</dd></div>
      </dl>
      <p className="platform-control-note">These are reconstructed-weather model outcomes. An ex-post wholesale comparison is not an actual PPA, customer invoice, investor return or measured site production.</p>
    </article>
    <article className="platform-panel">
      <header><span>Local, hypothetical sensitivity only</span><h2>Fixed take-as-produced offtake price</h2></header>
      <label htmlFor="e6c-ppa-sensitivity">Illustrative fixed offtake price (EUR/MWh, 0–250)</label>
      <input id="e6c-ppa-sensitivity" type="number" min="0" max="250" step="1"
        value={price} onChange={e=>setPrice(e.target.value)}/>
      {scenario ? <>
        <dl className="platform-fact-list">
          <div><dt>Hypothetical annual gross revenue</dt><dd>€{display(scenario.gross_eur,0)}</dd></div>
          <div><dt>Gross less simple annual FCR/O&amp;M</dt><dd>€{display(scenario.modeled_gross_less_fcr_eur,0)}</dd></div>
        </dl>
        <p className="platform-control-note">Not a market quote or verified profit. Assumes every modeled MWh is purchased at the specified fixed price with no shaping, curtailment, losses, financing debt, taxes, balancing or contract restrictions. This local change does not update an audit receipt or admit a new claim.</p>
      </> : <p role="alert">Enter a hypothetical price between 0 and 250 EUR/MWh.</p>}
    </article>
   </section>
   <section className="platform-two-column">
    <article className="platform-panel">
     <header><span>Actual Policy Lab policy evaluator</span><h2>Historical weather is not a signed meter</h2></header>
     <label htmlFor="e6c-policy-choice">Policy for the archived reanalysis example</label>
     <select id="e6c-policy-choice" value={policy} onChange={e=>setPolicy(e.target.value)}>
      {result.evaluated_policies.map(p=><option key={p.policy} value={p.policy}>{p.policy}</option>)}
     </select>
     <div className="platform-decision-mark blocked"><strong>{current.decision.decision}</strong></div>
     <p>Assurance: <strong>{result.provenance.level}</strong>. Eligible verified energy: <strong>{current.decision.capacity.admitted_maximum} kWh</strong>.</p>
     <ul>{current.decision.admission.blocking_rules.map(b=><li key={b}><code>{b}</code></li>)}</ul>
     <p className="platform-control-note">This decision is generated by the canonical constraint-core and bound to frozen source hashes. A hypothetical PPA price cannot alter the evidence class or create physical meter evidence.</p>
    </article>
    <article className="platform-panel lineage-trace-panel">
     <header><span>Source evidence and modeled contexts</span><h2>Trace the real blocked decision</h2></header>
     <EvidenceLineageFlow run={run} receipt={current.receipt}
       onSelectObject={key=>setSelectedObject(key)} onOpenReceipt={()=>setSelectedObject('receipt')}/>
    </article>
   </section>
   <section className="platform-panel object-json-panel">
     <header><span>Inspect exact frozen evaluation artifacts</span><h2>Source-bound object viewer</h2></header>
     <div className="object-selector-list">
      {Object.keys(objects).map(key=><button key={key} type="button"
        className={selectedObject===key?'active':''} onClick={()=>setSelectedObject(key)}>{key}</button>)}
     </div>
     <ScrollRegion as="pre" label="Historical-weather evidence artifact JSON">
       {JSON.stringify(objects[selectedObject]||objects.evidence,null,2)}
     </ScrollRegion>
     <p className="platform-control-note">Weather by Open-Meteo.com (ERA5 reanalysis; CC BY 4.0 data). Free API non-commercial. SMARD Bundesnetzagentur German electricity-market historical prices. E6c report and replay supply exact data/source checksums.</p>
   </section>
 </div>;
}
