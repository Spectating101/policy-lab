import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts/fabricated_site_hardened_detector.py');
const RESULTS = path.join(ROOT, 'docs/research/fabricated_site_benchmark_v1/LEARNED_DETECTOR_HARDENED_RESULTS.json');

const FEATURES = [
  'weather_ratio', 'day_corr_irr', 'clear_sky_corr', 'clear_sky_rmse', 'ramp_std', 'ramp_p95',
  'hf_resid_ratio', 'lag1_resid_autocorr', 'night_kwh_per_kw', 'diurnal_skew', 'clip_frac',
  'daily_cv', 'peak_to_mean', 'peer_ratio', 'weather_coherence', 'day_corr_peer',
  'max_peer_corr', 'second_peer_corr',
];
const ALL_GENS = [
  'G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G2B_TILT_CORRELATED',
  'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY',
];

let mlLibraries = true;
try {
  execFileSync('python3', ['-c', 'import numpy, pandas, sklearn'], { stdio: 'pipe' });
} catch {
  mlLibraries = false;
}

test('fabricated_site_hardened_detector.py runs end-to-end on synthetic 3-way disjoint splits with CIs', { skip: mlLibraries ? false : 'numpy, pandas or sklearn not installed' }, () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'fab-ml-hardened-'));
  try {
    const csvPath = path.join(tmp, 'features.csv');
    const screenPath = path.join(tmp, 'g2b.json');
    const outPath = path.join(tmp, 'out.json');
    const rows = [`label,generator,year_split,home_split,home_id,source_in_pool,month,cell,${FEATURES.join(',')}`];
    let seed = 7;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    const mkVals = (shift) => FEATURES.map(() => (0.5 + shift + (rand() - 0.5) * 0.2).toFixed(4)).join(',');

    for (let h = 0; h < 20; h += 1) {
      for (const m of ['2011-01', '2011-02']) rows.push(`0,HONEST,cal_2010_2011,cal,C${h},0,${m},"-33.5,151.5",${mkVals(0)}`);
      for (const m of ['2012-01', '2012-02']) rows.push(`0,HONEST,train_2011_2012,cal,C${h},0,${m},"-33.5,151.5",${mkVals(0)}`);
    }
    for (const [split, hsplit, prefix, months] of [
      ['train_2011_2012', 'train', 'TR', ['2012-01', '2012-02']],
      ['test_2012_2013', 'test', 'TE', ['2013-01', '2013-02']],
    ]) {
      for (let h = 0; h < 20; h += 1) {
        for (const m of months) rows.push(`0,HONEST,${split},${hsplit},${prefix}${h},0,${m},"-33.5,151.5",${mkVals(0)}`);
      }
      for (const [gi, g] of ALL_GENS.entries()) {
        const shift = gi < 2 ? 0.5 : 0.08;
        for (const m of months) {
          for (let i = 0; i < 6; i += 1) {
            rows.push(`1,${g},${split},${hsplit},FAKE-${g}-${i},0,${m},"-33.5,151.5",${mkVals(shift)}`);
            if (g === 'G3_NEIGHBOUR_TEMPLATE' || g === 'G4_NEIGHBOUR_BLEND') {
              rows.push(`1,${g},${split},${hsplit},FAKE-${g}-${i},1,${m},"-33.5,151.5",${mkVals(shift + 0.15)}`);
            }
          }
        }
      }
    }
    writeFileSync(csvPath, `${rows.join('\n')}\n`, 'utf8');
    writeFileSync(screenPath, JSON.stringify({ generator: 'G2B_TILT_CORRELATED', n: 12, F1P_STRICT: { passed: 12, pass_rate: 1 } }));

    execFileSync('python3', [SCRIPT, '--features', csvPath, '--g2b-screen', screenPath, '--out', outPath, '--n-boot', '50'], {
      env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
      stdio: 'pipe',
    });
    const out = JSON.parse(readFileSync(outPath, 'utf8'));
    assert.equal(out.schema, 'policylab.fabricated_site_learned_detector_hardened.v2');
    const hgb = out.results.source_excluded_primary.full_with_peers.supervised_hgb;
    assert.equal(hgb.POOLED_G2_G5.fake_pass_at_oracle_2p2_fpr_ci95.length, 2);
    assert.equal(hgb.calibration_operating_points.cal2010_disjoint_target_2p2_realized_test_fpr_ci95.length, 2);
    assert.ok(out.results.source_excluded_primary.full_with_peers.leave_one_generator_out_hgb.G2B_TILT_CORRELATED);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('committed LEARNED_DETECTOR_HARDENED_RESULTS.json records 3-way disjoint split, CIs, and G2b', () => {
  const data = JSON.parse(readFileSync(RESULTS, 'utf8'));
  assert.equal(data.schema, 'policylab.fabricated_site_learned_detector_hardened.v2');
  assert.equal(data.split.weather_cells_populated, 3);
  assert.equal(data.g2b_rule_screen.n, 720);
  assert.equal(data.g2b_rule_screen.F1P_STRICT.pass_rate, 1);
  const excl = data.results.source_excluded_primary;
  assert.equal(excl.full_with_peers.supervised_hgb.POOLED_G2_G5.fake_pass_at_oracle_2p2_fpr_ci95.length, 2);
  assert.ok(excl.full_with_peers.supervised_hgb.POOLED_G2_G5.fake_pass_at_oracle_2p2_fpr > 0.25);
  assert.ok(excl.single_site_irradiance.leave_one_generator_out_hgb.G2B_TILT_CORRELATED.fake_pass_at_oracle_2p2_fpr > 0.40);
});
