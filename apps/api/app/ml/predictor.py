"""
ApexPulse Counterfactual Pit-Stop Strategy Simulation Engine

Implements:
- Fast inference (< 25ms) over pre-trained LightGBM Quantile models (P10/P50/P90)
- Multi-stop support: 1-Stop (2 stints), 2-Stop (3 stints), 3-Stop (4 stints)
- Newtonian fuel burn reconstruction: gamma_fuel = 0.033 s/lap * (L_total - l)
- Circuit pit-lane loss penalty Delta_T_pit(c)
- Pit-window & track rejoin gap visualizer: position before pit, position at exit,
  projected finish position, nearby rival cars with compound/tyre age/dirty-air status
- Stint-by-stint comparison summary (Actual vs Counterfactual Plan) and crossover lap
- Out-of-distribution (OOD) stint length guardrail + linear tail degradation penalty
"""

from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from scripts.build_dataset import (
    CIRCUIT_SPECS,
    COMPOUND_MAP,
    DRIVER_PROFILES,
    GAMMA_FUEL_SEC_PER_LAP,
)
from app.core.data_store import (
    get_catalog_race_driver_index,
    get_driver_race_clock_curve,
    get_laps_df,
    get_race_finish_standings,
    get_race_rival_index,
    get_race_strategy_context,
)
from app.ml.train_and_backtest import FEATURE_COLS, run_training_and_backtest

API_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = API_ROOT / "models"
MODEL_PATH = MODEL_DIR / "lgbm_pace_v1.joblib"
BOOSTER_META_PATH = MODEL_DIR / "lgbm_pace_meta.json"
METRICS_PATH = MODEL_DIR / "backtest_metrics.json"
LAPS_PATH = API_ROOT / "data" / "laps.parquet"

_MODEL_LOCK = threading.RLock()
_DEV_HOT_RELOAD = os.getenv("DEV_HOT_RELOAD") == "1"
_MODEL_BUNDLE: Optional[Dict[str, Any]] = None
_MODEL_MTIME: Optional[float] = None
_BACKTEST_METRICS: Optional[Dict[str, Any]] = None
_METRICS_MTIME: Optional[float] = None


def _load_native_booster_bundle() -> Optional[Dict[str, Any]]:
    if not BOOSTER_META_PATH.exists():
        return None
    meta = json.loads(BOOSTER_META_PATH.read_text(encoding="utf-8"))
    booster_files = meta.get("booster_files") or {}
    if not all((MODEL_DIR / booster_files.get(k, "")).exists() for k in ("p10", "p50", "p90")):
        return None
    import lightgbm as lgb

    models = {
        q: lgb.Booster(model_file=str(MODEL_DIR / booster_files[q]))
        for q in ("p10", "p50", "p90")
    }
    return {
        "models": models,
        "feature_columns": meta.get("feature_cols") or list(FEATURE_COLS),
        "team_to_idx": meta.get("team_to_idx") or {},
        "circuit_to_idx": meta.get("circuit_to_idx") or {},
        "deg_multiplier": meta.get("deg_multiplier") or {},
        "residual_std_s": float(meta.get("residual_std_s", 0.22)),
        "support_horizon": meta.get("support_horizon") or {},
        "calibration": meta.get("calibration") or {},
        "model_version": meta.get("version") or "lgbm_pace_v2",
        "loader": "native_txt",
    }


def load_model_bundle() -> Dict[str, Any]:
    """Thread-safe loader preferring native LightGBM .txt boosters with joblib fallback."""
    global _MODEL_BUNDLE, _MODEL_MTIME
    if _MODEL_BUNDLE is not None and not _DEV_HOT_RELOAD:
        return _MODEL_BUNDLE
    with _MODEL_LOCK:
        target_mtime_path = BOOSTER_META_PATH if BOOSTER_META_PATH.exists() else MODEL_PATH
        if not target_mtime_path.exists():
            run_training_and_backtest()
            target_mtime_path = BOOSTER_META_PATH if BOOSTER_META_PATH.exists() else MODEL_PATH

        current_mtime = target_mtime_path.stat().st_mtime
        if _MODEL_BUNDLE is None or (_DEV_HOT_RELOAD and _MODEL_MTIME != current_mtime):
            native_bundle = _load_native_booster_bundle()
            if native_bundle is not None:
                _MODEL_BUNDLE = native_bundle
            else:
                import joblib

                _MODEL_BUNDLE = joblib.load(MODEL_PATH)
            _MODEL_MTIME = current_mtime
        return _MODEL_BUNDLE


def _ensure_artifacts_loaded() -> Tuple[Dict[str, Any], pd.DataFrame, Dict[str, Any]]:
    global _BACKTEST_METRICS, _METRICS_MTIME
    bundle = load_model_bundle()
    with _MODEL_LOCK:
        if not METRICS_PATH.exists() or not LAPS_PATH.exists():
            run_training_and_backtest()
        metrics_mtime = METRICS_PATH.stat().st_mtime
        if _BACKTEST_METRICS is None or (_DEV_HOT_RELOAD and _METRICS_MTIME != metrics_mtime):
            _BACKTEST_METRICS = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
            _METRICS_MTIME = metrics_mtime
        return bundle, get_laps_df(), _BACKTEST_METRICS


def get_backtest_metrics() -> Dict[str, Any]:
    _, _, metrics = _ensure_artifacts_loaded()
    return metrics


