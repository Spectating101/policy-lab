# E5g — EEG 2025 original movement data: annual entitlements versus bank cash dates

**Original 2025 four-region movement records verified against the official annual 2025 EEG support categories. The records do NOT supply bank-payment posting dates; this does NOT close E5f’s €723.70 million cash/entitlement reconciliation gap.**

The four transmission-system operators published multi-file ZIP packages of per-installation/remuneration EEG support rows with market-form code, support category, qualifying energy, paid support amount, amount received, and month. Their publisher specifically defines the month as the reference month of the annual market-premium entitlement when available, with zero meaning annual/unassigned. The TransnetBW raw source also has genuinely blank months, which E5g retains as an *additional* unassigned category (not silently recoded to zero).

## Four-TSO original source aggregate

| TSO | Published movement records | Form 2 movement premiums (€) | Official annual premium (€) | Difference (€) | Publisher input QA |
|---|---:|---:|---:|---:|---|
| 50Hertz | 1,400,862 | 2,230,499,119.13 | 2,230,499,119.13 | 0.00 | No undeclared fields |
| Amprion | 2,626,635 | 1,183,124,686.80 | 1,183,124,672.81 | 13.99 | 1 rows have undeclared trailing values |
| TenneT | 3,791,801 | 4,163,332,421.17 | 4,163,332,421.17 | 0.00 | No undeclared fields |
| TransnetBW | 1,499,225 | 555,361,727.34 | 555,361,727.34 | 0.00 | No undeclared fields |

Total source rows streamed: **9,318,523**. This aggregate verification does not distribute individual installation IDs or the underlying publisher CSVs.

The published source categories have five marketing forms: (1) feed-in remuneration, (2) floating market premium, (3) tenant solar, (4) fallback remuneration, and (5) other. **Form 2 annual totals are compared against the original 2025 official XLSX operator summary column C**, not against December bank outgoing cash. Differences in source values must remain visible; form 1 cannot be naively equated with all annual feed-in remuneration without inspecting qualifying fallback/other categories.

## Financial reconciliation status

- **Confirmed:** original 2025 support/entitlement data are independently aggregated by operator and market form, including negative and fractional energy/receipt entries, and compared with the later 2025 annual operator source.
- **Confirmed:** a month code of 0 means no month-specific market-premium assignment according to the publisher; a genuinely blank month is separately preserved as UNASSIGNED_BLANK.
- **NOT confirmed:** transfer posting date, payer bank statement ID, date of annual true-up under EnFG, or same-payment identity with the original December 2025 account.
- **NOT confirmed:** individual beneficiary receipt, German federal budget tax incidence, retail tariff pass-through, R4 project financial returns, policy additionality or causal social welfare.
- **Unmatched across E5f cash versus recipient statements:** €723,698,918.39. This amount remains fully UNALLOCATED; it must not be reported as fraud, savings or unexplained subsidy beneficiaries.

## Reproduction and original primary sources

Official source listing: https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen/EEG-Bewegungsdaten
The four original ZIPs and source XLSX are pinned by SHA-256 in the source registry; source raw records are **not** mirrored to this repository. Original files contain site/system identifiers, which are discarded from committed derived outputs. The four archives use nonidentical headers, some extra declared network-operator columns, optional blank/zero months, and euro payment precision beyond two decimals. The parser uses original numeric precision of 0.000001 EUR and 0.001 kWh.

    python3 scripts/renewables_eeg_movement_e5g.py --dir=/path/to/four-original-zips --xlsx=/path/to/2025-original-eeg.xlsx --out=/tmp/reproduce_e5g.json

    npm run research:europe:eeg-movement
    npm run research:europe:eeg-movement-test

The offline Node validator checks all source fingerprints, market-form codes, per-TSO per-month totals, official 2025 TSO premiums and E5f non-claims. Re-running does not imply access to the operators’ nonpublic bank transfer journals. There is no new production claim or policy efficiency inference.

Next gate: obtain **payment-date/counterparty-linked true-up records** from operators or statutory account reconciliations that identify the difference between actual 2025 EEG cash outlays and subsequently established support entitlements, before moving toward final customer incidence.
