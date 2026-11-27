# E13 — Two-source interval reconciliation, without source attestation

**Research-only review branch. Outside human validation is still paused. No outreach, paying customers, signed meters or production issuance.**

## Actual product behavior

Inside `#check` → **Check my CSV** → choose **Compare TWO sources: inverter AC vs utility export (E13)**.

Supply:
1. An hourly Huawei-style inverter AC CSV, using local naive `datetime_local`, `active_power_kw`, `daily_energy_kwh`, `cumulative_energy_kwh`, with an explicit single fixed UTC offset.
2. A utility directional import/export CSV with explicit `window_start`, `window_end`, `flow_direction` and `energy_wh` (Wh, not kWh); export direction must exist in each supplied window.
3. A **user-declared** plant/inverter nameplate limit, and an explicit assumption that both datasets refer to the same physical installation and that no other generator/storage contributes to export.

The declaration is not authenticated. Different meters, site ownership, export channels, contractual rights and actual site topology are NOT proven by this interface.

The E13 engine calls the *existing* E12 inverter and E12 utility assessments and examines normalized windows. Inverter generation and utility export remain **different measured quantities**. Match exactly in UTC by start and end, not filename, row position or local timezone string. It never fills missing intervals with zeros, silently tolerates duplicate direction, or counts surplus on behalf of a missing file.

Results:
- `INCOMPLETE_TIME_ALIGNMENT`: missing/unmatched utility/inverter interval windows. No clean pairing asserted.
- `PV_ONLY_BALANCE_CONFLICT`: declared export exceeds gross inverter generation by more than max(0.05 kWh, 5% of inverter production) under a **PV-only/no-storage assumption**. This is a discrepancy, **not a fraud finding**; storage, energy import, auxiliary generation, time conventions and measurement errors may explain it.
- `CONSISTENT_WITH_SCREEN_ONLY`: windows align and simple excess-export screen is clear. **This is NOT independently corroborated electricity.**

The original E12 Policy Lab decision/receipt IDs are preserved separately for each source. The reconciliation is **not a combined policy adjudication** and cannot promote L0. Inverter-only positive generation still has zero eligible surplus; unverified utility exports may admit only in the permissive OPEN *research simulation*.

Each result has SHA-256 source fingerprinting (original inverter, native utility and normalized utility) and a deterministic reconciliation digest. Users can download a readable Markdown brief or JSON. Raw files are never uploaded to Policy Lab, and JSON hides the per-hour derived checks by default; an explicit opt-in can include them.

## Reproducible demonstration (not independent)

The canonical demonstration uses *real published* Site A inverter readings pinned by E12 (`6c701cc3…`, 48 hourly records June 10–11, 2025) paired with **fabricated** utility export = 70% of inverter AC power. The supposed “utility meter” is labeled `FICTIONAL-METER-NOT-UTILITY`. Its entire 96-row import/export dataset is derived from the inverter file, so agreement is **circular** and NOT independent validation or an actual utility reading.

Local commands:

```sh
python3 scripts/e13_generate_fictional_utility.py
npm run research:reconcile:demo
npm run research:reconcile:test
npm run research:product:package
```

The demo writes ignored outputs under `dist/research/e13/`: `reconciliation.json`, `reconciliation.md` and a source-classification text file. The starter ZIP includes a **clearly labeled** synthetic matched companion and this method guide.

## Verification and limitations

Precommitted adversarial checks include: falsely asserted same site; absent files; naive/missing UTC offset; mismatched time windows; extra utility readings; export-over-production under PV-only assumptions; mixed/mislabeled direction; duplicate exports; incorrect Wh-to-kWh; input capacity failure; deterministic hashes and raw-row privacy.

There is no authenticated source-pair binding, independent utility-statement download, model-independent correlation, source rights validation, customer demand, regulatory approval or grid-export certificate. Accurate time alignment cannot distinguish genuine utility independence from copied data. The original E6f unseen-weather model failure remains unchanged.

**Next technically meaningful step** is a source-pinned independently published and time-matched *utility export* from the SAME documented site, if one exists, or an authorized signed site export under a separate permission/custody workflow. Do not silently substitute unrelated national generation or a synthetic companion.
