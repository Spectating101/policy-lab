import React from 'react';
import ControlledCases from '../ControlledCases';
import CodeBlock from './CodeBlock';
import '../../styles/pages.css';

const CLI = `# from a copy of the source: pack the screen once
npm pack ./packages/policy-lab --pack-destination .

# in a fresh folder: install it offline and screen a file
mkdir policy-lab-trial && cd policy-lab-trial && npm init -y
npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.2.tgz
npx --no-install policy-lab screen my.csv --out my-review.json`;

const FOUNDATION = `import { createApplicationRegistry, evaluateApplication } from './packages/policy-foundation/src/index.js';

// A module says what the evidence supports; the foundation applies the
// common gates and limits and writes a receipt anyone can replay.
const registry = createApplicationRegistry([{
  id: 'my-application',
  version: '1.0.0',
  assess({ policy, evidence, request }) {
    return {
      entitlement: 20,
      checks: [{ id: 'eligible', pass: true, explanation: 'The declared condition is satisfied.' }],
    };
  },
}]);`;

/** Build on it: run the checks in a pipeline, write a module on the foundation, and the products already built on it. */
export default function BuildPage({ onNavigate }) {
  return (
    <main className="pg-page" aria-labelledby="build-title">
      <header className="pg-head">
        <h1 id="build-title">Run the checks before your own payout step.</h1>
        <p>
          The checks that run in this browser also run from the command line and as a JavaScript library, so a certificate
          scheme, an installer or a token project can put them in front of its own decision.
        </p>
      </header>

      <section className="pg-section" aria-labelledby="cli-title">
        <header>
          <h2 id="cli-title">Screen files from the command line</h2>
          <p>Node.js 22 or later. Exit code 0 means every site passed, 2 means a site is held for review, 1 is an input error.</p>
        </header>
        <div className="pg-body">
          <CodeBlock code={CLI} label="Commands to install and run the screen" />
          <p className="pg-note">
            The report lists each site as PASS or HOLD with its reasons. The package is a release candidate and is not
            published on npm yet.
          </p>
        </div>
      </section>

      <section className="pg-section" aria-labelledby="foundation-title">
        <header>
          <h2 id="foundation-title">Decide your own claims on the same foundation</h2>
          <p>
            Evidence goes in, your module says what it supports, and the foundation enforces the limits and writes the
            receipt. An execution step, such as a mint, acts only on an admitted decision.
          </p>
        </header>
        <div className="pg-body">
          <CodeBlock code={FOUNDATION} label="Example module on the foundation" />
          <p className="pg-note">
            A blocked request is never quietly reduced, and replaying a receipt reruns the module on the original inputs
            rather than trusting a stored result.
          </p>
        </div>
      </section>

      <ControlledCases onNavigate={onNavigate} />

      <section className="pg-section" aria-labelledby="built-title">
        <header>
          <h2 id="built-title">Built on it so far</h2>
          <p>Two products use the foundation today.</p>
        </header>
        <div className="pg-body">
          <ul className="pg-list">
            <li>
              <strong>SolarPunk (SPK)</strong>
              <span>
                An energy-linked token minted only when a signed independent record backs a passing screen, with a site
                registry, an energy-claim registry, mint permits signed by several attestors and a time lock.
                Public-data checks alone mint nothing. It runs on a test network, has no value and is not for sale.
              </span>
              <button type="button" className="pg-go" onClick={() => onNavigate({ section: 'currency' })}>See the earlier demo</button>
            </li>
            <li>
              <strong>Hardware design review (backend prototype)</strong>
              <span>
                Engineering evidence from Hardware Splicer, such as a device&apos;s modelled battery runtime, is checked against
                declared product targets, and unmet targets come back as numeric requirements for the next design.
              </span>
            </li>
          </ul>
        </div>
      </section>

      <section className="pg-section" aria-labelledby="limits-build-title">
        <header><h2 id="limits-build-title">Two capacity rules, on purpose</h2></header>
        <div className="pg-body">
          <p>
            A single claim is held if any reading is more than 10% above the declared capacity. The file screen for many
            sites allows up to 1.5 times the declared capacity, because sites often declare their panel rating above their
            inverter limit. Both are research choices; neither verifies the installed equipment.
          </p>
        </div>
      </section>
    </main>
  );
}
