# Try the Policy Lab example in 15 minutes

For analysts screening solar generation files before human review. This v0.1
research candidate runs locally with no signup or upload. It does not certify
meters, prove fraud, or authorize payment.

## What this screen catches and what it misses

Read these limits before relying on a result. In
#174, deliberately
altered copies of two real observation files were screened individually:
PVDAQ-2107 (October 2023, 2,976 readings at 15-minute cadence) and PVDAQ-4901
(September 2017, 43,149 readings at one-minute cadence). The
measured table
(source checkout: `docs/planted-faults/README.md`) records these results with
the checks and thresholds unchanged:

| Planted fault | Size on 2107 | Size on 4901 | Observed result on both bases |
| --- | --- | --- | --- |
| Copied day | Oct 1 profile copied to Oct 2; 96 intervals replaced, 46 numeric changes | Sep 4 profile copied to Sep 9; 1,440 intervals replaced, 768 numeric changes | **Caught:** REPEATED_DAYS |
| Positive stuck meter, 2 hours | Oct 1, 08:00–10:00; 8 readings frozen at the first observed value | Sep 4, 06:37–08:37; 120 readings frozen at the first observed value | **Caught:** DAYLIGHT_FLATLINE |
| Positive stuck meter, 6 hours | Oct 1, 08:00–14:00; 24 readings frozen at the same seed | Sep 4, 06:37–12:37; 360 readings frozen at the same seed | **Caught:** DAYLIGHT_FLATLINE |
| Clock shifted 30 minutes late | All 2,976 timestamps shifted by +30 minutes; energy and edge rows retained | All 43,149 timestamps shifted by +30 minutes; energy and 51 gaps retained | **Missed** |
| Clock shifted 60 minutes late | All 2,976 timestamps shifted by +60 minutes; energy and edge rows retained | All 43,149 timestamps shifted by +60 minutes; energy and 51 gaps retained | **Missed** |
| Output reduced by 50% for five days | Oct 1–5; 480 intervals, 237 positive values halved; zeros stay zero | Sep 1–5; 7,189 observed intervals, 3,587 positive values halved; 11 absent intervals stay absent | **Missed** |

Here, **caught** means a new data finding relative to that base's unmodified
control. The 2107 control had no data findings; 4901 already had a completeness
finding for 51 missing intervals, which persisted and never counted as a catch.
All controls and plants had overall HOLD. These are planted changes on two
selected bases, not confirmed field faults or an estimate of sensitivity. They
do not establish detection performance on another file. The absence of a
finding does not establish a healthy meter.

The independent stack review's synthetic bad-PASS cases now HOLD:

| Review case | Submitted change | Before | After |
| --- | --- | --- | --- |
| M1, L1.b / L1.c / L1.f | SYNTH-03 reports 1.8× energy; neighbours replace night zeros with negatives/placeholders or omit them | Inflated site PASS | HOLD: only 0 / 5 / 0 complete neighbours remain, below the unchanged 10-peer requirement |
| M2, C5.c | One 5 kW site reports 25 kWh in half an hour | Site PASS | HOLD: CAPACITY_BOUND |
| M2, C5.d | Every example value ×1000 (Wh supplied as kWh) | 10 PASS / 2 HOLD | 0 PASS / 12 HOLD: every site exceeds CAPACITY_BOUND |
| S1, L3.f | One extra trailing NaN outside the fleet's median period | PASS with DATA_READINGS finding | HOLD with DATA_READINGS finding |

Peer yield now divides energy within the screening period by that period's
span on each site's interval lattice, including missing intervals, and uses
only neighbours whose DATA_COMPLETENESS passed. CAPACITY_BOUND holds any
reading above `capacity_kw × interval hours × 1.5`. The named
`DC_AC_CAPACITY_MARGIN = 1.5` is a fixed DC/AC ratio margin, shown as
`dc_ac_capacity_margin` in `threshold_review`; it is a conservative screening
choice, not a measured equipment limit. At 5 kW and 30 minutes the limit is
3.75 kWh. Check units, capacity metadata and source readings when it holds.
Any DATA_READINGS finding now forces HOLD, including outside the common period.
Existing thresholds and the night-output allowance are unchanged; these fixes
do not supply missing observations. The bundled example remains **10 PASS /
2 HOLD**. These controlled regressions do not measure real-site performance.

Two review limits remain: **S2, partial days not compared** by REPEATED_DAYS,
so copied output on a partial first/last local day can pass that check;
**S3, a missing last day can pass when most files omit it**, because their
median end shortens the screening period. There is no declared-period option.
The completeness guarantee applies inside the inferred period only.

