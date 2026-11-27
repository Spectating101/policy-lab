# A witness node: what the measured gaps ask for, and what Hardware Splicer produces today

**Result.** The [sun-position study](../solar-position-checks/README.md) leaves a
specific residue that no data-only check recovered. A measurement layer could
cover it with an independently clocked energy count. Hardware Splicer, run on two
witness-node designs, **blocks both** (and blocks its own stock sensor fixtures
the same way), generates only a 13-line blink loop as firmware, and marks both
designs `logical_preview`, not build-ready. So the connection today is a
**requirement Policy Lab can state**, not a design Hardware Splicer can deliver.
No board was built, measured or certified.

**Update.** The shared block is a schematic-export bug that Hardware Splicer draft
PR #352 fixes, together with a mis-catalogued optocoupler and a preview-package
bug found on the way. There, both revised designs pass KiCad ERC and Hardware
Splicer's own checks (`build_trusted`, still `logical_preview` because some
packages use synthetic pads). The DC logger now has
[real firmware](#firmware-for-the-dc-logger) that signs hash-chained records. It
compiles but has not run on a board. See
[the rerun](#rerun-on-hardware-splicers-schematic-pin-policy-branch).

## What the measured gaps require

| Gap left by the screen | Evidence | What a witness would have to provide |
| --- | --- | --- |
| A 30 to 60 minute late clock cannot be told from a west- or east-facing array in one file | Simulated lag up to ±87 min for a legitimate array; absolute rule fails either way | A time source that does not come from the submitter: GNSS time with a battery-backed RTC for holdover, with the source and last sync recorded. The DS3231 is rated ±2 ppm from 0 to 40 °C, about 63 s per year ([Adafruit](https://learn.adafruit.com/adafruit-ds3231-precision-rtc-breakout/overview), [Mbed component page](https://os.mbed.com/components/DS3231/)) |
| Uniform over-reporting below about 25%, and capacity-consistent scaling | Best-case clear-sky headroom 25 to 57%; the ×1000 power-and-capacity plant passes | An independent energy count. A certified meter's pulse output is the lowest-risk source: EN/IEC 62053-31 defines a passive two-wire pulse interface with the pulse constant on the nameplate; accuracy class comes from the meter standard, for example class 1 under IEC 62053-21 |
| Records that cannot be quietly edited | Not measured here | Signed, append-only records. This is the part with the least support in the module library |

**Co-located peers are not a witness.** Daily specific yield (kWh per kW) of
systems at the same site, valid days only ([peer_floor.py](peer_floor.py)):

| Pair | Valid common days | Median daily ratio | sd of log daily ratio | Month-total ratio |
| --- | ---: | ---: | ---: | ---: |
| 4901 / 4902 (NIST trio) | 30 | 0.886 | 0.079 | 0.866 |
| 4901 / 4903 (NIST trio) | 28 | 1.018 | 0.060 | 1.016 |
| 4902 / 4903 (NIST trio) | 28 | 1.164 | 0.034 | 1.173 |
| 14200 / 14201 (SAS pair) | 30 | 0.455 | 0.281 | 0.513 |

Levels differ by up to 16% within the trio and by a factor of about 2 within the
pair, though the trio's day-to-day ratio is steady (sd 0.034 to 0.079). Peers can
reveal a change, not a level error.

## What Hardware Splicer did

Run from a clean checkout of Hardware Splicer commit `f28a29e6`, KiCad 9.0.2
([run_hs.py](run_hs.py), [hs-run.json](hs-run.json), netlists in [netlists/](netlists/)).
The first design measures DC current with an INA219; the second reads a certified
meter's pulse output through a 4N35 optocoupler. Both add an ESP32, a DS3231, a
NEO-6M, a SD card and USB power from the module library. Hardware Splicer's own
`usb_esp_*` fixtures are the comparison.

| Design | Trust level | KiCad ERC errors | Readiness | Build ready |
| --- | --- | ---: | --- | --- |
| DC measurement logger | blocked | 1 | logical_preview | no |
| S0 pulse gateway | blocked | 2 | logical_preview | no |
| stock `usb_esp_bme280` | blocked | 1 | build_ready | no |
| stock `usb_esp_dht22` | blocked | 2 | build_ready | no |
| stock `usb_esp_oled` | blocked | 2 | build_ready | no |

- Every design, stock fixtures included, fails `power_pin_not_driven` on the USB
  module's ground. DRC is clean and Hardware Splicer's internal electrical check
  reports 0 errors for all five. The S0 design adds `pin_not_connected` on the
  optocoupler's cathode, because the meter terminals have no module to attach.
  The shared error is a code cause, not the environment; see the rerun below.
- The two witness designs are `logical_preview`, not `build_ready`, because the
  NEO-6M and INA219 or 4N35 modules use synthetic through-hole pads and their
  electrical contracts are unassessed.
- The generated firmware is a 13-line blink loop. It contains no GNSS parsing,
  RTC read, pulse counting, logging or signing.
- The INA219 module is described as ±3.2 A and up to 26 V, so the DC variant could
  only be a bench testbed on a small panel, not a PV string. The pulse variant
  touches nothing in the PV circuit.

## Rerun on Hardware Splicer's schematic pin-policy branch

The shared `power_pin_not_driven` error has a code cause. On `main`,
`integrations/schematic_export.py` maps every module's `gnd` pin to KiCad
`power_in`, including the USB supply's own ground, and emits no PWR_FLAG, so no
ground net is ever driven. Hardware Splicer's own 2026-11-16 extended verification
records the same U1 GND error. A local, unpushed branch in the Hardware Splicer
checkout (`agent/catalog-erc-clean`, tip `17e3fbcf`, 20 commits on current `main`)
replaces this with an explicit pin policy: PWR_FLAGs only on nets with a documented
off-board feed, and no-connects only for pins with a stated reason. Its 20 commits,
replayed without conflicts onto the integration tip `f28a29e6`, are Hardware
Splicer draft PR #352. Four commits were added there:
- a fix for preview packages that dropped a catalog module's pins (the ILI9341 lost
  all 8 wires on the integration tip);
- preview-aware parity;
- a corrected 4N35 catalog entry: the LED cathode was catalogued as board ground
  despite the module's own warning not to share grounds, and the open collector
  as a power output;
- a pin-policy entry for the open phototransistor base.

At `41e37d9d`, 4607 tests pass and none fail.

Run on that commit ([hs-run-erc-branch.json](hs-run-erc-branch.json)), the three
stock fixtures become `build_trusted` with 0 KiCad ERC errors. It also exposed real
gaps in the first versions of these designs (as committed in `cfd3873`), which the
old blanket no-connects had hidden. The netlists were revised:

- **DC logger:** the INA219 `VIN+`/`VIN-` measurement inputs were not wired to
  anything, so the logger measured no panel. They now land on a two-pin screw
  terminal in series with the panel's positive lead. The panel and load negative
  have to reach the logger's GND header off-board: a generic terminal on GND is
  reported by Hardware Splicer's electrical check as a short, because terminal
  pins carry no ground role.
- **Both designs:** the DS3231 `SQW` output now goes to the ESP32 as a 1 Hz
  sample tick. `32K` is wired too, because the catalog has no reason on record for
  leaving it open, but the firmware disables it: counting it against the same
  DS3231 would measure nothing. Drift against GNSS is measured from NMEA time at
  whole-second resolution; sub-second offset needs the NEO-6M PPS pin, which the
  catalog module does not expose. The catalog ESP32 board exposes 14 pins, so the
  lines use GPIO2, GPIO15 and GPIO34.
- **S0 gateway:** the pulse input moved off GPIO34, which is input-only with no
  internal pull-up, so the optocoupler collector would have floated. The
  optocoupler LED lands on a terminal for the meter's S0 loop.

| Design | Trust level | KiCad ERC errors | Internal electrical errors | Readiness | Fabrication ready |
| --- | --- | ---: | ---: | --- | --- |
| DC measurement logger (revised) | build_trusted | 0 | 0 | logical_preview | no |
| S0 pulse gateway (revised) | build_trusted | 0 | 0 | logical_preview | no |
| stock `usb_esp_bme280` / `dht22` / `oled` | build_trusted | 0 | 0 | build_ready | no |

Both witness designs stay `logical_preview` because the NEO-6M, the INA219 and the
4N35 have no catalog body size, so they are drawn with synthetic pads. Clearing
that needs measured footprints for those exact breakout boards, not a software
change. On the ERC branch alone, before the geometry gate, the DC logger read
`build_ready`.

The S0 gateway was blocked until the 4N35 entry was corrected. The catalogue had
the LED cathode as board ground, despite the module's own warning never to share
grounds across the isolation barrier, so an isolated input loop was reported as
an undriven power pin and a ground short. With the cathode a passive return and
the base allowed to stay open, it passes. Hardware Splicer still has no general
notion of isolated domains; this fix is specific to the module.

`build_trusted` is Hardware Splicer's verdict on the schematic and board, not
evidence that a logger works. Hardware Splicer's generated firmware is still the
blink stub; the DC logger's firmware is below.

## Firmware for the DC logger

Hardware Splicer's generated firmware is a 13-line blink loop, so the logger's
firmware is written here: [firmware/dc_logger](firmware/dc_logger) (PlatformIO,
Arduino-ESP32 2.0.x, pins as in the revised netlist).

- On every DS3231 1 Hz tick it reads the INA219 and integrates energy. At each
  five-minute boundary it appends a record to `/witness.csv` on the SD card with:
  - interval start (UTC), samples taken, mean kW, Wh and mean bus voltage;
  - whether GNSS time was ever valid, seconds since it was last valid, and the last
    RTC-minus-GNSS offset;
  - the SHA-256 of the previous line;
  - an ECDSA P-256 signature over the record.
- Each record also carries a boot counter kept in NVS and the number of clock
  corrections applied, both covered by the signature.
- The RTC is corrected from GNSS time only when it is off by two seconds or more,
  only after three consecutive fixes agree, and never back into an interval
  already open.
- The key is generated on first boot and kept in NVS. If a stored key later fails
  to load, the firmware stops writing records rather than making a new key. The
  public key is printed and also copied to `/pubkey.pem`, but a verifier must use
  the key recorded when the device was set up, not the card copy.
- After a reboot it resumes the chain from the last line on the card.

[firmware/tools/verify_log.py](firmware/tools/verify_log.py) checks:
- sequence numbers, the hash chain and the signatures;
- that interval starts strictly increase on the interval grid;
- that the boot counter never decreases;
- that the log is not empty;
- optionally, an anchor (`--anchor SEQ:SHA256`, a record recorded outside the
  device) that the log must still contain unchanged, which exposes a log
  truncated or restarted after it.

Only then does it write the Policy Lab screen CSV
(`timestamp,site,kw,interval_minutes,lat,lon,capacity_kw,utc_offset_hours`). Its
nine tests sign logs exactly as the firmware formats them. They show that each of
the following is reported:
- an edited reading;
- a dropped record;
- a different key;
- a reused or off-grid interval start;
- an empty log;
- a truncated or restarted chain against an anchor.

Verified so far: `pio run` builds it without warnings (flash 455,521 bytes, 34.8%;
RAM 24,184 bytes, 7.4%), and the verifier tests pass. **Not verified:** it has never
run on a board, so the I2C, SD, GNSS and interrupt paths are untested.

Limits that matter for a witness:
- The key sits in ESP32 flash, not a secure element. Without flash encryption,
  anyone holding the board can read it and sign whatever they like. An ATECC608
  (as in WattWitness) or ESP32 flash encryption with secure boot would close that.
- Without an anchor, someone holding the card can delete the newest records or
  wipe the log, and the remaining chain still verifies. Anchors have to be
  published somewhere off the device (an upload, or the Sepolia registry) to
  close this.
- GNSS can be spoofed by a sustained, consistent fake signal. Three agreeing fixes
  stop a stray sentence, not a deliberate spoofer, and the signed correction
  count only makes such corrections visible.
- A valid chain proves the records are unaltered since signing. It does not prove
  the current reading is true; that is still the screen's job, and the cheating
  meter test bench's.
- The INA219 is a bench range (±3.2 A, 26 V), as noted above.

## What Hardware Splicer would need for this

These are observations from the run, not a request: native footprints and
electrical contracts for the clock, GNSS and isolation modules; application
firmware beyond a stub; a check that a clock-accuracy budget meets a stated limit;
key custody and signing (the library has no secure element); and a way to declare
the power source so that composed designs pass ERC. Hardware Splicer's mission
document also keeps hazardous-voltage work behind human authorisation, which is
why the pulse-input design is the lower-risk one.

## Limits

One run on one Hardware Splicer commit and one KiCad version. Error-budget figures
come from third-party pages summarising the DS3231 datasheet and standards
catalogues, not from the datasheet or the standards themselves; the GNSS time
accuracy was not sourced and is not claimed. Nothing here shows that a witness node
would close the gaps, only what it would have to provide. This directory does not
change Hardware Splicer, whose mission document warns against demo builds.
