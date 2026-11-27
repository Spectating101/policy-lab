# HS and Policy Lab design review

**ADMIT_WITH_LIMIT** under policy portable-terminal-digital-v1 (1.0.0).

HS project: `digital-f3ede6f10821490eb4e00e8178447f08`, revision 1, run `5beab88db63e486c8f7ed066b59a9fe1`.
Original evidence SHA-256: `4c5f3a8b3dc126be2adbd2ea06859bd277b88cbffba4ebe9750529d0f2df925c`.

| Design target | Modeled value | Required value | Result |
|---|---:|---:|---|
| metric.work_runtime_lower_h | 3.166 h | >= 3 h | Pass |
| metric.ordinary_source_margin_a | 0.48 A | >= 0.3 A | Pass |
| metric.work_system_power_w | 7.25 W | <= 8 W | Pass |

## Engineering feedback

All declared digital targets and the archived HS engineering checks passed.

Proposed HS requirement overrides (a proposal only):

```json
{
  "minimum_work_runtime_h": 3,
  "pi_work_current_a": 1.35
}
```

## Evidence scope

A modeled design review under declared targets. No physical operation, measurement, fabrication, purchase or payment is authorized.

HS checked the stored artifacts and package before export. This consumer checks the exact export bytes, revision identity, numeric projection and declared policy. It does not rerun native CAD or authenticate physical hardware.

The expected hash must come from the intended export. A hash proves byte identity, not the source’s independence or the truth of modeled assumptions.

Decision ID: `9b3cb707ef8abe50892f0d4015218f018c94211ad5fbffbae72856e1282f8428`.
