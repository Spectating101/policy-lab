# E5g — 2025 German EEG movement data and cash-timing evidence gate

**Result:** 9,318,523 original movement records from all four German transmission-system operators were streamed, source-hashed and aggregated to compare recipient-year support amounts against the published 2025 annual accounts. **Bank transfer dates are not disclosed, so E5f's €723,698,918.39 accounting difference is still unmatched.**

## Empirical result

| Operator | Original rows | 2025 movement market-premium € | Official annual market-premium € | Difference |
|---|---:|---:|---:|---:|
| 50Hertz | 1,400,862 | 2,230,499,119.13 | 2,230,499,119.13 | 0.00 |
| Amprion | 2,626,635 | 1,183,124,686.80 | 1,183,124,672.81 | **+13.99** |
| TenneT | 3,791,801 | 4,163,332,421.17 | 4,163,332,421.17 | 0.00 |
| TransnetBW | 1,499,225 | 555,361,727.34 | 555,361,727.34 | 0.00 |

The original annual XLSX source cells were read independently, and each 2025 movement archive was aggregated by its marketing-form code 2. Three regions agree exactly; the **Amprion €13.99 difference** is retained as an explicit discrepancy rather than discarded by rounding.

## Material data-quality findings

The [original 2025 EEG movement-data publisher page](https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen/EEG-Bewegungsdaten) defines the *Monat* field as the reference month of market-premium eligibility, not a dated cash remittance. A zero denotes a year-based/unassigned premium; **1,016,002 TransnetBW records have genuinely blank month fields**, which are preserved separately as UNASSIGNED_BLANK, not recoded to month zero.

The four publisher ZIPs contain unequal file counts and inconsistent original headers. TenneT has extra named network-operator columns, TransnetBW uses different spellings for some headings, and Amprion publishes 14 CSV members, one with a redundant trailing unnamed field. German comma-decimal energy values require 0.001 kWh precision; reported monetary amounts have up to six decimal places and are not pre-rounded to cents. Some Amprion source metadata contains invalid UTF-8 bytes; the source identifiers are never exported. The parser records numerical aggregates only.

The data provide market form, remuneration category, recipient-year electricity and EEG payment/income totals. They **do not disclose source bank transaction IDs, actual posting dates, verified recipient bank statements, federal budget tax incidence or final customer electricity bills**. Code 1 alone cannot be equated with every official feed-in entitlement or net fiscal support; category-specific corrections and other marketing forms require their own accounting treatment.

The later September 2026 EEG account statement independently repeats the audited December 2025 EEG account balance correction of +€680,947.78 to €1,540,002,991.72. That supports E5e's prior audited cash balance, but still does not identify the remaining €723.70 million cash-to-entitlement difference.

## Source provenance and reproducibility

- Original 2025 TSO ZIP source URLs, SHA-256s and member counts: docs/research/data/europe_de_2025_eeg_movement_e5g_registry.json
- Streaming source importer: scripts/renewables_eeg_movement_e5g.py
- Offline integrity validator: scripts/lib/renewables_eeg_movement_e5g.mjs
- Offline report runner: scripts/renewables_eeg_movement_e5g.mjs
- Evidence summary and table: docs/research/data/europe_de_2025_eeg_movement_e5g_outputs/
- Regression/tamper tests: test-node/renewables_eeg_movement_e5g.test.js

Only source-linked, per-TSO/per-marketing-form/monthly summary data are committed. **No raw original ZIPs or installation identifiers are committed**, and no commercial reuse/license certification is asserted. To rerun source extraction, download the four official ZIPs from the operator's publication to files named 50Hertz.zip, Amprion.zip, TenneT.zip, TransnetBW.zip, and provide the previously source-pinned annual XLSX:

    python3 scripts/renewables_eeg_movement_e5g.py --dir=/path/to/TSO-zips --xlsx=/path/to/original-annual-2025.xlsx --out=/tmp/verified-movements.json

Then run the CI-safe offline checks under Node 22:

    npm run research:europe:eeg-movement
    npm run research:europe:eeg-movement-test

**STOP rule:** The €723,698,918.39 unmatched difference is not proof of unrecorded subsidies, fraud, solar-only taxpayer cost or savings. E5h would require dated TSO–DSO true-up payments, counterparty bank postings and an account-category bridge, not more annual eligibility records alone. This work changes no canonical Policy Lab R1–R4 claims and merges or deploys nothing.
