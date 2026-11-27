import React from 'react';
import {
  assessments,
  customer_months_included as customerMonths,
  predictions,
  summary,
} from '../../../../docs/research/claim_readiness_benchmark_v1/RESULTS.json';

// Served with the site (scripts/build_research_public.mjs), so the links work without repository access.
export const STUDY_DIR = 'research/benchmark-v1';

// Plain names for the planted faults, in the order a reader meets them.
// Controls first (they should pass, or must never pass), then all 16 pre-registered faults.
const CONTROLS = [
  ['CLEAN', 'Honest months, nothing planted', 'Blocked in error'],
  ['SPLIT_CLAIM_OK', 'Honest claim split with a declared tariff', 'Blocked in error'],
  ['UNDECLARED_OTHER_CLAIMS', 'Other claims on the energy not declared', 'Never passes: held as missing evidence', 'never'],
];

const ROWS = [
  ['INFLATED_CLAIM_1PCT', 'Claim 1% higher than the file'],
  ['INFLATED_CLAIM_5PCT', 'Claim 5% higher than the file'],
  ['INFLATED_CLAIM_20PCT', 'Claim 20% higher than the file'],
  ['DOUBLE_CLAIM_10PCT', 'A tenth of the energy claimed twice'],
  ['DOUBLE_CLAIM_100PCT', 'Same energy claimed twice'],
  ['BACKDATED_READINGS', 'Readings dated before installation'],
  ['UNDERSIZED_DECLARATION', 'Panel capacity understated'],
  ['SWAP_GG_GC', 'Generation and use channels swapped'],
  ['SCALE_2_00', 'Every reading doubled'],
  ['SCALE_1_50', 'Every reading raised 50%'],
  ['SCALE_1_25', 'Every reading raised 25%'],
  ['SCALE_1_10', 'Every reading raised 10%'],
  ['SCALE_1_05', 'Every reading raised 5%'],
  ['CROSS_SITE_SPLICE', "Days spliced in from another home"],
  ['REPLAY_BEST_DAY', 'Best day copied across the month'],
  ['NIGHT_INJECTION', 'Generation added at night'],
];

const pct = (rate) => (rate * 100).toFixed(1);

function StudyRow({ rowKey, label, note, display, control }) {
  const r0 = summary[rowKey].R0_NO_RECORD.blocked_rate;
  const r1 = summary[rowKey].R1_RECORD.blocked_rate;
  return (
    <tr className={control ? 'st-clean' : ''}>
      <th scope="row">{label}{note ? <span className="st-note">{note}</span> : null}</th>
      {display === 'never' ? (
        <>
          <td className="st-num"><span className="st-fig st-word">Never passes</span></td>
          <td className="st-num"><span className="st-fig st-word">Never passes</span></td>
        </>
      ) : (
        <>
          <td className="st-num"><span className="st-fig">{pct(r0)}%</span><Bar rate={r0} kind="alone" /></td>
          <td className="st-num"><span className="st-fig">{pct(r1)}%</span><Bar rate={r1} kind="record" /></td>
        </>
      )}
    </tr>
  );
}
const failed = Object.entries(predictions).filter(([, item]) => !item.confirmed);
const total = Object.keys(predictions).length;

function Bar({ rate, kind }) {
  return (
    <span className={`st-bar st-bar-${kind}`} aria-hidden="true">
      <span style={{ width: `${rate * 100}%` }} />
    </span>
  );
}

// The overview shows the honest control and the faults that show what a second record changes.
const COMPACT_KEYS = new Set(['CLEAN', 'INFLATED_CLAIM_5PCT', 'SCALE_1_10', 'REPLAY_BEST_DAY', 'CROSS_SITE_SPLICE', 'NIGHT_INJECTION']);

/**
 * The pre-registered benchmark, as a ledger of planted faults and how often each was caught.
 * compact: six telling rows and a link to the full table. links: the study files under the table.
 */
export default function StudyLedger({ id, compact = false, links = true }) {
  const controls = compact ? CONTROLS.filter(([key]) => COMPACT_KEYS.has(key)) : CONTROLS;
  const rows = compact ? ROWS.filter(([key]) => COMPACT_KEYS.has(key)) : ROWS;
  return (
    <section className="st-study" id={id} aria-labelledby="st-title" tabIndex={-1}>
      <div className="st-intro">
        <h2 id="st-title">Tested on 300 homes, with the predictions written down first.</h2>
        <p>
          We took three years of public half-hourly meter data from 300 rooftop-solar homes on Ausgrid's network in Australia,
          planted 16 kinds of fault in every one of {customerMonths.toLocaleString('en-US')} home-months,
          and ran the five checks {assessments.toLocaleString('en-US')} times. The protocol and its predictions were
          committed before the first run. Each row shows how often a claim was blocked with the file alone, and with a
          second record of the same month.{' '}
          {compact
            ? 'Below: honest months and five of the faults. The full table has every control and all 16 faults.'
            : 'The first three rows are controls; the rest are all 16 planted faults.'}
        </p>
      </div>

      <table className="st-table">
        <thead>
          <tr>
            <th scope="col">Fault planted</th>
            <th scope="col" className="st-num">File alone</th>
            <th scope="col" className="st-num"><span className="st-long">With a second record</span><span className="st-short">With record</span></th>
          </tr>
        </thead>
        <tbody>
          {controls.map(([key, label, note, display]) => (
            <StudyRow key={key} rowKey={key} label={label} note={note} display={display} control />
          ))}
        </tbody>
        <tbody>
          {rows.map(([key, label, note]) => <StudyRow key={key} rowKey={key} label={label} note={note} />)}
        </tbody>
      </table>

      <div className="st-after">
        <div>
          <h3>{total - failed.length} of {total} predictions held. Two did not.</h3>
          <p>
            We predicted honest months would be blocked less than 1% of the time; it was 1.3%, almost all from
            18 homes whose readings run above their recorded panel size. We predicted a swapped channel would mostly
            slip past without a second record; the file alone caught 94.7%. Both misses are reported in the paper
            as they came out.
          </p>
        </div>
        {compact ? (
          <ul className="st-links">
            <li><a href="#research">See every control and all 16 faults</a></li>
          </ul>
        ) : null}
        {!compact && links ? (
        <ul className="st-links">
          <li><a href={`${STUDY_DIR}/PAPER_DRAFT.txt`} target="_blank" rel="noreferrer">Paper draft</a></li>
          <li><a href={`${STUDY_DIR}/FROZEN_PROTOCOL.json`} target="_blank" rel="noreferrer">Protocol, as committed before the run</a></li>
          <li><a href={`${STUDY_DIR}/RESULTS.json`} target="_blank" rel="noreferrer">Full results</a></li>
          <li><a href={`${STUDY_DIR}/README.txt`} target="_blank" rel="noreferrer">How to rerun it</a></li>
        </ul>
        ) : null}
      </div>
    </section>
  );
}
