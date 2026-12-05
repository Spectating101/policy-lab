import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts/fabricated_site_learned_detector.py');
const RESULTS = path.join(ROOT, 'docs/research/fabricated_site_benchmark_v1/LEARNED_DETECTOR_RESULTS.json');

const FEATURES = [
  'weather_ratio', 'day_corr_irr', 'clear_sky_corr', 'clear_sky_rmse', 'ramp_std', 'ramp_p95',
  'hf_resid_ratio', 'lag1_resid_autocorr', 'night_kwh_per_kw', 'diurnal_skew', 'clip_frac',
  'daily_cv', 'peak_to_mean', 'peer_ratio', 'weather_coherence', 'day_corr_peer',
  'max_peer_corr', 'second_peer_corr',
];
const GENS = ['G1_CLEAR_SKY', 'G2_SUNSHINE_SCALED', 'G3_NEIGHBOUR_TEMPLATE', 'G4_NEIGHBOUR_BLEND', 'G5_HISTORICAL_REPLAY'];

// The study needs numpy and scikit-learn, which the shared CI job does not install.
let mlLibraries = true;
try {
  execFileSync('python3', ['-c', 'import numpy, sklearn'], { stdio: 'pipe' });
} catch {
  mlLibraries = false;
}

test('fabricated_site_learned_detector.py runs end-to-end on synthetic features CSV', { skip: mlLibraries ? false : 'numpy or scikit-learn not installed' }, () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'fab-ml-test-'));
  try {
    const csvPath = path.join(tmp, 'features.csv');
    const outPath = path.join(tmp, 'out.json');
    const rows = [`label,generator,year_split,month,cell,${FEATURES.join(',')}`];
    let seed = 1;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (const split of ['train_2011_2012', 'test_2012_2013']) {
      for (let i = 0; i < 60; i += 1) {
        const vals = FEATURES.map(() => (0.5 + (rand() - 0.5) * 0.2).toFixed(4));
        rows.push(`0,HONEST,${split},2012-01,"-33.5,151.5",${vals.join(',')}`);
      }
      for (const [gi, g] of GENS.entries()) {
        for (let i = 0; i < 15; i += 1) {
          const shift = gi < 2 ? 0.6 : 0.05;
          const vals = FEATURES.map(() => (0.5 + shift + (rand() - 0.5) * 0.2).toFixed(4));
          rows.push(`1,${g},${split},2012-01,"-33.5,151.5",${vals.join(',')}`);
        }
      }
    }
    writeFileSync(csvPath, `${rows.join('\n')}\n`, 'utf8');
    execFileSync('python3', [SCRIPT, '--features', csvPath, '--out', outPath], {
      env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
      stdio: 'pipe',
    });
    const out = JSON.parse(readFileSync(outPath, 'utf8'));
    assert.equal(out.schema, 'policylab.fabricated_site_learned_detector.v1');
    for (const fset of ['single_site_irradiance', 'full_with_peers']) {
      for (const model of ['unsupervised_isolation_forest', 'supervised_hgb', 'supervised_rf', 'supervised_mlp', 'leave_one_generator_out_hgb']) {
        assert.ok(out.results[fset][model], `missing ${fset}.${model}`);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('committed LEARNED_DETECTOR_RESULTS.json has valid schema and complete models', () => {
  const data = JSON.parse(readFileSync(RESULTS, 'utf8'));
  assert.equal(data.schema, 'policylab.fabricated_site_learned_detector.v1');
  assert.equal(data.split.train_period, '2011-07 to 2012-06');
  assert.equal(data.split.test_period, '2012-07 to 2013-06');
  assert.ok(data.results.full_with_peers.supervised_mlp.POOLED_G2_G5.roc_auc > 0.5);
  assert.ok(data.results.full_with_peers.unsupervised_isolation_forest.POOLED_G2_G5.fake_pass_at_2p2_fpr > 0.9);
});
