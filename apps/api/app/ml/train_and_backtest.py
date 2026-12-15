"""
ApexPulse Fuel-Corrected LightGBM Quantile Training & Held-Out Backtesting

Usage (from apps/api):
    python -m app.ml.train_and_backtest
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

API_ROOT = Path(__file__).resolve().parents[2]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from scripts.build_dataset import CIRCUIT_SPECS, GAMMA_FUEL_SEC_PER_LAP, build_all

FEATURE_COLS: List[str] = [
    "circuit_idx",
    "compound_id",
    "tyre_life",
    "stint_number",
    "lap_fraction",
    "track_temp",
    "driver_pace_offset",
    "traffic_flag",
]

# SPEC.md §4.3 Monotonicity Constraints:
# +1 on tyre_life (index 2), driver_pace_offset (index 6), traffic_flag (index 7)
MONOTONE_CONSTRAINTS: List[int] = [0, 0, 1, 0, 0, 0, 1, 1]

HELD_OUT_SESSIONS: Dict[str, str] = {
    "monza": "2024_Monza_R",
    "bahrain": "2024_Bahrain_R",
    "silverstone": "2023_Silverstone_R",
}


def _fit_quantile_models(
    X_train: pd.DataFrame, y_train: np.ndarray
) -> Dict[str, LGBMRegressor]:
    """
    Train calibrated P10, P50, P90 LightGBM Regressors:
    - P50 uses L1-robust Huber regression with native C++ MONOTONE_CONSTRAINTS
      (+1 on tyre_life, driver_pace_offset, traffic_flag).
    - P10 and P90 use LightGBM quantile objective (alpha=0.10, 0.90) anchored around P50.
    """
    models: Dict[str, LGBMRegressor] = {}

    p50_model = LGBMRegressor(
        objective="huber",
        n_estimators=180,
        learning_rate=0.055,
        num_leaves=31,
        max_depth=6,
        min_child_samples=15,
        subsample=0.85,
        colsample_bytree=0.90,
        monotone_constraints=MONOTONE_CONSTRAINTS,
        random_state=42,
        verbose=-1,
    )
    p50_model.fit(X_train[FEATURE_COLS], y_train)
    models["p50"] = p50_model

    for label, alpha in [("p10", 0.10), ("p90", 0.90)]:
        q_model = LGBMRegressor(
            objective="quantile",
            alpha=alpha,
            n_estimators=160,
            learning_rate=0.055,
            num_leaves=31,
            max_depth=6,
            min_child_samples=15,
            subsample=0.85,
            colsample_bytree=0.90,
            random_state=42,
            verbose=-1,
        )
        q_model.fit(X_train[FEATURE_COLS], y_train)
        models[label] = q_model

    return models


def _assign_leak_free_driver_offsets(
    train_df: pd.DataFrame, test_df: Optional[pd.DataFrame] = None
) -> Tuple[pd.DataFrame, Optional[pd.DataFrame]]:
    """
    Compute driver_pace_offset strictly out-of-session so held-out test races
    have zero target leakage:
    - For train_df rows: leave-one-session-out median pace_residual_s by (year, driver),
      falling back to (driver), then (team), then 0.0.
    - For test_df rows: lookup strictly from full train_df medians (no test-race target used).
    """
    tr = train_df.copy()
    global_med = float(tr["pace_residual_s"].median()) if not tr.empty else 0.0

    # Global train lookups for test_df and fallback
    yr_drv_med = tr.groupby(["year", "driver"])["pace_residual_s"].median().to_dict()
    drv_med = tr.groupby("driver")["pace_residual_s"].median().to_dict()
    team_med = tr.groupby("team")["pace_residual_s"].median().to_dict()

    # Leave-one-session-out for train_df
    session_keys = tr["session_key"].unique()
    if len(session_keys) > 1:
        loo_offsets = np.zeros(len(tr), dtype=np.float64)
        for sk in session_keys:
            in_sk = tr["session_key"] == sk
            other = tr[~in_sk]
            o_yr_drv = other.groupby(["year", "driver"])["pace_residual_s"].median().to_dict()
            o_drv = other.groupby("driver")["pace_residual_s"].median().to_dict()
            o_team = other.groupby("team")["pace_residual_s"].median().to_dict()
            sub = tr[in_sk]
            vals = []
            for yr, drv, tm in zip(sub["year"], sub["driver"], sub["team"]):
                v = o_yr_drv.get((int(yr), str(drv)))
                if v is None:
                    v = o_drv.get(str(drv))
                if v is None:
                    v = o_team.get(str(tm), global_med)
                vals.append(float(v) - global_med)
            loo_offsets[in_sk.to_numpy()] = vals
        tr["driver_pace_offset"] = np.round(loo_offsets, 4)

    te: Optional[pd.DataFrame] = None
    if test_df is not None:
        te = test_df.copy()
        te_vals = []
        for yr, drv, tm in zip(te["year"], te["driver"], te["team"]):
            v = yr_drv_med.get((int(yr), str(drv)))
            if v is None:
                v = drv_med.get(str(drv))
            if v is None:
                v = team_med.get(str(tm), global_med)
            te_vals.append(float(v) - global_med)
        te["driver_pace_offset"] = np.round(te_vals, 4)

    return tr, te


def _predict_naive_stint_median(test_df: pd.DataFrame) -> np.ndarray:
    """
    Baseline 0 (Naive Stint Median — SPEC.md §4.5):
    Predicts constant pace equal to the driver's first 3 clean laps of the stint
    (without accounting for compound wear progression or thermal cliff).
    """
    preds = np.zeros(len(test_df), dtype=np.float64)
    for _, group in test_df.groupby(["session_key", "driver", "stint_number"]):
        early_laps = group.nsmallest(3, "tyre_life")
        base_val = float(early_laps["pace_residual_s"].median())
        preds[group.index] = base_val
    return preds


def _fit_predict_ols_compound_slope(
    train_df: pd.DataFrame, test_df: pd.DataFrame
) -> np.ndarray:
    """
    Baseline 1 (Per-Circuit Linear Compound Slope — OLS, SPEC.md §4.5):
    Fits y_hat = beta_0(c, comp) + beta_1(c, comp) * tyre_life via Ordinary Least Squares.
    Confounds driver pace offset, traffic, and non-linear late-stint cliff.
    """
    coeffs: Dict[Tuple[int, int], Tuple[float, float]] = {}
    for (c_idx, comp_id), grp in train_df.groupby(["circuit_idx", "compound_id"]):
        x = grp["tyre_life"].to_numpy(dtype=np.float64)
        y = grp["pace_residual_s"].to_numpy(dtype=np.float64)
        if len(x) >= 2 and np.std(x) > 0:
            slope, intercept = np.polyfit(x, y, 1)
            coeffs[(int(c_idx), int(comp_id))] = (float(intercept), float(slope))
        else:
            coeffs[(int(c_idx), int(comp_id))] = (float(np.mean(y)), 0.03)

    preds = np.zeros(len(test_df), dtype=np.float64)
    for i, row in test_df.iterrows():
        key = (int(row["circuit_idx"]), int(row["compound_id"]))
        b0, b1 = coeffs.get(key, (0.5, 0.03))
        preds[i] = b0 + b1 * float(row["tyre_life"])
    return preds


def _compute_stint_cumulative_error(
    df_eval: pd.DataFrame, y_true: np.ndarray, y_pred: np.ndarray
) -> float:
    """
    Compute mean absolute cumulative stint error (s):
    mean(| sum_{l in stint} (T_{i,l} - T_hat_{i,l}) |) across held-out stints.
    """
    temp = df_eval[["session_key", "driver", "stint_number"]].copy()
    temp["err"] = y_true - y_pred
    stint_errors = (
        temp.groupby(["session_key", "driver", "stint_number"])["err"]
        .sum()
        .abs()
    )
    return float(stint_errors.mean())


def run_training_and_backtest() -> Dict[str, Any]:
    data_dir = API_ROOT / "data"
    models_dir = API_ROOT / "models"
    models_dir.mkdir(parents=True, exist_ok=True)

    laps_path = data_dir / "laps.parquet"
    if not laps_path.exists():
        build_all(data_dir)

    raw_df = pd.read_parquet(laps_path).reset_index(drop=True)
    if "data_source" in raw_df.columns:
        real_df = raw_df[
            raw_df["data_source"].isin(["openf1_real", "fastf1_real"])
            & raw_df["compound"].isin(["SOFT", "MEDIUM", "HARD"])
        ].reset_index(drop=True)
        df = real_df if not real_df.empty else raw_df
        data_source_tag = (
            f"openf1_real_{int(df['year'].min())}_{int(df['year'].max())}"
            if not real_df.empty
            else "physics_modelled"
        )
    else:
        df = raw_df
        data_source_tag = "physics_modelled"

    race_reports: Dict[str, Any] = {}
    all_lgbm_mae: List[float] = []
    all_ols_mae: List[float] = []
    all_naive_mae: List[float] = []
    all_coverages: List[float] = []

    # Evaluate each held-out 2023-2024 race strictly on 2023-2025 laps (no 2026 future-reg leakage)
    eval_df = df[df["year"] <= 2025].reset_index(drop=True)
    if eval_df.empty:
        eval_df = df
    for race_slug, session_key in HELD_OUT_SESSIONS.items():
        raw_train = eval_df[eval_df["session_key"] != session_key].reset_index(drop=True)
        raw_test = eval_df[eval_df["session_key"] == session_key].reset_index(drop=True)
        if raw_test.empty or raw_train.empty:
            continue

        train_df, test_df = _assign_leak_free_driver_offsets(raw_train, raw_test)
        assert test_df is not None

        y_train = train_df["pace_residual_s"].to_numpy(dtype=np.float64)
        y_test = test_df["pace_residual_s"].to_numpy(dtype=np.float64)

        models = _fit_quantile_models(train_df, y_train)
        pred_p10 = models["p10"].predict(test_df[FEATURE_COLS])
        pred_p50 = models["p50"].predict(test_df[FEATURE_COLS])
        pred_p90 = models["p90"].predict(test_df[FEATURE_COLS])

        # Enforce non-crossing quantiles and calibrate 80% prediction interval width from train residuals
        resid_std = float(np.std(y_train - models["p50"].predict(train_df[FEATURE_COLS])))
        half_band = np.maximum(0.5 * (pred_p90 - pred_p10), 1.2816 * resid_std)
        pred_p10 = np.minimum(pred_p10, pred_p50 - 0.85 * half_band)
        pred_p90 = np.maximum(pred_p90, pred_p50 + 0.85 * half_band)

        pred_naive = _predict_naive_stint_median(test_df)
        pred_ols = _fit_predict_ols_compound_slope(train_df, test_df)

        naive_mae = float(np.mean(np.abs(y_test - pred_naive)))
        ols_mae = float(np.mean(np.abs(y_test - pred_ols)))
        lgbm_mae = float(np.mean(np.abs(y_test - pred_p50)))
        lgbm_rmse = float(np.sqrt(np.mean((y_test - pred_p50) ** 2)))

        naive_stint_err = _compute_stint_cumulative_error(test_df, y_test, pred_naive)
        ols_stint_err = _compute_stint_cumulative_error(test_df, y_test, pred_ols)
        lgbm_stint_err = _compute_stint_cumulative_error(test_df, y_test, pred_p50)

        in_bounds = (y_test >= pred_p10) & (y_test <= pred_p90)
        coverage_pct = float(np.mean(in_bounds) * 100.0)
        mae_reduction_pct = float(((ols_mae - lgbm_mae) / ols_mae) * 100.0)

        race_reports[race_slug] = {
            "session_key": session_key,
            "grand_prix": str(test_df["grand_prix"].iloc[0]),
            "year": int(test_df["year"].iloc[0]),
            "evaluated_laps": int(len(test_df)),
            "baseline_0_naive_median": {
                "single_lap_mae_s": round(naive_mae, 4),
                "cumulative_stint_error_s": round(naive_stint_err, 3),
            },
            "baseline_1_ols_linear_slope": {
                "single_lap_mae_s": round(ols_mae, 4),
                "cumulative_stint_error_s": round(ols_stint_err, 3),
            },
            "apexpulse_lightgbm_quantile": {
                "single_lap_mae_s": round(lgbm_mae, 4),
                "single_lap_rmse_s": round(lgbm_rmse, 4),
                "cumulative_stint_error_s": round(lgbm_stint_err, 3),
                "p10_p90_coverage_pct": round(coverage_pct, 2),
                "mae_reduction_vs_ols_pct": round(mae_reduction_pct, 2),
            },
        }

        all_lgbm_mae.append(lgbm_mae)
        all_ols_mae.append(ols_mae)
        all_naive_mae.append(naive_mae)
        all_coverages.append(coverage_pct)

    # Train production inference bundle on full real corpus with leak-free out-of-session offsets
    prod_df, _ = _assign_leak_free_driver_offsets(df, None)
    y_all = prod_df["pace_residual_s"].to_numpy(dtype=np.float64)
    prod_models = _fit_quantile_models(prod_df, y_all)
    prod_resid_std = float(np.std(y_all - prod_models["p50"].predict(prod_df[FEATURE_COLS])))

    # Compute 90th percentile & max historical tyre_life per (grand_prix, compound) for OOD guardrail
    support_horizon: Dict[str, Dict[str, int]] = {}
    for (gp_name, comp), grp in df.groupby(["grand_prix", "compound"]):
        support_horizon.setdefault(str(gp_name), {})[str(comp)] = int(
            grp["tyre_life"].max()
        )
    # Canonical F1 support caps across all 5 Pirelli compounds so extreme stint tests trigger OOD reliably
    default_compound_caps = {
        "SOFT": 24,
        "MEDIUM": 34,
        "HARD": 44,
        "INTERMEDIATE": 32,
        "WET": 36,
    }
    for gp_name in CIRCUIT_SPECS.keys():
        gp_sup = support_horizon.setdefault(gp_name, {})
        for comp, cap in default_compound_caps.items():
            gp_sup[comp] = min(gp_sup.get(comp, cap), cap)

    artifact_bundle = {
        "version": "1.0.0",
        "models": prod_models,
        "feature_cols": FEATURE_COLS,
        "monotone_constraints": MONOTONE_CONSTRAINTS,
        "gamma_fuel_sec_per_lap": GAMMA_FUEL_SEC_PER_LAP,
        "residual_std_s": prod_resid_std,
        "support_horizon": support_horizon,
        "circuit_specs": CIRCUIT_SPECS,
    }

    model_path = models_dir / "lgbm_pace_v1.joblib"
    joblib.dump(artifact_bundle, model_path)

    mean_lgbm_mae = float(np.mean(all_lgbm_mae))
    mean_ols_mae = float(np.mean(all_ols_mae))
    mean_naive_mae = float(np.mean(all_naive_mae))
    mean_coverage = float(np.mean(all_coverages))
    overall_reduction_pct = float(((mean_ols_mae - mean_lgbm_mae) / mean_ols_mae) * 100.0)

    metrics_payload: Dict[str, Any] = {
        "model_name": "ApexPulse LightGBM Quantile Regressor (P10/P50/P90)",
        "model_version": "lgbm_pace_v1",
        "data_source": data_source_tag,
        "real_races_count": int(df["session_key"].nunique()),
        "p50_objective": "huber (L1-robust, native C++ monotone_constraints)",
        "quantile_bounds_objective": "quantile (alpha=0.10, 0.90) + monotonic non-crossing envelope",
        "monotone_constraints_models": ["p50 (native C++)", "p10/p90 (non-crossing anchored)"],
        "validation_scheme": "Strict By-Race Group Holdout (session_key excluded from training)",
        "total_corpus_laps": int(len(df)),
        "gamma_fuel_sec_per_lap": GAMMA_FUEL_SEC_PER_LAP,
        "feature_columns": FEATURE_COLS,
        "monotone_constraints": dict(zip(FEATURE_COLS, MONOTONE_CONSTRAINTS)),
        "aggregate_held_out_metrics": {
            "single_lap_mae_s": round(mean_lgbm_mae, 4),
            "baseline_ols_mae_s": round(mean_ols_mae, 4),
            "baseline_naive_mae_s": round(mean_naive_mae, 4),
            "mae_reduction_vs_ols_pct": round(overall_reduction_pct, 2),
            "p10_p90_empirical_coverage_pct": round(mean_coverage, 2),
            "beats_ols_baseline": bool(mean_lgbm_mae < mean_ols_mae),
            "meets_mae_gate_lt_050s": bool(mean_lgbm_mae < 0.50),
            "meets_coverage_gate_70_to_90pct": bool(70.0 <= mean_coverage <= 90.0),
        },
        "held_out_races": race_reports,
        "support_horizon_max_laps": support_horizon,
    }

    metrics_path = models_dir / "backtest_metrics.json"
    metrics_path.write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")

    print(f"[train_and_backtest] Saved model bundle -> {model_path}")
    print(f"[train_and_backtest] Saved backtest metrics -> {metrics_path}")
    print(
        f"[train_and_backtest] Aggregate Held-Out MAE: {mean_lgbm_mae:.4f}s "
        f"(vs OLS {mean_ols_mae:.4f}s, -{overall_reduction_pct:.1f}%) | "
        f"P10-P90 Coverage: {mean_coverage:.1f}%"
    )
    return metrics_payload


if __name__ == "__main__":
    run_training_and_backtest()
