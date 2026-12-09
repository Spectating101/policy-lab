import React from 'react';
import {
  generators,
  honest_reference as honest,
  honest_reference_matched_cells as matched,
  pooled_G2_to_G5 as pooled,
} from '../../../../docs/research/fabricated_site_benchmark_v1/RESULTS.json';

// Served with the site (scripts/build_research_public.mjs), so the links work without repository access.
export const FABRICATED_DIR = 'research/fabricated-site-v1';

// The protocol's own definition of a hold: a check that cannot run also holds (the *_STRICT tiers).
// The runner's first count, which missed that, is quoted once in the text below the table.
const TIER = 'F1P_STRICT';
// Level 1 issued 80% of the claim under the rule retired on 28 November 2026 (FROZEN_PROTOCOL.json).
const RETIRED_FACTOR = '0.8';

const FORGERS = [
  ['G1_CLEAR_SKY', 'A clear-day curve at the area’s usual output', 'Needs nothing'],
  ['G2_SUNSHINE_SCALED', 'Scaled to each day’s public sunshine record', 'Needs free public weather data'],
  ['G3_NEIGHBOUR_TEMPLATE', 'A neighbour’s real file, rescaled, with noise', 'Needs one real file from the same month'],
  ['G4_NEIGHBOUR_BLEND', 'Two neighbours’ files, averaged, with noise', 'Needs two real files from the same month'],
  ['G5_HISTORICAL_REPLAY', 'Last year’s real file, rescaled by this year’s sunshine', 'Needs one real file from the year before'],
];

const pct = (rate) => (rate * 100).toFixed(1);
const fakes = pooled[TIER];
// Real homes in the same areas and months as the fakes: two areas with a single home had no fakes.
const real = matched.tiers[TIER];
const realAll = honest.tiers[TIER];

function Row({ label, note, rate, control }) {
  return (
    <tr className={control ? 'st-clean' : ''}>
      <th scope="row">{label}<span className="st-note">{note}</span></th>
      <td className="st-num">
        <span className="st-fig">{pct(rate)}%</span>
        <span className="st-bar st-bar-record" aria-hidden="true"><span style={{ width: `${rate * 100}%` }} /></span>
      </td>
    </tr>
  );
}

/** The fabricated-site benchmark: how often a site that does not exist passes the free public-data checks. */
export default function FabricatedSiteLedger({ id = 'fabricated-study' }) {
  return (
    <section className="st-study st-follow" id={id} aria-labelledby="fs-title" tabIndex={-1}>
      <div className="st-intro">
        <h2 id="fs-title">Solar sites that do not exist passed the free checks {pct(fakes.pass_rate)}% of the time.</h2>
        <p>
          The second study asked whether the checks that use only free public data can stop a site that was never built.
          We made fake months of solar output five ways, 720 of each, and checked every fake beside the real homes of its
          area, among the same 300 Ausgrid homes. The protocol was fixed before the run. The headline covers the{' '}
          {fakes.n.toLocaleString('en-US')} fakes built from weather data or real files; the clear-day curve is the
          simplest fake, shown for comparison.
        </p>
      </div>

      <table className="st-table">
        <thead>
          <tr>
            <th scope="col">Site tested</th>
            <th scope="col" className="st-num">Passed the checks</th>
          </tr>
        </thead>
        <tbody>
          <Row label="Real homes in the same areas" note={`${real.n.toLocaleString('en-US')} home-months, for comparison`} rate={real.pass_rate} control />
        </tbody>
        <tbody>
          {FORGERS.map(([key, label, note]) => (
            <Row key={key} label={label} note={note} rate={generators[key].tiers[TIER].pass_rate} />
          ))}
        </tbody>
      </table>

      <div className="st-after">
        <div>
          <h3>Fakes passed more often than real homes.</h3>
          <p>
            Real homes are sometimes held for shading, faults or clock errors, or because a check could not run; a fake
            aimed at the typical output avoids all of these. So passing the free checks says little about whether a site
            exists. Under the rule in force until 28 November 2026, each fake that passed would have been issued{' '}
            {RETIRED_FACTOR} test SPK per kWh it never made; SPK is a test-network token with no value. Public data alone
            now issues nothing: issuance needs a record signed by an independent issuer, or a signed meter. That safeguard
            was not tested here, and it moves the risk to the issuer, the site’s registration and the meter.
          </p>
          <p>
            A check that cannot run counts as a hold, as the protocol defines it. On that count, five of seven predictions
            held. Two did not: we predicted the clear-day fake would be held at least 90% of the time, and it was held{' '}
            {pct(1 - generators.G1_CLEAR_SKY.tiers[TIER].pass_rate)}%; we predicted real homes would be held 1.2–3.2% of the
            time, and across all the real homes they were held {pct(1 - realAll.pass_rate)}%. An earlier tally counted only the checks that ran:{' '}
            {pct(pooled.F1P.pass_rate)}% of fakes and {pct(matched.tiers.F1P.pass_rate)}% of real homes passed. Both are in
            the results file.
          </p>
        </div>
        <ul className="st-links">
          <li><a href={`${FABRICATED_DIR}/README.txt`} target="_blank" rel="noreferrer">Method, results and limits</a></li>
          <li><a href={`${FABRICATED_DIR}/FROZEN_PROTOCOL.json`} target="_blank" rel="noreferrer">Protocol, as committed before the run</a></li>
          <li><a href={`${FABRICATED_DIR}/RESULTS.json`} target="_blank" rel="noreferrer">Full results</a></li>
          <li><a href={`${FABRICATED_DIR}/FAKE_HASHES.csv`} target="_blank" rel="noreferrer">Fingerprints of every fake</a></li>
        </ul>
      </div>
    </section>
  );
}
