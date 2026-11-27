# RC1 public-data decision benchmark

Research-only; protocol committed before these chosen windows were evaluated. Original annual site data had previously appeared in E6d. This is not a pristine scientific holdout.

| Site | Source rows | Baseline gross AC kWh | Policy Lab gross AC kWh | Research policy decisions |
|---|---:|---:|---:|---|
| site_a | 48 | 366.2526 | 366.2526 | LAB-CASE-OPEN-004: BLOCKED; ENERGY-CASE-PILOT-005: BLOCKED; ENERGY-CASE-STRICT-006: BLOCKED |
| site_b | 48 | 354.4947 | 354.4947 | LAB-CASE-OPEN-004: BLOCKED; ENERGY-CASE-PILOT-005: BLOCKED; ENERGY-CASE-STRICT-006: BLOCKED |

## What really differs from the spreadsheet baseline

The basic gross generation calculation matches the simple arithmetic baseline; no claim of numeric performance improvement is justified.
The Policy Lab value in this trial is an auditable, versioned **negative claim decision** (all policies block inverter-only surplus/export claims), bound to a file hash/evidence context, with explicit missing requirements and receipts.
This is an engineered artifact comparison, **not observed reduction in human review time or buyer value**.

## Real limitations

No inverter-only source proves utility export or site-load; any fabricated site load would invalidate the test.
The Germany OPSD national MW time series is context only, and E19 correctly refuses it as single-site kWh.
E19 does not currently make a full independent local dossier for the native Huawei/inverter schema; E12 returns a browser report. That is a product coverage gap.
Even if this source is public, it is not an authenticated custodian signature, scheme certification, or project financial return.

## Reproduction

`node scripts/rc1_public_decision_benchmark.mjs --out dist/research/rc1/public-data`
No live payment, rollout or human user trial. Preserve failures and frozen protocol.
