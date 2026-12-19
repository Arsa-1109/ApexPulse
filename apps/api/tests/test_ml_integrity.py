"""ML integrity tests for upgraded LightGBM v2 quantile boosters."""

from __future__ import annotations

import json
from pathlib import Path
import numpy as np
from app.ml.predictor import load_model_bundle
from app.ml.train_and_backtest import FEATURE_COLS

API_ROOT = Path(__file__).resolve().parents[1]
METRICS_PATH = API_ROOT / "models" / "backtest_metrics.json"


def test_backtest_metrics_v2_integrity():
    metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    agg = metrics["aggregate_held_out_metrics"]
    assert metrics["model_version"] == "lgbm_pace_v2"
    assert agg["beats_ols_baseline"] is True
    assert agg["single_lap_mae_s"] < agg["baseline_naive_mae_s"]
    assert 70.0 <= agg["p10_p90_empirical_coverage_pct"] <= 90.0

    held_out = metrics["held_out_races"]
    assert set(held_out.keys()) == {"monza", "bahrain", "silverstone"}
    for race_slug, rep in held_out.items():
        l_mae = rep["apexpulse_lightgbm_quantile"]["single_lap_mae_s"]
        o_mae = rep["baseline_1_ols_linear_slope"]["single_lap_mae_s"]
        assert l_mae < o_mae, f"{race_slug}: LGBM {l_mae} did not beat OLS {o_mae}"


def test_native_booster_feature_count_and_monotonicity():
    bundle = load_model_bundle()
    assert bundle["loader"] == "native_txt"
    assert len(bundle["feature_columns"]) == len(FEATURE_COLS)
    X = np.array(
        [
            [0, 1, 2, 2024, 2, 1, 0.05, 32.0, 0.0, 1.0, 5.0, 0, 1.7],
            [0, 1, 2, 2024, 15, 1, 0.30, 32.0, 0.0, 1.0, 5.0, 0, 1.2],
            [0, 1, 2, 2024, 28, 1, 0.55, 32.0, 0.0, 1.0, 5.0, 0, 0.7],
        ],
        dtype=np.float64,
    )
    p10 = np.asarray(bundle["models"]["p10"].predict(X, num_threads=1))
    p50 = np.asarray(bundle["models"]["p50"].predict(X, num_threads=1))
    p90 = np.asarray(bundle["models"]["p90"].predict(X, num_threads=1))
    # Monotone tyre wear (+1 constraint on p50)
    assert p50[0] <= p50[1] <= p50[2]
    assert np.all(np.minimum(p10, p50) <= p50)
    assert np.all(np.maximum(p90, p50) >= p50)
