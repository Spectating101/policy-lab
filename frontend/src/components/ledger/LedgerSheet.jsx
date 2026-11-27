import React, { useDeferredValue, useEffect, useId, useMemo, useState } from 'react';
import { assessClaimReadiness } from '../../../../packages/constraint-core/src/claimReadiness.js';
import {
  LEDGER_DAY_TOTAL_KWH,
  LEDGER_HOURLY_KWH,
  LEDGER_SITE,
  ledgerIntervals,
} from '../../lib/ledgerDay';
import Stamp, { CHECK_NAMES, OVERALL_WORDS } from './Stamp';

const CLAIM_MAX = 240;
const CHART_MAX = 56;
const TICKS = Array.from({ length: CLAIM_MAX / 20 - 1 }, (_, index) => (index + 1) * 20);
const kwh = (value) => Number(value).toFixed(2);
// The engine writes "record(s)"; its text is hashed into published results, so plurals are fixed here, for display only.
const plain = (text) => String(text).replace(/\b(\d+) ([a-z-]+(?: [a-z-]+)?)\(s\)( are| is)?/g, (_, n, noun, verb) => {
  const one = n === '1';
  return `${n} ${noun}${one ? '' : 's'}${verb ? (one ? ' is' : ' are') : ''}`;
});

const OTHER_CLAIMS = [
  ['undeclared', 'Not declared'],
  ['none', 'None'],
  ['sold', '60 kWh sold'],
];

function buildInput(intervals, claim, others, record, papers) {
  const dayStart = intervals[0].window_start;
  const dayEnd = intervals[intervals.length - 1].window_end;
  return {
    intervals,
    claim: { basis: 'generation', kwh: claim, purpose: 'front-page example' },
    site: {
      capacity_kw: LEDGER_SITE.capacityKw,
      ...(papers ? {
        commissioning_date: '2021-04-12T00:00:00Z',
        permit_reference: 'example permit',
        capacity_evidence_reference: 'example inverter datasheet',
      } : {}),
    },
    other_claims: others === 'undeclared' ? null : others === 'none' ? [] : [{
      scheme: 'an example feed-in tariff', covers: 'generation', kwh: 60, period_start: dayStart, period_end: dayEnd,
    }],
    independent_records: record ? [{
      kind: 'second meter', generation_kwh: 181.9, period_start: dayStart, period_end: dayEnd,
    }] : [],
  };
}

function DayChart() {
  const barWidth = 15;
  const step = 20;
  const height = 150;
  const y = (value) => height - (value / CHART_MAX) * height;
  return (
    <figure className="lg-chart">
      <svg viewBox={`0 0 ${24 * step} ${height}`} role="img" aria-labelledby="lg-chart-title" preserveAspectRatio="none">
        <title id="lg-chart-title">
          {`Hourly generation on ${LEDGER_SITE.dateLabel}: nothing before 06:00, a peak of 42.79 kWh between 14:00 and 15:00, ${kwh(LEDGER_DAY_TOTAL_KWH)} kWh in the day.`}
        </title>
        {[10, 20, 30, 40].map((value) => (
          <line key={value} className="lg-chart-grid" x1="0" x2={24 * step} y1={y(value)} y2={y(value)} />
        ))}
        <line className="lg-chart-cap" x1="0" x2={24 * step} y1={y(LEDGER_SITE.capacityKw)} y2={y(LEDGER_SITE.capacityKw)} />
        {LEDGER_HOURLY_KWH.map((value, hour) => (
          <rect
            key={hour}
            className="lg-chart-bar"
            x={hour * step + (step - barWidth) / 2}
            y={y(value)}
            width={barWidth}
            height={height - y(value)}
          />
        ))}
        <line className="lg-chart-base" x1="0" x2={24 * step} y1={height - 0.5} y2={height - 0.5} />
      </svg>
      <div className="lg-chart-cap-label" style={{ '--cap-at': 1 - LEDGER_SITE.capacityKw / CHART_MAX }}>
        Most a 50 kW system can make in an hour
      </div>
      <figcaption className="lg-chart-hours" aria-hidden="true">
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
      </figcaption>
    </figure>
  );
}

function ClaimScale({ claim, onChange, id }) {
  const filePct = (LEDGER_DAY_TOTAL_KWH / CLAIM_MAX) * 100;
  const claimPct = (claim / CLAIM_MAX) * 100;
  const over = claim > LEDGER_DAY_TOTAL_KWH;
  return (
    <div className="lg-scale">
      <div className="lg-scale-track" aria-hidden="true">
        {TICKS.map((value) => <span key={value} className="lg-scale-tick" style={{ left: `${(value / CLAIM_MAX) * 100}%` }} />)}
        <span className="lg-scale-fill" style={{ width: `${Math.min(claimPct, filePct)}%` }} />
        {over ? <span className="lg-scale-over" style={{ left: `${filePct}%`, width: `${claimPct - filePct}%` }} /> : null}
        <span className="lg-scale-file" style={{ left: `${filePct}%` }} />
      </div>
      <input
        id={id}
        className="lg-scale-input"
        aria-label="Generation claimed"
        type="range"
        min="0"
        max={CLAIM_MAX}
        step="0.5"
        value={claim}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-valuetext={`${kwh(claim)} kWh claimed`}
      />
      <div className="lg-scale-marks" aria-hidden="true">
        <span style={{ left: 0 }}>0</span>
        <span className="lg-scale-file-label" style={{ left: `${filePct}%` }}>{kwh(LEDGER_DAY_TOTAL_KWH)} in the file</span>
        <span style={{ right: 0 }}>{CLAIM_MAX}</span>
      </div>
    </div>
  );
}