def _lookup_actual_stints(year: int, grand_prix: str, driver: str, total_laps: int) -> List[Dict[str, Any]]:
    _, drv_idx = get_catalog_race_driver_index()
    d_meta = drv_idx.get((int(year), grand_prix.strip().lower(), driver.upper()))
    if d_meta:
        stints = d_meta.get("actual_stints", [])
        if stints:
            max_end = max(int(s.get("end_lap") or 0) for s in stints)
            # If the driver retired early (< total_laps - 3), stretching a 3-lap stint across
            # the full race causes synthetic +300s OOD penalties. Use the race's representative
            # full-distance baseline instead.
            if max_end >= total_laps - 3:
                return stints
            strategy_ctx = get_race_strategy_context(year, grand_prix)
            if strategy_ctx.get("typical_full_stints"):
                return strategy_ctx["typical_full_stints"]
    pit_lap = max(2, int(total_laps * 0.34))
    return [
        {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": pit_lap},
        {"stint_number": 2, "compound": "HARD", "start_lap": pit_lap + 1, "end_lap": total_laps},
    ]


def _predict_single_booster(model: Any, X_np: np.ndarray) -> np.ndarray:
    """Fast direct LightGBM booster_.predict on contiguous float64 matrix."""
    booster = getattr(model, "booster_", None)
    if booster is not None:
        return np.asarray(booster.predict(X_np, num_threads=1), dtype=np.float64)
    return np.asarray(model.predict(X_np), dtype=np.float64)


def _predict_quantiles_fast(
    models: Dict[str, Any],
    X_np: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Predict P10/P50/P90 quantiles directly on a float64 matrix with monotonicity guard."""
    raw_p10 = _predict_single_booster(models["p10"], X_np)
    raw_p50 = _predict_single_booster(models["p50"], X_np)
    raw_p90 = _predict_single_booster(models["p90"], X_np)
    raw_p10 = np.minimum(raw_p10, raw_p50)
    raw_p90 = np.maximum(raw_p90, raw_p50)
    return raw_p10, raw_p50, raw_p90


def _build_feature_matrix(lap_rows: List[Dict[str, Any]]) -> np.ndarray:
    """Build contiguous float64 ndarray strictly in FEATURE_COLS order."""
    n = len(lap_rows)
    X = np.empty((n, len(FEATURE_COLS)), dtype=np.float64)
    for col_i, col_name in enumerate(FEATURE_COLS):
        X[:, col_i] = [float(r[col_name]) for r in lap_rows]
    return X


DEFAULT_COMPOUND_SUPPORT: Dict[str, int] = {
    "SOFT": 24,
    "MEDIUM": 34,
    "HARD": 44,
    "INTERMEDIATE": 32,
    "WET": 36,
}


def _canonical_compound(raw_compound: Any) -> str:
    comp = str(raw_compound or "HARD").upper().strip()
    if comp in COMPOUND_MAP:
        return comp
    if comp in ("INTER", "INTERS", "I"):
        return "INTERMEDIATE"
    if comp in ("FULL WET", "WETS", "W"):
        return "WET"
    if comp == "S":
        return "SOFT"
    if comp == "M":
        return "MEDIUM"
    return "HARD"


def _normalize_stints(
    stints: List[Dict[str, Any]], total_laps: int
) -> List[Dict[str, Any]]:
    """
    Normalize stint dictionaries whether passed as:
    - [{'stint_number': 1, 'compound': 'MEDIUM', 'start_lap': 1, 'end_lap': 16}, ...]
    - or [{'compound': 'MEDIUM', 'laps': 16}, ...]
    Supports 1-Stop (2 stints), 2-Stop (3 stints), and 3-Stop (4 stints) across all 5 compounds.
    """
    if not stints:
        pit_lap = max(2, int(total_laps * 0.32))
        return [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": pit_lap},
            {"stint_number": 2, "compound": "HARD", "start_lap": pit_lap + 1, "end_lap": total_laps},
        ]

    normalized: List[Dict[str, Any]] = []
    current_lap = 1
    for idx, s in enumerate(stints, start=1):
        if current_lap > total_laps:
            break
        comp = _canonical_compound(s.get("compound", "HARD"))
        if "start_lap" in s and "end_lap" in s:
            start_l = 1 if not normalized else current_lap
            if start_l > total_laps:
                break
            end_l = max(start_l, min(total_laps, int(s["end_lap"])))
        else:
            laps_count = int(s.get("laps", max(1, total_laps // len(stints))))
            start_l = current_lap
            end_l = min(total_laps, current_lap + laps_count - 1)
        current_lap = end_l + 1
        normalized.append(
            {
                "stint_number": len(normalized) + 1,
                "compound": comp,
                "start_lap": start_l,
                "end_lap": end_l,
                "initial_tyre_age": max(0, int(s.get("initial_tyre_age", 0))),
            }
        )
    if not normalized:
        pit_lap = max(2, int(total_laps * 0.32))
        return [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": pit_lap, "initial_tyre_age": 0},
            {"stint_number": 2, "compound": "HARD", "start_lap": pit_lap + 1, "end_lap": total_laps, "initial_tyre_age": 0},
        ]
    if normalized[-1]["end_lap"] < total_laps:
        normalized[-1]["end_lap"] = total_laps
    return normalized


def _is_exact_baseline_strategy(
    actual_norm: List[Dict[str, Any]],
    cf_norm: List[Dict[str, Any]],
    caution_windows: Optional[List[Dict[str, Any]]],
) -> bool:
    """Return True when counterfactual stints match actual stints with zero tyre age and no cautions."""
    if caution_windows:
        return False
    if len(actual_norm) != len(cf_norm):
        return False
    for act_s, cf_s in zip(actual_norm, cf_norm):
        if (
            act_s["compound"] != cf_s["compound"]
            or act_s["start_lap"] != cf_s["start_lap"]
            or act_s["end_lap"] != cf_s["end_lap"]
            or int(act_s.get("initial_tyre_age", 0)) != 0
            or int(cf_s.get("initial_tyre_age", 0)) != 0
        ):
            return False
    return True


def _normalize_track_condition(track_condition: Optional[str]) -> str:
    val = str(track_condition or "DRY").upper().strip()
    if val in ("DAMP", "CROSSOVER", "MIXED"):
        return "DAMP"
    if val in ("WET", "RAIN", "HEAVY_WET"):
        return "WET"
    return "DRY"


def _surface_crossover_offset(compound: str, track_condition: str, tyre_life: int) -> float:
    """Pace offset (s/lap) modeling dry/damp/wet track crossover physics for a tyre compound."""
    if track_condition == "DAMP":
        if compound == "INTERMEDIATE":
            return -0.65
        if compound == "WET":
            return 1.10
        if compound == "SOFT":
            return 2.15
        if compound == "MEDIUM":
            return 2.55
        return 3.30
    if track_condition == "WET":
        if compound == "WET":
            return -1.10
        if compound == "INTERMEDIATE":
            return 1.35 + 0.025 * max(0, tyre_life - 10)
        if compound == "SOFT":
            return 4.80
        if compound == "MEDIUM":
            return 5.40
        return 6.20
    # DRY surface
    if compound == "INTERMEDIATE":
        return 1.85 + 0.045 * max(0, tyre_life - 6)
    if compound == "WET":
        return 3.95 + 0.065 * max(0, tyre_life - 4)
    return 0.0


def _rollout_stints(
    bundle: Dict[str, Any],
    laps_df: pd.DataFrame,
    year: int,
    grand_prix: str,
    driver: str,
    stints: List[Dict[str, Any]],
    check_traffic: bool = True,
    caution_windows: Optional[List[Dict[str, Any]]] = None,
    baseline_traces: Optional[List[Dict[str, Any]]] = None,
    track_condition: str = "DRY",
) -> Dict[str, Any]:
    track_cond = _normalize_track_condition(track_condition)
    spec = CIRCUIT_SPECS.get(grand_prix, CIRCUIT_SPECS["Monza"])
    total_laps = int(spec["total_laps"])
    base_lap_s = float(spec["base_lap_s"]) + (2024 - int(year)) * 0.25
    pit_loss_s = float(spec["pit_loss_s"])
    track_temp = float(spec["track_temp_c"])
    circuit_idx = int(spec["circuit_idx"])

    driver_prof = DRIVER_PROFILES.get(driver.upper(), DRIVER_PROFILES["LEC"])
    driver_offset = float(driver_prof["pace_offset_s"])

    support_map = bundle.get("support_horizon", {}).get(
        grand_prix, DEFAULT_COMPOUND_SUPPORT
    )
    strategy_ctx = get_race_strategy_context(year, grand_prix)
    red_flag_laps: set[int] = strategy_ctx.get("red_flag_laps") or set()
    observed_max_stint: Dict[str, int] = strategy_ctx.get("observed_max_stint_len") or {}

    sc_laps: set[int] = set()
    vsc_laps: set[int] = set()
    if caution_windows:
        for cw in caution_windows:
            c_type = str(cw.get("caution_type", "VSC")).upper()
            s_lap = int(cw.get("start_lap", 1))
            e_lap = int(cw.get("end_lap", s_lap))
            target_set = sc_laps if c_type == "SC" else vsc_laps
            for l in range(s_lap, e_lap + 1):
                target_set.add(l)

    stints_norm = _normalize_stints(stints, total_laps)
    pit_in_laps: set[int] = set()
    pit_out_laps: set[int] = set()
    free_pit_in_laps: set[int] = set()
    free_pit_out_laps: set[int] = set()
    for s_idx, s_before in enumerate(stints_norm[:-1]):
        s_after = stints_norm[s_idx + 1]
        p_in = int(s_before["end_lap"])
        p_out = int(s_after["start_lap"])
        pit_in_laps.add(p_in)
        pit_out_laps.add(p_out)
        len_before = int(s_before["end_lap"]) - int(s_before["start_lap"]) + 1
        len_after = int(s_after["end_lap"]) - int(s_after["start_lap"]) + 1
        is_free_transition = (
            p_in in red_flag_laps
            or len_before <= 1
            or (len_after <= 1 and (int(s_after["end_lap"]) >= total_laps or int(s_after["end_lap"]) in red_flag_laps or (int(s_after["end_lap"]) + 1) in red_flag_laps))
        )
        if is_free_transition:
            free_pit_in_laps.add(p_in)
            free_pit_out_laps.add(p_out)

    lap_rows: List[Dict[str, Any]] = []
    max_ood_tyre_life = 0
    ood_triggered = False
    ood_details: List[str] = []

    for stint in stints_norm:
        stint_no = stint["stint_number"]
        comp = stint["compound"]
        comp_id = COMPOUND_MAP[comp]
        max_hist_life = int(support_map.get(comp, DEFAULT_COMPOUND_SUPPORT.get(comp, 35)))
        effective_tail_life = max(max_hist_life, int(observed_max_stint.get(comp, 0)))
        initial_age = int(stint.get("initial_tyre_age", 0))

        for lap in range(stint["start_lap"], stint["end_lap"] + 1):
            if lap > total_laps:
                break
            tyre_life = (lap - stint["start_lap"] + 1) + initial_age
            max_ood_tyre_life = max(max_ood_tyre_life, tyre_life)
            is_lap_ood = tyre_life > effective_tail_life or (comp == "SOFT" and tyre_life > max(24, int(observed_max_stint.get("SOFT", 0))))
            if is_lap_ood:
                ood_triggered = True

            lap_frac = round(lap / total_laps, 4)
            drv_team = str(DRIVER_PROFILES.get(driver.upper(), {}).get("team", "")).strip().lower()
            team_idx = int((bundle.get("team_to_idx") or {}).get(drv_team, -1))
            deg_mult = float((bundle.get("deg_multiplier") or {}).get(grand_prix, 1.0))
            lap_rows.append(
                {
                    "lap": lap,
                    "stint_number": stint_no,
                    "compound": comp,
                    "compound_id": comp_id,
                    "tyre_life": tyre_life,
                    "max_hist_life": effective_tail_life,
                    "is_ood": is_lap_ood,
                    "circuit_idx": circuit_idx,
                    "team_idx": team_idx,
                    "year": int(year),
                    "lap_fraction": lap_frac,
                    "track_temp": track_temp,
                    "driver_pace_offset": driver_offset,
                    "circuit_deg_multiplier": deg_mult,
                    "gap_ahead_s": 5.0,
                    "traffic_flag": 0,
                    "fuel_correction_s": GAMMA_FUEL_SEC_PER_LAP * (total_laps - lap),
                    "is_pit_in": lap in pit_in_laps,
                    "is_pit_out": lap in pit_out_laps,
                    "is_free_pit_in": lap in free_pit_in_laps,
                    "is_free_pit_out": lap in free_pit_out_laps,
                }
            )
        stint_len = stint["end_lap"] - stint["start_lap"] + 1
        if stint_len > effective_tail_life or (comp == "SOFT" and stint_len > max(24, int(observed_max_stint.get("SOFT", 0)))):
            ood_details.append(
                f"Stint {stint_no} ({comp}: {stint_len} laps) exceeds historical support horizon ({effective_tail_life} laps)."
            )

    models = bundle["models"]
    resid_std = min(0.35, float(bundle.get("residual_std_s", 0.22)))

    X_np = _build_feature_matrix(lap_rows)
    raw_p10, raw_p50, raw_p90 = _predict_quantiles_fast(models, X_np)

    drv_upper = driver.upper()
    rival_index = get_race_rival_index(year, grand_prix)
    rival_rows_by_lap: Dict[int, List[Dict[str, Any]]] = {
        l_num: [rv for rv in rvs if rv["driver"] != drv_upper]
        for l_num, rvs in rival_index.items()
    }
    driver_clock = get_driver_race_clock_curve(
        year=year,
        grand_prix=grand_prix,
        driver=drv_upper,
        total_laps=total_laps,
        driver_pace_offset_s=driver_offset,
    )
    baseline_cum_by_lap: Optional[Dict[int, float]] = (
        {int(t["lap"]): float(t["cum_p50_s"]) for t in baseline_traces}
        if baseline_traces is not None
        else None
    )

    cum_p50 = 0.0
    cum_p10 = 0.0
    cum_p90 = 0.0
    cum_var_lo = 0.0
    cum_var_hi = 0.0
    cum_ood_spread = 0.0
    has_diverged = baseline_traces is None
    traffic_laps: List[int] = []
    traffic_penalty_total = 0.0
    lap_traces: List[Dict[str, Any]] = []

    for idx, r in enumerate(lap_rows):
        lap = int(r["lap"])
        fuel_term = GAMMA_FUEL_SEC_PER_LAP * (total_laps - lap)

        excess_laps = max(0, int(r["tyre_life"]) - int(r["max_hist_life"]))
        tail_penalty = 0.085 * (excess_laps ** 1.35) if excess_laps > 0 else 0.0

        caution_pit_factor = 0.42 if (lap in sc_laps) else (0.52 if (lap in vsc_laps) else 1.0)
        pit_adder = 0.0
        if r["is_pit_in"] and not r["is_free_pit_in"]:
            pit_adder += (pit_loss_s * caution_pit_factor) * 0.35
        if r["is_pit_out"] and not r["is_free_pit_out"]:
            prev_lap_sc = (lap - 1) in sc_laps
            prev_lap_vsc = (lap - 1) in vsc_laps
            out_factor = (
                0.42
                if (lap in sc_laps or prev_lap_sc)
                else (0.52 if (lap in vsc_laps or prev_lap_vsc) else 1.0)
            )
            pit_adder += (pit_loss_s * out_factor) * 0.65
        if lap == 1:
            pit_adder += 4.2

        surface_adj = _surface_crossover_offset(
            str(r["compound"]), track_cond, int(r["tyre_life"])
        )
        p50_lap = (
            base_lap_s
            + fuel_term
            + float(raw_p50[idx])
            + tail_penalty
            + pit_adder
            + surface_adj
        )
        half_band = max(
            0.5 * float(raw_p90[idx] - raw_p10[idx]),
            1.2816 * resid_std + 0.025 * excess_laps,
        )
        p10_lap = min(
            base_lap_s
            + fuel_term
            + float(raw_p10[idx])
            + tail_penalty
            + pit_adder
            + surface_adj,
            p50_lap - 0.85 * half_band,
        )
        p90_lap = max(
            base_lap_s
            + fuel_term
            + float(raw_p90[idx])
            + tail_penalty
            + pit_adder
            + surface_adj,
            p50_lap + 0.85 * half_band,
        )

        provisional_cum = cum_p50 + p50_lap
        if not has_diverged and baseline_traces is not None and idx < len(baseline_traces):
            act_lap = baseline_traces[idx]
            if (
                r["compound"] != act_lap["compound"]
                or r["tyre_life"] != act_lap["tyre_life"]
                or r["stint_number"] != act_lap["stint_number"]
                or bool(r["is_pit_in"]) != bool(act_lap["is_pit_in"])
                or bool(r["is_pit_out"]) != bool(act_lap["is_pit_out"])
                or lap in sc_laps
                or lap in vsc_laps
                or abs(provisional_cum - float(act_lap["cum_p50_s"])) >= 0.005
            ):
                has_diverged = True

        in_traffic = False
        rival_ahead_code: Optional[str] = None
        if check_traffic and has_diverged and lap > 2 and not r["is_pit_in"]:
            rivals = rival_rows_by_lap.get(lap, [])
            base_l = baseline_cum_by_lap.get(lap) if baseline_cum_by_lap is not None else None
            provisional_race_clock = (
                driver_clock.get(lap, provisional_cum) + (provisional_cum - base_l)
                if base_l is not None
                else driver_clock.get(lap, provisional_cum)
            )
            for r_info in rivals:
                gap = provisional_race_clock - float(r_info["cumulative_race_time_s"])
                if 0.0 < gap < 1.50:
                    in_traffic = True
                    rival_ahead_code = str(r_info["driver"])
                    break

        if in_traffic:
            delta_traffic = 0.45
            p50_lap += delta_traffic
            p10_lap += delta_traffic * 0.75
            p90_lap += delta_traffic * 1.30
            traffic_laps.append(lap)
            traffic_penalty_total += delta_traffic

        p10_lap = min(p10_lap, p50_lap)
        p90_lap = max(p90_lap, p50_lap)

        raw_lo_res = max(0.05, p50_lap - p10_lap)
        raw_hi_res = max(0.05, p90_lap - p50_lap)
        lo_res = raw_lo_res if excess_laps > 0 else min(0.55, raw_lo_res)
        hi_res = raw_hi_res if excess_laps > 0 else min(0.55, raw_hi_res)
        cum_var_lo += lo_res ** 2
        cum_var_hi += hi_res ** 2
        if excess_laps > 0:
            cum_ood_spread += 0.035 * excess_laps

        # Root-N independent lap variance plus bounded stint/OOD uncertainty
        stint_corr_s = min(0.85, 0.012 * (idx + 1))
        band_lo = float(np.sqrt(cum_var_lo)) + stint_corr_s + cum_ood_spread
        band_hi = float(np.sqrt(cum_var_hi)) + stint_corr_s + cum_ood_spread

        cum_p50 += p50_lap
        cum_p10 = cum_p50 - band_lo
        cum_p90 = cum_p50 + band_hi
        base_l_final = baseline_cum_by_lap.get(lap) if baseline_cum_by_lap is not None else None
        race_clock_cum = (
            driver_clock.get(lap, cum_p50) + (cum_p50 - base_l_final)
            if base_l_final is not None
            else driver_clock.get(lap, cum_p50)
        )

        lap_traces.append(
            {
                "lap": lap,
                "stint_number": r["stint_number"],
                "compound": r["compound"],
                "tyre_life": r["tyre_life"],
                "is_pit_in": bool(r["is_pit_in"]),
                "is_pit_out": bool(r["is_pit_out"]),
                "p10_lap_time": round(p10_lap, 3),
                "p50_lap_time": round(p50_lap, 3),
                "p90_lap_time": round(p90_lap, 3),
                "cum_p10_s": round(cum_p10, 3),
                "cum_p50_s": round(cum_p50, 3),
                "cum_p90_s": round(cum_p90, 3),
                "race_clock_cum_s": round(race_clock_cum, 3),
                "traffic_flag": 1 if in_traffic else 0,
                "rival_ahead": rival_ahead_code,
                "out_of_support": bool(r["is_ood"]),
            }
        )

    # Build Pit-Window & Track Rejoin Analysis for each pit stop
    pit_rejoins: List[Dict[str, Any]] = []
    trace_by_lap = {t["lap"]: t for t in lap_traces}
    for stop_idx, stint_before in enumerate(stints_norm[:-1], start=1):
        stint_after = stints_norm[stop_idx]
        pit_lap = int(stint_before["end_lap"])
        out_lap = min(total_laps, int(stint_after["start_lap"]))

        # Find nearest lap with rival data before and after pit stop
        pre_lap = max(2, pit_lap - 1)
        post_lap = min(total_laps - 1, out_lap + 1)

        pre_rivals = rival_rows_by_lap.get(pre_lap) or rival_rows_by_lap.get(pre_lap - 1, [])
        post_rivals = rival_rows_by_lap.get(post_lap) or rival_rows_by_lap.get(post_lap - 1, [])

        pre_trace = trace_by_lap.get(pre_lap) or trace_by_lap.get(pit_lap) or lap_traces[-1]
        post_trace = trace_by_lap.get(post_lap) or trace_by_lap.get(out_lap) or lap_traces[-1]
        my_pre_cum = float(pre_trace["race_clock_cum_s"])
        my_post_cum = float(post_trace["race_clock_cum_s"])

        pos_before = 1 + sum(1 for rv in pre_rivals if float(rv["cumulative_race_time_s"]) < my_pre_cum)
        pos_after = 1 + sum(1 for rv in post_rivals if float(rv["cumulative_race_time_s"]) < my_post_cum)

        nearby_cars: List[Dict[str, Any]] = []
        sorted_post = sorted(
            post_rivals,
            key=lambda rv: abs(float(rv["cumulative_race_time_s"]) - my_post_cum),
        )
        for rv in sorted_post[:5]:
            # gap_s > 0 means rival is ahead of us (rival cum time < my_post_cum -> my_post_cum - rival_cum > 0)
            gap_to_rival = round(my_post_cum - float(rv["cumulative_race_time_s"]), 2)
            if pit_lap in sc_laps:
                gap_to_rival = round(gap_to_rival * 0.35, 2)
            is_ahead = gap_to_rival > 0
            in_dirty = 0.0 < gap_to_rival < 1.50
            nearby_cars.append(
                {
                    "driver": str(rv["driver"]),
                    "team": str(rv.get("team", "Unknown")),
                    "compound": str(rv["compound"]),
                    "tyre_age": int(rv["tyre_life"]),
                    "gap_s": gap_to_rival,
                    "is_ahead": is_ahead,
                    "in_dirty_air": in_dirty,
                }
            )
        nearby_cars.sort(key=lambda c: -c["gap_s"])

        # Fallback deterministic rivals if session had no cached green-flag slice on post_lap
        if not nearby_cars:
            fallback_codes = [c for c in ("NOR", "VER", "LEC", "HAM", "RUS", "PIA") if c != driver.upper()]
            for f_i, f_code in enumerate(fallback_codes[:4]):
                g_val = round(1.8 - f_i * 1.15, 2)
                if pit_lap in sc_laps:
                    g_val = round(g_val * 0.35, 2)
                nearby_cars.append(
                    {
                        "driver": f_code,
                        "team": DRIVER_PROFILES.get(f_code, {}).get("team", "McLaren"),
                        "compound": "HARD" if f_i % 2 == 0 else "MEDIUM",
                        "tyre_age": max(2, post_lap - 14 + f_i * 3),
                        "gap_s": g_val,
                        "is_ahead": g_val > 0,
                        "in_dirty_air": 0.0 < g_val < 1.50,
                    }
                )

        dirty_ahead = next((c for c in nearby_cars if c["in_dirty_air"]), None)
        pit_rejoins.append(
            {
                "stop_number": stop_idx,
                "pit_lap": pit_lap,
                "compound_from": stint_before["compound"],
                "compound_to": stint_after["compound"],
                "position_before": pos_before,
                "position_after": pos_after,
                "positions_lost": max(0, pos_after - pos_before),
                "rejoin_status": "DIRTY_AIR" if dirty_ahead else "CLEAN_AIR",
                "dirty_air_rival": dirty_ahead["driver"] if dirty_ahead else None,
                "dirty_air_gap_s": dirty_ahead["gap_s"] if dirty_ahead else None,
                "nearby_rivals": nearby_cars,
            }
        )

    # Compute projected finish position against full-field official race standings
    standings = get_race_finish_standings(year, grand_prix)
    rival_finishers = [f for f in (standings.get("finishers") or []) if f["driver"] != drv_upper]
    my_final_race_clock = float(lap_traces[-1]["race_clock_cum_s"])
    if rival_finishers:
        projected_finish_pos = 1 + sum(
            1 for rv in rival_finishers if float(rv["effective_finish_s"]) < my_final_race_clock
        )
    else:
        final_lap = max(rival_rows_by_lap.keys()) if rival_rows_by_lap else total_laps
        final_rivals = rival_rows_by_lap.get(final_lap, [])
        my_final_cum = float(trace_by_lap.get(final_lap, lap_traces[-1])["race_clock_cum_s"])
        projected_finish_pos = 1 + sum(
            1 for rv in final_rivals if float(rv["cumulative_race_time_s"]) < my_final_cum
        )

    # Stint-by-stint summary for this rollout
    stint_summaries: List[Dict[str, Any]] = []
    for st in stints_norm:
        st_no = st["stint_number"]
        st_laps = [
            t for t in lap_traces
            if t["stint_number"] == st_no and not t["is_pit_in"] and not t["is_pit_out"] and t["lap"] > 1
        ]
        if not st_laps:
            st_laps = [t for t in lap_traces if t["stint_number"] == st_no]
        paces = [t["p50_lap_time"] for t in st_laps]
        mean_pace = round(float(np.mean(paces)), 3) if paces else round(base_lap_s, 3)
        if len(st_laps) >= 3:
            xs = np.array([t["tyre_life"] for t in st_laps], dtype=np.float64)
            ys = np.array(
                [t["p50_lap_time"] - GAMMA_FUEL_SEC_PER_LAP * (total_laps - t["lap"]) for t in st_laps],
                dtype=np.float64,
            )
            slope, _ = np.polyfit(xs, ys, 1)
            deg_rate = round(float(max(0.01, slope)), 3)
        else:
            deg_rate = 0.035
        total_stint_time = round(
            sum(t["p50_lap_time"] for t in lap_traces if t["stint_number"] == st_no),
            3,
        )
        stint_summaries.append(
            {
                "stint_number": st_no,
                "compound": st["compound"],
                "start_lap": st["start_lap"],
                "end_lap": st["end_lap"],
                "laps": st["end_lap"] - st["start_lap"] + 1,
                "initial_tyre_age": int(st.get("initial_tyre_age", 0)),
                "mean_pace_s": mean_pace,
                "deg_rate_s_per_lap": deg_rate,
                "total_time_s": total_stint_time,
            }
        )

    return {
        "stints_norm": stints_norm,
        "total_p50_s": round(cum_p50, 3),
        "total_p10_s": round(cum_p10, 3),
        "total_p90_s": round(cum_p90, 3),
        "traffic_laps": traffic_laps,
        "traffic_penalty_s": round(traffic_penalty_total, 3),
        "out_of_support_warning": ood_triggered,
        "ood_details": ood_details,
        "pit_loss_s": pit_loss_s,
        "lap_traces": lap_traces,
        "pit_rejoins": pit_rejoins,
        "projected_finish_position": projected_finish_pos,
        "stint_summaries": stint_summaries,
    }


def _validate_fia_compounds(
    stints: List[Dict[str, Any]],
    track_condition: str,
) -> Tuple[bool, List[str]]:
    """Enforce FIA Sporting Regulations mandatory 2 distinct dry compounds in dry races."""
    if track_condition.upper() in ("DAMP", "WET"):
        return True, []
    comps = {str(s.get("compound", "")).upper().strip() for s in stints if s.get("compound")}
    if comps & {"INTERMEDIATE", "WET"}:
        return True, []
    dry_comps = comps & {"SOFT", "MEDIUM", "HARD"}
    if len(dry_comps) < 2:
        return (
            False,
            ["FIA Sporting Regs require at least 2 distinct dry tyre compounds in a dry race."],
        )
    return True, []


def _run_monte_carlo_variance(
    p50_total_s: float,
    p10_total_s: float,
    p90_total_s: float,
    rival_final_times: np.ndarray,
    num_stops: int,
    runs: int,
) -> Dict[str, Any]:
    """Pure NumPy vectorized Monte Carlo finishing-position & probability estimate."""
    rng = np.random.default_rng(42)
    sigma_pace = max(0.35, abs(p90_total_s - p10_total_s) / 2.5631)
    pace_noise = rng.normal(0.0, sigma_pace, size=runs)
    pit_noise = rng.normal(0.0, 0.55 * max(1, num_stops), size=runs) if num_stops > 0 else 0.0
    sim_totals = p50_total_s + pace_noise + pit_noise

    if rival_final_times.size == 0:
        positions = np.clip(np.round(1.0 + (sim_totals - p50_total_s) / 4.0), 1, 20)
    else:
        rival_noise = rng.normal(0.0, 1.8, size=(runs, rival_final_times.size))
        rivals_sim = rival_final_times[None, :] + rival_noise
        positions = 1 + np.sum(rivals_sim < sim_totals[:, None], axis=1)

    return {
        "runs": int(runs),
        "win_probability": round(float(np.mean(positions == 1)), 4),
        "podium_probability": round(float(np.mean(positions <= 3)), 4),
        "points_probability": round(float(np.mean(positions <= 10)), 4),
        "expected_finish_position": round(float(np.mean(positions)), 2),
    }


def _resolve_driver_baseline_source(
    laps_df: pd.DataFrame,
    year: int,
    grand_prix: str,
    driver: str,
) -> str:
    if laps_df.empty:
        return "circuit_median"
    gp_l = grand_prix.strip().lower()
    drv_u = driver.strip().upper()
    if "_gp_lower" in laps_df.columns and "_driver_upper" in laps_df.columns:
        m_race = (laps_df["year"] == int(year)) & (laps_df["_gp_lower"] == gp_l) & (laps_df["_driver_upper"] == drv_u)
        if bool(m_race.any()):
            return "race_empirical"
        m_yr = (laps_df["year"] == int(year)) & (laps_df["_driver_upper"] == drv_u)
        if bool(m_yr.any()):
            return "season_median"
    return "circuit_median"


def simulate_counterfactual(
    year: int,
    grand_prix: str,
    driver: str,
    actual_stints: List[Dict[str, Any]],
    counterfactual_stints: List[Dict[str, Any]],
    caution_windows: Optional[List[Dict[str, Any]]] = None,
    track_condition: str = "DRY",
    monte_carlo_runs: int = 0,
    _precomputed_actual_rollout: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    bundle, laps_df, metrics = _ensure_artifacts_loaded()
    track_cond = _normalize_track_condition(track_condition)

    gp_clean = grand_prix.strip()
    if gp_clean not in CIRCUIT_SPECS:
        for k in CIRCUIT_SPECS:
            if k.lower() == gp_clean.lower():
                gp_clean = k
                break
        else:
            raise ValueError(f"Unknown Grand Prix circuit: '{grand_prix}'.")

    total_laps = int(CIRCUIT_SPECS[gp_clean]["total_laps"])
    effective_actual_stints = (
        actual_stints
        if actual_stints
        else _lookup_actual_stints(year, gp_clean, driver, total_laps)
    )

    actual_norm = _normalize_stints(effective_actual_stints, total_laps)
    cf_norm = _normalize_stints(counterfactual_stints, total_laps)
    is_baseline_parity = _is_exact_baseline_strategy(actual_norm, cf_norm, caution_windows)

    actual_rollout = (
        _precomputed_actual_rollout
        if _precomputed_actual_rollout is not None
        else _rollout_stints(
            bundle=bundle,
            laps_df=laps_df,
            year=year,
            grand_prix=gp_clean,
            driver=driver,
            stints=effective_actual_stints,
            check_traffic=False,
            track_condition=track_cond,
        )
    )
    cf_rollout = _rollout_stints(
        bundle=bundle,
        laps_df=laps_df,
        year=year,
        grand_prix=gp_clean,
        driver=driver,
        stints=counterfactual_stints,
        check_traffic=not is_baseline_parity,
        caution_windows=caution_windows,
        baseline_traces=actual_rollout["lap_traces"],
        track_condition=track_cond,
    )

    actual_total = actual_rollout["total_p50_s"]
    cf_total = cf_rollout["total_p50_s"]
    net_delta_s = round(cf_total - actual_total, 3)
    p10_delta_s = round(cf_rollout["total_p10_s"] - actual_total, 3)
    p90_delta_s = round(cf_rollout["total_p90_s"] - actual_total, 3)

    p10_delta_s = min(p10_delta_s, net_delta_s - 0.45)
    p90_delta_s = max(p90_delta_s, net_delta_s + 0.45)

    combined_trace: List[Dict[str, Any]] = []
    crossover_lap: Optional[int] = None
    prev_sign: Optional[int] = None

    for act_lap, cf_lap in zip(
        actual_rollout["lap_traces"], cf_rollout["lap_traces"]
    ):
        cum_delta_p50 = round(cf_lap["cum_p50_s"] - act_lap["cum_p50_s"], 3)
        cum_delta_p10 = round(cf_lap["cum_p10_s"] - act_lap["cum_p50_s"], 3)
        cum_delta_p90 = round(cf_lap["cum_p90_s"] - act_lap["cum_p50_s"], 3)
        lap_num = int(cf_lap["lap"])

        curr_sign = -1 if cum_delta_p50 < -0.05 else (1 if cum_delta_p50 > 0.05 else 0)
        if prev_sign is not None and curr_sign != 0 and prev_sign != 0 and curr_sign != prev_sign and lap_num > 5:
            crossover_lap = lap_num
        if curr_sign != 0:
            prev_sign = curr_sign

        combined_trace.append(
            {
                "lap": lap_num,
                "actual_lap_time": act_lap["p50_lap_time"],
                "actual_compound": act_lap["compound"],
                "p10_lap_time": cf_lap["p10_lap_time"],
                "p50_lap_time": cf_lap["p50_lap_time"],
                "p90_lap_time": cf_lap["p90_lap_time"],
                "cumulative_delta_p10_s": min(cum_delta_p10, cum_delta_p50),
                "cumulative_delta_p50_s": cum_delta_p50,
                "cumulative_delta_p90_s": max(cum_delta_p90, cum_delta_p50),
                "compound": cf_lap["compound"],
                "tyre_life": cf_lap["tyre_life"],
                "is_pit_lap": bool(cf_lap["is_pit_in"] or cf_lap["is_pit_out"]),
                "is_actual_pit_lap": bool(act_lap["is_pit_in"] or act_lap["is_pit_out"]),
                "traffic_risk": cf_lap["traffic_flag"],
                "rival_ahead": cf_lap.get("rival_ahead"),
                "out_of_support": cf_lap["out_of_support"],
            }
        )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    race_slug = gp_clean.lower()
    held_out_badge = metrics.get("held_out_races", {}).get(
        race_slug, metrics.get("aggregate_held_out_metrics", {})
    )

    reg_compliant, reg_warnings = _validate_fia_compounds(cf_norm, track_cond)
    baseline_source = _resolve_driver_baseline_source(laps_df, year, gp_clean, driver)
    monte_carlo_result: Optional[Dict[str, Any]] = None
    if monte_carlo_runs and int(monte_carlo_runs) > 0:
        standings = get_race_finish_standings(year, gp_clean)
        drv_u = driver.upper()
        rival_finishers = [f for f in (standings.get("finishers") or []) if f["driver"] != drv_u]
        if rival_finishers:
            rival_times = np.array(
                [float(rv["effective_finish_s"]) for rv in rival_finishers],
                dtype=np.float64,
            )
        else:
            rival_idx = get_race_rival_index(year, gp_clean)
            final_lap = max(rival_idx.keys()) if rival_idx else total_laps
            rival_times = np.array(
                [rv["cumulative_race_time_s"] for rv in rival_idx.get(final_lap, []) if rv["driver"] != drv_u],
                dtype=np.float64,
            )
        my_actual_race_clock = float(actual_rollout["lap_traces"][-1]["race_clock_cum_s"])
        monte_carlo_result = _run_monte_carlo_variance(
            p50_total_s=my_actual_race_clock + net_delta_s,
            p10_total_s=my_actual_race_clock + p10_delta_s,
            p90_total_s=my_actual_race_clock + p90_delta_s,
            rival_final_times=rival_times,
            num_stops=max(0, len(cf_norm) - 1),
            runs=min(200, int(monte_carlo_runs)),
        )

    return {
        "year": year,
        "grand_prix": gp_clean,
        "driver": driver.upper(),
        "driver_baseline_source": baseline_source,
        "regulation_compliant": reg_compliant,
        "regulation_warnings": reg_warnings,
        "monte_carlo": monte_carlo_result,
        "total_laps": total_laps,
        "actual_total_time_s": actual_total,
        "counterfactual_total_time_s": cf_total,
        "net_delta_s": net_delta_s,
        "p10_delta_s": round(p10_delta_s, 3),
        "p50_delta_s": net_delta_s,
        "p90_delta_s": round(p90_delta_s, 3),
        "pit_loss_s": cf_rollout["pit_loss_s"],
        "traffic_penalty_s": cf_rollout["traffic_penalty_s"],
        "dirty_air_laps": len(cf_rollout["traffic_laps"]),
        "traffic_laps": cf_rollout["traffic_laps"],
        "out_of_distribution": cf_rollout["out_of_support_warning"],
        "out_of_support_warning": cf_rollout["out_of_support_warning"],
        "ood_warnings": cf_rollout["ood_details"],
        "inference_latency_ms": elapsed_ms,
        "backtest_badge": held_out_badge,
        "crossover_lap": crossover_lap,
        "actual_finish_position": actual_rollout["projected_finish_position"],
        "projected_finish_position": cf_rollout["projected_finish_position"],
        "pit_rejoins": cf_rollout["pit_rejoins"],
        "actual_stint_summary": actual_rollout["stint_summaries"],
        "counterfactual_stint_summary": cf_rollout["stint_summaries"],
        "caution_windows": caution_windows or [],
        "track_condition": track_cond,
        "laps_trace": combined_trace,
    }


def _build_optimizer_candidates(
    total_laps: int,
    track_condition: str,
    max_stops: int = 3,
) -> List[List[Dict[str, Any]]]:
    """Generate diverse candidate 1-stop / 2-stop / 3-stop stint plans for rapid batch evaluation."""
    if track_condition == "WET":
        one_stop_pairs = [("WET", "INTERMEDIATE"), ("INTERMEDIATE", "INTERMEDIATE"), ("WET", "WET")]
        two_stop_triples = [
            ("WET", "INTERMEDIATE", "INTERMEDIATE"),
            ("WET", "WET", "INTERMEDIATE"),
            ("INTERMEDIATE", "INTERMEDIATE", "INTERMEDIATE"),
        ]
        three_stop_quads = [("WET", "WET", "INTERMEDIATE", "INTERMEDIATE")]
    elif track_condition == "DAMP":
        one_stop_pairs = [("INTERMEDIATE", "MEDIUM"), ("INTERMEDIATE", "HARD"), ("MEDIUM", "INTERMEDIATE"), ("INTERMEDIATE", "INTERMEDIATE")]
        two_stop_triples = [
            ("INTERMEDIATE", "INTERMEDIATE", "MEDIUM"),
            ("INTERMEDIATE", "MEDIUM", "HARD"),
            ("SOFT", "INTERMEDIATE", "MEDIUM"),
            ("INTERMEDIATE", "INTERMEDIATE", "INTERMEDIATE"),
        ]
        three_stop_quads = [("INTERMEDIATE", "SOFT", "MEDIUM", "MEDIUM")]
    else:
        one_stop_pairs = [("MEDIUM", "HARD"), ("SOFT", "HARD"), ("SOFT", "MEDIUM"), ("HARD", "MEDIUM")]
        two_stop_triples = [
            ("SOFT", "MEDIUM", "HARD"),
            ("MEDIUM", "HARD", "MEDIUM"),
            ("MEDIUM", "MEDIUM", "HARD"),
            ("SOFT", "HARD", "MEDIUM"),
            ("SOFT", "MEDIUM", "MEDIUM"),
        ]
        three_stop_quads = [
            ("SOFT", "MEDIUM", "SOFT", "HARD"),
            ("SOFT", "SOFT", "MEDIUM", "HARD"),
        ]

    candidates: List[List[Dict[str, Any]]] = []

    # 1-stop grid across representative pit windows
    p1_candidates = sorted(
        {
            max(8, min(total_laps - 10, int(round(total_laps * frac))))
            for frac in (0.28, 0.35, 0.42, 0.50, 0.58)
        }
    )
    for c1, c2 in one_stop_pairs:
        for p1 in p1_candidates:
            candidates.append(
                [
                    {"stint_number": 1, "compound": c1, "start_lap": 1, "end_lap": p1},
                    {"stint_number": 2, "compound": c2, "start_lap": p1 + 1, "end_lap": total_laps},
                ]
            )

    if max_stops >= 2:
        p2_windows = [
            (int(round(total_laps * 0.25)), int(round(total_laps * 0.62))),
            (int(round(total_laps * 0.30)), int(round(total_laps * 0.68))),
            (int(round(total_laps * 0.35)), int(round(total_laps * 0.72))),
        ]
        for c1, c2, c3 in two_stop_triples:
            for raw_a, raw_b in p2_windows:
                a = max(7, min(total_laps - 18, raw_a))
                b = max(a + 8, min(total_laps - 7, raw_b))
                candidates.append(
                    [
                        {"stint_number": 1, "compound": c1, "start_lap": 1, "end_lap": a},
                        {"stint_number": 2, "compound": c2, "start_lap": a + 1, "end_lap": b},
                        {"stint_number": 3, "compound": c3, "start_lap": b + 1, "end_lap": total_laps},
                    ]
                )

    if max_stops >= 3:
        s1 = max(7, int(round(total_laps * 0.22)))
        s2 = max(s1 + 8, int(round(total_laps * 0.48)))
        s3 = max(s2 + 8, int(round(total_laps * 0.74)))
        if s3 < total_laps - 4:
            for c1, c2, c3, c4 in three_stop_quads:
                candidates.append(
                    [
                        {"stint_number": 1, "compound": c1, "start_lap": 1, "end_lap": s1},
                        {"stint_number": 2, "compound": c2, "start_lap": s1 + 1, "end_lap": s2},
                        {"stint_number": 3, "compound": c3, "start_lap": s2 + 1, "end_lap": s3},
                        {"stint_number": 4, "compound": c4, "start_lap": s3 + 1, "end_lap": total_laps},
                    ]
                )

    return candidates


def optimize_strategy(
    year: int,
    grand_prix: str,
    driver: str,
    actual_stints: Optional[List[Dict[str, Any]]] = None,
    caution_windows: Optional[List[Dict[str, Any]]] = None,
    track_condition: str = "DRY",
    max_stops: int = 3,
) -> Dict[str, Any]:
    """Search candidate 1/2/3-stop strategies in <150ms using batched LightGBM scoring."""
    t0 = time.perf_counter()
    bundle, laps_df, _ = _ensure_artifacts_loaded()
    track_cond = _normalize_track_condition(track_condition)

    gp_clean = grand_prix.strip()
    if gp_clean not in CIRCUIT_SPECS:
        for k in CIRCUIT_SPECS:
            if k.lower() == gp_clean.lower():
                gp_clean = k
                break
        else:
            raise ValueError(f"Unknown Grand Prix circuit: '{grand_prix}'.")

    spec = CIRCUIT_SPECS[gp_clean]
    total_laps = int(spec["total_laps"])
    base_lap_s = float(spec["base_lap_s"]) + (2024 - int(year)) * 0.25
    pit_loss_s = float(spec["pit_loss_s"])
    track_temp = float(spec["track_temp_c"])
    circuit_idx = int(spec["circuit_idx"])
    driver_prof = DRIVER_PROFILES.get(driver.upper(), DRIVER_PROFILES["LEC"])
    driver_offset = float(driver_prof["pace_offset_s"])

    effective_actual = (
        actual_stints
        if actual_stints
        else _lookup_actual_stints(year, gp_clean, driver, total_laps)
    )

    sc_laps: set[int] = set()
    vsc_laps: set[int] = set()
    if caution_windows:
        for cw in caution_windows:
            cw_type = str(cw.get("caution_type") or cw.get("type") or "VSC").upper()
            for lp in range(int(cw.get("start_lap", 1)), int(cw.get("end_lap", 1)) + 1):
                if cw_type == "SC":
                    sc_laps.add(lp)
                else:
                    vsc_laps.add(lp)

    candidates = _build_optimizer_candidates(total_laps, track_cond, max_stops=max_stops)
    support_map = {
        "SOFT": 24,
        "MEDIUM": 34,
        "HARD": 44,
        "INTERMEDIATE": 32,
        "WET": 36,
    }

    # Build unique feature combinations across all candidates so LightGBM runs once
    unique_keys: Dict[tuple, int] = {}
    unique_rows: List[Dict[str, Any]] = []
    cand_norm_list: List[List[Dict[str, Any]]] = []
    cand_key_indices: List[List[tuple]] = []

    for raw_plan in candidates:
        norm_plan = _normalize_stints(raw_plan, total_laps)
        cand_norm_list.append(norm_plan)
        pit_in_laps = {st["end_lap"] for st in norm_plan[:-1]}
        pit_out_laps = {st["start_lap"] for st in norm_plan[1:]}
        plan_refs: List[tuple] = []
        for st in norm_plan:
            comp = st["compound"]
            comp_id = COMPOUND_MAP.get(comp, 1)
            stint_no = int(st["stint_number"])
            init_age = int(st.get("initial_tyre_age", 0))
            max_hist_life = support_map.get(comp, 34)
            for lap in range(st["start_lap"], st["end_lap"] + 1):
                tyre_life = (lap - st["start_lap"] + 1) + init_age
                feat_key = (comp_id, stint_no, lap, tyre_life)
                if feat_key not in unique_keys:
                    unique_keys[feat_key] = len(unique_rows)
                    drv_team = str(DRIVER_PROFILES.get(driver.upper(), {}).get("team", "")).strip().lower()
                    team_idx = int((bundle.get("team_to_idx") or {}).get(drv_team, -1))
                    deg_mult = float((bundle.get("deg_multiplier") or {}).get(gp_clean, 1.0))
                    unique_rows.append(
                        {
                            "tyre_life": tyre_life,
                            "compound_id": comp_id,
                            "circuit_idx": circuit_idx,
                            "team_idx": team_idx,
                            "year": int(year),
                            "lap_fraction": round(lap / total_laps, 4),
                            "track_temp": track_temp,
                            "driver_pace_offset": driver_offset,
                            "circuit_deg_multiplier": deg_mult,
                            "gap_ahead_s": 5.0,
                            "stint_number": stint_no,
                            "traffic_flag": 0,
                            "fuel_correction_s": GAMMA_FUEL_SEC_PER_LAP * (total_laps - lap),
                        }
                    )
                plan_refs.append(
                    (
                        unique_keys[feat_key],
                        lap,
                        comp,
                        tyre_life,
                        max_hist_life,
                        lap in pit_in_laps,
                        lap in pit_out_laps,
                    )
                )
        cand_key_indices.append(plan_refs)

    X_unique = _build_feature_matrix(unique_rows)
    raw_p50 = _predict_single_booster(bundle["models"]["p50"], X_unique)

    scored_indices: List[tuple[float, int]] = []
    for c_idx, refs in enumerate(cand_key_indices):
        total_time = 0.0
        for row_idx, lap, comp, tyre_life, max_hist_life, is_in, is_out in refs:
            fuel_term = GAMMA_FUEL_SEC_PER_LAP * (total_laps - lap)
            excess_laps = max(0, tyre_life - max_hist_life)
            tail_penalty = 0.085 * (excess_laps ** 1.35) if excess_laps > 0 else 0.0
            caution_pit_factor = 0.42 if (lap in sc_laps) else (0.52 if (lap in vsc_laps) else 1.0)
            pit_adder = 0.0
            if is_in:
                pit_adder += (pit_loss_s * caution_pit_factor) * 0.35
            if is_out:
                prev_sc = (lap - 1) in sc_laps
                prev_vsc = (lap - 1) in vsc_laps
                out_factor = (
                    0.42 if (lap in sc_laps or prev_sc) else (0.52 if (lap in vsc_laps or prev_vsc) else 1.0)
                )
                pit_adder += (pit_loss_s * out_factor) * 0.65
            if lap == 1:
                pit_adder += 4.2
            surface_adj = _surface_crossover_offset(comp, track_cond, tyre_life)
            total_time += (
                base_lap_s
                + fuel_term
                + float(raw_p50[row_idx])
                + tail_penalty
                + pit_adder
                + surface_adj
            )
        scored_indices.append((total_time, c_idx))

    scored_indices.sort(key=lambda item: item[0])

    # Keep top distinct compound signatures + best overall finalists and run full traffic simulation
    finalists: List[List[Dict[str, Any]]] = []
    seen_sigs: set[tuple] = set()
    for _, c_idx in scored_indices:
        plan = cand_norm_list[c_idx]
        sig = (len(plan), tuple(st["compound"] for st in plan))
        if len(finalists) < 3 or sig not in seen_sigs:
            finalists.append(plan)
            seen_sigs.add(sig)
        if len(finalists) >= 6:
            break

    # Compute actual baseline rollout ONCE and reuse across all finalists
    actual_rollout = _rollout_stints(
        bundle=bundle,
        laps_df=laps_df,
        year=year,
        grand_prix=gp_clean,
        driver=driver,
        stints=effective_actual,
        check_traffic=False,
        track_condition=track_cond,
    )

    top_results: List[Dict[str, Any]] = []
    for plan in finalists:
        sim = simulate_counterfactual(
            year=year,
            grand_prix=gp_clean,
            driver=driver,
            actual_stints=effective_actual,
            counterfactual_stints=plan,
            caution_windows=caution_windows,
            track_condition=track_cond,
            _precomputed_actual_rollout=actual_rollout,
        )
        pit_laps = [int(st["end_lap"]) for st in plan[:-1]]
        label = " -> ".join(st["compound"][0] for st in plan)
        top_results.append(
            {
                "stops": len(plan) - 1,
                "label": label,
                "pit_laps": pit_laps,
                "stints": plan,
                "net_delta_s": sim["net_delta_s"],
                "traffic_penalty_s": sim["traffic_penalty_s"],
                "projected_finish_position": sim["projected_finish_position"],
                "counterfactual_total_time_s": sim["counterfactual_total_time_s"],
            }
        )

    top_results.sort(key=lambda r: float(r["counterfactual_total_time_s"]))
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "year": year,
        "grand_prix": gp_clean,
        "driver": driver.upper(),
        "track_condition": track_cond,
        "evaluated_candidates": len(candidates),
        "inference_latency_ms": elapsed_ms,
        "best_strategy": top_results[0] if top_results else None,
        "top_candidates": top_results[:3],
    }
