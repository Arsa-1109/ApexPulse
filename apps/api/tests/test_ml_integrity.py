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
            [0, 1, 2, 2, 1, 0.05, 32.0, 0.0, 1.0, 5.0, 0, 1.7],
            [0, 1, 2, 15, 1, 0.30, 32.0, 0.0, 1.0, 5.0, 0, 1.2],
            [0, 1, 2, 28, 1, 0.55, 32.0, 0.0, 1.0, 5.0, 0, 0.7],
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


def test_fia_two_compound_rule_and_monte_carlo():
    from fastapi.testclient import TestClient
    from app.main import app

    c = TestClient(app)
    # Single dry compound must be flagged regulation_compliant=False
    r_bad = c.post(
        "/api/v1/strategy/simulate",
        json={
            "year": 2024,
            "grand_prix": "Monza",
            "driver": "LEC",
            "track_condition": "DRY",
            "counterfactual_stints": [
                {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 26},
                {"stint_number": 2, "compound": "MEDIUM", "start_lap": 27, "end_lap": 53},
            ],
            "monte_carlo_runs": 100,
        },
    )
    assert r_bad.status_code == 200
    d_bad = r_bad.json()
    assert d_bad["regulation_compliant"] is False
    assert len(d_bad["regulation_warnings"]) >= 1
    assert d_bad["driver_baseline_source"] == "race_empirical"
    mc = d_bad["monte_carlo"]
    assert mc is not None and mc["runs"] == 100
    assert 0.0 <= mc["win_probability"] <= mc["podium_probability"] <= mc["points_probability"] <= 1.0
    assert 1.0 <= mc["expected_finish_position"] <= 20.0


def test_monte_carlo_backmarker_not_p1():
    """Regression: Monte Carlo probabilities must reflect real field gap, not 100% P1 for backmarkers."""
    from fastapi.testclient import TestClient
    from app.main import app

    c = TestClient(app)
    r_sar = c.post(
        "/api/v1/strategy/simulate",
        json={
            "year": 2024,
            "grand_prix": "Bahrain",
            "driver": "SAR",
            "track_condition": "DRY",
            "counterfactual_stints": [
                {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 22},
                {"stint_number": 2, "compound": "HARD", "start_lap": 23, "end_lap": 57},
            ],
            "monte_carlo_runs": 100,
        },
    )
    assert r_sar.status_code == 200
    mc_sar = r_sar.json()["monte_carlo"]
    assert mc_sar is not None
    assert mc_sar["win_probability"] == 0.0
    assert mc_sar["expected_finish_position"] >= 15.0


