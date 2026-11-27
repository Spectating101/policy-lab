// @vitest-environment node
// Pure data test: Node's fileURLToPath rejects the jsdom URL class, so run it in the node environment.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LEDGER_DAY_TOTAL_KWH, LEDGER_HOURLY_KWH, hourlyFromCsv, ledgerIntervals } from './ledgerDay';

const csv = readFileSync(fileURLToPath(new URL('../../public/data/rc1_site_a_public_48h.csv', import.meta.url)), 'utf8');

describe('front-page ledger day', () => {
  it('matches the published Site A counter hour by hour', () => {
    expect(hourlyFromCsv(csv)).toEqual([...LEDGER_HOURLY_KWH]);
  });

  it('totals the day the inverter counter reports', () => {
    const sum = LEDGER_HOURLY_KWH.reduce((a, b) => a + b, 0);
    expect(Math.round(sum * 100) / 100).toBe(LEDGER_DAY_TOTAL_KWH);
    expect(csv).toContain('2025-08-18 20:00:00,0.1482,183.5200');
  });

  it('builds 24 contiguous hourly intervals in UTC', () => {
    const intervals = ledgerIntervals();
    expect(intervals).toHaveLength(24);
    expect(intervals[0].window_start).toBe('2025-08-17T21:00:00Z');
    expect(intervals[23].window_end).toBe('2025-08-18T21:00:00Z');
  });
});
