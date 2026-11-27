import React, {useMemo, useState} from 'react';
import evidenceReport from '../../../../docs/research/data/external_engines/evidence_assessment.json';
import EvidenceLineageFlow from './EvidenceLineageFlow';
import {StatusBadge, shortHash} from './PlatformSurface';
import ScrollRegion from '../ScrollRegion';

// Frozen review specimen: this does not re-run PySAM or PyPSA, import a site,
// verify a new user upload, or grant claim authority. Node CLI regenerates the
// snapshot and validates it against the actual constraint-core policy engine.
export default function ModelEvidenceReview() {
  const model=evidenceReport;
  const [selection,setSelection]=useState('evidence');
  const policies=model.policy_decisions;
  const [selectedPolicy,setSelectedPolicy]=useState('ENERGY-CASE-PILOT-005');
  const active=policies.find(p=>p.policy===selectedPolicy)||policies[1];
  const run=useMemo(()=>({
    caseManifest:model.case_manifest,
    evidence:model.research_evidence,
    contexts:model.contexts,
    policy:{id:active.policy,version:'1.0.0'},
    decision:active.decision,
    receipt:active.receipt,
  }),[active]);
  const objects={evidence:run.evidence,policy:run.policy,decision:run.decision,receipt:run.receipt};
  return (
    <main className="platform-page verification-external-models" aria-label="External model evidence review">
      <section className="platform-two-column">
        <article className="platform-panel">
          <header><span>Independent external engines · frozen example</span><h2>What the models reproduce</h2></header>
          <p>PySAM and PyPSA calculations use synthetic project inputs; only the historical national wholesale market series is source-observed.</p>
          <dl className="platform-fact-list">
            {model.model_integrity.qualified_findings.map(f=>(
              <div key={f.claim}>
                <dt>{f.claim}</dt>
                <dd>{f.value===null?'Not established':f.value.toLocaleString('en-US',{maximumFractionDigits:2})+' '+f.unit}
                  {' '}<StatusBadge tone={f.status==='NOT_ESTABLISHED'?'warn':'neutral'}>
                    {f.status==='NOT_ESTABLISHED'?'NOT ESTABLISHED':'MODELED ONLY'}
                  </StatusBadge>
                </dd>
              </div>
            ))}
          </dl>
          <p className="platform-control-note">These are research calculations, not verified site income, customer savings or investment returns. The Python engine must be re-executed separately to independently reproduce the model outputs.</p>
        </article>
        <article className="platform-panel">
          <header><span>Actual Policy Lab decision engine</span><h2>Admissibility remains blocked</h2></header>
          <label htmlFor="external-model-policy">Choose policy for the archived model-only source</label>
          <select id="external-model-policy" value={selectedPolicy} onChange={e=>setSelectedPolicy(e.target.value)}>
            {policies.map(p=><option key={p.policy} value={p.policy}>{p.policy}</option>)}
          </select>
          <div className="platform-decision-mark blocked"><strong>{active.decision.decision}</strong></div>
          <p>Provenance level: <strong>{model.provenance.level}</strong>. Admitted physical energy quantity: <strong>{active.decision.capacity.admitted_maximum} kWh</strong>.</p>
          <p>Blocking rules:</p>
          <ul>{active.decision.admission.blocking_rules.map(rule=><li key={rule}><code>{rule}</code></li>)}</ul>
          <p className="platform-control-note">A hash-verifiable simulated result is not a signed meter reading. No claim issuance, customer bill, funding transfer or legal redemption follows.</p>
        </article>
      </section>
      <section className="platform-two-column">
        <article className="platform-panel lineage-trace-panel">
          <header><span>Frozen source → modeled context → policy → receipt</span><h2>Inspect the modeled evidence lineage</h2></header>
          <EvidenceLineageFlow run={run} receipt={active.receipt}
            onSelectObject={key=>setSelection(key)} onOpenReceipt={()=>setSelection('receipt')}/>
        </article>
        <article className="platform-panel object-json-panel">
          <header><span>Inspect original object</span><h2>{selection === 'receipt'?'DecisionReceipt':selection==='decision'?'DecisionResult':selection==='policy'?'Policy reference':'EvidenceEnvelope'}</h2></header>
          <p className="platform-control-note">Original SMARD 2025 source: <code>{shortHash(model.model_integrity.smard_source_sha256,16,12)}</code>. Model report: <code>{shortHash(model.model_integrity.model_report_sha256,16,12)}</code>.</p>
          <div className="object-selector-list">
            {Object.keys(objects).map(key=>
              <button key={key} type="button" className={selection===key?'active':''}
                onClick={()=>setSelection(key)}>{key}</button>)}
          </div>
          <ScrollRegion as="pre" label="Archived external model evidence object, scrollable">
            {JSON.stringify(objects[selection]||objects.evidence,null,2)}
          </ScrollRegion>
        </article>
      </section>
      <p className="platform-control-note">Research preview only. The values and decisions are fixed to the source-pinned E6b archive, not a live site evaluation. Verification of new data requires the controlled model-adapter CLI.</p>
    </main>
  );
}
