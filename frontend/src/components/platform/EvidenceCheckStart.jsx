import React,{lazy,Suspense,useState} from 'react';
import {ArrowLeft,Download} from 'lucide-react';
import {POLICY_LAB_EVALUATION_URL} from '../../constants/contracts';
import source from '../../../../docs/research/data/e11_opsd_context/manifest.json';
import rc1 from '../../../../docs/product/rc1/results.json';
import toolkit from '../../../../packages/policy-lab/package.json';
import './EvidenceCheckStart.css';
import '../../styles/ledger.css';
import '../../styles/checkStart.css';

const STARTER='./kits/policy-lab-evidence-check-starter.zip';
const QUICKSTART='./kits/policy-lab-quickstart.zip';
const REVIEWER_KIT=`./pilot/policy-lab-reviewer-kit-${toolkit.version}.zip`;
const E7ExternalReview=lazy(()=>import('./E7ExternalReview'));
const CONTEXT='./data/opsd_de_solar_2018_07_01_02.csv';
const SHEET='./kits/sample-unsigned.csv';
const READINESS_QUESTIONS=[
 ['Is the amount really in the file?','Claiming 30 kWh when the readings add up to 24 is blocked.'],
 ['Has this energy been claimed already?','Power already sold to the utility, used for a certificate or minted as a token cannot be counted again.'],
 ['Does the file match a bill or meter reading?','A second document catches swapped or mislabelled channels that the numbers alone cannot.'],
 ['Could the panels produce this much?','Readings above the installed capacity are impossible and are blocked.'],
 ['Were the panels installed yet?','Readings from before the install or grid-connection date are blocked.'],
];

