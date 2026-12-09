#!/usr/bin/env python3
"""Leak-free learned-detector benchmark on fabricated solar sites (3-way disjoint home split).

Fixes all four evaluation issues flagged across reviews:
  1. 3-way disjoint home split (40% train / 20% cal / 40% test, stratified by weather cell):
     - train_homes (2011-12): model fitting only.
     - cal_homes (2010-11 & 2011-12): strictly unseen homes for freezing 2.2% / 5.0% FPR
       operating thresholds (eliminates train-home overfitting in threshold calibration).
     - test_homes (2012-13): strictly unseen homes for final evaluation.
  2. Home-and-month clustered bootstrap 95% confidence intervals (1,000 resamples) on both
     realized test FPR and fake pass rates.
  3. Source-file exclusion: evaluates peer-feature detectors BOTH when copied source files
     are removed from the peer comparison set (source_excluded_primary) and when left
     inside it (source_in_pool_ablation).
  4. Stronger parametric forger G2B_TILT_CORRELATED (azimuth/tilt skew + AR(1) correlated
     cloud dips + clipping, zero real home files), evaluated both unseen (LOGO) and known.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, IsolationForest, RandomForestClassifier
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SINGLE_SITE_FEATURES = [
    "weather_ratio",
    "day_corr_irr",
    "clear_sky_corr",
    "clear_sky_rmse",
    "ramp_std",
    "ramp_p95",
    "hf_resid_ratio",
    "lag1_resid_autocorr",
    "night_kwh_per_kw",
    "diurnal_skew",
    "clip_frac",
    "daily_cv",
    "peak_to_mean",
]

PEER_FEATURES = [
    "peer_ratio",
    "weather_coherence",
    "day_corr_peer",
    "max_peer_corr",
    "second_peer_corr",
]

ALL_FEATURES = SINGLE_SITE_FEATURES + PEER_FEATURES

BASE_GENERATORS = [
    "G1_CLEAR_SKY",
    "G2_SUNSHINE_SCALED",
    "G3_NEIGHBOUR_TEMPLATE",
    "G4_NEIGHBOUR_BLEND",
    "G5_HISTORICAL_REPLAY",
]
ALL_GENERATORS = [
    "G1_CLEAR_SKY",
    "G2_SUNSHINE_SCALED",
    "G2B_TILT_CORRELATED",
    "G3_NEIGHBOUR_TEMPLATE",
    "G4_NEIGHBOUR_BLEND",
    "G5_HISTORICAL_REPLAY",
]
REALISTIC_BASE = BASE_GENERATORS[1:]  # G2..G5


def _group_arrays(scores, keys):
    uniq = np.unique(keys)
    return [scores[keys == k] for k in uniq]


def _bootstrap_ci_fixed_thr(fscores, fmonths, thr, n_boot=1000, seed=42):
    rng = np.random.default_rng(seed)
    m_groups = _group_arrays(fscores, fmonths)
    n_m = len(m_groups)
    if n_m < 2:
        p = float(np.mean(fscores <= thr))
        return [round(p, 4), round(p, 4)]
    rates = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        idx = rng.integers(0, n_m, size=n_m)
        samp = np.concatenate([m_groups[i] for i in idx])
        rates[b] = float(np.mean(samp <= thr))
    lo, hi = np.quantile(rates, [0.025, 0.975])
    return [round(float(lo), 4), round(float(hi), 4)]


def _bootstrap_ci_oracle(h_scores, h_homes, fscores, fmonths, target_fpr, n_boot=1000, seed=42):
    """Joint home-clustered (threshold) + month-clustered (fakes) bootstrap 95% CI."""
    rng = np.random.default_rng(seed)
    h_groups = _group_arrays(h_scores, h_homes)
    m_groups = _group_arrays(fscores, fmonths)
    n_h = len(h_groups)
    n_m = len(m_groups)
    if n_h < 2 or n_m < 2:
        thr = float(np.quantile(h_scores, 1.0 - target_fpr))
        p = float(np.mean(fscores <= thr))
        return [round(p, 4), round(p, 4)]
    rates = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        hi = rng.integers(0, n_h, size=n_h)
        h_samp = np.concatenate([h_groups[i] for i in hi])
        thr = float(np.quantile(h_samp, 1.0 - target_fpr))
        mi = rng.integers(0, n_m, size=n_m)
        f_samp = np.concatenate([m_groups[i] for i in mi])
        rates[b] = float(np.mean(f_samp <= thr))
    lo, hi = np.quantile(rates, [0.025, 0.975])
    return [round(float(lo), 4), round(float(hi), 4)]


def _bootstrap_ci_fpr(h_scores, h_homes, thr, n_boot=1000, seed=42):
    rng = np.random.default_rng(seed)
    h_groups = _group_arrays(h_scores, h_homes)
    n_h = len(h_groups)
    if n_h < 2:
        r = float(np.mean(h_scores > thr))
        return [round(r, 4), round(r, 4)]
    rates = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        hi = rng.integers(0, n_h, size=n_h)
        samp = np.concatenate([h_groups[i] for i in hi])
        rates[b] = float(np.mean(samp > thr))
    lo, hi = np.quantile(rates, [0.025, 0.975])
    return [round(float(lo), 4), round(float(hi), 4)]


def eval_with_cal(
    cal2010_scores,
    cal2011_scores,
    te_scores,
    te_homes,
    fake_scores_by_gen,
    fake_months_by_gen,
    pool_gens,
    n_boot=1000,
):
    """Evaluate using disjoint-home calibration thresholds (2010-11 & 2011-12) + oracle reference + CIs."""
    thr_c10_22 = float(np.quantile(cal2010_scores, 1.0 - 0.022))
    thr_c10_50 = float(np.quantile(cal2010_scores, 1.0 - 0.050))
    thr_c11_22 = float(np.quantile(cal2011_scores, 1.0 - 0.022))
    thr_ora_22 = float(np.quantile(te_scores, 1.0 - 0.022))
    thr_ora_50 = float(np.quantile(te_scores, 1.0 - 0.050))

    out = {
        "calibration_operating_points": {
            "cal2010_disjoint_target_2p2_realized_test_fpr": round(float(np.mean(te_scores > thr_c10_22)), 4),
            "cal2010_disjoint_target_2p2_realized_test_fpr_ci95": _bootstrap_ci_fpr(te_scores, te_homes, thr_c10_22, n_boot=n_boot, seed=101),
            "cal2010_disjoint_target_5p0_realized_test_fpr": round(float(np.mean(te_scores > thr_c10_50)), 4),
            "cal2011_disjoint_target_2p2_realized_test_fpr": round(float(np.mean(te_scores > thr_c11_22)), 4),
            "cal2011_disjoint_target_2p2_realized_test_fpr_ci95": _bootstrap_ci_fpr(te_scores, te_homes, thr_c11_22, n_boot=n_boot, seed=102),
        }
    }

    def _metrics(fscores, fmonths, seed_offset=0):
        y = np.concatenate([np.zeros(len(te_scores)), np.ones(len(fscores))])
        s = np.concatenate([te_scores, fscores])
        return {
            "n_fakes": int(len(fscores)),
            "roc_auc": round(float(roc_auc_score(y, s)), 4),
            "pr_auc": round(float(average_precision_score(y, s)), 4),
            "fake_pass_at_cal_2p2_fpr": round(float(np.mean(fscores <= thr_c10_22)), 4),
            "fake_pass_at_cal_2p2_fpr_ci95": _bootstrap_ci_fixed_thr(fscores, fmonths, thr_c10_22, n_boot=n_boot, seed=200 + seed_offset),
            "fake_pass_at_cal2011_2p2_fpr": round(float(np.mean(fscores <= thr_c11_22)), 4),
            "fake_pass_at_cal_5p0_fpr": round(float(np.mean(fscores <= thr_c10_50)), 4),
            "fake_pass_at_oracle_2p2_fpr": round(float(np.mean(fscores <= thr_ora_22)), 4),
            "fake_pass_at_oracle_2p2_fpr_ci95": _bootstrap_ci_oracle(te_scores, te_homes, fscores, fmonths, 0.022, n_boot=n_boot, seed=300 + seed_offset),
            "fake_pass_at_oracle_5p0_fpr": round(float(np.mean(fscores <= thr_ora_50)), 4),
        }

    for i, (g, fscores) in enumerate(fake_scores_by_gen.items()):
        out[g] = _metrics(fscores, fake_months_by_gen[g], seed_offset=i)

    pooled_s = np.concatenate([fake_scores_by_gen[g] for g in pool_gens if g in fake_scores_by_gen])
    pooled_m = np.concatenate([fake_months_by_gen[g] for g in pool_gens if g in fake_months_by_gen])
    out["POOLED_G2_G5"] = _metrics(pooled_s, pooled_m, seed_offset=99)
    return out


def select_regime(df, source_in_pool):
    """Build strictly 3-way disjoint cal / train / test splits under the requested peer-pool regime."""
    cal2010_honest = df[(df["year_split"] == "cal_2010_2011") & (df["label"] == 0) & (df["home_split"] == "cal")].copy()
    cal2011_honest = df[(df["year_split"] == "train_2011_2012") & (df["label"] == 0) & (df["home_split"] == "cal")].copy()
    tr_honest = df[(df["year_split"] == "train_2011_2012") & (df["label"] == 0) & (df["home_split"] == "train")].copy()
    te_honest = df[(df["year_split"] == "test_2012_2013") & (df["label"] == 0) & (df["home_split"] == "test")].copy()

    # Assert strict zero home overlap across all three splits
    s_tr = set(tr_honest["home_id"].astype(str))
    s_cal = set(cal2010_honest["home_id"].astype(str)) | set(cal2011_honest["home_id"].astype(str))
    s_te = set(te_honest["home_id"].astype(str))
    assert not (s_tr & s_cal), "home overlap between train and cal"
    assert not (s_tr & s_te), "home overlap between train and test"
    assert not (s_cal & s_te), "home overlap between cal and test"

    def _pick_fakes(split_name, hsplit):
        sub = df[(df["year_split"] == split_name) & (df["label"] == 1) & (df["home_split"] == hsplit)]
        parts = []
        for g in ALL_GENERATORS:
            gs = sub[sub["generator"] == g]
            if g in ("G3_NEIGHBOUR_TEMPLATE", "G4_NEIGHBOUR_BLEND"):
                gs = gs[gs["source_in_pool"] == (1 if source_in_pool else 0)]
            else:
                gs = gs[gs["source_in_pool"] == 0]
            parts.append(gs)
        return pd.concat(parts, ignore_index=True)

    tr_fakes = _pick_fakes("train_2011_2012", "train")
    te_fakes = _pick_fakes("test_2012_2013", "test")
    return cal2010_honest, cal2011_honest, tr_honest, te_honest, tr_fakes, te_fakes


def run_suite(cal2010_honest, cal2011_honest, tr_honest, te_honest, tr_fakes, te_fakes, feature_cols, n_boot=1000):
    X_c10 = cal2010_honest[feature_cols].to_numpy()
    X_c11 = cal2011_honest[feature_cols].to_numpy()
    X_tr_h = tr_honest[feature_cols].to_numpy()
    X_te_h = te_honest[feature_cols].to_numpy()
    te_homes = te_honest["home_id"].astype(str).to_numpy()

    fakes_te_all = {g: te_fakes[te_fakes["generator"] == g][feature_cols].to_numpy() for g in ALL_GENERATORS}
    fmonths_te_all = {g: te_fakes[te_fakes["generator"] == g]["month"].astype(str).to_numpy() for g in ALL_GENERATORS}
    results = {}

    # 1. Unsupervised: IsolationForest on honest-only train_homes 2011-12
    scaler = StandardScaler()
    scaler.fit(X_tr_h)
    iso = IsolationForest(n_estimators=200, contamination="auto", random_state=42, n_jobs=1)
    iso.fit(scaler.transform(X_tr_h))
    results["unsupervised_isolation_forest"] = eval_with_cal(
        -iso.decision_function(scaler.transform(X_c10)),
        -iso.decision_function(scaler.transform(X_c11)),
        -iso.decision_function(scaler.transform(X_te_h)),
        te_homes,
        {g: -iso.decision_function(scaler.transform(X)) for g, X in fakes_te_all.items()},
        fmonths_te_all,
        REALISTIC_BASE,
        n_boot=n_boot,
    )

    # 2. Supervised (trained on original 5 generators G1..G5; tested on G1..G5 AND unseen G2B)
    tr_base = pd.concat([tr_honest, tr_fakes[tr_fakes["generator"].isin(BASE_GENERATORS)]], ignore_index=True)
    X_tr = tr_base[feature_cols].to_numpy()
    y_tr = tr_base["label"].to_numpy()

    for name, clf in [
        ("supervised_hgb", HistGradientBoostingClassifier(max_iter=150, max_depth=6, random_state=42)),
        ("supervised_rf", RandomForestClassifier(n_estimators=200, max_depth=14, random_state=42, n_jobs=1)),
        (
            "supervised_mlp",
            make_pipeline(
                StandardScaler(),
                MLPClassifier(hidden_layer_sizes=(64, 32), max_iter=300, early_stopping=True, random_state=42),
            ),
        ),
    ]:
        clf.fit(X_tr, y_tr)
        results[name] = eval_with_cal(
            clf.predict_proba(X_c10)[:, 1],
            clf.predict_proba(X_c11)[:, 1],
            clf.predict_proba(X_te_h)[:, 1],
            te_homes,
            {g: clf.predict_proba(X)[:, 1] for g, X in fakes_te_all.items()},
            fmonths_te_all,
            REALISTIC_BASE,
            n_boot=n_boot,
        )
        if name == "supervised_rf":
            imp = sorted(zip(feature_cols, clf.feature_importances_), key=lambda kv: -kv[1])
            results["rf_top_features"] = [{"feature": k, "importance": round(float(v), 4)} for k, v in imp[:8]]

    # 3. Supervised INCLUDING G2B in training
    tr_with_g2b = pd.concat([tr_honest, tr_fakes], ignore_index=True)
    clf_g2b = HistGradientBoostingClassifier(max_iter=150, max_depth=6, random_state=42)
    clf_g2b.fit(tr_with_g2b[feature_cols].to_numpy(), tr_with_g2b["label"].to_numpy())
    results["supervised_hgb_with_g2b_known"] = eval_with_cal(
        clf_g2b.predict_proba(X_c10)[:, 1],
        clf_g2b.predict_proba(X_c11)[:, 1],
        clf_g2b.predict_proba(X_te_h)[:, 1],
        te_homes,
        {g: clf_g2b.predict_proba(X)[:, 1] for g, X in fakes_te_all.items()},
        fmonths_te_all,
        REALISTIC_BASE,
        n_boot=n_boot,
    )

    # 4. Leave-One-Generator-Out (unseen forger)
    logo = {}
    for held_out in BASE_GENERATORS:
        tr_sub = pd.concat(
            [tr_honest, tr_fakes[(tr_fakes["generator"].isin(BASE_GENERATORS)) & (tr_fakes["generator"] != held_out)]],
            ignore_index=True,
        )
        clf = HistGradientBoostingClassifier(max_iter=200, max_depth=6, random_state=42)
        clf.fit(tr_sub[feature_cols].to_numpy(), tr_sub["label"].to_numpy())
        ev = eval_with_cal(
            clf.predict_proba(X_c10)[:, 1],
            clf.predict_proba(X_c11)[:, 1],
            clf.predict_proba(X_te_h)[:, 1],
            te_homes,
            {held_out: clf.predict_proba(fakes_te_all[held_out])[:, 1]},
            {held_out: fmonths_te_all[held_out]},
            [held_out],
            n_boot=n_boot,
        )
        logo[held_out] = {
            **ev[held_out],
            "cal2010_disjoint_realized_test_fpr": ev["calibration_operating_points"]["cal2010_disjoint_target_2p2_realized_test_fpr"],
            "cal2011_disjoint_realized_test_fpr": ev["calibration_operating_points"]["cal2011_disjoint_target_2p2_realized_test_fpr"],
        }
    logo["G2B_TILT_CORRELATED"] = {
        **results["supervised_hgb"]["G2B_TILT_CORRELATED"],
        "cal2010_disjoint_realized_test_fpr": results["supervised_hgb"]["calibration_operating_points"]["cal2010_disjoint_target_2p2_realized_test_fpr"],
        "cal2011_disjoint_realized_test_fpr": results["supervised_hgb"]["calibration_operating_points"]["cal2011_disjoint_target_2p2_realized_test_fpr"],
    }
    results["leave_one_generator_out_hgb"] = logo

    return results


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--features", required=True)
    p.add_argument("--g2b-screen", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--n-boot", type=int, default=1000)
    args = p.parse_args()

    df = pd.read_csv(args.features)
    g2b_screen = json.loads(Path(args.g2b_screen).read_text(encoding="utf-8"))

    c10_h, c11_h, tr_h, te_h, tr_f_out, te_f_out = select_regime(df, source_in_pool=False)
    _, _, _, _, tr_f_in, te_f_in = select_regime(df, source_in_pool=True)

    report = {
        "schema": "policylab.fabricated_site_learned_detector_hardened.v2",
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "fixes_applied": [
            "three_way_disjoint_40_20_40_cell_stratified_home_split",
            "disjoint_calibration_homes_2010_2011_and_2011_2012",
            "home_and_month_clustered_bootstrap_95_ci",
            "source_file_excluded_from_peer_comparison_set",
            "stronger_parametric_forger_G2B_tilt_and_AR1_clouds",
        ],
        "split": {
            "weather_cells_populated": int(te_h["cell"].nunique()),
            "train_homes_count": int(tr_h["home_id"].nunique()),
            "cal_homes_count": int(c10_h["home_id"].nunique()),
            "test_homes_count": int(te_h["home_id"].nunique()),
            "calibration_2010_period": "2010-07 to 2011-06 (disjoint cal_homes only)",
            "calibration_2011_period": "2011-07 to 2012-06 (disjoint cal_homes only)",
            "train_period": "2011-07 to 2012-06 (train_homes only)",
            "test_period": "2012-07 to 2013-06 (test_homes only, zero home overlap with train or cal)",
            "cal2010_honest": int(len(c10_h)),
            "cal2011_honest": int(len(c11_h)),
            "train_honest": int(len(tr_h)),
            "train_fakes_base_G1_G5": int(tr_f_out["generator"].isin(BASE_GENERATORS).sum()),
            "test_honest": int(len(te_h)),
            "test_fakes_base_G1_G5": int(te_f_out["generator"].isin(BASE_GENERATORS).sum()),
            "test_fakes_G2B": int((te_f_out["generator"] == "G2B_TILT_CORRELATED").sum()),
            "bootstrap_resamples": int(args.n_boot),
        },
        "g2b_rule_screen": g2b_screen,
        "feature_sets": {
            "single_site_irradiance": SINGLE_SITE_FEATURES,
            "full_with_peers": ALL_FEATURES,
        },
        "results": {
            "source_excluded_primary": {
                "single_site_irradiance": run_suite(c10_h, c11_h, tr_h, te_h, tr_f_out, te_f_out, SINGLE_SITE_FEATURES, n_boot=args.n_boot),
                "full_with_peers": run_suite(c10_h, c11_h, tr_h, te_h, tr_f_out, te_f_out, ALL_FEATURES, n_boot=args.n_boot),
            },
            "source_in_pool_ablation": {
                "full_with_peers": run_suite(c10_h, c11_h, tr_h, te_h, tr_f_in, te_f_in, ALL_FEATURES, n_boot=args.n_boot),
            },
        },
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_path}")
    print("SPLIT:", report["split"])
    for regime, fsets in report["results"].items():
        for fset, models in fsets.items():
            print(f"\n=== {regime} :: {fset} ===")
            for mname in ["unsupervised_isolation_forest", "supervised_hgb", "supervised_rf", "supervised_mlp", "supervised_hgb_with_g2b_known"]:
                res = models[mname]
                op = res["calibration_operating_points"]
                p = res["POOLED_G2_G5"]
                g2b = res["G2B_TILT_CORRELATED"]
                print(
                    f"  {mname:30s} [c10FPR={op['cal2010_disjoint_target_2p2_realized_test_fpr']*100:4.1f}% c11FPR={op['cal2011_disjoint_target_2p2_realized_test_fpr']*100:4.1f}%] "
                    f"G2-G5 cal10={p['fake_pass_at_cal_2p2_fpr']*100:5.1f}% {p['fake_pass_at_cal_2p2_fpr_ci95']} "
                    f"ora={p['fake_pass_at_oracle_2p2_fpr']*100:5.1f}% {p['fake_pass_at_oracle_2p2_fpr_ci95']} | "
                    f"G2B ora={g2b['fake_pass_at_oracle_2p2_fpr']*100:5.1f}% {g2b['fake_pass_at_oracle_2p2_fpr_ci95']}"
                )
            print("  leave_one_generator_out_hgb:")
            for g, m in models["leave_one_generator_out_hgb"].items():
                print(
                    f"    {g:22s} [c10FPR={m['cal2010_disjoint_realized_test_fpr']*100:4.1f}% c11FPR={m['cal2011_disjoint_realized_test_fpr']*100:4.1f}%] "
                    f"cal10={m['fake_pass_at_cal_2p2_fpr']*100:5.1f}% ora={m['fake_pass_at_oracle_2p2_fpr']*100:5.1f}% {m['fake_pass_at_oracle_2p2_fpr_ci95']}"
                )


if __name__ == "__main__":
    main()