**A single-site run always has overall HOLD today**, even with no data finding:
PEER_YIELD needs **10 other eligible sites in the same one-degree cell**;
only neighbours with passing DATA_COMPLETENESS are eligible. COPIED_SERIES is
also unavailable for one site. As documented in
#172 and
#173, the separate
summaries distinguish data checks from peer evidence. A clean site in a
scattered fleet can say **Data checks: passed / Peer comparison: not possible**
and still HOLD. A clean single site says **Data checks: no problems found
(5 of 6 run; 1 unavailable)** and **Peer comparison: not possible
(0 of 10 neighbours)**. Neither clears the missing evidence.

`--bounded-gap 0.95` accepts a file with up to 5% of readings missing. The
missing readings are left out of every check, **so a file can omit the very
readings that would have held it**. Do not pay or issue on a pass reached this
way. An opt-in that let sunshine data replace the neighbour comparison was tried
and removed: it passed invented sites at least as often as real ones
([benchmark](research/fabricated_site_benchmark_v1/README.md)).

**Any missing interval inside the screening period holds the site**, even
above the unchanged 95% minimum share. Regular spacing and full period
coverage are required; 95% is not permission to leave gaps. PASS only means
the configured checks found no reason to hold; it is not certification. No
weather check is configured in this CSV screen.

## Install and try the example

Use **Node.js 22+** and npm. Check `node --version` and `npm --version` first;
install Node separately if it is missing or older than 22. This package is
**not on npm**. Obtain `policy-lab-verification-0.1.0-rc.2.tgz` from the person
providing this release candidate. No source checkout is needed to install it.

For maintainers creating that tarball, run this once from the source checkout:

```sh
npm pack ./packages/policy-lab --pack-destination .
```

For analysts, put the tarball in a working directory outside any existing npm
project, open a terminal there, then run:

```sh
mkdir policy-lab-trial
cd policy-lab-trial
npm init -y
npm install --offline --ignore-scripts ../policy-lab-verification-0.1.0-rc.2.tgz
npx --no-install policy-lab screen node_modules/policy-lab-verification/dist/demo/example.csv --out example-review.json
```

Expect **10 PASS and 2 HOLD**: planted copied-day and night-output faults.
`npm init -y` makes this an independent npm project. Without it, npm can walk up
to the checkout and try to install the checkout's dependencies, making the
offline install fail. Keep this directory for the commands below.

The JSON report is `example-review.json` in the trial directory. Exit codes:
**0** all PASS; **2** any HOLD, report written; **1** input/command error.
The package is `policy-lab-verification`; its command is `policy-lab`.
Local installation creates `node_modules/.bin/policy-lab`; it does not put a
bare `policy-lab` command on your shell's PATH. Use `npx --no-install policy-lab`
as shown here, or `./node_modules/.bin/policy-lab`. `--no-install` prevents npx
from fetching a different package.
Exit **2** is an expected review result. In a shell with `set -e`, capture it
explicitly so a HOLD does not abort your batch:

```sh
status=0
npx --no-install policy-lab screen my.csv --out review.json || status=$?
case "$status" in 0|2) ;; *) exit "$status" ;; esac
```

The 15 minutes applies to the example. Preparing a provider's export can take
longer and requires its channel and timestamp documentation and a local CSV
editor or conversion tool. The CLI does not convert provider exports; the
optional PVDAQ recipe below shows a separate local conversion for one file.

## Screen your own CSV

```sh
npx --no-install policy-lab screen my.csv --out review.json
```

Accepted headers (energy is per interval, never a cumulative meter total):

- Long energy: `timestamp,site,kwh`
- Long average power: `timestamp,site,kw,interval_minutes`
- Wide energy: `timestamp,ROOF-A,ROOF-B`

Wide values default to kWh. For wide kW use `--unit kw --interval-minutes 30`.
Long kW also accepts `--interval-minutes 30` instead of an interval column.
Power must be the interval average, not an instantaneous sample. Convert W to
kW by dividing by 1000, or Wh to kWh by dividing by 1000, only if those are the
published units. Do not apply a provider's raw-sensor scale again to values
already exported in engineering units.

Supply declared `lat,lon,capacity_kw,utc_offset_hours` columns in long tables,
or shared options **only when these values apply to every site**:

```sh
npx --no-install policy-lab screen my.csv --lat -33.86 --lon 151.2 --capacity-kw 5 --utc-offset-hours 10
```

