# HS and Policy Lab: engineering evidence and product rules

This backend adapter reviews a saved Hardware Splicer study through the existing
Policy Lab application foundation. HS owns engineering calculations, artifacts
and revision history. Policy Lab owns the declared product targets and returns
the unmet targets with explicit numeric requirement proposals.

An identical design can meet one product policy and fail another. A failed HS
engineering constraint remains a blocked review even if the product's numeric
targets are easy. All inputs and outputs keep the **digital-design** classification.
No physical operation, fabrication, purchase, energy measurement or payment is
authorized.

## Run

Use Node 22.21.1 or a compatible newer Node runtime. No application server or
third-party dependency is required. First export a verified saved study with HS:

```sh
python -m hardware_splicer.policy_layer_cli export --help
```

Use the hash of the exact intended HS export (not a reserialized JSON object).
The example policy sets a 3-hour modeled runtime target, a 0.3 A source margin
and an 8 W work-power ceiling for the registered Fielddeck 5 design:

```sh
node applications/hardware-policy/run.mjs review \
  --evidence /path/to/hs-evidence.json \
  --sha256 <exact-export-sha256> \
  --policy applications/hardware-policy/examples/portable-terminal.json \
  --out /path/to/review

node applications/hardware-policy/run.mjs verify \
  --review /path/to/review/review.json --evidence /path/to/hs-evidence.json
```

Add `--project-id`, `--revision` and `--run-id` to enforce an expected source
identity in addition to the required byte hash. Review writes `review.json` and
`report.md` even when blocked. Exit codes are **0** for an admitted digital review,
**2** for a retained blocked review, and **1** for malformed input or a failed
verification. Verification requires the original HS export bytes; the report
cannot verify its own source summary.

To retain an exact request and result in the existing local job store, add
`--job-id <id> --workspace <directory>`. The store keeps both the original HS
bytes and original policy bytes, their wrapper hash, the complete result and
its hash. The same job and input retrieves the recorded result; a changed input
requires another job ID. Use another ID to evaluate changed code. Retrieve with:

```sh
node applications/hardware-policy/run.mjs result --job-id <id> --workspace <directory>
node applications/hardware-policy/run.mjs receipt --job-id <id> --workspace <directory>
```

The returned `revision_requirements` are a declared proposal, never a silent
change to the design. HS validates them against the same saved revision and its
supported requirement bounds. Applying a revision uses HS's existing revision
workflow separately, then produces a new export and a new review.

## Contract and evidence limits

- Source: `hardware_splicer.policy_evidence.v1`, including the exact study,
  complete artifact inventory, package hash, source hashes and HS integrity audit.
- Policy: `policylab.hardware_policy.v1`; named numeric facts, explicit units and
  only `>=`, `<=` or `==` comparisons. No executable rule strings.
- Output: `policylab.hardware_policy_review.v1`; exact source binding, ordinary
  foundation assessment and receipt, target results and engineering feedback.
- The assessment records the consumer adapter and reused foundation/core file
  hashes as well as its declared runtime label. Replay uses the installed files
  and rejects a change to that implementation identity.
- Both adapters maintain the same explicit unit mapping. Unknown source numbers
  remain in the study and `unmapped_numeric_fields`; units are never guessed.
  A missing policy fact blocks the assessment, rather than becoming zero.
- `scope: physical_operation` always blocks this digital source. Exported facts
  cannot assert measurement or physical authority. Changing a label or signing
  a file cannot raise its evidence class.
- This consumer validates export bytes and internal relationships. It does not
  rerun native CAD, check every packaged file itself, authenticate the exporting
  operator, or turn modeled assumptions into observed behavior. The expected
  export hash must come from the intended HS run.
- Foundation output unit `DIGITAL_REVIEW` is a bounded internal decision marker;
  it is neither a work credit nor an asset. No ledger for money or payouts is used.

The package stays separate from SolarPunk Energy Log. Its design values are not
gross-generation readings, and watts are not imported as watt-hours.

## Tests

```sh
node --test applications/hardware-policy/test/*.test.mjs
```

Tests use controlled transport fixtures and cover different policies on the same
artifact, retained engineering failures, missing facts, source identity, wrong
units, duplicate JSON keys, nonfinite values, tampering, physical-authority
attempts, complete replay and the existing persistent job path. Real HS runs
must be reported separately from these controlled cases.
