# E6e — Original PVDAQ System 4 equipment and sensor-conditioned physical holdout

**Research candidate · 20 October 2026. Unmerged, not deployed and not investment or issuance certification.**

## What changed after E6d

E6d compared generic 50 kWp PySAM predictions to two Romanian inverter datasets with unknown actual installed DC capacity/orientation and found 27–34% underprediction. E6e targets a genuinely documented research installation: DOE/NLR PVDAQ **System 4**, also called **NREL x-Si -1**, at approximately **39.7406°N, 105.1774°W** (Golden, Colorado). Original official system metadata reports **five Sanyo HIP-200BA3 200 W modules (1.0 kW DC), fixed 40° tilt and 180° azimuth**, plus detailed output and physical sensors.

This is a different evaluation task: **given measured plane-of-array irradiance and measured module temperature at the same facility and instant**, predict AC output through a fixed photovoltaic DC and inverter conversion model. It is *not* a site-independent irradiance forecast or a full-year generation model.

## Independent primary data obtained

- DOE/NLR PVDAQ: https://data.openei.org/submissions/4568
- Original NLR inventory: https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv/systems_20250729.csv
  - Source inventory SHA256: **54ddbd1ef044a7eb822ddf8bf3e53f319606598cc37b20d05c96b4631e03d65c**.
  - QA: **pass** with material notes mentioning source filtering, clipping and inconclusive orientation; the QA flag is not a blanket research or legal certification.
- Original system-equipment record: https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv/system_metadata/4_system_metadata.json, SHA256 **999cf2d2d556e3c7452ebd45e534566eef8cad4744cfea87823c49fc50ceb545**.
- Original metric dictionary: https://oedi-data-lake.s3.amazonaws.com/pvdaq/parquet/metrics/metrics__system_4__part000.parquet, SHA256 **6e377cb9698d4967ba7c5307dc077b3a7348c0c8ff989686afee3b9ab5487c16**.
- Original sensor IDs: 313 POA irradiance in W/m², 314 DC power W, 315 AC power W, 320 ambient temperature °C, 321 module temperature °C. Original source includes local and UTC timestamps.
- **14 actual daily original Parquet measurement partitions** downloaded and SHA256 pinned separately for June 10–16 in 2019 and 2020. See docs/research/data/external_engines/e6e_pvdaq_system4_source_manifest.json for the exact S3 keys, individual byte hashes and date coverage.
- Source-derived **19,693 actual 1-minute sensor pairs**, retained as SHA256-pinned, deterministic gzip CSV in docs/research/data/external_engines/e6e_pvdaq_system4_paired_minutes.csv.gz; SHA256 **72528cd50414ed26315a2939c069645acfaeb9a27d0aa5d51e67c4022cf929c5**. No sampled minute was interpolated.

Original full daily Parquet files remain outside Git under /tmp/policylab-e6e-system4-raw. The smaller source-derived matched sensor pairs, source metadata/dictionary, exact object keys and checksums are preserved in the branch for independent offline study. Source permissions for redistribution/commercial use still require review; public retrieval does not automatically authorize all monetization.

### Time coverage is incomplete — acknowledged, not hidden

| Frozen split | Expected 1-minute readings | Source matched minutes | Missing minutes | Coverage |
|---|---:|---:|---:|---:|
| **2019 June 10–16, development diagnostics** | 10,080 | **10,040** | 40 | 99.603% |
| **2020 June 10–16, held out** | 10,080 | **9,653** | 427 | 95.764% |

Two 2019 source days have separate 20-minute outages. The 2020 daily partitions contain 1,379 of 1,440 possible minutes, starting at local-day offset and ending early. We **do not pretend they are complete days**, fill missing values, or extrapolate to annual energy. Reported kWh integrates **only the same paired original observation minutes** for measured and modeled series. Research protocol requires 95% paired coverage and keeps this limitation visible.

## Method: protocol committed before seeing 2020 results

The research protocol was committed separately at **037e97a** before downloading or inspecting any 2020 measured records. We had previously inspected 2019-06-15 and 2021-06-15 samples; 2021 was not selected for the holdout.

The two model alternatives and research thresholds were frozen before holdout inspection:
1. **Fixed reference-loss case:** pvlib 0.13.1 implementation of PVWatts DC formula, 1,000 W DC, gamma = −0.0045 /°C using observed module temperature and measured POA irradiance; PVWatts inverter η nominal 96%, fixed **14.0757%** conversion/system losses.
2. **Zero-loss optimistic sensitivity:** same inputs and engine, 0% system loss. No parameter fitted to 2019 or 2020; both outcomes published.

Screening criteria: absolute seven-day energy bias ≤15% AND daylight mean absolute error ≤15% of 1,000 W nameplate. Daylight observations have POA ≥50 W/m². **These are analyst-set research gates, not external PV industry or bankability standards.** The physical result depends on contemporaneous irradiance and temperature sensors; it is not an independently forecast weather input.