/** The front page's ledger: one real day, a claim the visitor drags, five checks run live. */
export default function LedgerSheet() {
  const intervals = useMemo(ledgerIntervals, []);
  const [claim, setClaim] = useState(150);
  const [others, setOthers] = useState('undeclared');
  const [record, setRecord] = useState(false);
  const [papers, setPapers] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const postedClaim = useDeferredValue(claim);
  const sliderId = useId();

  useEffect(() => {
    let live = true;
    assessClaimReadiness(buildInput(intervals, postedClaim, others, record, papers))
      .then((next) => { if (live) { setResult(next); setError(null); } })
      .catch((reason) => { if (live) setError(String(reason?.message || reason)); });
    return () => { live = false; };
  }, [intervals, postedClaim, others, record, papers]);

  const difference = LEDGER_DAY_TOTAL_KWH - claim;

  return (
    <section className="lg-sheet" aria-labelledby="lg-sheet-title">
      <header className="lg-sheet-head">
        <h2 id="lg-sheet-title">{LEDGER_SITE.label}, {LEDGER_SITE.dateLabel}</h2>
        <p>
          {LEDGER_SITE.description}. Hourly readings from the inverter's own counter.{' '}
          <a href={LEDGER_SITE.csv} download>Download the file</a> ({LEDGER_SITE.source}).
        </p>
      </header>

      <div className="lg-sheet-body">
        <div className="lg-posting">
          <DayChart />

          <table className="lg-figures">
            <caption className="visually-hidden">Claim posted against the file</caption>
            <thead>
              <tr><th scope="col">Generation claimed</th><th scope="col">In the file</th></tr>
            </thead>
            <tbody>
              <tr>
                <td className={difference < 0 ? 'lg-figure lg-figure-over' : 'lg-figure'}>
                  <label htmlFor={sliderId}>{difference < 0 ? <del>{kwh(claim)}</del> : kwh(claim)}</label>
                  {difference < 0
                    ? <ins className="lg-correction"><span className="visually-hidden">corrected to </span>{kwh(LEDGER_DAY_TOTAL_KWH)}<span> max</span></ins>
                    : <span> kWh</span>}
                </td>
                <td className="lg-figure lg-figure-file">{kwh(LEDGER_DAY_TOTAL_KWH)}<span> kWh</span></td>
              </tr>
            </tbody>
          </table>
          <ClaimScale claim={claim} onChange={setClaim} id={sliderId} />
          <p className="lg-hint">Drag to change the claim. {difference < 0
            ? <strong className="lg-red">{kwh(-difference)} kWh more than the file shows.</strong>
            : <span>{kwh(difference)} kWh in the file left unclaimed.</span>}
          </p>

          <fieldset className="lg-papers">
            <legend>Attach paperwork <span>Example declarations, not records of this site</span></legend>
            <div className="lg-papers-row" role="radiogroup" aria-label="Other claims on this energy">
              <span className="lg-papers-label">Other claims on this energy</span>
              <div className="lg-segments">
                {OTHER_CLAIMS.map(([value, label]) => (
                  <label key={value} className={others === value ? 'on' : ''}>
                    <input type="radio" name="lg-others" aria-label={label} value={value} checked={others === value} onChange={() => setOthers(value)} />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <label className="lg-tick">
              <input type="checkbox" aria-label="A second meter read 181.90 kWh that day" checked={record} onChange={(event) => setRecord(event.target.checked)} />
              A second meter read 181.90 kWh that day
            </label>
            <label className="lg-tick">
              <input type="checkbox" aria-label="Installation date, permit and capacity papers" checked={papers} onChange={(event) => setPapers(event.target.checked)} />
              Installation date, permit and capacity papers
            </label>
          </fieldset>
        </div>

        <div className="lg-reconcile" aria-live="polite">
          <div className="lg-reconcile-head">
            <h3>Reconciliation</h3>
            {result ? <Stamp status={result.status} large>{OVERALL_WORDS[result.status]}</Stamp> : null}
          </div>
          {error ? <p className="lg-red" role="alert">{error}</p> : null}
          <ul>
            {(result?.checks || []).map((item) => (
              <li key={item.id} className={`lg-line lg-${item.status.toLowerCase()}`}>
                <div className="lg-line-head">
                  <strong>{CHECK_NAMES[item.id]}</strong>
                  <Stamp status={item.status} />
                </div>
                <p>{plain(item.explanation)}</p>
              </li>
            ))}
          </ul>
          {result ? (
            <div className="lg-total">
              <p><strong>Result: {OVERALL_WORDS[result.status].toLowerCase()}.</strong> {result.summary.replace(/^[^:]+: /, '').replace(/^./, (c) => c.toUpperCase())}</p>
              <p className="lg-ref">Reference <code>{result.readiness_id.slice(0, 16)}</code></p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
