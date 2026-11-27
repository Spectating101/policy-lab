# Fleet screen example

**Synthetic data.** Fourteen invented solar sites near Sydney, seven days of half-hourly output each. Four have a planted problem:

| Site | Planted problem | Expected hold |
|---|---|---|
| SITE-04 | day 3 is a copy of day 2 | repeated days |
| SITE-07 | 0.15 kWh every half hour from midnight to 03:00 | night output |
| SITE-10 | the readings of SITE-02, claimed as its own | copied series (SITE-02 is held too: a person decides which one is real) |
| SITE-13 | every reading raised 80% | output per kW far above its neighbours |

Run it:

```sh
node scripts/policy_lab_fleet_screen.mjs --sites docs/examples/fleet_screen/sites.csv --out dist/fleet-screen-demo
```

It writes `SCREEN_REPORT.md` (plain-language holds), `screen.csv` (one row per site) and `screen.json` (every check's metric and threshold).

The command exits `0` when no site is held, `2` when at least one site is held (the reports are still written) and `1` when the screen could not run. This example exits `2`, because it holds five sites.

**A check that could not be checked holds the site.** If a check had nothing to examine (no reading wholly at night, fewer than 10 neighbours, fewer than two productive days to compare, fewer than 48 readings with output shared with another site), the site is held and the check is named in the `could_not_check` column of `screen.csv`, in the report and in the summary line. Daily totals therefore clear no site. When one of two files is incomplete, the pair is compared on the readings they share (at least 12 with output), so an exact copy beside its own cut-short original is still held; with fewer, the comparison could not be checked and holds the site. This errs on the safe side and can hold a whole run: one neighbour too short to compare holds **every** site it was paired with. On the example fleet, adding an honest site (SITE-05's readings with jitter, not a copy) as SITE-98 with only 5 night readings holds all 15 sites, where before the second-review fixes only SITE-98 was held; with 20 or more of its readings only SITE-98 and the five planted sites are held (review N4.g). Remove or complete such a file and screen again. A check the run was not set up to perform (the weather check without your own calibration) holds nothing, but is named for every site in the `checks_not_run` column.

## Using it on a real fleet

`sites.csv` needs `site_id, lat, lon, capacity_kw, file` and optionally `utc_offset_hours` (used to group readings into local days). Each file needs `window_start` (or `timestamp`) and `generation_kwh`; `window_end` is optional. Every timestamp needs `Z` or a UTC offset such as `+10:00`; a file without one is refused, because the result would depend on the machine's time zone. Screen one period at a time, the same period for every site.

1. **Calibrate on a period you trust:** `--calibrate` writes `thresholds.json` so that about 0.5% of honest site-periods would be held. With fewer than 200 comparisons, the benchmark values below are used as floors, because a small fleet cannot estimate a 0.5% tail.
2. **Screen each new period:** `--thresholds thresholds.json`. Add `--weather fetch` to include the sunshine check (it downloads daily irradiance from NASA POWER for each 1-degree cell; no site data is sent). The weather check runs only with your own calibration, because the right ratio depends on panel tilt and latitude.
3. **Look at every hold before paying or minting.** A hold is a reason to look, not proof of fraud.

Without `--thresholds`, the screen uses thresholds measured on 300 Australian homes (claim-readiness benchmark v2): at most 0.20 kWh per kW of night-time output per month, and at most 1.40 times the neighbours' median output per kW. The peer check needs at least 10 sites in the same 1-degree cell; a site with fewer neighbours is held, not passed. A thresholds file must give numbers for the night and peer thresholds: `null` or a missing value is refused, not treated as "skip this check".

The report prints every threshold this run used (night, peer, weather, minimum peers) beside its default, and warns, in the report, on stderr and in `screen.json` (`threshold_review`), when one is looser than its default by its warning factor or more: 1.5 times for `peer_ratio` (a peer ratio of 3.0 already clears a site producing 80% more than its neighbours), 10 times for the others (a higher night limit, fewer peers required). The report's threshold table shows each factor. A valid but extreme value such as `1e9` switches a check off in effect; the warning makes that visible, it does not refuse the run.

## What it cannot catch

A forged installation date, a site that existed before it was registered, an installer who was never there, or a meter that lies at the source. Those need imagery, registry history, audits or signed meters. Uniform inflation of about 10% also passes these checks; the benchmark shows that only an independent record (a bill or second meter) reliably catches it.

These limits of file-only screening are known and not yet closed:

- **Overstated capacity (M2).** The night and peer checks divide by the declared capacity and only flag the high side. A site that inflates its output and also declares a larger system passes: the +80% site passes once its `capacity_kw` is doubled. Nothing flags a yield too low for the declared size.
- **A copy that is not exact (M4).** Copies are matched reading by reading within 0.0005 kWh. A file copied from another site and scaled by 1%, or shifted in time, is not a copy to this check, and the original passes too. The same holds for a day repeated inside one file: REPEATED_DAYS uses the same 0.0005 kWh match, so a copied day with a single reading changed by 1 Wh passes it (review N5.c; SITE-04 of the example passes with one reading of its repeated day raised by 1 Wh).
- **The period comes from the files (M8).** The screening period is the median first and last reading of the submitted files, not a period the operator sets. If most sites send three days of a month, three days is the period and every three-day file is "complete".
- **Calibration trusts the fleet it calibrates on (M9).** `--calibrate` sets each threshold at the 99.5th percentile of the supplied fleet. Inflated sites in the calibration period raise the thresholds; below 200 comparisons the benchmark floor can only loosen a threshold, never tighten it. Calibrate on a period you trust, and check the threshold table in the report.

## Optional independent-library quality cross-check

Policy Lab now supports a separate, offline PVAnalytics + pvlib adapter. To
activate it, install the libraries in a Python environment and pass
`--qc-python /path/to/python` to `node scripts/policy_lab_fleet_screen.mjs`.
The generated report keeps both engines' findings and checks their input-file
hashes before combining HOLD outcomes. This is **independent software, not
independent meter evidence**. The JavaScript-only path remains the default.

See [EXTERNAL_QC_BRIDGE.md](EXTERNAL_QC_BRIDGE.md) for exact setup, limitations,
benchmarks and reproduction steps.
