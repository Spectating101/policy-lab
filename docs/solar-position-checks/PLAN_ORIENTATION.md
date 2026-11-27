# Preregistered addendum: does declared orientation remove the ambiguity?

Committed before the series below are downloaded. The only data seen so far is
system metadata and one day of 1257 used to read column names.

## Systems

NREL PVDAQ 1257 (fixed, azimuth 244, tilt 33.3, 6.426 kW) and 1258 (fixed,
azimuth 96, tilt 19.0, 19.32 kW), both listed at 30.0017 N, 90.0926 W, New
Orleans. July and August 2015 are the only months with every day present for
both. Each month is a separate test. Power is the `w_avg` column, read as
interval-average watts at 5-minute cadence, divided by 1000. `measured_on` is
read as local standard time, UTC-6; that convention is not verified, and the
test does not depend on it because both systems share it.

## Estimators

- **E1-GHI**: E1 as committed in `estimators.py`.
- **E1-POA**: identical, except the reference profile is pvlib clear-sky
  plane-of-array irradiance (Ineichen, isotropic sky) for the declared tilt and
  azimuth, instead of Haurwitz GHI.

## Predictions and scoring

1. E1-GHI: 1258 (east) reads earlier than 1257 (west-south-west) by at least 30
   minutes in both months.
2. E1-POA: the two systems agree within 10 minutes in both months.
3. Planted whole-file shifts of ±15, ±30 and ±60 minutes: with E1-POA, the
   absolute rule `|lag - L| > 15`, where L is the mean E1-POA lag of the two
   unmodified systems in that month (the shared clock convention), flags every
   ±30 and ±60 plant and no control. With E1-GHI the same rule, using each
   system's own unmodified lag as L, is reported for comparison only.

A prediction that fails is reported as failed. The convention estimate L is
reported, but no claim is made about which clock the source used.
