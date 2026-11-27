# HS and Policy Lab design review

**BLOCKED** under policy missing-measurement (1.0.0).

HS project: `digital-f3ede6f10821490eb4e00e8178447f08`, revision 1, run `5beab88db63e486c8f7ed066b59a9fe1`.
Original evidence SHA-256: `4c5f3a8b3dc126be2adbd2ea06859bd277b88cbffba4ebe9750529d0f2df925c`.

| Design target | Modeled value | Required value | Result |
|---|---:|---:|---|
| metric.measured_energy_wh | Missing | >= 1 Wh | MISSING_FACT |

## Engineering feedback

- Collect metric.measured_energy_wh in Wh; the exported design contains no such fact.

Proposed HS requirement overrides (a proposal only):

```json
{}
```

## Evidence scope

A modeled design review under declared targets. No physical operation, measurement, fabrication, purchase or payment is authorized.

HS checked the stored artifacts and package before export. This consumer checks the exact export bytes, revision identity, numeric projection and declared policy. It does not rerun native CAD or authenticate physical hardware.

The expected hash must come from the intended export. A hash proves byte identity, not the source’s independence or the truth of modeled assumptions.

Decision ID: `fd715acc17befc4b0b2d81f063d321452fc08ee55db31ff20ce8720cd9c20770`.