### Actual results

| Model | 2019 measured vs predicted AC energy, observed minutes | 2019 signed energy bias | 2020 measured vs predicted AC energy, observed minutes | **2020 held-out bias** | 2020 daylight MAE | Research screen |
|---|---|---:|---|---:|---:|---|
| Reference 14.0757% losses | 32.821 vs 33.977 kWh | **+3.52%** | 35.381 vs 36.246 kWh | **+2.44%** | **21.04 W** | **Conditional pass** |
| Zero-loss alternative | 32.821 vs 39.517 kWh | **+20.40%** | 35.381 vs 42.191 kWh | **+19.25%** | **79.81 W** | **Fail** |

Reference-model holdout daylight RMSE is **29.10 W**, nameplate-normalized daylight MAE **2.10%**, daylight correlation **0.9961**. Zero-loss daylight nameplate MAE **7.98%**, but its energy bias is 19.25%, so it fails the joint screen. **Do not select it as accepted simply because its correlation is high.**

**Interpretation:** documented PV nameplate/mounting plus original measured POA and module temperature substantially improve the ability to predict this site's AC conversion over a limited held-out summer week. This is stronger evidence for the conditional conversion model, but neither the favorable screening nor the author-published raw observations prove an independently calibrated meter, an annual weather-to-power forecast, a financially viable PV investment, or generalization to other sites. The array was commissioned in 2007; the 2019–2020 model may not capture site-specific aging, outages and maintenance. No observed utility price, production entitlement or bank transaction is included.

## Policy Lab integration: model screening is NOT asset claim eligibility

The E6e offline adapter verifies byte SHA256 of original metadata, metric dictionary, source-derived paired minutes, all 14 daily source object digests (in source manifest), the original Python model code, the separately committed protocol and frozen physical result. Exact derived source and model-data snapshots are recomputable in Python.

It uses existing constraint-core to create:
- EvidenceEnvelope: source-backed public PVDAQ sensor data, **NO operator cryptographic signature, 0 physically eligible surplus kWh**, explicit metering-rights BLOCK diagnostic, a partial-coverage warning, provenance L0;
- Two separately source-hashed model-validation context manifests (2019 diagnostics, 2020 held-out), including both fixed-loss models, quality statistics and source checksums;
- Three actual policy decisions and original deterministic receipts.

| Policy | Decision | Eligible energy |
|---|---|---:|
| LAB-CASE-OPEN-004 | **BLOCKED** | 0 kWh |
| ENERGY-CASE-PILOT-005 | **BLOCKED** | 0 kWh |
| ENERGY-CASE-STRICT-006 | **BLOCKED** | 0 kWh |

Actual claim-creation attempts are rejected by original constraint-core. A numerically accurate engineering model cannot certify legal owner rights, feed-in remuneration, calibrated revenue meters, or power sales.

**Optional branch-only UI:** Verification Hub → **PVDAQ holdout**, with dates, model loss alternatives, source coverage, actual measured-versus-modeled output, screening classification, real policy blockers, provenance graph and receipt JSON. Neither a release nor main product deployment.

## Reproduce

Pin Node 22, Python 3.13 and the optional external engines packages in experiments/external_engines/requirements.txt (including pvlib 0.13.1).

First, from retained source-derived compact CSV (completely offline):

    /tmp/policylab-extengines-py313/bin/python experiments/external_engines/pvdaq_system4_e6e.py score
    npm run research:external-engines:pvdaq
    npm run research:external-engines:pvdaq-test
    /tmp/policylab-extengines-py313/bin/python -m unittest discover -s experiments/external_engines -p 'pvdaq_system4_e6e_test.py'

To independently re-download all original publicly hosted daily Parquet objects (network, raw files left outside repo):

    /tmp/policylab-extengines-py313/bin/python experiments/external_engines/pvdaq_system4_e6e.py both

Re-ingestion checks source schema/channel IDs, captures original Parquet SHA, regenerates paired-minute gzip/source manifest/model result. The JS adapter is offline and **does not secretly run Python**; model verification requires the separate Python command above.

Repo regression gates:
- Full frontend Vitest suite with bounded serial workers;
- 115 core Policy Lab tests;
- Full consolidated Europe renewables source audit;
- source hash, government-source provenance, receipt identity and nonadmission tests.

## What remains unavailable

This is a bounded, historical sensor-conditioned physical test from one facility with incomplete daily archives. The site doesn't supply in this evidence release a signed independently certified revenue-grade energy meter, live physical custody, actual permitted asset claims, commercial PPA, observed owner cash, known OPEX or a project finance capital stack.

Next substantive validation should use original **independently held-out seasons/other equipment or a second facility** and a model driven by external weather measurements rather than contemporaneous POA/module temperature. None of these results resolves the unrelated E5 German €723.70 million cross-basis cash-account reporting difference.

No third-party correspondence, wallet actions, contract issuance, main merge or public deployment was performed.