Columns override options. Missing context holds the whole run without running
checks. Use interval **start** times like `2026-06-01T00:00:00+10:00` or with `Z`,
at least two readings per site, regular intervals dividing a day, several full
local days, and matching periods. Rows can be unsorted.

Prepare a new CSV, keeping the original export:

1. Identify one AC generation channel and its units, aggregation and interval
   alignment from the provider's metadata. Do not use DC power, cumulative
   energy, daily maximum power, or a mean over only the observations present as
   if it were an average over an entire day. Do not add a whole-system meter to
   its inverters. If the channel's meaning is unresolved, stop and record it.
2. Keep only the accepted columns listed here. The importer does not rename
   provider columns or ignore extra columns in a long table. Map the chosen
   interval energy to `kwh`, or average power in kW to `kw` with its actual
   `interval_minutes`. Add a stable `site` identifier.
3. Turn the provider's times into ISO 8601 **interval starts** with an explicit
   offset. For documented end-labelled readings, subtract the interval length;
   for centred readings, subtract half. Do not infer alignment or timezone from
   the computer's timezone. Resolve IANA zones such as `America/Chicago` for the
   date, then supply the numeric offset (January is `-6` there). A numeric zone
   code in a provider's export may use a different sign convention.
4. Repeat `lat,lon,capacity_kw,utc_offset_hours` for each row in a long fleet
   file. Capacity is the declared nameplate capacity in kW. Use a period with a
   fixed offset per site; split at daylight-saving changes. Compare matching
   periods. Completeness maps the fleet's median UTC start and end to the nearest
   boundary on each site's interval lattice (ties go later). Complete local
   months in different zones are counted on their own daily boundaries; observed
   timestamps and energy stay unchanged. Missing whole intervals inside that
   inferred period still HOLD. If most files omit the last day, it can fall
   outside the median period and pass (S3); verify the intended dates separately.
5. Preserve measured zeros, decimal precision and bad cells in the mapped file.
   Blank, NaN/non-numeric, non-finite and negative energy cells (including
   placeholders such as `-1000000.0`) are treated as **missing for that site**,
   never used as energy or replaced by measured zeros. The report names the
   count and physical CSV rows (header = row 1) in `DATA_READINGS` under
   `findings`; `input.sites[].intake` retains the row lists and original cadence
   and time span. Keep the mapping back to source rows. A bad cell in one site
   does not stop the other sites from being screened. Any DATA_READINGS finding
   forces that site's HOLD, even outside the common period. Incomplete sites
   are excluded from peer yield, so their neighbours may HOLD for too few peers.

Small negative readings, including night inverter standby, also remain
**missing**, with a separate “possible inverter standby” message. The named
`SMALL_NEGATIVE_POWER_TOLERANCE_KW = 0.05` labels negative average power from
−0.05 kW through values below zero, inclusive at −0.05; larger negatives are
unusable without that label. For kWh input the comparison uses average power
over the original timestamp interval. This 50 W boundary is a conservative
reporting category covering the −0.05 kW standby example, **not a calibrated
physical allowance**: the May PVDAQ cohort's negatives are all −1,000,000 kW,
so it provides no standby distribution. A negative AC/net-export measurement
does not establish zero generation. We therefore do not clamp it, assume it
occurred at night, or subtract it from positive production. Resolve the channel
meaning before relying on it. Both sides of the boundary are tested.

The existing completeness check runs on usable readings at the original cadence
and span, including missing leading/trailing cells. Its **0.95 (95%) minimum
share is unchanged, and any missing interval inside the screening period holds
the site**, even above that share. Regular spacing and full period coverage
are required; the minimum share is not permission to leave gaps.
The added capacity bound does not loosen any existing screen threshold.
If fewer than two usable readings remain,
the site HOLDs with a clear reason and unavailable checks; a file with no usable
energy never passes. A zero total for such a site means an empty observed sum,
not evidence of measured zero generation. At least two source timestamps per
site are still needed to establish cadence; a shorter file can be refused.

Use subdaily data with observed night intervals for a useful screen (for example
15- or 30-minute data). Daily kWh totals parse, but **always HOLD on NIGHT_OUTPUT**
at ordinary solar sites because no interval lies wholly in darkness. Daily
totals also cannot reveal subdaily gaps, stuck meters or clock shifts. Equal
daily totals alone do not establish a copied day: REPEATED_DAYS reports evidence
unavailable for every one-interval-per-day file. Do not split a daily total
into invented subdaily readings. The source-checkout research records
`docs/PVDAQ_TRIAL.md` and `docs/PVDAQ_SUBDAILY_TRIAL.md` describe daily and native
five-minute trials. Those records and real source data are not bundled in the
tarball; the optional recipe below works without them or a source checkout.
Retain unresolved negative source values so the importer can report them as
missing with row lineage. The subdaily intake rerun produces **20 HOLD, 0 PASS**:
about 42% of intervals are still missing. Fixing intake supplies no missing
measurements. An input ERROR is not a HOLD report.

