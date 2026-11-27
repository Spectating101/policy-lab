# E6f — PVDAQ System 4 weather-only different-season holdout: frozen protocol

**Frozen before retrieving or viewing any original 2020 September measured PVDAQ power. 20 October 2026.**

This candidate is stacked on E6e. Unlike E6e, **no instantaneous PVDAQ irradiance, temperature or DC power is used in the prediction**. Predict 2020 September PVDAQ system 4 AC output from independently retrieved **historical ERA5 reanalysis** (not a forecast).

## Locked population
- System 4 NREL x-Si-1, Golden Colorado, official 39.7406N, -105.1774W, 1.0 kW DC, fixed 40° tilt, 180° south azimuth, 1795.3m elevation.
- Already-seen comparator: 2020 June 10–16 inclusive, previously evaluated in E6e.
- **New different-season untouched holdout: September 10–16, 2020 inclusive**. Seven original PVDAQ daily Parquet partitions under pvdaq/parquet/pvdata/system_id=4/year=2020/month=9/day=D. Source SHA-pin every downloaded object. Raw Parquet retained outside Git.
- Independent external weather: Open-Meteo historical ERA5 (2020 June 09–18 and September 09–18 UTC inclusive), original latitude/longitude, hourly shortwave_radiation,direct_normal_irradiance,diffuse_radiation,temperature_2m,wind_speed_10m, timezone=GMT, models=era5, wind_speed_unit=ms. Request boundary days for trailing-hour alignment.
- Do not inspect 2020 September source AC or its on-site weather before this protocol is committed. Previous 2020 June measured sensor data have been seen.

## Frozen physical model and scoring
1. Use original PVDAQ UTC minute AC metric ID 315 ONLY for scoring. Do not use original POA, module temp, DC output or AC for model inputs. Do not invent missing source rows. Require >=90% seven-day AC-minute coverage AND at least 6/7 individual days >=85%; otherwise fail eligibility for quantitative seasonal holdout. Report every missing minute and clip negative measured noise to zero with counts.
2. Integrate source minute AC to kWh via sum(W)/(60*1000). Model external-weather hourly W constant for the associated UTC hour, evaluated only at minute timestamps actually measured. Matched-minute model kWh uses sum(model_hourly_W)/(60*1000). Never extrapolate to full year.
3. Open-Meteo irradiance at timestamp h+1 represents preceding hour [h,h+1). Solar geometry is computed at h+30min UTC. Report alternative one-hour alignment separately, never select its best score after results.
4. pvlib 0.13.1 solarposition.get_solarposition at official coordinates and 1795.3m; irradiance.get_total_irradiance(40 degrees tilt, 180 degrees azimuth, ERA5 DNI/GHI/DHI, model=isotropic), clipping negative irradiance to zero.
5. Use ambient ERA5 temperature_2m and ERA5 wind_speed_10m with temperature.faiman (u0=25,u1=6.84) for modeled cell temperature. Never supply the site's measured module temperature.
6. Fixed pvlib PVWatts DC with pdc0=1000W, gamma=-0.0045/C; PVWatts inverter nominal efficiency 0.96, pdc0=1000W; primary loss=14.0757% (unchanged from E6e); separate, mandatory zero-loss sensitivity. No adjustment or scaling from observed output, including June.
7. Disclose zero-power baseline as a trivial comparison (not a serious generation forecaster).

## Frozen evaluation
- Seven-day signed integrated energy bias (%) =100*(modeled_kWh/observed_kWh - 1).
- Daylight MAE and RMSE on source-observed minute timestamps where *independent ERA5 GHI* for that UTC hour is >=50 W/m2; normalized daylight MAE percentage of 1000 W DC.
- Pearson r diagnostic only.
- Research screen: absolute seven-day energy bias <=15%, AND daylight MAE <=15% of nameplate, AND required observed coverage. Researcher-defined, NOT a professional model-certification or financing gate.
- Publish all results, both months, both loss alternatives, even when negative. Source and timestamp integrity checks required.
- Numerical model success never establishes signed metering, contractual generation, actual revenue, bankable IRR or policy welfare.

## Independence limits
- ERA5 is **ex post historical reanalysis**, not an operational forecast or real-time on-site pyranometer.
- Publicly available PVDAQ laboratory output is original archive data but has no owner-attested revenue-grade meter chain to this project.
- Every resulting modeled-energy Policy Lab claim stays at zero eligible energy under all 3 existing policies. No issue/settlement action.
- Keep raw publisher Parquet in /tmp; Git contains normalized limited records plus original source hashes; data reuse and API commercial terms require review.
- No contact, merge or deployment.

If original data or external weather cannot be acquired, disclose the blocker; do not shift the dates after seeing holdout.