// initialStep opens a path directly, e.g. 'upload' when a visitor arrives from "Check your own file".
export default function EvidenceCheckStart({onNavigate=()=>{},initialStep=null}){
 const [step,setStep]=useState(initialStep);
 if(step){
  return <main className="e11-start-shell ck-shell e14-active-flow">
   <section className="e11-hero" aria-labelledby="e11-title">
    <h1 id="e11-title">Check the evidence. See the limits.</h1>
    <p>Run the check below. You can download a readable result afterward; files stay in your browser.</p>
   </section>
   <section className="e11-live">
    <div className="e11-live-top">
     <button type="button" onClick={()=>setStep(null)} className="e11-back"><ArrowLeft size={16} aria-hidden/> Choose a different starting path</button>
     <span>{step==='example'?'Fictional demo, assessed automatically':step==='published'?'Public inverter evidence · no verified meter export':'Local file · no upload to our servers'}</span>
    </div>
    <Suspense fallback={<p role="status">Loading the local evidence checker…</p>}>
     <E7ExternalReview key={step} simplified autoDemo={step==='example'} autoPublished={step==='published'}/>
    </Suspense>
    <div className="e11-next"><strong>Want the complete technical workbench?</strong><p>The advanced view contains canonical evidence objects, policy logic, provenance and the full receipt graph.</p><button className="e11-back" type="button" onClick={()=>onNavigate({section:'verify',tool:'external-assess'})}>Open full technical review</button></div>
   </section>
  </main>;
 }
 return <main className="e11-start-shell ck-shell">
  <section className="ck-head" aria-labelledby="e11-title">
   <h1 id="e11-title">Know whether your energy evidence supports the claim.</h1>
   <p>Check a meter or inverter file against the claim you plan to make, see what is missing, and take away a report someone else can read. No account required; files stay in your browser.</p>
  </section>

  <div className="ck-layout">
   <section className="ck-paths" aria-label="Choose how to start">
    <button type="button" className="ck-path ck-path-primary" onClick={()=>setStep('upload')}>
     <strong>Check my data</strong>
     <span>Your own inverter, utility or interval CSV. Confirm what it measures and the system size, then see what it supports and what is missing.</span>
    </button>
    <button type="button" className="ck-path" onClick={()=>setStep('published')}>
     <strong>Inspect a published case</strong>
     <span>A real 50 kW inverter over 48 hours: 366.25 kWh produced, yet every surplus rule blocks, because production is not proof of export.</span>
    </button>
    <button type="button" className="ck-path" onClick={()=>setStep('example')}>
     <strong>Try a worked example</strong>
     <span>Invented interval data that shows how the rules behave, with no file needed.</span>
    </button>
   </section>

   <aside className="ck-takeaway" aria-labelledby="ck-takeaway-title">
    <h2 id="ck-takeaway-title">What you take away</h2>
    <dl>
     <div><dt>Claim and source</dt><dd>What the file measures, where it came from, and the assumptions made.</dd></div>
     <div><dt>Decision and missing proof</dt><dd>Which rules block, and exactly what to collect next.</dd></div>
     <div><dt>A record to hand on</dt><dd>A readable brief and a technical JSON file to pass to someone else.</dd></div>
    </dl>
    <ul className="ck-downloads">
     <li><a href="./kits/policy-lab-rc1-decision-brief.md" download><Download size={15} aria-hidden/> View the public-case decision brief</a></li>
     <li><a href="./kits/policy-lab-rc1-public-evidence.zip" download><Download size={15} aria-hidden/> Download the full public-source review kit</a></li>
     <li><a href={QUICKSTART} download><Download size={15} aria-hidden/> Get the 3-file fictional beginner kit</a></li>
    </ul>
    <details className="ck-more">
     <summary>Original source files and technical documentation</summary>
     <ul className="ck-downloads">
      <li><a href={STARTER} download>Full research kit (14 files)</a></li>
      <li><a href={SHEET} download>Fictional example CSV</a></li>
      <li><a href="./data/site_a_2025_06_10_11.csv" download>Published inverter site excerpt (production only)</a></li>
      <li><a href="./kits/utility-directional-sample.csv" download>Fictional utility Wh sample</a></li>
      <li><a href="./kits/e13_synthetic_matched_utility.csv" download>Fictional matched-utility example (not independent)</a></li>
     </ul>
    </details>
   </aside>
  </div>

  <section className="ck-section" aria-labelledby="readiness-questions-heading">
   <div className="ck-section-head">
    <h2 id="readiness-questions-heading">Five questions we ask of your file.</h2>
    <p>After a file is checked, answer a few plain questions (what you are claiming, install date, bill totals, other claims) to get all five results and a download. A pass is a screening of what you declared, not a certificate.</p>
    <button type="button" className="ck-button" onClick={()=>setStep('upload')}>Check my file</button>
   </div>
   <ol className="ck-questions">
    {READINESS_QUESTIONS.map(([question,detail])=><li key={question}><b>{question}</b> <span>{detail}</span></li>)}
   </ol>
  </section>

  <section className="ck-section" aria-labelledby="rc1-public-evidence-heading">
   <div className="ck-section-head">
    <h2 id="rc1-public-evidence-heading">Production was observed. Export was not proved.</h2>
    <p>Two public Romanian inverter sites were examined for 48 hours each (18 and 19 August 2025). Their hourly readings support an estimate of gross production, <strong>not grid export, eligible surplus or revenue</strong>, so all three research policies block a surplus claim on both files.</p>
    <button type="button" className="ck-button ck-button-quiet" onClick={()=>setStep('published')}>Explore real inverter assessment</button>
   </div>
   <div className="ck-section-body">
    <table className="ck-sites">
     <thead><tr><th scope="col">Site</th><th scope="col">Gross production</th><th scope="col">Surplus rules</th></tr></thead>
     <tbody>
      {rc1.site_results.map(x=><tr key={x.site}>
       <th scope="row">{x.site==='site_a'?'Published Site A':'Published Site B'}</th>
       <td><span className="visually-hidden">{x.product.gross_ac_kwh.toLocaleString('en-US',{maximumFractionDigits:4})} kWh approximate gross AC</span><span aria-hidden="true">{x.product.gross_ac_kwh.toFixed(2)} kWh</span></td>
       <td><span className="lg-stamp lg-stamp-block">3 of 3 blocked</span></td>
      </tr>)}
     </tbody>
    </table>
    <p className="ck-source">Source: Linca and colleagues, PV-Generation-Dataset, CC BY 4.0. The original file hashes, the date selection fixed in advance and the negative decisions are in the research package.</p>
    <ul className="ck-downloads">
     <li><a href="./kits/policy-lab-rc1-public-evidence.zip" download><Download size={15} aria-hidden/> Download the public-source research kit</a></li>
     <li><a href="./kits/policy-lab-rc1-decision-brief.md" download><Download size={15} aria-hidden/> Analyst decision brief (Markdown)</a></li>
     <li><a href="./kits/policy-lab-public-inverter-full-replay.zip" download><Download size={15} aria-hidden/> Published-source full replay (ZIP)</a></li>
     <li><a href="./data/rc1_site_a_public_48h.csv" download><Download size={15} aria-hidden/> Published Site A CSV</a></li>
     <li><a href="./data/rc1_site_b_public_48h.csv" download><Download size={15} aria-hidden/> Published Site B CSV</a></li>
    </ul>
   </div>
  </section>

  <details className="ck-more ck-more-section">
   <summary>Why national-grid data cannot prove one site's exports</summary>
   <div className="ck-section-body">
    <p>A second pinned public-data check uses 48 hourly observations of <b>Germany-wide solar generation</b> from Open Power System Data. This is <b>national grid aggregation</b>, not evidence of one site's output, exports, ownership or rights, and it is not rescaled into a single plant.</p>
    <p className="ck-source">Open Power System Data, Time Series 2020-10-06 (ENTSO-E source): {source.hours} hours, {source.capacity_at_start_mw.toLocaleString()} MW national capacity on 2018-07-01, {source.derived_energy_mwh.toLocaleString()} MWh over the excerpt. Extract SHA-256 <code>{source.excerpt_sha256.slice(0,22)}…</code></p>
    <ul className="ck-downloads">
     <li><a href={CONTEXT} download><Download size={15} aria-hidden/> Download real grid context (CSV)</a></li>
     <li><a href="https://doi.org/10.25832/time_series/2020-10-06" target="_blank" rel="noreferrer">Original dataset and citation</a></li>
    </ul>
   </div>
  </details>

  <section className="ck-section" aria-labelledby="pilot-review-heading">
   <div className="ck-section-head">
    <h2 id="pilot-review-heading">Need a review your team can reproduce?</h2>
    <p>Inspect three sample findings, replay the checks locally, or describe a one-site review question for a scoped pilot. The proposal includes a missing-proof checklist and a handoff to your appointed reviewer.</p>
    <a className="ck-button" href="./pilot/index.html">See sample reviews and pilot scope</a>
    <a className="ck-button ck-button-quiet" href={REVIEWER_KIT} download>Download the offline reviewer kit</a>
   </div>
  </section>

  <section className="ck-section ck-feedback" aria-labelledby="e11-feedback-heading">
   <div className="ck-section-head">
    <h2 id="e11-feedback-heading">Have a real claim to check, or think a result is wrong?</h2>
    <p>Tell us what you tried, what the check concluded and whether it would help your work. A result you think is wrong is as useful as one that worked. Describe your file's format first; <strong>do not post private meter data, customer details or credentials in a public issue.</strong></p>
    <a className="ck-button ck-button-quiet" href={POLICY_LAB_EVALUATION_URL} target="_blank" rel="noreferrer">Send feedback or a claim to review</a>
   </div>
  </section>
 </main>;
}
