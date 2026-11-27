# E12 — Source-aware inverter and utility intake (research only)

**Preview engineering. No human validation/outreach, customers, paid plans, meter certificates, or source-authenticated issuance.**

## Two additional formats inside the existing self-service Evidence Check

The `#check` entry retains the two user paths: a worked example or checking a local file. Within the local checker, users select the source interpretation explicitly:

1. **Single-plant interval kWh** — original E7/E10 generic export or generation+site-load format.
2. **Huawei-style hourly inverter AC power** — `datetime_local`, `active_power_kw`, `daily_energy_kwh`, `cumulative_energy_kwh`. Requires an explicitly chosen **fixed UTC offset**, a declared inverter AC power bound and continuous hourly rows. One hourly average kW multiplied by one hour yields *approximate gross generation*, **not** measured grid export. Counters are same-source corroboration only, and missing nighttime counters remain missing. All three Policy Lab policies BLOCK because there is no observed site load/export or eligible surplus.
3. **Directional utility interval Wh** — `window_start`, `window_end`, `flow_direction` (exact `import` or `export`), `energy_wh`, optional `meter_id`. Requires explicit export rows for every interval, no duplicate direction or mixed meters; converts Wh→kWh before E7. Import is **never** treated as site load or generated solar energy. L0 self-supplied direction **does not** prove a utility's original reading/custody. OPEN may admit a simulated research quantity; PILOT/STRICT block.

This **is not a general SolarEdge/Enphase/Huawei/Green Button ESPI XML importer**. PVOutput exports require explicit distinction between interval and cumulative Wh; Green Button XML requires reading type, direction and multiplier semantics. Those input types are not silently accepted under this CSV contract.

## A real, pinned inverter source

The public <https://github.com/upb-nlp/PV-Generation-Dataset> repository documents two Romanian PV sites with hourly Huawei inverter power and five-minute underlying readings. E12 pinned original Git revision `a26efb4cb001618037602e1df571b5df0cf264e6`, exact Site A 1,997,620-byte hourly CSV SHA-256 `4999bf6c38c679528eaf014c6ba8c8dba76e375d6313f255e8fc49d34f31a749`.

A 48-hour extract for June 10–11, 2025 was reconstructed reproducibly. SHA-256 `6c701cc3286092be03d4c10a1e18578f07733c2d05454b248fc0955994491c2c`. Published timezone is **Europe/Bucharest local naive**; these June hours use `+03:00`, but that offset must not be extrapolated across DST transitions. Original source files are author-released CC BY 4.0, not signed utility meter records. The computed hourly AC generation approximation is **462.8043 kWh**, with a **0.420094 kWh** mean absolute same-source register-delta discrepancy across 32 comparable hourly pairs; 12 hours have incomplete energy counter coverage. This is a format and scope check, not a fresh independent weather holdout or generation certification.

Re-extract from a separately downloaded pinned original:

```sh
python3 scripts/e12_extract_real_inverter.py --source /path/to/site_a_hourly_weather.csv --out /tmp/pinned-excerpt.csv
```

The script refuses original-file byte/sha changes and excerpt drift. The tracked excerpt and embedded browser sample are matched by tests.

## Product handoff

The new forms and real dataset are available from the same `#check` route. Inverter generation-only returns a **blocked** analysis with missing-export reasons; directional utility returns a research-only assessment and portable JSON or Markdown brief. No raw input is automatically sent to a server.

Updated starter package adds source-aware format instructions, the authentic extracted site readings with original source manifest, and a clearly labeled fictional directional utility sample. No new accounts, API integration, payment conversion or customer-contact collection has been implemented.

## What remains not proved

- A user-selected nameplate rating or directional export label can be fabricated.
- The published Huawei hourly series has anonymized physical site identity and no independent meter custody, verified capacity or measured grid-export/load record.
- A utility CSV's claimed `export` column is not authenticated by being parsed, even if the operator chooses `export`.
- DST crossings require splitting records by known fixed UTC offsets; arbitrary naive local clock times are not globally unique.
- The E6f held-out independent-weather failure is unchanged. Normalized source semantics do not repair physical model quality, actual tariffs, energy ownership or realized revenue.
- Product market value, buying decisions, and human adoption are still untested at the user's request.

**Next engineering step:** add further real-source **out-of-sample** site/month data and an actual signed utility/inverter custody boundary; no human reviewer activity.
