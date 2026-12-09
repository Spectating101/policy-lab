/** Research-only, readable evidence-readiness handoff.
 * No original interval rows; source hashes can still be identifying.
 * A plain brief does not replace private replay evidence or authenticate custody.
 */
import {makeClaimReadinessMatrix} from './claimReadinessMatrix.js';
const clean=s=>String(s??'—').replace(/[\r\n|]+/g,' ').replace(/\s+/g,' ').slice(0,220);
const number=v=>Number.isFinite(v)?String(Math.round(v*1e6)/1e6):'not available';
const isInverter=r=>r.source_type==='BROWSER_LOCAL_INVERTER_PRODUCTION_CONTEXT'
 ||r.source_type==='BROWSER_LOCAL_MAPPED_GENERATION_CSV';
const isGross=r=>r.source_type==='AUSGRID_STYLE_GROSS_METER_CHANNELS_L0_UNVERIFIED';
const isDirectional=r=>r.source_type==='FLUVIUS_STYLE_DIRECTIONAL_GRID_SOURCE_REPORTED_L0';
export function makeEvidenceCheckBrief(report){
 if(!report||!Array.isArray(report.policies)||report.policies.length!==3)
  throw new Error('Evidence Readiness brief requires three research-policy outcomes');
 const blocked=report.policies.filter(p=>p.result==='BLOCKED').length;
 const sourceLimited=report.provenance_level==='L0';
 const verdict=blocked===3?'NOT READY — all research policies block this claim'
  :'RESEARCH SIMULATION ONLY — not independently verified';
 const source=report.source_record||{};
 const readiness=makeClaimReadinessMatrix(report);
 const lines=[
  '# Policy Lab | Evidence Readiness decision brief',
  '',
  '**'+verdict+'**',
  '',
  '> Research preview only. Not a signed meter audit, renewable-energy certificate,',
  '> confirmed export, commercial entitlement, legal opinion, or permission to issue or sell energy.',
  '',
  '## 1. Decision at a glance',
  '',
  '- **Claim examined:** '+clean(report.question),
  '- **Assessment:** '+blocked+' of 3 research policies BLOCK; '+(3-blocked)+' allow a hypothetical research simulation.',
  '- **Original-source assurance:** '+clean(report.provenance_level)+'; '+(sourceLimited?'NOT independently authenticated.':'follow reported provenance limitations.'),
  '- **Key distinction:** '+(isInverter(report)
    ?'Measured inverter AC production is NOT independently metered grid export, site net surplus, or registered certificates.'
    :isGross(report)?'GG gross generation and GC and CL consumption are separate channels. No net export meter was supplied; subtracting these channels cannot prove physical export or surplus.'
    :isDirectional(report)?'Separate grid import and export registers support a source-reported positive export reading, but do NOT authenticate source custody, energy ownership, certificate issuance or financial rights.'
    :'Recorded quantities are not independently authenticated proof of the instrument, ownership, grid rights, or issuance.'),
  '',
  '## 2. What the evidence actually shows',
  '',
  '- **Declared source type:** '+clean(report.source_type),
  '- **Source description:** '+clean(source.observation||report.title),
  ...((report.support||[]).map(x=>'- **'+clean(x.label)+'**: '+number(x.value)+' '+clean(x.unit)+'. '+clean(x.kind).replaceAll('_',' ').toLowerCase())),
  ...(report.input_integrity_screen?[
   Number.isFinite(report.input_integrity_screen.nominal_capacity_kw)
    ? '- **Physical plausibility screen:** '+clean(report.input_integrity_screen.rows_checked)+' intervals against '+
      clean(report.input_integrity_screen.nominal_capacity_kw)+' kW **user-declared**, not inspected nameplate.'
    : '- **Interval/source integrity screen:** '+clean(report.input_integrity_screen.rows_checked)+
      ' intervals checked; no independent source authenticity or nameplate attestation.']:[]),
  '',
  ...(readiness?[
   '### Claim-by-claim: observable quantities versus unproven rights',
   '',
   '| Claim | Classification | Quantity |',
   '|---|---|---:|',
   ...readiness.observation_claims.map(c=>'| '+clean(c.label)+' | Source-labeled observation / estimate; **not authenticated** | '+number(c.value_kwh)+' kWh |'),
   ...readiness.unestablished_claims.map(c=>'| '+clean(c.label)+' | **NOT ESTABLISHED** | unknown |'),
   '| Certificate issuance, payment or legal entitlement | **BLOCKED** by three research policies | not admitted |',
   '',
   '**Reviewer instruction:** a positive source-reported quantity does not lift',
   'the L0 source boundary or establish rights. A plausible swapped channel or unit',
   'can remain undetected without a trusted custodian binding.',
   '**Handoff status:** summary only; complete authorized source and calculation inputs',
   'are necessary for independent replay.',
   ''
  ]:[]),
  '',
  '## 3. What is NOT established',
  '',
  ...((report.not_established||[]).length?(report.not_established||[]).map(x=>'- '+clean(x))
   :['- No independent proof of original source, meter custody, ownership or financial rights.']),
  '',
  '## 4. Exact research policy decisions',
  '',
  '| Research policy | Result | Hypothetical maximum | Blocking rules |',
  '|---|---|---:|---|',
 ];
 for(const p of report.policies){
  lines.push('| '+clean(p.policy)+' | '+clean(p.result)+' | '+
   (p.result==='BLOCKED'?'not admitted':number(p.admitted_maximum_kwh)+' claim units (simulation)')+
   ' | '+clean(p.blocking_rules?.join(', ')||'none under this rule')+' |');
 }
 lines.push('',
  'A permissive OPEN policy is not proof that the underlying measured quantity is real, exported, eligible or payable.',
  '',
  '## 5. Missing evidence / next action',
  '',
  ...((report.next_evidence||[]).length?(report.next_evidence||[]).map(x=>'- '+clean(x))
    :['- Obtain independent, authorized source documentation before strengthening the claim.']),
  '',
  '## 6. Provenance, reproducibility and handoff',
  '',
  '- **Source SHA-256 (when available):** `'+clean(source.original_file_sha256||source.raw_native_file_sha256||'not supplied')+'`',
  '- **Evidence object hash:** `'+clean(source.evidence_hash||'not supplied')+'`',
  '- **Case ID:** `'+clean(report.case_id||'unknown')+'`',
  ...report.policies.map(p=>'- **'+clean(p.policy)+' decision ID:** `'+clean(p.decision_id)+'`'),
  '- **Model/context boundary:** '+clean(report.model_validation),
  '- **Research boundary:** '+clean(report.boundary),
  '',
  'The hashes document file/decision identity and allow calculation comparisons.',
  '**Hashes and unsigned receipts do not authenticate the source custodian.**',
  'This Markdown has NO original interval rows. It is NOT independently replayable alone;',
  'retain the original authorized private file and technical assessment JSON for traceability.',
  ...(isInverter(report)?[
   '',
   '**Source-format limit:** the E19 full local dossier supports generic interval-kWh input,',
   'not native inverter-power-only CSV. Do not fabricate load/export records to force compatibility.',
   '**Arithmetic baseline:** summing hourly inverter average power × one hour yields the',
   'same gross production estimate; this result does not claim superior generation arithmetic.'
  ]:[]),
  ''
 );
 return lines.join('\n');
}
