"""
Export trained LightGBM quantile models from lgbm_pace_v1.joblib to native
LightGBM .txt booster files + lgbm_pace_meta.json to avoid importing
scikit-learn/joblib on the production hot path and cut cold-start time.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import joblib
import lightgbm as lgb
import numpy as np

API_ROOT = Path(__file__).resolve().parents[1]
MODELS_DIR = API_ROOT / "models"
JOBLIB_PATH = MODELS_DIR / "lgbm_pace_v1.joblib"
META_PATH = MODELS_DIR / "lgbm_pace_meta.json"


def export_boosters() -> Dict[str, Any]:
    if not JOBLIB_PATH.exists():
        raise FileNotFoundError(f"Joblib bundle not found: {JOBLIB_PATH}")

    bundle = joblib.load(JOBLIB_PATH)
    models = bundle["models"]
    feature_cols = list(bundle.get("feature_columns") or [
        "circuit_idx",
        "compound_id",
        "tyre_life",
        "stint_number",
        "lap_fraction",
        "track_temp",
        "driver_pace_offset",
        "traffic_flag",
    ])

    exported_files: Dict[str, str] = {}
    rng = np.random.default_rng(42)
    X_check = np.column_stack([
        rng.integers(0, 20, size=16),
        rng.integers(0, 4, size=16),
        rng.integers(1, 30, size=16),
        rng.integers(1, 4, size=16),
        rng.uniform(0.05, 0.98, size=16),
        rng.uniform(22.0, 48.0, size=16),
        rng.uniform(-0.8, 1.2, size=16),
        rng.integers(0, 2, size=16),
    ]).astype(np.float64)

    for q_key in ("p10", "p50", "p90"):
        model = models[q_key]
        booster = getattr(model, "booster_", model)
        out_path = MODELS_DIR / f"lgbm_pace_{q_key}.txt"
        booster.save_model(str(out_path))
        reloaded = lgb.Booster(model_file=str(out_path))
        pred_orig = np.asarray(booster.predict(X_check, num_threads=1), dtype=np.float64)
        pred_reloaded = np.asarray(reloaded.predict(X_check, num_threads=1), dtype=np.float64)
        max_diff = float(np.max(np.abs(pred_orig - pred_reloaded)))
        if max_diff > 1e-7:
            raise RuntimeError(f"Parity failure for {q_key}: max_diff={max_diff}")
        exported_files[q_key] = out_path.name

    meta: Dict[str, Any] = {
        "version": str(bundle.get("model_version") or "lgbm_pace_v1"),
        "feature_cols": feature_cols,
        "residual_std_s": float(bundle.get("residual_std_s", 0.22)),
        "support_horizon": bundle.get("support_horizon", {}),
        "calibration": bundle.get("calibration", {}),
        "booster_files": exported_files,
    }
    META_PATH.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return {"meta_path": str(META_PATH), "boosters": exported_files, "feature_cols": feature_cols}


if __name__ == "__main__":
    print(export_boosters())
