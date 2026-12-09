import { describe, expect, it } from 'vitest';
import {
  assessMappedGenerationCsv,
  suggestGenerationMapping,
  timestampsNeedOffset,
} from './mappedGenerationAssessment.js';
import { makeClaimReadinessMatrix } from './claimReadinessMatrix.js';
import { makeEvidenceCheckBrief } from './e11ProductBrief.js';
import { portableE7Report } from './e7ExternalAssessment.js';

const TW_KWH_CSV = [
  'Timestamp,PV_Output_kWh,Ambient_C',
  '2026-11-01T08:00:00+08:00,1.25,24.1',
  '2026-11-01T08:30:00+08:00,2.10,25.0',
  '2026-11-01T09:00:00+08:00,3.40,26.2',
].join('\n') + '\n';

const LOCAL_KW_15M_CSV = [
  'Recorded Time,AC Power (kW)',
  '2026-11-01 09:00,12.0',
  '2026-11-01 09:15,16.0',
  '2026-11-01 09:30,20.0',
].join('\n') + '\n';

describe('Mapped generation CSV adapter (L0 generation-only)', () => {
  it('suggests unambiguous timestamp/output columns and detects missing offsets', () => {
    expect(suggestGenerationMapping(['Timestamp', 'PV_Output_kWh', 'Ambient_C'])).toEqual({
      timestampColumn: 'Timestamp',
      outputColumn: 'PV_Output_kWh',
      unit: 'kwh',
    });
    expect(suggestGenerationMapping(['Recorded Time', 'AC Power (kW)'])).toEqual({
      timestampColumn: '',
      outputColumn: 'AC Power (kW)',
      unit: 'kw',
    });
    expect(timestampsNeedOffset(TW_KWH_CSV, 'Timestamp')).toBe(false);
    expect(timestampsNeedOffset(LOCAL_KW_15M_CSV, 'Recorded Time')).toBe(true);
  });

  it('evaluates a 30-min Taiwan kWh CSV, blocks all 3 surplus policies, and builds brief + matrix', async () => {
    const report = await assessMappedGenerationCsv({
      text: TW_KWH_CSV,
      capacityKw: 10,
      timestampColumn: 'Timestamp',
      outputColumn: 'PV_Output_kWh',
      unit: 'kwh',
      filename: 'campus_site_a.csv',
    });
    expect(report.provenance_level).toBe('L0');
    expect(report.source_type).toBe('BROWSER_LOCAL_MAPPED_GENERATION_CSV');
    expect(report.support[0].value).toBe(6.75);
    expect(report.policies).toHaveLength(3);
    expect(report.policies.every((p) => p.result === 'BLOCKED' && p.admitted_maximum_kwh === 0)).toBe(true);
    expect(report.original_objects.evidence.intervals).toHaveLength(3);

    const matrix = makeClaimReadinessMatrix(report);
    expect(matrix.observation_claims[0].value_kwh).toBe(6.75);
    expect(matrix.energy_rights.classification).toBe('BLOCKED_BY_ALL_THREE_RESEARCH_POLICIES');

    const brief = makeEvidenceCheckBrief(report);
    expect(brief).toContain('6.75 kWh');
    expect(brief).toContain('NOT independently metered grid export');

    const portable = portableE7Report(report);
    expect(portable.claim_readiness).toEqual(matrix);
    expect(portable.original_objects.raw_intervals_withheld_for_privacy).toBe(true);
  });

  it('converts 15-minute average kW to kWh with explicit UTC offset', async () => {
    const report = await assessMappedGenerationCsv({
      text: LOCAL_KW_15M_CSV,
      capacityKw: 25,
      timestampColumn: 'Recorded Time',
      outputColumn: 'AC Power (kW)',
      unit: 'kw',
      utcOffset: '+08:00',
      filename: 'inverter_15m.csv',
    });
    // (12 + 16 + 20) kW * 0.25 h = 12 kWh
    expect(report.support[0].value).toBe(12);
    expect(report.input_integrity_screen.cadence_minutes).toBe(15);
    expect(report.policies.every((p) => p.result === 'BLOCKED')).toBe(true);
  });

  it('fails closed on missing offset, ambiguous dates, and nameplate violations', async () => {
    await expect(assessMappedGenerationCsv({
      text: LOCAL_KW_15M_CSV,
      capacityKw: 25,
      timestampColumn: 'Recorded Time',
      outputColumn: 'AC Power (kW)',
      unit: 'kw',
    })).rejects.toThrow(/explicit fixed UTC offset/i);

    const ambiguous = 'Date,kWh\n01/02/2026 09:00,1.0\n01/02/2026 10:00,2.0\n';
    await expect(assessMappedGenerationCsv({
      text: ambiguous,
      capacityKw: 5,
      timestampColumn: 'Date',
      outputColumn: 'kWh',
      unit: 'kwh',
      utcOffset: '+08:00',
    })).rejects.toThrow(/ambiguous date formats are rejected/i);

    await expect(assessMappedGenerationCsv({
      text: TW_KWH_CSV,
      capacityKw: 5, // 3.4 kWh in 30 min = 6.8 kW > 5 * 1.1
      timestampColumn: 'Timestamp',
      outputColumn: 'PV_Output_kWh',
      unit: 'kwh',
    })).rejects.toThrow(/exceeds declared 5 kW nameplate/i);
  });

  it('accepts daily YYYY-MM-DD rows with explicit offset and supports >10,000 15-minute rows (up to 40,000)', async () => {
    const dailyCsv = [
      'Date,Daily_kWh',
      '2026-11-01,24.5',
      '2026-11-02,18.0',
      '2026-11-03,31.2',
    ].join('\n') + '\n';
    const dailyReport = await assessMappedGenerationCsv({
      text: dailyCsv,
      capacityKw: 10,
      timestampColumn: 'Date',
      outputColumn: 'Daily_kWh',
      unit: 'kwh',
      utcOffset: '+08:00',
      filename: 'daily.csv',
    });
    expect(dailyReport.support[0].value).toBe(73.7);
    expect(dailyReport.input_integrity_screen.cadence_minutes).toBe(1440);
    expect(dailyReport.policies.every((p) => p.result === 'BLOCKED')).toBe(true);

    // 12,000 15-minute rows (~125 days, exceeding the old 10,000-row cap)
    const startMs = Date.parse('2026-01-01T00:00:00Z');
    const lines = ['Timestamp,kWh'];
    for (let i = 0; i < 12000; i += 1) {
      lines.push(`${new Date(startMs + i * 900_000).toISOString()},0.5`);
    }
    const bigReport = await assessMappedGenerationCsv({
      text: `${lines.join('\n')}\n`,
      capacityKw: 10,
      timestampColumn: 'Timestamp',
      outputColumn: 'kWh',
      unit: 'kwh',
      filename: 'year_15min.csv',
    });
    expect(bigReport.input_integrity_screen.rows_checked).toBe(12000);
    expect(bigReport.support[0].value).toBe(6000);
  });
});
