# Browser Evidence Check — CSV contract

One **single PV plant/site and meter channel** per assessment; 2–10,000 intervals, at most 2 MB.

Columns: `window_start` and `window_end` (ISO-8601, with `Z` or explicit offset), plus **either** `export_kwh` or **both** `generation_kwh` and `site_load_kwh`. Optional `meter_id`, `site_id`, `quality_score`, `curtailed_kwh`, `cumulative_kwh`.

All energy figures are **kWh during that row's interval**—not kW, MW, Wh, daily totals or cumulative counter values. Values must be numeric, finite and nonnegative. Windows must not overlap. Source identity cannot silently switch. Missing fields, alias collisions, contradictory generation/export and gross physical implausibility are rejected (E10).

Declare a plant's nameplate **kW** separately. The rough E10 screen tests generation/export against capacity kW × interval hours × 1.10; **this does not verify that your declaration or source is genuine**. Battery/storage, grid imports and multi-meter aggregation need specialized evidence models.

Any extra `signature`/`assurance`/`operator_signed` columns remain untrusted. Self-uploaded CSV is L0; permissive OPEN simulated admission cannot authorize real issuance or cashflow.

**Do not import national-grid MW data** such as `real-grid-context.csv` into the single-site energy checker as if it were a 5 kW plant.