Structural errors name the row and column; the header is row 1. Missing columns,
unparseable timestamps, malformed rows and duplicate times can still refuse
the file; correct the named field and rerun. Unusable energy cells are per-site
data findings, not fleet-wide input errors. Use decimal points;
quoted commas/doubled quotes work, multiline cells do not. Omit absent readings
rather than inventing zeros; missing readings can trigger HOLD.

## Read results, or use the demo

The capacity bound (`CAPACITY_BOUND`) holds any reading above declared kW ×
interval hours × the fixed DC/AC margin 1.5. An excessive interval HOLDs even
when its daily total looks normal beside peers. The equipment declaration
remains unauthenticated; no peer, weather or completeness threshold was relaxed.

**PASS:** checks that ran found no reason to hold. **HOLD:** review the reasons
and source file; missing required evidence still holds. The overall verdict has
the same meaning. Each site now also has two separate summaries in the CLI,
JSON and offline report page:

- **Data checks: passed (6 of 6 run)** means all configured data checks ran and
  found no problem. These cover completeness, the capacity bound, daytime
  flatline, repeated days,
  night output and copied series; calibrated weather is counted if it runs.
  Peer yield is reported separately. Unusable input cells are data findings too.
- **Peer comparison: not possible (0 of 10 neighbours)** means the required
  local comparison cannot be made. It is an evidence limit, not a data fault.

A clean site in a scattered fleet can show both of those lines and still have
overall **HOLD**. With just one site, copied-series comparison is unavailable
too, so a clean export instead shows **Data checks: no problems found (5 of 6
run; 1 unavailable)**, alongside the same peer message. This is useful evidence
about the checks that ran; it does not clear the missing checks, certify a
healthy meter or authorize payment. An unavailable night or repeated-day check
also prevents the data summary from saying all checks passed. If no checks ran
because context is missing, it says **Data checks: not run**.

JSON adds `data_checks` (outcome, passed/run/total counts and unavailable check
IDs), `peer_comparison` (outcome, neighbours and required count), and `evidence`
(whether required checks had enough evidence to run). These describe configured
screening evidence only, not independent proof of physical health. The existing
overall `status` remains authoritative for HOLD/PASS consumers.

CLI and demo details still separate **Data problem found** from
**Evidence unavailable** and **Checks not run**.
A data problem is a screening finding needing review, not proof of a physical
fault. JSON puts findings in `findings`, unavailable evidence in `not_checked`
(and `could_not_check: true` on the check), and unconfigured checks in `not_run`.
The combined `reasons` list remains available. Night, peer, repeated-profile
and copy evidence can all be unavailable without a data fault being found.
Peer yield needs **10 other sites in the same
one-degree cell with passing DATA_COMPLETENESS**, so at least eleven eligible
sites including the target are
needed for each peer comparison; small fleets can all HOLD. An isolated per-system run always
HOLDs on peer evidence and copied-series comparison, even with a clean file.
Use it to isolate input errors and inspect individual checks, then screen the
whole fleet together. A fleet of 20 scattered systems still may have no eligible
peer groups. Copy comparison needs at least 48 shared productive readings (a
smaller comparison is possible beside an incomplete file); a month of daily
totals is insufficient when both files are complete. The incomplete-file
fallback still needs 12 shared productive readings. Fixing completeness can
therefore turn a previous fallback copy match into unavailable evidence; no
copy threshold is relaxed. A match says “Identical series: check whether these
are the same installation.” It does not establish fabrication. Weather yield
does not run here.

The flatline check compares parsed interval energy by exact numeric equality,
without rounding to 1 Wh. Preserve the source decimals when preparing kW or kWh
input. The minimum remains **six consecutive productive daytime readings**:
six minutes at one-minute cadence, thirty at five-minute cadence and ninety at
fifteen-minute cadence. It is a review heuristic, including possible legitimate
clipping, not proof of a frozen meter. A duration-based minimum is a future
proposal requiring calibration; it is not implemented here.

