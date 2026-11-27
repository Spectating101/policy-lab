# Policy Lab — reviewer-signed second-record gate (experimental)

**Research-only, 8 November 2026.** This gate tightens the *source-of-evidence*
boundary of the existing claim-readiness screen. It does **not** claim to
authenticate a utility, a physical meter, a certificate registry, or the signer
as an independent organization.

## Original weakness

The default claim-readiness request accepts `independent_records` in the same
JSON file submitted by the claimant. It compares the numbers, but the claimant
can fabricate or alter both the source readings and their "independent" record.
A valid comparison is therefore **not** independently authenticated evidence.

The benchmark v2 observed that quiet +10% inflation was blocked/held in just
**7.4%** of altered real-data profiles using free contextual checks (synthetic
faults, historical Ausgrid data). An idealized simulated second record improved
this to 99.3%. It did **not** prove an independently obtained second source works.

## New research CLI mode

A separate reviewer supplies:
- a JSON file containing aggregates to compare, a declared issuer ID and the
  exact site identifier;
- a detached **Ed25519** signature of the precise UTF-8 JSON file bytes;
- a **trusted public key controlled separately** by the reviewer/assessor,
  not read from the claimant's request or embedded in the signed document.

```sh
policy-lab readiness --csv claimant.csv --request claim.json \
  --signed-record reviewer-record.json \
  --signature reviewer-record.sig \
  --trusted-key /verifier-owned/allowed-reviewer-ed25519.pem \
  --out ./review
```

### Example signed-record shape

This is an **invented illustrative document**, not a real Taipower bill.

```json
{
  "schema": "policylab.signed_reviewer_records.v1",
  "issuer_id": "fictional-independent-reviewer",
  "site_id": "S-DEMO-1",
  "records": [
    {
      "kind": "research_reviewed_utility_statement",
      "period_start": "2026-03-01T00:00:00+08:00",
      "period_end": "2026-03-02T00:00:00+08:00",
      "export_kwh": 15.2,
      "import_kwh": 6.8,
      "reference": "fictional utility line item"
    }
  ]
}
```

An **authorized reviewer** signs the **exact file bytes** with their private
Ed25519 key, producing a base64 signature in the `reviewer-record.sig` text
file. Policy Lab never generates or distributes private keys, and it never
treats the file's `issuer_id` string as an authenticated legal identity.

### Behavior

- Missing any of the three inputs: **hard error**.
- Public key not Ed25519, wrong signer, altered document, invalid encoding or
  mismatched site: **hard error**.
- Valid signed record: numeric comparison runs against **only** signed records,
  overriding any `request.independent_records` entries supplied by the claimant.
- Valid signed record but conflicting totals: **BLOCK** for the numeric check.
- Valid signed record with matching numbers: the ordinary readiness decision
  may PASS, with a separate `source_authentication` object explicitly limiting
  the finding to cryptographic origin/integrity.

Outputs include the SHA-256 of the exact signed document, reviewer key
fingerprint (SHA-256 of SubjectPublicKeyInfo), claimant CSV SHA-256, source trust boundary and a
`review_binding_id` binding the existing readiness ID to the reviewer key, signed document and claimant CSV hashes.

The standard unsigned/declaration-only workflow is deliberately unchanged.
A signed record **cannot automatically promote the physical-evidence level**.

## Security and scientific limitations

A cryptographic signature proves control of a private key, **not** ownership of
a utility record, legitimate authority, physical truth or independence of the
signer. Any claimant could create a keypair and sign fictional documents;
this gate only helps if the *verifier* already has a justified, independently
maintained trust anchor for that key. Keys and reviewer policies should be
managed outside claimant-controlled artifacts.

This is not an implementation of utility PKI, utility smart-meter attestation,
a certificate ledger integration or professional third-party auditing.
All example signing and forgery tests use temporary fictional keys and data.
No private signing key is retained or committed.

Next empirical gate: acquire authorized data and independently source an
overlapping billing/meter statement. Require a reviewer to validate the issuer
identity and supply their **previously trusted** verification key independently
of claimant files. Compare outcomes to the unsigned matching-file baseline,
including honest holds and failures.

## Claim-basis and interval-identity safeguards (9 November 2026)

In the signed mode only, `SIGNED_RECORD_SCOPE` prevents a record that
attests just grid export from clearing a generation or self-consumption claim.
It also requires that an appropriately scoped reviewer record cover the
**entire** claim period. A generation claim needs `generation_kwh`, an
export claim needs `export_kwh`, and an energy self-consumption claim needs
**both** signed generation and export amounts. This is measurement-scope
corroboration, not proof that a legal self-consumption entitlement exists.

An optional `interval_export_sha256` property may appear inside an individual
signed record. It is a lowercase 64-character SHA-256 digest of the canonical
array `[window_start_iso, window_end_iso, export_kwh_number]` over **all**
export intervals of that record's period. Derive it only from a separately
obtained, authorized original source, not by rehashing claimant-controlled
readings. The verification library exports `fingerprintExportIntervals()` to
compute this reproducibly. The `SIGNED_EXPORT_INTERVALS` check then blocks
modified or missing/reordered intervals even if the exported kWh total still
matches the signed aggregate.

If no interval digest is present, the existing signed-aggregate comparison
continues to run but cannot establish interval sequence integrity. The
`source_authentication.signed_interval_fingerprints` count and plain-language
report explicitly disclose this. A valid Ed25519 signature on an interval
digest still does **not** prove the purported origin is a utility or that the
source's readings are truthful. It only proves that a trusted signer bound
those exact data to its own key.

The retrospective, real-public-source Belgian register stress test is in
[`../research/EXTERNAL_SOURCE_CORROBORATION_PILOT_20261109.md`](../research/EXTERNAL_SOURCE_CORROBORATION_PILOT_20261109.md).
