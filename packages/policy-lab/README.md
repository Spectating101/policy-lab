# Policy Lab Verification — v0.1.0-rc.2

**Independently installable, offline-first open-source research toolkit** for solar
generation-data screening, evidence-readiness decisions and reproducible review packages.

This is a **release candidate**, not a commercial certification service. It does not
authenticate electricity meters, verify certificate ownership, provide regulatory
approval, issue cryptocurrency, adjudicate contracts or authorize payments.

For a 15-minute start, see the bundled [Try Policy Lab](./dist/docs/TRY_IT.md)
(source checkout: `docs/TRY_IT.md`). The `npx --no-install policy-lab screen my.csv`
command accepts long or wide CSVs and writes `my.csv.screen.json` with per-site
PASS/HOLD reasons. Use `npx --no-install policy-lab screen --help` for context and unit options.

The screen's capacity bound (`CAPACITY_BOUND`) holds any reading above declared
capacity × interval hours × the fixed DC/AC margin 1.5, independently of peer
yield. The margin allows for panels declared above their inverter limit; it is a
research choice measured on the PVDAQ controls, not verification of installed
equipment. The single-claim readiness check uses a separate 10% allowance. CLI report writes refuse
input aliases (including symlinks/hardlinks) and replace the report atomically.
Changing local demo inputs invalidates its previous report immediately.
Open `demo/index.html` directly in the source checkout, or `dist/demo/index.html`
after installation, for an offline demo with exclusively synthetic data.

## What this screen catches and what it misses

