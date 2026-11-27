/**
 * One real day for the front-page ledger: published Site A, 18 August 2025.
 *
 * Source: frontend/public/data/rc1_site_a_public_48h.csv (Linca and colleagues,
 * PV-Generation-Dataset, CC BY 4.0). Each value is the hour's increase in the
 * inverter's own daily energy counter (`daily_energy_kwh`), local time UTC+03:00.
 * Night rows with a blank counter add nothing. ledgerDay.test.js re-derives these
 * numbers from the CSV, so they cannot drift from the published file.
 */
export const LEDGER_SITE = Object.freeze({
  label: 'Site A',
  description: '50 kW rooftop inverter, public data',
  date: '2025-08-18',
  dateLabel: '18 August 2025',
  utcOffset: '+03:00',
  capacityKw: 50,
  source: 'PV-Generation-Dataset, CC BY 4.0',
  csv: './data/rc1_site_a_public_48h.csv',
});

export const LEDGER_HOURLY_KWH = Object.freeze([
  0, 0, 0, 0, 0, 0, 0.1, 1.3, 5.18, 12.8, 10.48, 19.56,
  20.55, 29.59, 42.79, 19.99, 5.52, 12.21, 2.33, 0.95, 0.17, 0, 0, 0,
]);

export const LEDGER_DAY_TOTAL_KWH = 183.52;

/** Normalized generation intervals, in the shape assessClaimReadiness reads. */
export function ledgerIntervals() {
  const midnight = Date.parse(`${LEDGER_SITE.date}T00:00:00${LEDGER_SITE.utcOffset}`);
  const iso = (millis) => new Date(millis).toISOString().replace('.000Z', 'Z');
  return LEDGER_HOURLY_KWH.map((kwh, hour) => ({
    window_start: iso(midnight + hour * 3_600_000),
    window_end: iso(midnight + (hour + 1) * 3_600_000),
    generation_kwh: kwh,
  }));
}

/** Hourly kWh from the published CSV text, for the drift test. */
export function hourlyFromCsv(text, date = LEDGER_SITE.date) {
  const rows = text.trim().split(/\r?\n/).slice(1).map((line) => line.split(','));
  let previous = 0;
  return rows
    .filter(([stamp]) => stamp.startsWith(date))
    .map(([, , daily]) => {
      const counter = daily === '' ? previous : Number(daily);
      const kwh = Math.round((counter - previous) * 100) / 100;
      previous = counter;
      return kwh;
    });
}
