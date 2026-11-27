import { parseHourlyMarketCsv, analyzeObservedMarket, sha256, round } from './renewables_economics.mjs';

function validatedSeries(csv, manifest, country) {
  const schema = country === 'DE' ? 'policylab.smard_snapshot.v0.1' : 'policylab.spain_market_snapshot.v0.1';
  if (!manifest || manifest.schema !== schema || manifest.csv_sha256 !== sha256(csv)) throw new Error('Snapshot schema/digest mismatch for ' + country);
  const rows = parseHourlyMarketCsv(csv);
  if (rows.length !== manifest.row_count && Number.isInteger(manifest.row_count)) throw new Error('Manifest row count mismatch for ' + country);
  if (rows[0].timestamp_utc !== manifest.period_start_inclusive_utc) throw new Error('Manifest start mismatch for ' + country);
  const lastExclusive = new Date(rows.at(-1).timestampMs + 3_600_000).toISOString();
  if (lastExclusive !== manifest.period_end_exclusive_utc) throw new Error('Manifest end mismatch for ' + country);
  return rows;
}
export function buildEuropeanComparison({ germanyCsv, germanyManifest, spainCsv, spainManifest }) {
  const germany = validatedSeries(germanyCsv, germanyManifest, 'DE');
  const spain = validatedSeries(spainCsv, spainManifest, 'ES');
  if (germany.length !== spain.length || germany.some((v, i) => v.timestampMs !== spain[i].timestampMs)) throw new Error('Markets do not share exactly the same ordered UTC hours');
  let pricesSameSign = 0, negativeBoth = 0, germanOnlyNegative = 0, spanishOnlyNegative = 0;
  let sumA = 0, sumB = 0, sumA2 = 0, sumB2 = 0, sumAB = 0;
  for (let i = 0; i < germany.length; i++) {
    const a = germany[i].price_eur_mwh, b = spain[i].price_eur_mwh;
    sumA += a; sumB += b; sumA2 += a * a; sumB2 += b * b; sumAB += a * b;
    if ((a < 0) === (b < 0)) pricesSameSign++;
    if (a < 0 && b < 0) negativeBoth++;
    else if (a < 0) germanOnlyNegative++;
    else if (b < 0) spanishOnlyNegative++;
  }
  const n = germany.length;
  const covariance = n * sumAB - sumA * sumB;
  const varianceProduct = (n * sumA2 - sumA * sumA) * (n * sumB2 - sumB * sumB);
  return {
    schema: 'policylab.europe_market_comparison.v0.1',
    classification: { observed_market: 'SOURCED_PUBLIC_MARKET_AGGREGATE', comparisons: 'DESCRIPTIVE_DERIVED', financial_inference: 'NOT_EVALUATED' },
    period_start_inclusive_utc: germany[0].timestamp_utc,
    period_end_exclusive_utc: new Date(germany.at(-1).timestampMs + 3_600_000).toISOString(),
    synchronized_hours: n,
    markets: {
      DE: {
        label: 'Germany DE solar generation / Germany–Luxembourg DE-LU day-ahead',
        input_sha256: sha256(germanyCsv),
        observed: analyzeObservedMarket(germany),
        composition: 'German national solar photovoltaic production, as labeled SMARD 4068',
      },
      ES: {
        label: 'Spain OMIE ES day-ahead / Energy-Charts ES aggregated solar',
        input_sha256: sha256(spainCsv),
        observed: analyzeObservedMarket(spain),
        composition: 'Fraunhofer Energy-Charts solar aggregate; not independently shown PV-only',
      },
    },
    synchronized_price_descriptives: {
      pearson_hourly_day_ahead_price: varianceProduct > 0 ? round(covariance / Math.sqrt(varianceProduct)) : null,
      both_negative_price_hours: negativeBoth,
      germany_only_negative_hours: germanOnlyNegative,
      spain_only_negative_hours: spanishOnlyNegative,
      neither_negative_hours: n - negativeBoth - germanOnlyNegative - spanishOnlyNegative,
      same_negative_price_sign_hours: pricesSameSign,
    },
    provenance: {
      germany_manifest_schema: germanyManifest.schema,
      spain_manifest_schema: spainManifest.schema,
      spanish_price_source: 'OMIE historical MARGINALPDBC day-ahead ES column',
      spanish_generation_source: 'Fraunhofer ISE Energy-Charts v2/public_power Spain solar, 15-minute MW integrated to hourly MWh',
    },
    non_claims: [
      'No apples-to-apples photovoltaic-specific capture comparison because ES uses general solar aggregate and DE uses PV',
      'No causal identification of energy policies, tariffs or market-design effects',
      'No investment rank, asset profitability, plant-level realization, or annual inference',
      'No physical evidence assurance upgrade or monetary performance evidence',
    ],
  };
}
export function renderEuropeanComparison(result) {
  const german = result.markets.DE.observed, spanish = result.markets.ES.observed, both = result.synchronized_price_descriptives;
  const f = (value) => value === null ? 'n/a' : String(value);
  return [
    '# Policy Lab — Germany–Spain synchronized electricity market comparison (E2)',
    '',
    '**Scope:** ' + result.period_start_inclusive_utc + ' to ' + result.period_end_exclusive_utc + ' (UTC, end exclusive); ' + result.synchronized_hours + ' paired observed market hours.',
    '',
    '| Descriptive statistic | Germany (DE-LU price / DE photovoltaic) | Spain (ES OMIE price / ES solar aggregate) |',
    '|---|---:|---:|',
    '| Hourly unweighted average EUR/MWh | ' + f(german.average_day_ahead_eur_mwh) + ' | ' + f(spanish.average_day_ahead_eur_mwh) + ' |',
    '| System generation-weighted capture-price proxy EUR/MWh | ' + f(german.generation_weighted_solar_capture_eur_mwh) + ' | ' + f(spanish.generation_weighted_solar_capture_eur_mwh) + ' |',
    '| Capture / average-price ratio | ' + f(german.solar_capture_to_average_ratio) + ' | ' + f(spanish.solar_capture_to_average_ratio) + ' |',
    '| Negative-price hours | ' + f(german.negative_price_hours) + ' | ' + f(spanish.negative_price_hours) + ' |',
    '| Negative-price hour share | ' + f(german.negative_price_hour_share) + ' | ' + f(spanish.negative_price_hour_share) + ' |',
    '| Share of source solar energy in negative-price hours | ' + f(german.solar_generation_share_in_negative_hours) + ' | ' + f(spanish.solar_generation_share_in_negative_hours) + ' |',
    '',
    '### Synchronized prices',
    '',
    '- Both markets negative: ' + both.both_negative_price_hours + ' UTC hours',
    '- Germany only negative: ' + both.germany_only_negative_hours + ' UTC hours',
    '- Spain only negative: ' + both.spain_only_negative_hours + ' UTC hours',
    '- Neither market negative: ' + both.neither_negative_hours + ' UTC hours',
    '- Hourly price Pearson correlation within this specific window: ' + f(both.pearson_hourly_day_ahead_price),
    '',
    '### Source handling and limitations',
    '',
    '- **Germany:** SMARD German national photovoltaic power and DE-LU bidding-zone price are not exactly identical geographical coverage.',
    '- **Spain:** OMIE ES day-ahead *hourly* civil-period prices are converted from Europe/Madrid to UTC. Fraunhofer Energy-Charts *quarter-hourly MW* aggregate solar is integrated into hourly MWh. The source does **not** establish PV-only output (may include solar thermal), so capture prices cannot be read as a harmonized PV-specific performance contest.',
    '- Price series from two different operators are matched at exact UTC hours; not at local clock hour.',
    '- Capture price = sum(hourly price * corresponding solar-generation MWh) / sum(solar-generation MWh). This is a **system price exposure proxy**, not realized generator payment.',
    '- **Single-month descriptive result:** not an annual forecast, not a test of policy causality, not an investment ranking, and not evidence of project bankability.',
    '- Snapshot SHA-256 and source URLs are stored in the two manifests; digests verify local identity, not origin authenticity or unchanged remote sources.',
    '- OMIE source files are accessible at https://www.omie.es/en/file-access-list?realdir=marginalpdbc ; Fraunhofer Energy-Charts API documentation at https://api.energy-charts.info/ ; Bundesnetzagentur SMARD data at https://www.smard.de/en.',
    '',
    '### Audit and replay',
    '',
    'Run: npm run research:europe:compare',
    '',
    'Source CSV SHA-256 DE: ' + result.markets.DE.input_sha256,
    '',
    'Source CSV SHA-256 ES: ' + result.markets.ES.input_sha256,
  ].join('\n') + '\n';
}
