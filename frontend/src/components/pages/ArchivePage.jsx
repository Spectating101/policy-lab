import React from 'react';
import '../../styles/pages.css';

// Earlier tools stay reachable; they keep their original design and terminology.
const TOOLS = [
  ['lab-full', 'Public-data case and programme view', 'The Ausgrid case: the same public evidence admitted with a 33.066 kWh ceiling under one policy and blocked under another, with the full decision pipeline.'],
  ['investigate', 'Investigate a controlled case', 'Set a case, proof level, policy and settlement, and follow the decision step by step.'],
  ['argument', 'Where a claim stops being justified', 'An interactive argument: the distinctions between signal, evidence, authority, quantity and money.'],
  ['field', 'Operator-format intake', 'Run a sample operator file through normalisation, diagnostics, hashing and policy.'],
  ['programme', 'Programme claims and their evidence', 'Each project claim with what supports it and how to challenge it.'],
  ['analysis', 'Analysis lab', 'Compare cases and policies, and stress settlement.'],
  ['verify', 'Verification hub', 'Replay a decision and inspect its lineage, objects and capsule.'],
  ['receipts', 'Decision receipts', 'Every receipt produced in this browser session.'],
  ['studies', 'Market-capacity study', 'An earlier empirical study of policy performance.'],
  ['evidence', 'Evidence lab', 'The earlier browser evidence check that fed the SPK simulation.'],
  ['currency', 'SolarPunk currency lab', 'The earlier SPK simulation: bounded issuance, payments and settlement, with no real minting.'],
  ['legacy-protocol', 'Protocol lab', 'The earliest version of the decision protocol.'],
];

/** Earlier tools: every route that left the main menu, one click away. */
export default function ArchivePage({ onNavigate, onOpenFull }) {
  const open = (section) => {
    if (section === 'lab-full') {
      onOpenFull();
      onNavigate({ section: 'lab' });
      return;
    }
    if (['analysis', 'verify'].includes(section)) onOpenFull();
    onNavigate({ section });
  };
  return (
    <main className="pg-page" aria-labelledby="archive-title">
      <header className="pg-head">
        <h1 id="archive-title">Earlier tools</h1>
        <p>
          These pages came before the current site. They still run on the same decision engine, and they keep their
          original design and more technical language.
        </p>
      </header>
      <section className="pg-section" aria-label="Earlier tools">
        <header><h2>Open a tool</h2></header>
        <div className="pg-body">
          <ul className="pg-list">
            {TOOLS.map(([section, title, text]) => (
              <li key={section}>
                <strong>{title}</strong>
                <span>{text}</span>
                <button type="button" className="pg-go" onClick={() => open(section)}>Open</button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
