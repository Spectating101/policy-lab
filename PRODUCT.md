# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences, treated as equal on the public site:

1. **Solar owners and installers** who want to check a meter or inverter file before claiming a certificate, a tariff payment or a token. No regional focus. They are not data specialists; they need to know whether their file supports the claim and what to collect next.
2. **Professors and reviewers** judging the research: the pre-registered benchmark on 300 real homes, the paper draft and the open code. They need the question, the method and the result quickly, and a way to reproduce it.

## Product Purpose

Policy Lab checks whether an energy data file supports a claim made from it, before the claim is paid. It runs five checks (the amount is in the file; the energy is not claimed elsewhere; the file matches an independent record; readings are physically possible; the site was installed before it produced) and says what passed, what contradicts the claim, and what evidence is missing. Success is a visitor who either fixes a claim before submitting it or can see, from real data, that the method works.

## Positioning

A pre-claim screen, not a data-quality tool and not a registry: it takes the claim, the other claims on the same energy and a second document as inputs, not just the data. It is open, runs in the visitor's browser, and its results are backed by a pre-registered benchmark on public meter data with its failed predictions reported.

## Operating Context

Visitors bring interval CSV exports from meters, inverters or utility portals, and sometimes a bill. Checking happens in the browser; files are not uploaded. Researchers arrive from a link in an email or application and may read on a phone first.

## Capabilities and Constraints

- File check in the browser (generic interval CSV, inverter and utility directional formats), claim readiness questions, downloadable plain-language report and technical JSON.
- Research surfaces: benchmark results, controlled example cases, decision receipts, replay kits.
- SolarPunk (SPK) is a test-network token used as a worked example of minting only after the checks pass.
- English only for now; leave room for a later Traditional Chinese version.
- Limits that must stay true on every page, stated once and plainly rather than repeated in every section: a pass is a screening of declared inputs, never a certificate or verification; SPK is a test-network token with no value; files are not uploaded; nothing is offered for sale or described as launch-ready.

## Evidence on Hand

- Claim-readiness benchmark v1: 300 Ausgrid homes, 10,797 home-months, 16 planted faults, results and paper draft in `docs/research/claim_readiness_benchmark_v1/`.
- Public inverter sites (PV-Generation-Dataset, CC BY 4.0) in `frontend/public/data/`.
- No real customers, testimonials, partners or field users exist; none may be implied.

## Product Principles

1. Say what the file proves, what contradicts it, and what is missing, in that order.
2. Real data over illustration: show actual readings and actual results.
3. A limit stated once and clearly beats a caveat on every block.
4. Both audiences get a direct path on the first screen; neither is a footnote to the other.

## Accessibility & Inclusion

Plain language for non-specialists; WCAG AA contrast; usable at phone width; no information carried by colour alone (results also carry words).
