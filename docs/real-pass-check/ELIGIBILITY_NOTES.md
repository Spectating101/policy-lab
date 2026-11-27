# Acquisition clarifications, before screening

No real-data CLI screen has run at this point. The selection commit is
`2244dcb`; the executable baseline is `592ff5340c83d265eb709dd958d267db94a24d9e`.

The regular research JSON files omit Metrics. Per-system parquet metric
dictionaries supply the AC channel's units, aggregation and standard name.
Fourteen NREL-named IDs have blank inverter alignment; they are excluded
rather than assigned an interval start. NIST's sole inverter has documented
left alignment. Its parquet time pairs independently verify the numeric
timezone code's sign: February 2018 UTC minus local is five hours.

The initial February NIST availability probe counted finite negative values.
Inspection found -999 kW for a 242.5 kW system, and -99.9 kW for a 73.7 kW
system. Those cannot be counted as observed generation simply because they
parse as numbers. Availability excludes unresolved negative placeholders and
negative magnitudes above declared nameplate, while retaining those cells
unchanged in every prepared diagnostic input. This is an eligibility safeguard,
not a changed product check/threshold or a claim that all remaining negatives
are healthy. Ordinary signed negative AC measurements still count as present;
their nonnegative usability is reported separately. The NIST month search
therefore continues prospectively through the fixed twelve-month order until
all three qualify or the budget is exhausted. Keep the initial probes in the
inspection ledger; do not screen a rejected month as the selected cohort.

SAS CSVs explicitly name their timestamp `utc_measured_on`; attach UTC, resolve
US/Eastern for the date, and subtract the documented right-aligned five-minute
interval. Do not attach the local zone to an explicitly UTC source column.
Solar Data Bounty 2107 and 9068 have identifiable average-AC whole-system meter
channels. Other prize data include instantaneous (`sample`) AC measurements
and an unresolved meter alignment; they are not substituted for averages.

Each family can supply fewer than ten: all qualifying systems in the best
inspected common month are retained, with matched periods screened separately.
The combined denominator counts distinct system IDs across these fleets, never
different months of the same installation as different systems. Full source
families and exclusions will be enumerated in the report. No assertion of a
globally exhaustive search or independent physical health follows.
