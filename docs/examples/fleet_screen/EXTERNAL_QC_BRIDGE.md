# Policy Lab — external photovoltaic quality cross-check (experimental)

This optional adapter runs **PVAnalytics and pvlib in Python** alongside the existing
Policy Lab JavaScript fleet screen. It is intentionally not another reimplementation
of their data-quality checks. The Python bridge calls their public APIs for timestamp
spacing, physical limits, rounded stale values and solar position.

**Research result only.** Neither library authenticates meters, verifies utility bills,
certifies export rights, or decides whether an installation is legally entitled to
renewable-energy certificates. A `HOLD` requests human examination, not a fraud finding.

## Reproduce

Node.js 22 is required for the repository. The Python dependencies are **optional**:
the existing command behaves exactly as before unless `--qc-python` is supplied.

```sh
python3 -m venv .venv-qc
.venv-qc/bin/python -m pip install pvanalytics pvlib pandas numpy
node scripts/policy_lab_fleet_screen.mjs \
  --sites docs/examples/fleet_screen/sites.csv \
  --out dist/research/fleet-crosscheck \
  --qc-python .venv-qc/bin/python
```

The tested environment on 2026-11-08 was Python 3.13, PVAnalytics 0.2.2,
pvlib 0.16.1, pandas 3.0.1 and NumPy 2.4.2. These exact versions are recorded
in the generated result and should be pinned for a formal benchmark.

The command produces `SCREEN_REPORT.md`, `screen.csv`, `screen.json`, and
`qc.json`. The existing `screen.csv` reflects the combined HOLD/PASS decision.
Each `screen.json` result also includes `native_status`,
`external_quality_status` and per-engine checks. `qc.json` includes the
external checks and a SHA-256 of each source file.

If the Python interpreter is missing a dependency, exits unsuccessfully, returns
malformed/missing results or processes different bytes, the CLI exits nonzero;
it must not silently treat absent external checks as a PASS.
No measurements are uploaded. The default quality adapter reads local CSVs only.
Avoid distributing `qc.json` source hashes without considering metadata privacy.

For CI with optional library dependencies already provisioned:

```sh
POLICY_LAB_QC_PYTHON=.venv-qc/bin/python \
  node --test test-node/fleet_external_qc.test.js
```

## The added inspections

| External check | Implementation | Interpretation |
|---|---|---|
| `PVA_TIMESTAMP_SPACING` | PVAnalytics `quality.time.spacing` | Missing or irregular timestamp intervals |
| `PVA_PHYSICAL_LIMIT` | PVAnalytics `quality.util.check_limits` | Reported power beyond 110% of declared capacity; capacity itself is not authenticated |
| `PVA_DAYLIGHT_STALE` | PVAnalytics `quality.gaps.stale_values_round` + pvlib solar elevation | 6 rounded identical readings while sun is above 10°, power above 5% and below 90% of stated nameplate |

The JavaScript engine independently adds native `DAYLIGHT_FLATLINE` and strict
checks for *any internal missing interval*, even when overall file completeness
is above 95%. Physical capacity bounds and daylight flatline rules are heuristics,
not standalone proof of a manipulated meter. Coincident flags across the engines
**must not be counted as independent evidence or two separate detections**.

## Observed adversarial cases — 2026-11-08

- Original 14-site synthetic demonstration: **5 held** by Policy Lab; external
  photovoltaic checks hold the extreme-output SITE-13, but add no further holds.
- Remove one midday half-hour from otherwise honest SITE-01:
  both the native completeness check and PVAnalytics spacing check hold it.
- Replace seven active midday readings on SITE-01 by identical values:
  both the native and PVAnalytics flatline checks hold it.
- Previously published Australian Ausgrid data: 1,200 valid home-months
  from four selected months of 2010–11 yielded **zero native flatline holds**
  under this heuristic; this is not a general false-positive validation.
- The previous PVAnalytics+pvlib comparison was an **exploratory configured
  baseline**, not a full feature-equivalent benchmark or evidence of
  superior accuracy across independent real-world cases.

## Technical boundaries

1. The two engines check the **same claimant-provided file**, so neither is an
   independent meter record. The Node driver compares source SHA-256 digests
   and rejects mismatched sites before merging findings.
2. Both systems use a single declared capacity and location, which may be false.
   These inputs must not be elevated to authenticated provenance.
3. This adapter does not implement grid-export vs site-load reconciliation,
   registered REC double counting, identity verification, contracts, or
   issuance authority. Those remain separate Policy Lab trust checks.
4. Timestamp spacing assumes regular sampling; timezone-aware timestamps
   and consistent intervals are expected. Real DST and mixed-resolution
   data require further study.
5. The default product remains dependency-free JavaScript. The Python
   adapter is explicitly opted into and does not fetch remote resources.
6. Values near inverter clipping, curtailed output and some sensors with
   coarse rounding may produce legitimate flatlines. Validate on additional
   real datasets before making this a certification gate.
7. The framework is currently a **local research prototype**, not an
   installed/audited cross-registry or production verification service.

## Next empirical gate

Obtain consented source data with a genuine independent meter/bill or signed
register for overlapping intervals, and conduct a blind head-to-head study
with a carefully configured external baseline. Report missed faults, false
holds, reviewer time and exact provenance separately. Do not infer
sponsorship/adoption value from test counts.
