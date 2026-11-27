# Policy Lab E7: independent evidence assessment

Research-only decisions; no actual source ownership, authenticated energy claim or project finance established.

| Research case | What it supports | Actual policies | Original source verification |
|---|---|---|---|
| 2025 German solar economics | Weather-driven modeled annual PV energy: 1088742.51125 kWh; 2025 PV-model weighted wholesale price: 47.070043 EUR/MWh; Simple fixed-charge PV cost estimate: 101.952481 EUR/MWh | LAB-CASE-OPEN-004: BLOCKED; ENERGY-CASE-PILOT-005: BLOCKED; ENERGY-CASE-STRICT-006: BLOCKED | Source SHA + original decision replay |
| Two Romanian inverter installations | Site A June source inverter energy: 10405.427 kWh; Same case generic model energy bias: -29.96288 % | LAB-CASE-OPEN-004: BLOCKED; ENERGY-CASE-PILOT-005: BLOCKED; ENERGY-CASE-STRICT-006: BLOCKED | Source SHA + original decision replay |
| PVDAQ 2020 sensor-conditioned conversion | 2020 fixed-loss sensor-assisted energy bias: 2.444609 %; 2020 sensor-assisted daylight MAE: 21.036565 W | LAB-CASE-OPEN-004: BLOCKED; ENERGY-CASE-PILOT-005: BLOCKED; ENERGY-CASE-STRICT-006: BLOCKED | Source SHA + original decision replay |
| PVDAQ 2020 weather-only season holdout | Previously seen June weather-only energy bias: 7.384701 %; September untouched season energy bias: 15.790732 %; September source AC minute coverage: 100 % | LAB-CASE-OPEN-004: BLOCKED; ENERGY-CASE-PILOT-005: BLOCKED; ENERGY-CASE-STRICT-006: BLOCKED | Source SHA + original decision replay |

## Required evidence before any live operator/financial claim

### 2025 German solar economics

Not established: No named plant, signed energy measurement, project tariffs, actual operating expenses or contract receipts. Independent signed physical-energy issuance authority, actual project cash receipts and financial returns are not established.

New evidence needed:
- Site-identifiable plant output and equipment inventory
- Actual PPA/EEG statements, financing and invoices
- Independent weather calibration on withheld operating periods

### Two Romanian inverter installations

Not established: Generic PVWatts underpredicts; exact installed DC size, orientation, logger timing and independent instrument signature are unavailable. Independent signed physical-energy issuance authority, actual project cash receipts and financial returns are not established.

New evidence needed:
- Original array design, panel count and tilt/azimuth
- Instrument custody and verified inverter timestamp convention
- Repeat an independently specified physical model on new unexamined months

### PVDAQ 2020 sensor-conditioned conversion

Not established: A narrow measured-sensor-conditioned one-week pass is not independent weather forecasting, signed energy export or cashflow. Independent signed physical-energy issuance authority, actual project cash receipts and financial returns are not established.

New evidence needed:
- External non-site weather with precommitted season holdout
- Other documented installation and measured output
- Authenticated metering rights before issuance

### PVDAQ 2020 weather-only season holdout

Not established: Primary frozen September energy bias exceeds the precommitted 15% screening threshold. Independent signed physical-energy issuance authority, actual project cash receipts and financial returns are not established.

New evidence needed:
- Different untouched season or second physical site
- Independently justified irradiance transposition/temperature inputs
- Prospective weather forecast evaluation (ERA5 is retrospective)

## Reproduction boundary

Rebuild these assessments by running: node scripts/e7_external_assessment.mjs --case all --out dist/research/e7
The E6c-E6f original source hashes and Policy Lab decisions are checked by their original adapters. Re-run the historical Python physical models separately from their research scripts.

Model reproducibility does not establish actual source truth, meter signatures, economic profitability or legal issuance rights.
