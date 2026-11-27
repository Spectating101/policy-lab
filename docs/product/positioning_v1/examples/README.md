# Published first Claim Dossier — demonstration only

This directory contains a **FICTIONAL public research sample**, not real PV/utility meter measurements. The frozen local builder source revision used in the example receipts is `f906cccc75e50ba7c39f821313bc7aa8513df5be`.

## Files

- [EXAMPLE_PV_CLAIM_001_FULL.zip](EXAMPLE_PV_CLAIM_001_FULL.zip): complete three-policy assessment bundles, declared fictional source CSV, manifest SHA-256 inventory, original-derived hour-by-hour readings, unsigned attestation statements, reader/reviewer instructions. **35 files.**
- [EXAMPLE_PV_CLAIM_001_SUMMARY.zip](EXAMPLE_PV_CLAIM_001_SUMMARY.zip): shareable two-file human and JSON summary. Contains **no source intervals** and cannot independently replay policy decisions.

## Frozen publication fingerprints

| Artifact | SHA-256 |
|---|---|
| Full ZIP | `4e38b9462056971703abc18310fcbbb1fb2af15209013fffd16a16d5bd2348b3` |
| Summary ZIP | `759b02f785c860c8731de513f1c6ebd954e719f91c28d4716b8717965fdebf4f` |
| **Full ZIP embedded manifest.json** | **`4309fde32bbd7e8a76dfcc60c7f465012495f01a8458f73fa55c6aea356baeb9`** |

These hashes are published with the current *repository commit*, but this repository is **not an independent notary**. If you require authenticity relative to a previously approved version, get the expected SHA-256 from a trusted earlier/independent communication and use the `--expect-manifest-sha256` option.

## To review

1. Unzip `EXAMPLE_PV_CLAIM_001_FULL.zip` in an empty local directory.
2. From the root of a checkout of this repository using Node 22:

   ```sh
   node scripts/e16_claim_dossier.mjs verify --dir /path/to/EXAMPLE-PV-CLAIM-001 --expect-manifest-sha256 4309fde32bbd7e8a76dfcc60c7f465012495f01a8458f73fa55c6aea356baeb9
   ```

3. Read `DOSSIER.md`, each policy `report.md`, and `REVIEWER_GUIDE.md`. The decision is a rules replay over fictional inputs, **not certification or issuance authority**. The original attestation statements are **unsigned**.

The full archive contains normalized source readings and should **not** be made public in real operator cases without explicit authorization. A fresh rebuild can have different ZIP bytes because existing receipt timestamps and source revision fields may change. Byte-identity is only guaranteed when archiving the **same unchanged dossier folder**.