From the trial directory, open
`node_modules/policy-lab-verification/dist/demo/index.html` directly in a browser
(source checkout: `packages/policy-lab/demo/index.html`). No server or build
needed. It starts with fictional data;
drop your CSV, supply context if needed, and download the JSON report.

**Known limits:** the benchmark missed **1.25× inflation**; PASS can include
inflated energy. Australian benchmark thresholds may not transfer to your fleet.
Source lies, declared capacity, scaled copies and shortened periods can evade
checks. One very short neighbour can hold all sites. The UTC offset is fixed:
split data at daylight-saving changes.
**S2:** REPEATED_DAYS compares only whole local days; productive partial days
are not compared, so a copy on a partial day can be missed. **S3:** a missing
last day can pass when most files miss it, because the median screening period
shrinks. Check expected dates independently; the screen has no period override.

**Report a problem:** use [Policy Lab issues](https://github.com/Spectating101/policy-lab/issues).
Include version, command, expected result, error and a tiny synthetic CSV that
reproduces it. Remove household data, site identifiers and private information.

## Optional: prepare one real five-minute public file

This recipe uses **Python 3.9+ with the system IANA timezone database** and an
internet connection for public downloads. Python is only a local conversion
tool here; the installed screen itself needs only Node. Run from the trial
directory after the bundled example. It writes `metadata.json`, `source.csv`
and `my.csv`; use a new directory if those names already contain your work.

PVDAQ-14522 is the first nonnegative file listed in the subdaily trial. This
is an installation example selected for supported input, not an independent
sample or a completed fleet validation. The publisher's
[metadata](https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv/system_metadata/14522_system_metadata.json)
declares one average AC power channel in kW, left-aligned readings and
`America/Los_Angeles`. The [publisher dictionary](https://raw.githubusercontent.com/openEDI/documentation/main/pvdaq.md)
defines `measured_on` as local instrument time, `L` as interval start and
system power as DC nameplate kW. May 2019 resolves to UTC−7 throughout.
This retains the documented time interpretation; it does not resolve the
trial's source-clock concern.

```sh
python3 - <<'PY'
import csv
import io
import json
from datetime import datetime
from pathlib import Path
from urllib.request import urlopen
from zoneinfo import ZoneInfo

base = "https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv/"
sources = {
    "metadata.json": base + "system_metadata/14522_system_metadata.json",
    "source.csv": base + "pvdata/system_id=14522/year=2019/14522_ac_20190101_20190620_corrected.csv",
}
for name, url in sources.items():
    with urlopen(url, timeout=45) as response:
        Path(name).write_bytes(response.read())
meta = json.loads(Path("metadata.json").read_text())
channel = "ac_power_inv_30210"
metric = meta["Metrics"][channel]
assert metric["common_name"] == "AC power"
assert metric["units"] == "kW" and metric["aggregation_type"] == "avg"
inverter = next(i for i in meta["Inverters"].values()
                if str(i["inverter_id"]) == str(metric["source_id"]))
assert inverter["time_interval"] == "L"
zone = ZoneInfo(meta["System"]["timezone_code"])
rows = []
for row in csv.DictReader(io.StringIO(Path("source.csv").read_text())):
    if not row["measured_on"].startswith("2019-05"):
        continue
    stamp = datetime.fromisoformat(row["measured_on"]).replace(tzinfo=zone)
    offset = stamp.utcoffset().total_seconds() / 3600
    assert offset == -7
    rows.append([stamp.isoformat(), "PVDAQ-14522", row[channel], 5,
                 meta["Site"]["latitude"], meta["Site"]["longitude"],
                 meta["System"]["power"], offset])
with Path("my.csv").open("w", newline="") as handle:
    writer = csv.writer(handle)
    writer.writerow(["timestamp", "site", "kw", "interval_minutes", "lat", "lon",
                     "capacity_kw", "utc_offset_hours"])
    writer.writerows(rows)
print(f"Wrote {len(rows)} five-minute readings to my.csv")
PY
npx --no-install policy-lab screen my.csv --out review.json
```

The documented source gives **5,110 readings and one HOLD**, exit **2**, with
`review.json` written. It has 3,818 absent intervals and an unresolved night
output finding. Peer and copied-series evidence are unavailable for one site;
no weather check runs. This does not clear the source for use or prove a
physical fault. The recipe preserves raw kW strings, observed zeros and gaps;
it does not rescale values, fill intervals, shift clocks or remove negatives.
This file has no empty May AC cells. For other exports, retain empty and
negative cells and their source-row mapping; review the resulting per-site
missing-reading findings and completeness HOLDs.
