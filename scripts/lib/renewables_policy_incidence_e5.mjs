import { parseHourlyMarketCsv, sha256, round } from './renewables_economics.mjs';
const finite = (x, k, min, max) => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max) throw new Error('Invalid '+k);
  return x;
};
export const DEFAULT_E5 = Object.freeze({
  solar_nameplate_mw: 1,
  export_limit_mw: 1,
  strike_eur_mwh: 70,
  settlement_volume_fraction: 1,
  negative_hour_export: false,
  negative_hour_support: false,
  final_customer_rebate_fraction: 0.8,
  vulnerable_customer_rebate_share: 0.6,
  settlement_technology: 'cfd',
});
export function validateE5(input={}) {
  const unknown=Object.keys(input).filter((k)=>!Object.hasOwn(DEFAULT_E5,k));
  if(unknown.length) throw new Error('Unknown E5 contract option: '+unknown.join(', '));
  const a={...DEFAULT_E5,...input};
  for(const [k,low,high] of [
    ['solar_nameplate_mw',0.00001,1e6],['export_limit_mw',0.00001,1e6],
    ['strike_eur_mwh',-1000,10000],['settlement_volume_fraction',0,1],
    ['final_customer_rebate_fraction',0,1],['vulnerable_customer_rebate_share',0,1],
  ])finite(a[k],k,low,high);
  for(const k of ['negative_hour_export','negative_hour_support'])
    if(typeof a[k]!=='boolean')throw new Error('Invalid boolean option '+k);
  if(!['merchant','private_ppa','cfd'].includes(a.settlement_technology))throw new Error('Invalid E5 contract technology');
  if(a.settlement_technology!=='cfd' && a.final_customer_rebate_fraction!==0)
    throw new Error('Public customer rebates belong only to cfd scheme scenarios');
  if(a.settlement_technology==='merchant' && a.settlement_volume_fraction!==0)
    throw new Error('Merchant case cannot have hedged volume');
  return a;
}
const sum=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
function ledgerZero(row) {
  const accounts = ['producer_cash_eur','market_buyers_cash_eur','private_offtaker_cash_eur','public_counterparty_cash_eur','vulnerable_final_customer_rebate_eur','other_final_customer_rebate_eur'];
  return accounts.reduce((acc,k)=>acc+row[k],0);
}
/** Ex-post financial counterfactual, hourly injection profile from 2025 Germany system PV
 * normalised by observed full-year maximum. Strict invariant: virtual hedges and state
 * support are zero-sum transfers; no change in wholesale price or social welfare implied.
 * State rebate is capped by *net annual collections*, not gross high-price receipts.
 */
