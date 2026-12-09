import React from 'react';
import StudyLedger, { STUDY_DIR } from '../ledger/StudyLedger';
import FabricatedSiteLedger from '../ledger/FabricatedSiteLedger';
import { QUESTION_URL } from '../../constants/contracts';
import CodeBlock from './CodeBlock';
import '../../styles/ledger.css';
import '../../styles/pages.css';

const RERUN = `# download and verify the public archive (SHA-256 5a766f52…5d82)
mkdir -p dist/research/readiness-benchmark/source && cd dist/research/readiness-benchmark/source
curl -LO https://pierreh.eu/downloads/Ausgrid_solar_home_data.zip && unzip Ausgrid_solar_home_data.zip && cd -
node scripts/claim_readiness_benchmark.mjs --source dist/research/readiness-benchmark/source   # about 35 minutes
node --test test-node/claim_readiness_benchmark.test.js`;

const FURTHER = [
  ['Planted faults in real solar files', 'Copied days, frozen meters, clocks shifted 30 and 60 minutes and five days at half output, planted into two real NREL files. The first two were caught; the last two were missed.', 'research/planted-faults/README.txt'],
  ['What sun position adds', 'A file’s clock can be checked against the sun, but a 30 to 60 minute shift looks like a west- or east-facing array unless the panel direction is declared. Tested on a real east and west pair.', 'research/solar-position-checks/README.txt'],
  ['What a second, independent record would need', 'The gaps no file check closed, and the design of a signed logger that would cover them. Designed and checked, not yet built.', 'research/witness-node/README.txt'],
];

/** Research: the pre-registered study in full, how to rerun it, and the follow-up studies. */
export default function ResearchPage() {
  return (
    <main className="pg-page" aria-labelledby="research-title">
      <header className="pg-head">
        <h1 id="research-title">What the checks catch, measured before we looked.</h1>
        <p>
          Two studies on public meter data: what the checks catch when a real file is altered, and what they miss when the
          site does not exist. Each protocol was committed before its first run, and every result is reported as it came
          out, including the predictions that failed.
        </p>
      </header>

      <StudyLedger id="research-study" links={false} />

      <section className="pg-section" aria-labelledby="rerun-title">
        <header>
          <h2 id="rerun-title">Read it, then rerun it</h2>
          <p>The protocol was pushed (commit 5b0c9d9) before the program that scores it (628a839) was written.</p>
        </header>
        <div className="pg-body">
          <ul className="pg-list">
            <li><strong>Paper draft</strong><span>Question, method, results and limits.</span><a className="pg-go" href={`${STUDY_DIR}/PAPER_DRAFT.txt`} target="_blank" rel="noreferrer">Read</a></li>
            <li><strong>Protocol as committed</strong><span>Cases, the 16 faults and the eleven predictions, fixed in advance.</span><a className="pg-go" href={`${STUDY_DIR}/FROZEN_PROTOCOL.json`} target="_blank" rel="noreferrer">Open</a></li>
            <li><strong>Full results</strong><span>Every condition, with and without a second record.</span><a className="pg-go" href={`${STUDY_DIR}/RESULTS.json`} target="_blank" rel="noreferrer">Open</a></li>
            <li><strong>Case fingerprints</strong><span>The SHA-256 of all 10,797 home-month files, to compare a rerun case by case.</span><a className="pg-go" href={`${STUDY_DIR}/CASE_HASHES.csv`} target="_blank" rel="noreferrer">Download</a></li>
          </ul>
          <p className="pg-note">From a copy of the source, the whole study reruns with:</p>
          <CodeBlock code={RERUN} label="Commands to rerun the study" />
        </div>
      </section>

      <FabricatedSiteLedger />

      <section className="pg-section" aria-labelledby="further-title">
        <header>
          <h2 id="further-title">Follow-up studies</h2>
          <p>Each one tests where the file checks stop and what would be needed beyond them.</p>
        </header>
        <div className="pg-body">
          <ul className="pg-list">
            {FURTHER.map(([title, text, href]) => (
              <li key={href}><strong>{title}</strong><span>{text}</span><a className="pg-go" href={href} target="_blank" rel="noreferrer">Read</a></li>
            ))}
          </ul>
        </div>
      </section>

      <section className="pg-section" aria-labelledby="research-limits-title">
        <header><h2 id="research-limits-title">What this does not show</h2></header>
        <div className="pg-body">
          <p>
            The faults were planted into real public meter data; they are not observed fraud. The second record was simulated
            from the same data, and the fake sites were built by simple generators, so a determined forger would pass at least as often. The
            studies show how the checks behave against specific faults, not how often fraud happens or that any declaration
            is true.
          </p>
          <p>
            Found a problem, or have meter data you would like checked?{' '}
            <a className="pg-link" href={QUESTION_URL} target="_blank" rel="noreferrer">Open a question on GitHub</a>.
          </p>
        </div>
      </section>
    </main>
  );
}