Read these limits before relying on `policy-lab screen`. In
[#174](https://github.com/Spectating101/solarpunk-coin/pull/174), deliberately
altered copies of two real observation files were screened individually:
PVDAQ-2107 (October 2023, 2,976 readings at 15-minute cadence) and PVDAQ-4901
(September 2017, 43,149 readings at one-minute cadence). The
[measured table](https://github.com/Spectating101/solarpunk-coin/blob/26ac603ca476f8626b8f545d6a11270e425d6456/docs/planted-faults/README.md#results-and-raw-check-evidence)
(source checkout: `docs/planted-faults/README.md`) records these results with
the checks and thresholds unchanged:

| Planted fault | Size on 2107 | Size on 4901 | Observed result on both bases |
| --- | --- | --- | --- |
| Copied day | Oct 1 profile copied to Oct 2; 96 intervals replaced, 46 numeric changes | Sep 4 profile copied to Sep 9; 1,440 intervals replaced, 768 numeric changes | **Caught:** REPEATED_DAYS |
| Positive stuck meter, 2 hours | Oct 1, 08:00–10:00; 8 readings frozen at the first observed value | Sep 4, 06:37–08:37; 120 readings frozen at the first observed value | **Caught:** DAYLIGHT_FLATLINE |
| Positive stuck meter, 6 hours | Oct 1, 08:00–14:00; 24 readings frozen at the same seed | Sep 4, 06:37–12:37; 360 readings frozen at the same seed | **Caught:** DAYLIGHT_FLATLINE |
| Clock shifted 30 minutes late | All 2,976 timestamps shifted by +30 minutes; energy and edge rows retained | All 43,149 timestamps shifted by +30 minutes; energy and 51 gaps retained | **Missed** |
| Clock shifted 60 minutes late | All 2,976 timestamps shifted by +60 minutes; energy and edge rows retained | All 43,149 timestamps shifted by +60 minutes; energy and 51 gaps retained | **Missed** |
| Output reduced by 50% for five days | Oct 1–5; 480 intervals, 237 positive values halved; zeros stay zero | Sep 1–5; 7,189 observed intervals, 3,587 positive values halved; 11 absent intervals stay absent | **Missed** |

Here, **caught** means a new data finding relative to that base's unmodified
control. The 2107 control had no data findings; 4901 already had a completeness
finding for 51 missing intervals, which persisted and never counted as a catch.
All controls and plants had overall HOLD. These are planted changes on two
selected bases, not confirmed field faults or an estimate of sensitivity. They
do not establish detection performance on another file. The absence of a
finding does not establish a healthy meter.

The independent review's six synthetic bad-PASS regressions now HOLD (M1,
M2, S1). Peer yields use the screening period's lattice span, including missing
intervals, and only neighbours whose DATA_COMPLETENESS passed. The minimum
remains 10 peers. CAPACITY_BOUND holds any reading above
`capacity_kw × interval hours × 1.5`, using the fixed
`DC_AC_CAPACITY_MARGIN` shown as `dc_ac_capacity_margin` in the threshold review.
Any DATA_READINGS finding forces HOLD, including outside the median period.
Existing thresholds are unchanged; the bundled example remains **10 PASS /
2 HOLD**. These controlled regressions do not establish field performance.

Two limits remain: **S2**, REPEATED_DAYS skips partial local days, so copies on
those days can be missed; **S3**, a missing last day can pass when most files
omit it, because the median screening period shrinks. Completeness only covers
that inferred period; verify the intended dates separately. See the bundled
guide for the case-by-case before/after results and the fixed capacity margin.

**A single-site run always has overall HOLD today**, even with no data finding:
PEER_YIELD needs **10 other eligible sites in the same one-degree cell**, and
only neighbours with passing completeness are eligible. COPIED_SERIES is also
unavailable for one site. As documented in
[#172](https://github.com/Spectating101/solarpunk-coin/pull/172) and
[#173](https://github.com/Spectating101/solarpunk-coin/pull/173), the separate
summaries distinguish data checks from peer evidence. A clean site in a
scattered fleet can say **Data checks: passed / Peer comparison: not possible**
and still HOLD. A clean single site says **Data checks: no problems found
(5 of 6 run; 1 unavailable)** and **Peer comparison: not possible
(0 of 10 neighbours)**. Neither clears the missing evidence.

**Any missing interval inside the screening period holds the site**, even
above the unchanged 95% minimum share. Regular spacing and full period
coverage are required; 95% is not permission to leave gaps. PASS only means
the configured checks found no reason to hold; it is not certification. No
weather check is configured in this CSV screen.

## Install from a release-candidate tarball

This package has **not** been published to npm. Use **Node.js 22+** and npm;
check `node --version` and `npm --version` first. Obtain
`policy-lab-verification-0.1.0-rc.2.tgz` from the release-candidate provider,
put it in a working directory outside any existing npm project, then run:

```sh
mkdir policy-lab-trial
cd policy-lab-trial
npm init -y
npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.2.tgz
npx --no-install policy-lab --help
```

Maintainers create the tarball from the source checkout with
`npm pack ./packages/policy-lab --pack-destination .`. Consumers need only the
tarball. Local installation links the executable at `node_modules/.bin/policy-lab`;
it does not add it to the shell's PATH. All commands below use `npx --no-install`
to run that local executable without fetching anything.

The resulting tarball is self-contained: **no dependency on the Solarpunk
application, npm registry, Hardhat or ethers**. The archive bundles a curated
snapshot of the maintained constraint-core modules, native CLIs, the optional
Python adapter and exclusively **fictional synthetic examples**.

Because it is not published, `npm install policy-lab-verification` is not a
supported installation instruction. No domain, registry namespace, GitHub
release or nonprofit sponsorship is implied.

## CLI

Run from an installed package directory:

```sh
npx --no-install policy-lab --help

npx --no-install policy-lab readiness \
  --csv ./node_modules/policy-lab-verification/dist/examples/readiness/fictional-rooftop-2026-03-01.csv \
  --request ./node_modules/policy-lab-verification/dist/examples/readiness/request-token-mint-problems.json \
  --out ./readiness-review

npx --no-install policy-lab fleet \
  --sites ./node_modules/policy-lab-verification/dist/examples/fleet/sites.csv \
  --out ./fleet-review
```

The first command writes `readiness.json` and `readiness.md`. The second
writes `screen.json`, `screen.csv` and `SCREEN_REPORT.md`. `HOLD` or
`BLOCK` means a human should review the evidence; it is **not a finding of
fraud**. `PASS` means *declared input consistency only*, not external
authentication of the source custodian or any legal entitlement.

**Exit codes.** `0`: nothing was blocked or held. `2`: the claim is Blocked, or
at least one fleet site is held. `3`: readiness evidence is missing. `1`: the
command could not run (bad arguments, unreadable input). Reports are written for
0, 2 and 3. Both examples above exit `2`, because both contain planted
problems.

In the fleet screen a check that had nothing to examine holds the site; it is
named in the `could_not_check` column of `screen.csv`. The fleet report prints
every threshold beside its default and warns when one is more than 10 times
looser. Every timestamp, in both commands, must be ISO-8601 with `Z` or an offset
such as `+08:00` directly after the time; anything else is refused. In
readiness, `record_tolerance` may be at most `0.1`, an independent record counts
only if it covers the whole claim period and states the claimed quantity, and
overlapping readings or negative energy values are Blocked.

Known limits: a coarse record (a monthly bill) can vouch for a claim on a few
days of that month, and two claims can reuse one bill unless the second
declares the first in `other_claims`. The fleet screen does not catch overstated
capacity, copies scaled by 1% (or a repeated day with one reading changed by
1 Wh), a screening period shortened by the files
themselves, or a calibration fleet that already contains inflated sites. One
neighbour too short to compare at all (a few night readings) holds every site
in the run. See the
"What it cannot catch" sections of the readiness guide and the fleet example.

### Reviewer-signed corroborating records (experimental)

In signed-reviewer mode, a reviewer-provided Ed25519-signed record replaces any
claimant-declared `independent_records` instead of allowing the claimant to
silently author both sets of numbers:

```sh
npx --no-install policy-lab readiness --csv claimant.csv --request claim.json \
  --signed-record reviewer-record.json \
  --signature reviewer-record.sig \
  --trusted-key /verifier-controlled/trusted-reviewer.pem \
  --out ./readiness-reviewed
```

The signature binds the document to a separately supplied public-key trust
anchor, and the signed file must identify the same site. Failed signatures,
key substitution, modified documents and absent required arguments **fail
closed**. In `readiness.json`, `source_authentication` and `review_binding_id`
make the signature results and key/document fingerprints visible.

**This does not prove the signer represents a utility, was independently chosen,
or reported truthful energy.** The trusted key must be selected by the reviewer
independently of claimant artifacts. Use only with authorized review data and
never promote records to certified physical evidence based solely on signatures.

See the bundled
[`SIGNED_REVIEWER_RECORD_GATE.md`](./dist/docs/SIGNED_REVIEWER_RECORD_GATE.md)
for schema, signing instructions and trust boundaries.

Signed mode additionally requires the reviewed record to cover the claim's
**measurement basis and full time window**. An export-only statement does
not independently corroborate self-consumption or total generation. When an
authorized reviewer has the original interval series, an optional
`interval_export_sha256` field binds the exact export readings and timestamps
rather than just their aggregate (the exported API includes
`fingerprintExportIntervals`). Otherwise the result explicitly records that
only a signed scalar aggregate was available. These are source-integrity
checks—not utility identity certification or REC ownership verification.

### Local Green Button ESPI XML import (experimental)

The toolkit now supports a **restricted** ESPI/Atom XML importer using Python 3's
standard library. This is distinct from Green Button *Connect My Data* OAuth
and requires a file the user legitimately obtained:

```sh
npx --no-install policy-lab espi-import --xml /private/customer-authorized.xml --out /private/new-espi-results
```

It handles electricity interval **delta energy in Wh** with explicit flow
codes 1 (delivered/import) or 19 (reverse/export) and power-of-ten conversion.
Every MeterReading stays separate. Net/unknown flow, missing timestamps,
non-energy units and ambiguous metadata **fail closed**. It does not infer solar
generation from delivered/returned electricity, validate utility custody or
request credentials. The report contains source hashes and separate import or
export CSV files, not a certificate.

For an actual exported channel, bind the normalized interval file to the import
report before running a claim check:

```sh
npx --no-install policy-lab readiness --csv /private/new-espi-results/channel-XX-grid_export.csv \
  --request ./claim.json --source-report /private/new-espi-results/IMPORT_REPORT.json \
  --out /private/espi-claim-review
```

The source-report option compares exact CSV bytes and **requires additional
independent utility/certificate evidence**. It cannot turn unverified XML
into authenticated measurements or issuance authority. An import-only Green
Button feed is never eligible to be reinterpreted as solar export.

See `docs/research/ESPI_SOURCE_INTAKE_PILOT_20261109.md` in the source checkout
for the original Green Button Alliance sample, validation methods and boundaries.

### Optional Python data-quality integration

Install Python 3.12+ and `pvanalytics`, `pvlib`, `pandas` and `numpy` in
a separate virtual environment. Enable the opt-in adapter:

```sh
npx --no-install policy-lab fleet --sites ./sites.csv --out ./review \
  --qc-python /path/to/venv/bin/python
```

The native engine and external library both read the **same claimant CSVs**.
Every site is SHA-256 matched before their findings are combined. The
results preserve both native and external check statuses. Missing dependencies,
mismatched file hashes and incomplete adapter outputs cause a nonzero CLI
exit instead of silently reporting a PASS. The adapter operates locally and
does not supply independent custody evidence. Use exact pinned versions
for formal comparisons; the initial tested combination was PVAnalytics
0.2.2 / pvlib 0.16.1 / pandas 3.0.1 / NumPy 2.4.2.

## Reuse the library API

```js
import {
  normalizeGenericCsv, assessClaimReadiness, renderClaimReadinessMarkdown,
  readGenerationCsv, screenFleet, calibrateFleet
} from 'policy-lab-verification';

const normalized = normalizeGenericCsv(rawCsvText);
const blockers = normalized.diagnostics.filter(x => x.status === 'BLOCK');
if (blockers.length) throw new Error('Invalid source CSV');
const decision = await assessClaimReadiness({ ...yourDeclaredRequest, intervals: normalized.intervals });
console.log(renderClaimReadinessMarkdown(decision));
```

You can also import `policy-lab-verification/readiness` and
`policy-lab-verification/fleet` separately. The exported library is
deterministic when supplied the same evidence and policy inputs; no
background telemetry or network service is started.

## Verification and limitations

The independent-install test:
- Packs from the existing core and installs the resulting tarball into an
  empty temporary project with `--offline --ignore-scripts`;
- Runs the real CLI with synthetic accepted, blocked, and fleet examples;
- Imports the library API without the original monorepo or Ethereum packages;
- Inspects the archive manifest for unexpected files or third-party data.

The fleet benchmark and Ausgrid historical retrospective remain preliminary.
The same source appearing in two distinct screening libraries does **not**
constitute two independent corroborating records. Stronger claims require
authenticated metering, independent source custody, documented site rights,
and external evaluators. The package makes none of those promises.

### Development provenance

The distribution builder lives in
`packages/policy-lab/scripts/build.mjs`; it takes its maintained core
modules and existing CLIs from the parent private repository and emits only
curated `dist/` content. The core is **not forked into separately
maintained source code**. Run `npm test` in this directory after changes.

The original project's broader research prototypes, tokens, application,
private sources and nonredistributable household datasets are not bundled.

This project is **MIT licensed** for the code delivered here. Any future
datasets must be assessed for their own licensing, confidentiality and
redistribution rights.
