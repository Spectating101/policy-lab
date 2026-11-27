# Policy Lab — Green Button ESPI intake and trust-boundary pilot

**Research review: 9 November 2026. Private branch; no customer records or utility credentials.**

## Mission and competitive relevance

A utility's meter export can potentially act as a genuinely **separate source**
from a customer's inverter measurements, but an XML file is not an
authenticated-utility statement merely because it follows Green Button.
Green Button's Energy Services Provider Interface (ESPI) defines Atom XML
for metering data and an OAuth-based, customer-authorized transport protocol.
These are separate properties. A utility token, valid permission grant, pinned
custodian identity and source-verification path were **not available** for this
experiment.

This slice addresses the previously recorded gap in
`docs/product/E18_SHARED_EVIDENCE_INTEGRITY.md`: Green Button **ESPI XML**
could not be ingested. The existing `normalizeGreenButtonCsv` remains in
place. This implementation supports a deliberately narrow, fail-closed subset,
**not full ESPI conformance or a Green Button certification claim**.

### Implemented

- `policy-lab espi-import --xml ORIGINAL.XML --out NEW_PRIVATE_DIR`
  (Python 3 standard library, no OAuth, network or third-party dependencies).
- Atom/ESPI namespace parsing and explicit MeterReading → ReadingType →
  IntervalBlock link validation; no joining unrelated meters by coincidence.
- Strict recognized ReadingType: electricity commodity 1, delta energy 4,
  energy kind 12, energy unit `uom=72` (Wh), explicit decimal multiplier,
  and flow direction **1 delivered/import** or **19 reverse/export**.
- UTC timestamps from explicit Unix-second starts; no timezone guesses.
- Multi-channel output is **separated** into distinct interval CSV files.
  Import is `grid_import_kwh`, while export is `export_kwh`. Inverter solar
  generation is **never inferred** from grid export or import.
- Rejects ambiguous net direction, unknown units, cumulative readings,
  unsupported quality flags, DTD/entity declarations, malformed XML,
  mismatched references, duplicate/gapped intervals, invalid timestamps,
  readings exceeding Int48 and oversized inputs.
- Source SHA-256 and each derived CSV hash retained in `IMPORT_REPORT.json`;
  original meter/account URLs are omitted (only hashed channel references).
- Optional `policy-lab readiness --csv DERIVED_EXPORT.csv --request REQUEST.json
  --source-report IMPORT_REPORT.json`. This checks that the manifest binds
  **exactly** the supplied export CSV and keeps `ESPI_SOURCE_AUTHORITY =
  MISSING_EVIDENCE` even if all numerical values match. An import channel
  cannot be passed as solar export.
- `--source-report` does **not** upgrade an unauthenticated file to
  an independently verified source. A malicious source can alter both XML and
  its manifest. The report is a traceable local derivation, not custody proof.

## Official public sample: what the tool actually saw

Source: [Green Button developer sample library](https://green-button.github.io/samples/),
**Test GB Data Hourly Nine Days Binned Daily 65K**.

Original download URL:
`https://s3-us-west-2.amazonaws.com/technical.greenbuttonalliance.org/library/sample-data/TestGBDataHourlyNineDaysBinnedDaily.xml`

SHA-256 of original source XML:
`18e54b8b1ebdfa2f249a97ee602362ca95ba8dd0d030cba236c39e945259c7fb`

| Observation | Result |
|---|---|
| File size | 66,254 bytes |
| MeterReading channels | 1 |
| IntervalReading rows | 216 |
| Interval resolution | One hour |
| Flow direction | 1 = **utility delivered to customer / grid import** |
| Total | **199.563 kWh imported electricity** |
| Verified solar export | **None** |
| Verified solar generation | **None** |
| Customer-authorized origin or utility signature | **Not verified** |

The reported total was calculated from `IntervalReading.value` in Wh and
agrees with an independent standard-library arithmetic sum on the official
sample. The original XML stays in a private scratch workspace; only
aggregate source pin and method appear in this repository.

### Synthetic two-channel follow-up

A private fictional Atom/ESPI fixture with two different MeterReadings,
one flow 1 and one flow 19, produced **0.500 kWh import** and **0.370 kWh
export**, with separate named files and source digests.

The same 0.370-kWh export file was submitted for a fictional claim with
otherwise complete *declared* paperwork and matching self-supplied numbers.
The readiness engine reported `CLAIM_WITHIN_FILE = PASS` but
`ESPI_SOURCE_AUTHORITY = MISSING_EVIDENCE` and overall
`MISSING_EVIDENCE`.

Changing the normalized CSV after import caused a manifest hash mismatch
and a hard error. Providing the import CSV as evidence of export also
caused a hard error.

### Negative result (do not conceal)

Changing the unsigned XML's ReadingType `flowDirection` from 1 to 19
caused the parser to classify that series as export. This is *exactly why*
standards-compliant XML **cannot authenticate its own origin or semantics**.
The generated report retains `source_authenticated_by_original_utility:
false`; the engine never treats the new channel as certified renewable output.

## Independent reproduction

```sh
# Requires Node 22+ and Python 3; run on private, authorized files.
npm run policy-lab:release-candidate:test

# Against the publicly available, synthetic-format example stored privately:
policy-lab espi-import --xml ./utility-download.xml --out ./new-private-espi-output

# For an actual grid-export file, optionally bind derived bytes to its report.
policy-lab readiness --csv ./new-private-espi-output/channel-XX-grid_export.csv \
  --request ./claim.json \
  --source-report ./new-private-espi-output/IMPORT_REPORT.json \
  --out ./review
```

On an authorized checkout with downloaded official sample:
```sh
POLICY_LAB_ESPI_OFFICIAL_SAMPLE=/private/TestGBDataHourlyNineDaysBinnedDaily.xml \
  node --test test-node/espi_import.test.js
```

## Outstanding gates and stopping rules

1. **Real utility authorization:** Customer permission and a supported
   utility data custodian's authenticated Connect My Data transfer or an
   independently trusted import receipt. We have not obtained one.
2. **Real source signatures:** A source file hash or self-attested source
   manifest can be forged. The independently entrusted signer must be
   established through a separate, justified trust process.
3. **Meter meaning:** Grid export is not always solar generation; batteries
   and other distributed resources can export too. Certificate eligibility
   and registry rights still need authoritative records.
4. **Partial standards subset:** Net metering, cumulative registers,
   data-quality flags, multiple durations, non-Wh UOM, retail-customer
   personally identifiable information and live OAuth are intentionally
   unsupported. Do not call this a general-purpose Green Button client.
5. **User research:** An external reviewer must demonstrate this output
   changes an actual auditing decision compared with available utility
   portals, enterprise certificate tools and careful spreadsheets.
6. **Public release:** Confirm exact source redistribution permission before
   adding non-synthetic XML or customer data to a repository or npm tarball.

The customer authorization dependency cannot be satisfied by generating a
fictional OAuth token or replaying a published test feed. Stop before claiming
that this integration provides source-authenticated utility evidence.

## Technical references

- US DOE, [Green Button](https://www.energy.gov/data/green-button)
- Green Button Alliance, [Green Button Standard](https://www.greenbuttonalliance.org/green-button)
- Green Button Alliance, [Usage Data / ReadingType / IntervalBlock](https://www.greenbuttonalliance.org/usage-data)
- Pacific Gas & Electric, [Data Element API XML Mappings](https://www.pge.com/content/dam/pge/docs/save-energy-and-money/energy-savings-programs/R24-Data-Element-API-XML-Mappings.pdf)
- Green Button developer [sample data library](https://green-button.github.io/samples/)
