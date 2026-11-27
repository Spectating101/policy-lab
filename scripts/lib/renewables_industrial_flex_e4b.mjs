import { sha256, parseHourlyMarketCsv, round } from './renewables_economics.mjs';

export const CHANNELS = Object.freeze(['compressor_kwh','cooling_aggregate_kwh','cooling_pumps_kwh','ventilation_kwh']);
export const DEFAULT_E4B = Object.freeze({
  shiftable_fraction: 0.2,
  earliest_local_hour: 8,
  donor_earliest_local_hour: 12,
  latest_local_hour: 20,
  maximum_advance_hours: 4,
  peak_multiplier: 1.15,
  wholesale_passthrough_fraction: 1,
  shift_operating_cost_eur_mwh: 0,
  incremental_peak_charge_eur_kw_year: 0,
});
function check(v, key, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error('Invalid '+key);
  return v;
}
export function validateAssumptions(input = {}) {
  const unknown=Object.keys(input).filter((k)=>!Object.hasOwn(DEFAULT_E4B,k));
  if (unknown.length) throw new Error('Unknown E4b inputs: '+unknown.join(', '));
  const a={...DEFAULT_E4B,...input};
  for (const k of ['shiftable_fraction','wholesale_passthrough_fraction']) check(a[k],k,0,1);
  for (const k of ['earliest_local_hour','donor_earliest_local_hour','latest_local_hour']) {
    check(a[k],k,0,23); if (!Number.isInteger(a[k])) throw new Error('Local hours must be integer');
  }
  if (!(a.earliest_local_hour < a.donor_earliest_local_hour && a.donor_earliest_local_hour <= a.latest_local_hour))
    throw new Error('Invalid shift window');
  check(a.maximum_advance_hours,'maximum_advance_hours',1,24);
  if (!Number.isInteger(a.maximum_advance_hours)) throw new Error('maximum_advance_hours must be integer');
  for (const [k,max] of [['peak_multiplier',10],['shift_operating_cost_eur_mwh',10000],['incremental_peak_charge_eur_kw_year',100000]])
    check(a[k],k,0,max);
  if (a.peak_multiplier < 1) throw new Error('Peak multiplier below baseline cannot preserve every service');
  return a;
}
export function parseMeasured2016(csv, manifest) {
  if (!manifest || manifest.schema !== 'policylab.opsd_2016_measured_industrial_hourly_v0.1' ||
      manifest.derived_csv_sha256 !== sha256(csv)) throw new Error('OPSD derived snapshot schema or SHA-256 mismatch');
  const lines=csv.trim().split(/\r?\n/), header=lines.shift().split(',');
  const expected=['timestamp_utc','local_month','local_weekday','local_hour','local_utc_offset_minutes',...CHANNELS];
  if (header.join('|')!==expected.join('|')) throw new Error('OPSD derived columns changed');
  if (!lines.length) throw new Error('Empty OPSD extraction');
  const rows=lines.map((line)=>{
    const cells=line.split(',');
    if (cells.length!==expected.length) throw new Error('OPSD CSV field count');
    const o=Object.fromEntries(expected.map((k,i)=>[k,i===0?cells[i]:Number(cells[i])]));
    if (!/^\d{4}-\d\d-\d\dT\d\d:00:00\.000Z$/.test(o.timestamp_utc) ||
        !o.timestamp_utc.startsWith('2016-') || !Number.isFinite(Date.parse(o.timestamp_utc)) ||
        o.local_month<1 || o.local_month>12 || !Number.isInteger(o.local_month) ||
        !Number.isInteger(o.local_weekday) || o.local_weekday<0 || o.local_weekday>6 ||
        !Number.isInteger(o.local_hour) || o.local_hour<0 || o.local_hour>23 ||
        ![60,120].includes(o.local_utc_offset_minutes)) throw new Error('OPSD hour/timestamp invalid');
    for (const k of CHANNELS) check(o[k],k,0,1e5);
    return o;
  });
  for(let i=1;i<rows.length;i++) {
    if(Date.parse(rows[i].timestamp_utc)<=Date.parse(rows[i-1].timestamp_utc))
      throw new Error('OPSD readings not increasing');
  }
  if (rows.length !== manifest.counts.valid_derived_hourly_rows ||
      rows.length < 8000 || rows.length > 8784) throw new Error('OPSD coverage count mismatch');
  return rows;
}
const zoneFormatter = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',hourCycle:'h23'});
const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const berlin=(ms)=>{
  const p=Object.fromEntries(zoneFormatter.formatToParts(new Date(ms)).filter((x)=>x.type!=='literal').map((x)=>[x.type,x.value]));
  return { date:p.year+'-'+p.month+'-'+p.day, month:Number(p.month), weekend:days.indexOf(p.weekday)>=5,
    hour:Number(p.hour), weekday:days.indexOf(p.weekday) };
};
export function buildMeasuredArchetype(measured) {
  const aggregate=new Map();
  for (const row of measured) {
    const weekend=row.local_weekday>=5;
    const key=[row.local_month,Number(weekend),row.local_hour].join('|');
    const item=aggregate.get(key) || { observations:0, sums:Object.fromEntries(CHANNELS.map((k)=>[k,0])) };
    item.observations++;
    for (const k of CHANNELS) item.sums[k]+=row[k];
    aggregate.set(key,item);
  }
  const bins=[];
  for (let month=1;month<=12;month++) for (const weekend of [0,1]) for(let hour=0;hour<24;hour++){
    const key=[month,weekend,hour].join('|'),v=aggregate.get(key);
    if (!v || v.observations<2) throw new Error('Missing month/weekday-weekend/local-hour archetype bin '+key);
    bins.push({ month, weekend:Boolean(weekend), hour, observations:v.observations,
      ...Object.fromEntries(CHANNELS.map((k)=>[k,round(v.sums[k]/v.observations)])) });
  }
  return bins;
}
export function construct2025Profile(observedMarket, bins) {
  const byKey=new Map(bins.map((b)=>[[b.month,Number(b.weekend),b.hour].join('|'),b]));
  const result=observedMarket.map((p)=>{
    const local=berlin(p.timestampMs), key=[local.month,Number(local.weekend),local.hour].join('|'),
      b=byKey.get(key);
    if (!b) throw new Error('Unmapped Berlin archetype hour '+key);
    return {timestamp_utc:p.timestamp_utc,timestampMs:p.timestampMs,price_eur_mwh:p.price_eur_mwh,
      local_date:local.date,local_hour:local.hour,local_weekend:local.weekend,
      ...Object.fromEntries(CHANNELS.map((k)=>[k,b[k]]))};
  });
  return result;
}
const total=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
/** Greedy ex-post upper-bound schedule, per LOCAL day (handles 23/25h DST).
 * Only shift earlier by <=maximum_advance_hours within declared windows.
 * Greedy sorted descending by economic price difference; NOT globally optimal.
 * Preserve original amount of useful consumed energy and cap hourly load.
 */