export function settleE5Case(rows,raw={}) {
  const a=validateE5(raw);
  if(!rows.length)throw new Error('No market rows');
  const peak=Math.max(...rows.map((r)=>r.solar_generation_mwh));
  if(peak<=0)throw new Error('No positive PV production');
  const ledger=[];
  let negativePotentialMwh=0,eligibleMwh=0,settlementPayments=0,settlementCollections=0;
  for(const observation of rows) {
    const market=observation.price_eur_mwh;
    const potential=Math.min(observation.solar_generation_mwh/peak*a.solar_nameplate_mw,a.export_limit_mw);
    if(market<0)negativePotentialMwh+=potential;
    const delivered=market<0&&!a.negative_hour_export?0:potential;
    const spot=market*delivered;
    const hedgeVolume=delivered * a.settlement_volume_fraction;
    const eligible=market<0&&!a.negative_hour_support?0:hedgeVolume;
    eligibleMwh+=eligible;
    const settlement=a.settlement_technology==='merchant'?0:(a.strike_eur_mwh-market)*eligible;
    if(a.settlement_technology==='cfd') {
      settlementPayments+=Math.max(0,settlement);
      settlementCollections+=Math.max(0,-settlement);
    }
    const l={
      timestamp_utc:observation.timestamp_utc,
      day_ahead_eur_mwh:market,
      potential_solar_mwh:round(potential),
      exported_mwh:round(delivered),
      eligible_hedged_mwh:round(eligible),
      generator_spot_receipt_eur:round(spot),
      producer_cash_eur:round(spot+settlement),
      market_buyers_cash_eur:round(-spot),
      private_offtaker_cash_eur:round(a.settlement_technology==='private_ppa'?-settlement:0),
      public_counterparty_cash_eur:round(a.settlement_technology==='cfd'?-settlement:0),
      vulnerable_final_customer_rebate_eur:0,
      other_final_customer_rebate_eur:0,
    };
    if(Math.abs(ledgerZero(l))>1e-6)throw new Error('Hourly signed-ledger money not conserved');
    ledger.push(l);
  }
  const generator=sum(ledger,'producer_cash_eur'),spotGross=sum(ledger,'generator_spot_receipt_eur'),
    publicBeforeRebate=sum(ledger,'public_counterparty_cash_eur');
  const netPublicCollections=Math.max(0,publicBeforeRebate);
  const customerRebate=a.settlement_technology==='cfd'?netPublicCollections*a.final_customer_rebate_fraction:0,
    vulnerableRebate=customerRebate*a.vulnerable_customer_rebate_share;
  // Rebate is an explicitly year-end, non-volumetric balance transfer: no implicit
  // modification of retail hourly rates or change in price responsiveness.
  if(ledger.length) {
    ledger.at(-1).public_counterparty_cash_eur=round(ledger.at(-1).public_counterparty_cash_eur-customerRebate);
    ledger.at(-1).vulnerable_final_customer_rebate_eur=round(vulnerableRebate);
    ledger.at(-1).other_final_customer_rebate_eur=round(customerRebate-vulnerableRebate);
  }
  if(ledger.some((line)=>Math.abs(ledgerZero(line))>3e-7))throw new Error('Rebate distribution must preserve accounting conservation');
  const output={
    scheme:a.settlement_technology,assumptions:a,
    hours:rows.length,
    possible_negative_market_export_mwh:round(negativePotentialMwh),
    eligible_hedged_generation_mwh:round(eligibleMwh),
    exported_mwh:round(sum(ledger,'exported_mwh')),
    producer_spot_receipt_eur:round(spotGross),
    producer_total_receipt_eur:round(generator),
    private_offtaker_net_cash_eur:round(sum(ledger,'private_offtaker_cash_eur')),
    public_net_before_customer_rebate_eur:round(publicBeforeRebate),
    public_gross_positive_hourly_collections_eur:round(settlementCollections),
    public_gross_support_hourly_payments_eur:round(settlementPayments),
    final_customer_total_lump_sum_rebate_eur:round(customerRebate),
    vulnerable_final_customer_lump_sum_eur:round(vulnerableRebate),
    other_final_customer_lump_sum_eur:round(customerRebate-vulnerableRebate),
    public_net_after_rebate_eur:round(sum(ledger,'public_counterparty_cash_eur')),
    final_settlement_ledger_sum_eur:round(ledger.reduce((n,line)=>n+ledgerZero(line),0)),
    monthly: Array.from({length:12},(_,i)=>{
      const month=String(i+1).padStart(2,'0'),set=ledger.filter((r)=>r.timestamp_utc.slice(5,7)===month);
      return {month:'2025-'+month,exported_mwh:round(sum(set,'exported_mwh')),
        producer_receipt_eur:round(sum(set,'producer_cash_eur')),
        spot_market_receipt_eur:round(sum(set,'generator_spot_receipt_eur')),
        public_cash_eur:round(sum(set,'public_counterparty_cash_eur')),
        private_offtaker_net_cash_eur:round(sum(set,'private_offtaker_cash_eur')),
      };
    }),
    ledger,
  };
  return output;
}
export function evaluateE5Annual(csv,manifest) {
  if(!manifest || manifest.schema!=='policylab.smard_annual_snapshot.v0.1' ||
    manifest.csv_sha256!==sha256(csv))throw new Error('E5 needs SHA-256-pinned 2025 full-year market snapshot');
  const rows=parseHourlyMarketCsv(csv);
  if(manifest.year!==2025 || rows.length!==8760 ||
      rows[0].timestampMs!==Date.UTC(2025,0,1) ||
      rows.at(-1).timestampMs!==Date.UTC(2026,0,1)-3600000)
    throw new Error('E5 requires full UTC 2025 calendar year, no June extrapolation');
  const cases=[
    ['merchant','Merchant unhedged, economic curtailment below EUR 0/MWh',
      {settlement_technology:'merchant',settlement_volume_fraction:0,final_customer_rebate_fraction:0}],
    ['private_ppa_70','Stylized 70 EUR/MWh private as-produced financial hedge',
      {settlement_technology:'private_ppa',strike_eur_mwh:70,final_customer_rebate_fraction:0}],
    ['cfd_90','Two-way CfD 90 EUR/MWh, negative price hours excluded',
      {settlement_technology:'cfd',strike_eur_mwh:90}],
    ['cfd_50_rebate','Two-way CfD 50 EUR/MWh, rebate 80% net public collections (60% vulnerable)',
      {settlement_technology:'cfd',strike_eur_mwh:50,final_customer_rebate_fraction:0.8,vulnerable_customer_rebate_share:0.6}],
    ['cfd_90_negative_perverse','Counterfactual all-hours 90 EUR/MWh CfD with negative-hour production supported (DISTORTION DIAGNOSTIC, not prescribed EU rule)',
      {settlement_technology:'cfd',strike_eur_mwh:90,negative_hour_export:true,negative_hour_support:true}],
  ];
  const results=Object.fromEntries(cases.map(([key,label,assumptions])=>[key,{label,...settleE5Case(rows,assumptions)}]));
  const noNegative=results.cfd_90,perverse=results.cfd_90_negative_perverse;
  return {
    schema:'policylab.cfd_ppa_market_policy_incidence.v0.1',
    evidence_classification:{
      wholesale_prices_and_national_pv:'OBSERVED_SMARD_2025_DE_LU_PRICES_AND_DE_AGGREGATE_PV',
      local_plant_mwh:'MODELED_NATIONAL_MAX_NORMALIZED_NOT_METERED',
      ppa_and_cfd_terms:'ILLUSTRATIVE_NOT_EXECUTED_CONTRACTS',
      negative_hour_rules:'ASSUMED_DESIGNS_NOT_COUNTRY_SCHEME_2025',
      recipient_classes:'SIMULATED_UNTARGETED_TRANSFERS_NO_ACTUAL_BILLS',
      public_budget_and_net_welfare:'TRANSFER_LEDGER_ONLY_NO_SOCIAL_WELFARE',
    },
    year:2025,source_sha256:sha256(csv),
    no_negative_cfd_90_generator_eur:noNegative.producer_total_receipt_eur,
    hypothetical_negative_supported_extra_export_mwh:round(perverse.exported_mwh-noNegative.exported_mwh),
    hypothetical_negative_supported_extra_public_cost_eur:round(noNegative.public_net_before_customer_rebate_eur-perverse.public_net_before_customer_rebate_eur),
    results,
    unsupported_claims:[
      'No existing German policy contract inferred or public subsidy budget forecast',
      'No actual plant output, meter or remuneration observed',
      'The direct-law article 19d requirement applies only to specified new investment support contracts concluded from July 17 2027 (except offshore hybrids); it does not itself impose our assumed CfD strike or negative-hour settlement rules',
      'CfD design principles require efficient dispatch; the deliberately unconditional negative-price model is a prohibited-risk demonstration, not an enacted scheme',
      'Government CfD transfers and consumer rebates are accounting transfers, not system resource costs or net consumer bill estimates',
      'PPA counterparty cash is a virtual settlement hedge, not observed physical buyer contracted delivery',
      'No change in market-clearing spot prices, underlying load, carbon emissions, grid congestion, additionality, financing costs or investment decisions',
      'No R4 monetary-performance evidence admission',
    ],
  };
}
