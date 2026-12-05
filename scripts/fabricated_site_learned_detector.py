#!/usr/bin/env python3
"""Learned-detector benchmark on the 2,880 fabricated solar sites (plus G1 clear-sky).

Evaluates three threat regimes under strict temporal split (train 2011-12, test 2012-13):
  1. Unsupervised (honest-only training): IsolationForest
  2. Supervised (all generators known): HistGradientBoostingClassifier, RandomForestClassifier
  3. Unseen forger (Leave-One-Generator-Out): HistGradientBoostingClassifier trained on 4
     generators in 2011-12, tested on the held-out 5th generator in 2012-13.

Also runs an ablation comparing:
  - single_site_irradiance: site + NASA POWER irradiance features only (no peer series)
  - full_with_peers: all features including peer coherence and max single-peer correlation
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
GENERATORS = [
    "G1_CLEAR_SKY",
    "G2_SUNSHINE_SCALED",
    "G3_NEIGHBOUR_TEMPLATE",
    "G4_NEIGHBOUR_BLEND",
    "G5_HISTORICAL_REPLAY",
]
REALISTIC_GENS = GENERATORS[1:]  # G2..G5


def eval_scores(honest_scores, fake_scores_by_gen):
    """Evaluate ROC-AUC, PR-AUC, and fake pass rates at 2.2% and 5.0% honest FPR."""
    thr_22 = float(np.quantile(honest_scores, 1.0 - 0.022))
    thr_50 = float(np.quantile(honest_scores, 1.0 - 0.050))
    out = {}
    for g, fscores in fake_scores_by_gen.items():
        y = np.concatenate([np.zeros(len(honest_scores)), np.ones(len(fscores))])
        s = np.concatenate([honest_scores, fscores])
        out[g] = {
            "n_fakes": int(len(fscores)),
            "roc_auc": round(float(roc_auc_score(y, s)), 4),
            "pr_auc": round(float(average_precision_score(y, s)), 4),
            "fake_pass_at_2p2_fpr": round(float(np.mean(fscores <= thr_22)), 4),
            "fake_pass_at_5p0_fpr": round(float(np.mean(fscores <= thr_50)), 4),
        }
    pooled = np.concatenate([fake_scores_by_gen[g] for g in REALISTIC_GENS if g in fake_scores_by_gen])
    y_p = np.concatenate([np.zeros(len(honest_scores)), np.ones(len(pooled))])
    s_p = np.concatenate([honest_scores, pooled])
    out["POOLED_G2_G5"] = {
        "n_fakes": int(len(pooled)),
        "roc_auc": round(float(roc_auc_score(y_p, s_p)), 4),
        "pr_auc": round(float(average_precision_score(y_p, s_p)), 4),
        "fake_pass_at_2p2_fpr": round(float(np.mean(pooled <= thr_22)), 4),
        "fake_pass_at_5p0_fpr": round(float(np.mean(pooled <= thr_50)), 4),
    }
    return out


def run_suite(df, feature_cols):
    train = df[df["year_split"] == "train_2011_2012"].copy()
    test = df[df["year_split"] == "test_2012_2013"].copy()

    honest_tr = train[train["label"] == 0]
    honest_te = test[test["label"] == 0]
    fakes_te = {g: test[test["generator"] == g] for g in GENERATORS}

    results = {}

    # 1. Unsupervised: IsolationForest on honest-only 2011-12
    scaler = StandardScaler()
    X_tr_h = scaler.fit_transform(honest_tr[feature_cols].to_numpy())
    iso = IsolationForest(n_estimators=200, contamination="auto", random_state=42, n_jobs=1)
    iso.fit(X_tr_h)
    # Higher score = more anomalous (fake)
    h_iso = -iso.decision_function(scaler.transform(honest_te[feature_cols].to_numpy()))
    f_iso = {g: -iso.decision_function(scaler.transform(fakes_te[g][feature_cols].to_numpy())) for g in GENERATORS}
    results["unsupervised_isolation_forest"] = eval_scores(h_iso, f_iso)

    # 2. Supervised (all generators known): HistGradientBoosting, RandomForest, MLP
    X_tr = train[feature_cols].to_numpy()
    y_tr = train["label"].to_numpy()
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
        h_s = clf.predict_proba(honest_te[feature_cols].to_numpy())[:, 1]
        f_s = {g: clf.predict_proba(fakes_te[g][feature_cols].to_numpy())[:, 1] for g in GENERATORS}
        results[name] = eval_scores(h_s, f_s)
        if name == "supervised_rf":
            imp = sorted(zip(feature_cols, clf.feature_importances_), key=lambda kv: -kv[1])
            results["rf_top_features"] = [{"feature": k, "importance": round(float(v), 4)} for k, v in imp[:8]]

    # 3. Leave-One-Generator-Out (unseen forger): train on honest + 4 generators (2011-12), test on held-out generator (2012-13)
    logo_scores = {}
    logo_honest_thr = {}
    for held_out in GENERATORS:
        tr_sub = train[train["generator"] != held_out]
        clf = HistGradientBoostingClassifier(max_iter=200, max_depth=6, random_state=42)
        clf.fit(tr_sub[feature_cols].to_numpy(), tr_sub["label"].to_numpy())
        h_s = clf.predict_proba(honest_te[feature_cols].to_numpy())[:, 1]
        f_s = clf.predict_proba(fakes_te[held_out][feature_cols].to_numpy())[:, 1]
        thr_22 = float(np.quantile(h_s, 1.0 - 0.022))
        thr_50 = float(np.quantile(h_s, 1.0 - 0.050))
        y = np.concatenate([np.zeros(len(h_s)), np.ones(len(f_s))])
        s = np.concatenate([h_s, f_s])
        logo_scores[held_out] = {
            "n_fakes": int(len(f_s)),
            "roc_auc": round(float(roc_auc_score(y, s)), 4),
            "pr_auc": round(float(average_precision_score(y, s)), 4),
            "fake_pass_at_2p2_fpr": round(float(np.mean(f_s <= thr_22)), 4),
            "fake_pass_at_5p0_fpr": round(float(np.mean(f_s <= thr_50)), 4),
        }
    results["leave_one_generator_out_hgb"] = logo_scores

    return results


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--features", required=True)
    p.add_argument("--out", required=True)
    args = p.parse_args()

    df = pd.read_csv(args.features)
    report = {
        "schema": "policylab.fabricated_site_learned_detector.v1",
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "split": {
            "train_period": "2011-07 to 2012-06",
            "test_period": "2012-07 to 2013-06",
            "train_honest": int((df["year_split"].eq("train_2011_2012") & df["label"].eq(0)).sum()),
            "train_fakes": int((df["year_split"].eq("train_2011_2012") & df["label"].eq(1)).sum()),
            "test_honest": int((df["year_split"].eq("test_2012_2013") & df["label"].eq(0)).sum()),
            "test_fakes": int((df["year_split"].eq("test_2012_2013") & df["label"].eq(1)).sum()),
        },
        "feature_sets": {
            "single_site_irradiance": SINGLE_SITE_FEATURES,
            "full_with_peers": ALL_FEATURES,
        },
        "results": {
            "single_site_irradiance": run_suite(df, SINGLE_SITE_FEATURES),
            "full_with_peers": run_suite(df, ALL_FEATURES),
        },
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_path}")
    for fset in ["single_site_irradiance", "full_with_peers"]:
        print(f"\n=== {fset} ===")
        for model, res in report["results"][fset].items():
            if not isinstance(res, dict):
                print(f"  {model}: {res}")
                continue
            print(f"  {model}:")
            for g, m in res.items():
                print(f"    {g:22s} AUC={m['roc_auc']:.4f}  pass@2.2%FPR={m['fake_pass_at_2p2_fpr']*100:5.1f}%  pass@5.0%FPR={m['fake_pass_at_5p0_fpr']*100:5.1f}%")


if __name__ == "__main__":
    main()