export function dispatchMeasuredShape(profile, channel, overrides={}) {
  if (!CHANNELS.includes(channel)) throw new Error('Unsupported industrial submeter channel');
  const a=validateAssumptions(overrides);
  if(!profile.length) throw new Error('Empty reconstructed profile');
  const byDay=new Map();
  for (const r of profile){
    if (!byDay.has(r.local_date)) byDay.set(r.local_date,[]);
    byDay.get(r.local_date).push(r);
  }
  const daily=[];let baseCommodity=0,afterCommodity=0,movedKwh=0,shiftOps=0,
    startPeak=0,endPeak=0,dispatchedDays=0,shiftCount=0;
  for (const [localDate,day] of byDay) {
    // 2025 UTC observation window starts at 01:00 Berlin local Jan 1 and
    // ends with one hour on Jan 1 2026. Drop those boundary fragments;
    // a Berlin DST day may still contain 23 or 25 valid local hours.
    if (day[0].local_hour !== 0 || day.at(-1).local_hour !== 23) continue;
    const baseline=day.map((r)=>r[channel]);
    const load=[...baseline], donorAvailable=baseline.map((v,i)=>{
      const h=day[i].local_hour;
      return h>=a.donor_earliest_local_hour && h<=a.latest_local_hour?v*a.shiftable_fraction:0;
    });
    const baselinePeak=Math.max(...baseline);
    const limit=baselinePeak*a.peak_multiplier;
    const edges=[];
    for (let d=0;d<day.length;d++){
      if(donorAvailable[d]<=0)continue;
      for(let r=0;r<d;r++){
        const earlier=day[r];
        const elapsedHours=(day[d].timestampMs-earlier.timestampMs)/3600000;
        if(earlier.local_hour<a.earliest_local_hour || earlier.local_hour>a.latest_local_hour ||
          elapsedHours>a.maximum_advance_hours || elapsedHours<=0)continue;
        const spread=a.wholesale_passthrough_fraction*(day[d].price_eur_mwh-earlier.price_eur_mwh)
          -a.shift_operating_cost_eur_mwh;
        if (spread>1e-9) edges.push({d,r,spread});
      }
    }
    edges.sort((x,y)=>y.spread-x.spread || x.d-y.d || x.r-y.r);
    let dayMoved=0,dayOps=0;
    for(const edge of edges){
      const headroom=Math.max(0,limit-load[edge.r]);
      const moved=Math.min(donorAvailable[edge.d],headroom);
      if(moved<=1e-10)continue;
      load[edge.d]-=moved; load[edge.r]+=moved; donorAvailable[edge.d]-=moved;
      dayMoved+=moved; dayOps+=moved*a.shift_operating_cost_eur_mwh/1000;shiftCount++;
    }
    const start=total(day,channel),after=load.reduce((s,x)=>s+x,0);
    if(Math.abs(start-after)>1e-6 || load.some((v)=>v < -1e-8 || v>limit+1e-7) || dayMoved>start*a.shiftable_fraction+1e-7)
      throw new Error('Conservation or physical load-cap invariant failed for '+localDate);
    let baselinePriceCost=0,afterPriceCost=0;
    for(let i=0;i<day.length;i++) {
      baselinePriceCost+=baseline[i]*day[i].price_eur_mwh/1000;
      afterPriceCost+=load[i]*day[i].price_eur_mwh/1000;
    }
    const startDayPeak=Math.max(...baseline),endDayPeak=Math.max(...load);
    startPeak=Math.max(startPeak,startDayPeak);endPeak=Math.max(endPeak,endDayPeak);
    baseCommodity+=baselinePriceCost;afterCommodity+=afterPriceCost;
    movedKwh+=dayMoved;shiftOps+=dayOps;
    if(dayMoved>1e-8)dispatchedDays++;
    daily.push({local_date:localDate,observed_day_hours:day.length,
      original_energy_kwh:round(start),after_energy_kwh:round(after),
      baseline_wholesale_cost_eur:round(baselinePriceCost),
      after_wholesale_cost_eur:round(afterPriceCost),
      moved_kwh:round(dayMoved),shift_operating_cost_eur:round(dayOps),
      original_peak_kw:round(startDayPeak),after_peak_kw:round(endDayPeak)});
  }
  const savingsBeforeOps=(baseCommodity-afterCommodity)*a.wholesale_passthrough_fraction,
    incrementalPeakKw=Math.max(0,endPeak-startPeak),
    capacityCharge=incrementalPeakKw*a.incremental_peak_charge_eur_kw_year;
  return {channel,assumptions:a,day_count:daily.length,
    observed_2025_price_hours:profile.length,
    evaluated_complete_local_day_hours: daily.reduce((s,d)=>s+d.observed_day_hours,0),
    excluded_boundary_partial_days:byDay.size-daily.length,
    input_reconstructed_2025_total_energy_kwh:round(total(profile,channel)),
    baseline_spot_commodity_cost_eur:round(baseCommodity),
    after_spot_commodity_cost_eur:round(afterCommodity),
    wholesale_cost_reduction_eur:round(baseCommodity-afterCommodity),
    contract_pass_through_reduction_eur:round(savingsBeforeOps),
    shifted_energy_kwh:round(movedKwh),
    shifted_days:dispatchedDays,
    shift_events:shiftCount,
    shift_operational_penalty_eur:round(shiftOps),
    original_annual_peak_kw:round(startPeak),
    after_annual_peak_kw:round(endPeak),
    incremental_annual_peak_kw:round(incrementalPeakKw),
    illustrative_incremental_peak_charge_eur:round(capacityCharge),
    net_declared_annual_savings_eur:round(savingsBeforeOps-shiftOps-capacityCharge),
    daily};
}
export function analyzeMeasuredIndustrialE4B(measuredCsv,measuredManifest,marketCsv,marketManifest,input={}) {
  if (!marketManifest || marketManifest.schema!=='policylab.smard_annual_snapshot.v0.1' ||
      marketManifest.csv_sha256 !== sha256(marketCsv)) throw new Error('Observed SMARD annual source hash mismatch');
  const market=parseHourlyMarketCsv(marketCsv),yr=marketManifest.year;
  if(!Number.isInteger(yr) || market.length!==8760 || yr!==2025 ||
      market[0].timestampMs!==Date.UTC(2025,0,1) ||
      market.at(-1).timestampMs!==Date.UTC(2026,0,1)-3600000) throw new Error('Expected full 2025 UTC market history');
  const measured=parseMeasured2016(measuredCsv,measuredManifest);
  const bins=buildMeasuredArchetype(measured);
  const profile=construct2025Profile(market,bins);
  return {schema:'policylab.europe_measured_shape_counterfactual.v0.1',
    evidence_classification:{
      equipment_hourly_cumulative_meter_differences:'OPSD_PUBLISHED_2016_SUBMETER_WITH_EXCLUDED_FLAGGED_IMPUTATIONS',
      archetype:'2016_MONTH_WEEKDAY_WEEKEND_HOUR_AGGREGATED',
      priced_profile:'SYNTHETIC_2025_RECONSTRUCTION_NOT_MEASURED_2025',
      spot_market_price:'OBSERVED_SMARD_DE_LU_2025',
      flexible_process_feasibility:'UNVERIFIED_ASSUMED_SHIFTABLE_FRACTION',
      tariff:'HYPOTHETICAL_PASSTHROUGH_AND_CAPACITY_COST',
      scheduling:'HINDSIGHT_GREEDY_UPPER_BOUND_WITH_POWER_AND_DEADLINE_LIMITS',
    },
    measured_source_sha256:sha256(measuredCsv),observed_price_sha256:sha256(marketCsv),
    source_meters_count:measured.length,archetype_bins:bins.length,
    archetype_bins_min_count:Math.min(...bins.map((b)=>b.observations)),
    archetype_bins_max_count:Math.max(...bins.map((b)=>b.observations)),
    archetype:bins,
    scenario_outputs:Object.fromEntries(CHANNELS.map((c)=>[c,dispatchMeasuredShape(profile,c,input)])),
    unsupported_claims:[
      'Actual 2025 industrial equipment dispatch and energy bills are not observed',
      'OPSD industrial3 is a small research-institute building, not a representative German industrial plant',
      '2016 hour-of-week/season equipment shape projected onto 2025 dates creates counterfactual, not historical paired observations',
      'No verified process thermal/compressed air buffering or flexibility constraint beyond declared power and time shift',
      'No empirically checked operator disutility, equipment wear, PPA tariffs, network charges or actual retailer pass-through',
      'No verified response, congestion reduction, public welfare, emissions benefit, or bankable equipment investment value',
    ],
  };
}
