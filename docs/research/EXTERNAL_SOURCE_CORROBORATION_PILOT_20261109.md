# Policy Lab — source-corroboration stress test

**9 November 2026 · experimental research result · private source workspace**

## Question

Can the actual signed-record extension catch *plausible* changes made to a
claimant's solar-export data when the claimed energy total is plausible and the
claimant supplies its own corroborating document?

We evaluated (1) claimant-controlled aggregate record, (2) a reviewer-signed
aggregate from a separate pinned public source, and (3) a reviewer-signed
**interval sequence** fingerprint of the same pinned original.

**Do not call this a utility-authenticated independent second record.** The
originating household's public source repository is separate from Policy Lab,
but the actual Fluvius utility has **not** signed or confirmed it. The reviewer
used a freshly generated test-only key, not a credential from Fluvius or a
certificate registry.

## External original source

- Published author: S. Quoilin, `PVEnergyMonitor` household monitoring case
  (GitHub: `squoilin/PVEnergyMonitor`).
- Exact source revision: `3dbae4e7ffe1d6b040f0b572725a6510a7426c0e`.
- Frozen source fingerprints: `docs/product/value_benchmark_v3/FROZEN_PROTOCOL.json`.
- Selection: 192 quarter-hour intervals covering two UTC dates, July 15–16,
  2025; original import/export directional registers match all 192 readings
  in the processed source. A separate inverter-output column exists but is not
  an official utility-certified generation record.
- Summed source-reported grid export: **29.177 kWh**; import: **4.307 kWh**.
- No raw meter data, household meter ID, or original source rows are placed
  in this PR or the packaged v0.1 toolkit.
- The original source license for personal readings is not assumed to permit
  republication.

The existing `value_v3_extract_directional.py` is reused as the source-pinned
register reconciler. The pilot **does not** recreate that source parser.

## Controlled retrospective modifications

| Source variant | Self-supplied record | Signed aggregate | Signed interval sequence |
|---|---|---|---|
| Unchanged source | PASS | PASS | PASS |
| Uniform 10% export inflation | PASS | **BLOCK** | **BLOCK** |
| Import/export direction swap | PASS | **BLOCK** | **BLOCK** |
| Permute readings, preserve exact aggregate | PASS | PASS | **BLOCK** |

**These are numerical/source-integrity check results, not certificate issuance
decisions.** The overall readiness remains `MISSING_EVIDENCE` for the unchanged
source because this public project does not establish site permits, legal
entitlement or authorized certificate status. Both modified nonmatching cases
produce `BLOCK`.

The interval binding is an optional `interval_export_sha256` string in a
reviewer-signed record. Its value is the SHA-256 of Policy Lab's canonical,
timezone-normalized array of:

```text
[ [window_start_iso, window_end_iso, export_kwh_as_number], ... ]
```

The source original and the claimant file must have the *same records* over
the signed period for the digest to match. An interval hash from **only the
claimant's own data** would provide no independent corroboration. A person
must obtain it through an appropriate independently controlled evidence path,
then sign it using their controlled key.

## New security check: wrong measurement scope

A valid signature on **export kWh** does not justify concluding that a
**generation or self-consumption** claim has independent corroboration.

Signed mode now adds `SIGNED_RECORD_SCOPE`, which requires records to cover
the entire claimed period and contain the relevant quantity:

- export: signed `export_kwh`;
- generation: signed `generation_kwh`;
- self-consumption: signed **both** `generation_kwh` and `export_kwh`.

The numerical comparisons must independently match. Insufficient scope
produces `MISSING_EVIDENCE`, not a false PASS. The unsigned behavior is
unchanged for backward compatibility. Even an appropriately scoped source
does **not** prove that gross generation minus export legally equals
eligible self-consumption for a given certificate scheme.

## Reproduce privately

The source must be separately cloned at the exact pinned revision, with the
original smart-meter register and processed table available. On an authorized
computer:

```sh
node scripts/policy_lab_public_register_pilot.mjs \
  --source-root /private/PVEnergyMonitor-pinned \
  --out /private/new-empty-policy-lab-assessment
```

The runner verifies source commit and file hashes through the original
reconciler, creates a source-derived *researcher-signed* record and ephemeral
Ed25519 key pair, runs all four case permutations through the actual
Policy Lab CLI, and asserts the outcome. The **private key is never written**.

All raw derived household rows, generated claimant files, signed review
documents and detailed decisions stay in the private output folder, which
must be outside the tracked repository. The CLI prints only aggregate case
results and explicit trust limitations.

For reproducible synthetic regression tests (no external files):

```sh
node --test test-node/signed_record_readiness.test.js
npm run policy-lab:release-candidate:test
```

## Why this matters competitively

PVAnalytics can screen data quality, and Energy Web/Project Origin work on
certificate and registry infrastructure. This result instead tests one
**evidence-chain problem**: how to prevent a claimant-supplied 'independent'
record from automatically clearing the same claimant's own claims.

It demonstrates a bounded source-integrity improvement, **not** superiority
over complete enterprise audit products, signed-utility platforms, or registry
services.

## Outstanding failures / public-interest research priorities

1. No authenticated originating utility, certificate registry, accredited
   auditor, or authorized issuer signature has been obtained.
2. Site identity and original household custody cannot be authenticated
   from an author's public repository alone.
3. An authorized source could still lie, sign false measurements, or collude.
   Ed25519 verifies the pinned key, not legitimate authority or sensor truth.
4. Physical equipment and site registration are not verified. The same
   interval sequence might be claimed under multiple certificate schemes;
   real double counting requires authorized registry information.
5. Human effort, external reviewer comprehension, production error rates
   and software superiority remain unmeasured.
6. Current interval identity is **exact** (deliberately). Re-aggregated,
   resampled or independently calibrated interval sources require a separate
   tolerance-aware matching protocol and frozen test specification.
7. The benchmark is retrospective, with four controlled modifications,
   and is not an independently blinded or prospective real-world fraud trial.

**Recommended next gate:** obtain consented independent meter/API access and
certificate-status evidence through a real authorized custodian. Compare
case-level accuracy, reviewer workload and failure explanations against
the incumbent workflow, without elevating source hashes to legal truth.
