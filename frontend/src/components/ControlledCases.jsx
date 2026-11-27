import React from 'react';
import { useCaseWorkbench } from '../app/CaseWorkbenchProvider';
import Stamp from './ledger/Stamp';
import { EmptyState, LinkButton, StatusBadge, ValueFlow, humanize, shortHash } from './platform/PlatformSurface';
import '../styles/flagshipHardening.css';
import '../styles/pairedPlatform.css';
import '../styles/ledger.css';

// Plain words for the policy rules and proof levels the front page can show.
const PLAIN_RULES = Object.freeze({
  MIN_PROVENANCE: 'The source is not proven well enough for this policy',
  SIGNED_EVIDENCE: 'The evidence is not signed',
  POSITIVE_SURPLUS: 'There is no surplus energy to claim',
  ZERO_BLOCKERS: 'The evidence has an unresolved problem',
  EVIDENCE_BACKED_CAPACITY: 'Capped at what the evidence shows',
  PROVENANCE_POLICY_CAPACITY: 'Capped by how well the source is proven',
  RESOURCE_CONTEXT_CAPACITY: 'Capped by what the site could produce',
  ABSOLUTE_POLICY_CAP: "Capped by the policy's absolute limit",
});

const PLAIN_PROOF_LEVELS = Object.freeze({
  'PROVENANCE-L0-BASE': 'Sample file, source not proven (L0)',
  'PROVENANCE-L1-COUNTERFACTUAL': 'If a trusted operator signed it (L1)',
  'PROVENANCE-L2-COUNTERFACTUAL': 'If a live gateway signed it (L2)',
  'PROVENANCE-L4-COUNTERFACTUAL': 'If a revenue meter confirmed it independently (L4)',
});

// Unknown keys fall back to the key, humanized.
function ruleWords(rule) {
  const key = String(rule || '').toUpperCase().replace(/[\s-]+/g, '_');
  const known = Object.keys(PLAIN_RULES).find((name) => key === name || key.includes(name));
  if (known) return PLAIN_RULES[known];
  const text = humanize(rule).replace(/^min /, 'minimum ').replace(/^max /, 'maximum ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The controlled cases: change proof level, policy or settlement and the same decision engine reruns. */
export default function ControlledCases({ onNavigate }) {
  const {
    pack,
    activeCaseId,
    activePolicyId,
    activeScenarioId,
    activeRun,
    activeStress,
    settlementMultiplier,
    selectCase,
    selectPolicy,
    selectScenario,
    setSettlementMultiplier,
    loading,
  } = useCaseWorkbench();

  const decision = activeRun?.decision || null;
  const evidence = activeRun?.evidence || null;
  const blocked = decision?.decision === 'BLOCKED';
  const requested = evidence?.summary?.total_eligible_surplus_kwh ?? null;
  const justified = blocked ? null : decision?.capacity?.admitted_maximum;
  const settlement = activeStress?.available ? activeStress.settlement : null;
  const covered = settlement?.covered_quantity ?? null;
  const mainRule = blocked
    ? decision?.admission?.blocking_rules?.[0]
    : decision?.capacity?.binding_constraints?.[0];
  const openInvestigation = (lens = 'constraints') => onNavigate({
    section: 'case',
    id: activeCaseId,
    policyId: activePolicyId,
    scenarioId: activeScenarioId,
    lens,
  });

  return (
      <section className="lg-cases" aria-labelledby="lg-cases-title">
        <div className="lg-cases-head">
          <div>
            <h2 id="lg-cases-title">Watch the decision engine on a controlled case</h2>
            <p>
              These cases are constructed, not observed. Change the proof level, the policy or how much of the claim is
              settled, and the same decision engine runs again.
            </p>
          </div>
          <LinkButton onClick={() => onNavigate({ section: 'archive' })}>All earlier tools</LinkButton>
        </div>

        <div className="platform-three-column overview-console">
          <article className="platform-panel">
            <header><h3>Conditions</h3></header>
            <label>
              Case
              <select value={activeCaseId} onChange={(event) => selectCase(event.target.value)}>
                {pack.cases.map((item) => <option key={item.case_id} value={item.case_id}>{item.case_id}, {item.subject}</option>)}
              </select>
            </label>
            <label>
              Proof level
              <select value={activeScenarioId} onChange={(event) => selectScenario(event.target.value)}>
                {pack.scenarios.map((item) => <option key={item.scenario_id} value={item.scenario_id}>{PLAIN_PROOF_LEVELS[item.scenario_id] || item.name}</option>)}
              </select>
            </label>
            <label>
              Policy
              <select value={activePolicyId} onChange={(event) => selectPolicy(event.target.value)}>
                {pack.policies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>
              Settled: {Math.round(settlementMultiplier * 100)}%
              <input type="range" min="0" max="1" step="0.1" value={settlementMultiplier} disabled={blocked} style={{ '--settled': settlementMultiplier }} onChange={(event) => setSettlementMultiplier(event.target.value)} />
            </label>
          </article>

          <article className="platform-panel">
            <header><h3>What the claim becomes</h3></header>
            {loading ? <EmptyState>Evaluating the active state…</EmptyState> : null}
            {decision ? (
              <>
                <ValueFlow requested={requested} justified={justified} covered={covered} blocked={blocked} />
                <div className="overview-stage-summary">
                  <div><strong>Evidence</strong><StatusBadge tone="pass">Available</StatusBadge></div>
                  <div><strong>Qualification</strong><StatusBadge tone={blocked ? 'fail' : 'pass'}>{blocked ? 'Blocked' : 'Passed'}</StatusBadge></div>
                  <div><strong>Quantity</strong><StatusBadge tone={blocked ? 'neutral' : 'pass'}>{blocked ? 'Not run' : 'Bounded'}</StatusBadge></div>
                  <div><strong>Settlement</strong><StatusBadge tone={settlement?.result === 'SETTLED' ? 'pass' : settlement ? 'warn' : 'neutral'}>{blocked ? 'Unavailable' : settlement?.result ? humanize(settlement.result) : 'Running'}</StatusBadge></div>
                </div>
              </>
            ) : null}
          </article>

          <article className="platform-panel">
            <header><h3>Why</h3></header>
            {decision ? (
              <>
                <div className="lg-decision">
                  <Stamp status={blocked ? 'BLOCK' : 'PASS'} large>{humanize(decision.decision)}</Stamp>
                </div>
                <dl className="platform-fact-list">
                  <div><dt>Main reason</dt><dd>{ruleWords(mainRule)}</dd></div>
                  <div><dt>Evidence reference</dt><dd><code>{shortHash(evidence.evidence_hash)}</code></dd></div>
                  <div><dt>Decision reference</dt><dd><code>{shortHash(decision.decision_id)}</code></dd></div>
                </dl>
                <div className="platform-action-stack">
                  <LinkButton primary onClick={() => openInvestigation(blocked ? 'constraints' : 'stress')}>Continue the investigation</LinkButton>
                  <LinkButton onClick={() => onNavigate({ section: 'verify', tool: 'lineage' })}>Inspect the proof trail</LinkButton>
                </div>
              </>
            ) : <EmptyState>No result has resolved yet.</EmptyState>}
          </article>
        </div>
      </section>
  );
}
