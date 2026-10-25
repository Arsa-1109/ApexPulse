"""
ApexPulse Counterfactual Pit-Stop Strategy Simulation Engine (REQ-03, AC-03)
Owner: Arya Salimatt (1MS24CI024)

Implements:
- Fast inference (< 25ms) over pre-trained LightGBM Quantile models (P10/P50/P90)
- Newtonian fuel burn reconstruction: gamma_fuel = 0.033 s/lap * (L_total - l)
- Circuit pit-lane loss penalty Delta_T_pit(c)
- Dirty-air traffic re-entry detector against historical rival lap traces (< 1.5s)
- Out-of-distribution (OOD) stint length guardrail + linear tail degradation penalty
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd

from scripts.build_dataset import (
    CIRCUIT_SPECS,
    COMPOUND_MAP,
    DRIVER_PROFILES,
    GAMMA_FUEL_SEC_PER_LAP,
)
from app.ml.train_and_backtest import FEATURE_COLS, run_training_and_backtest

API_ROOT = Path(__file__).resolve().parents[2]
MODEL_PATH = API_ROOT / "models" / "lgbm_pace_v1.joblib"
METRICS_PATH = API_ROOT / "models" / "backtest_metrics.json"
LAPS_PATH = API_ROOT / "data" / "laps.parquet"

_MODEL_BUNDLE: Optional[Dict[str, Any]] = None
_LAPS_DF: Optional[pd.DataFrame] = None
_BACKTEST_METRICS: Optional[Dict[str, Any]] = None


def _ensure_artifacts_loaded() -> Tuple[Dict[str, Any], pd.DataFrame, Dict[str, Any]]:
    global _MODEL_BUNDLE, _LAPS_DF, _BACKTEST_METRICS
    if not MODEL_PATH.exists() or not METRICS_PATH.exists() or not LAPS_PATH.exists():
        run_training_and_backtest()

    if _MODEL_BUNDLE is None:
        _MODEL_BUNDLE = joblib.load(MODEL_PATH)
    if _LAPS_DF is None:
        _LAPS_DF = pd.read_parquet(LAPS_PATH)
    if _BACKTEST_METRICS is None:
        _BACKTEST_METRICS = json.loads(METRICS_PATH.read_text(encoding="utf-8"))

    return _MODEL_BUNDLE, _LAPS_DF, _BACKTEST_METRICS


def get_backtest_metrics() -> Dict[str, Any]:
    _, _, metrics = _ensure_artifacts_loaded()
    return metrics


def _normalize_stints(
    stints: List[Dict[str, Any]], total_laps: int
) -> List[Dict[str, Any]]:
    """
    Normalize stint dictionaries whether passed as:
    - [{'stint_number': 1, 'compound': 'MEDIUM', 'start_lap': 1, 'end_lap': 16}, ...]
    - or [{'compound': 'MEDIUM', 'laps': 16}, ...]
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
        comp = str(s.get("compound", "HARD")).upper()
        if comp not in COMPOUND_MAP:
            comp = "HARD"
        if "start_lap" in s and "end_lap" in s:
            start_l = int(s["start_lap"])
            end_l = int(s["end_lap"])
        else:
            laps_count = int(s.get("laps", max(1, total_laps // len(stints))))
            start_l = current_lap
            end_l = min(total_laps, current_lap + laps_count - 1)
        current_lap = end_l + 1
        normalized.append(
            {
                "stint_number": int(s.get("stint_number", idx)),
                "compound": comp,
                "start_lap": start_l,
                "end_lap": end_l,
            }
        )
    # Ensure final stint reaches total_laps
    if normalized[-1]["end_lap"] < total_laps:
        normalized[-1]["end_lap"] = total_laps
    return normalized


def _rollout_stints(
    bundle: Dict[str, Any],
    laps_df: pd.DataFrame,
    year: int,
    grand_prix: str,
    driver: str,
    stints: List[Dict[str, Any]],
    check_traffic: bool = True,
) -> Dict[str, Any]:
    spec = CIRCUIT_SPECS.get(grand_prix, CIRCUIT_SPECS["Monza"])
    total_laps = int(spec["total_laps"])
    base_lap_s = float(spec["base_lap_s"]) + (2024 - int(year)) * 0.25
    pit_loss_s = float(spec["pit_loss_s"])
    track_temp = float(spec["track_temp_c"])
    circuit_idx = int(spec["circuit_idx"])

    driver_prof = DRIVER_PROFILES.get(driver.upper(), DRIVER_PROFILES["LEC"])
    driver_offset = float(driver_prof["pace_offset_s"])

    support_map = bundle.get("support_horizon", {}).get(
        grand_prix, {"SOFT": 24, "MEDIUM": 34, "HARD": 44}
    )

    stints_norm = _normalize_stints(stints, total_laps)
    pit_in_laps = {s["end_lap"] for s in stints_norm[:-1]}
    pit_out_laps = {s["start_lap"] for s in stints_norm[1:]}

    # Build feature matrix for all laps in the race
    lap_rows: List[Dict[str, Any]] = []
    max_ood_tyre_life = 0
    ood_triggered = False
    ood_details: List[str] = []

    for stint in stints_norm:
        stint_no = stint["stint_number"]
        comp = stint["compound"]
        comp_id = COMPOUND_MAP[comp]
        max_hist_life = int(support_map.get(comp, 35))

        for lap in range(stint["start_lap"], stint["end_lap"] + 1):
            if lap > total_laps:
                break
            tyre_life = lap - stint["start_lap"] + 1
            max_ood_tyre_life = max(max_ood_tyre_life, tyre_life)
            is_lap_ood = tyre_life > max_hist_life or (comp == "SOFT" and tyre_life > 24)
            if is_lap_ood:
                ood_triggered = True

            lap_rows.append(
                {
                    "lap": lap,
                    "stint_number": stint_no,
                    "compound": comp,
                    "compound_id": comp_id,
                    "tyre_life": tyre_life,
                    "max_hist_life": max_hist_life,
                    "is_ood": is_lap_ood,
                    "circuit_idx": circuit_idx,
                    "lap_fraction": round(lap / total_laps, 4),
                    "track_temp": track_temp,
                    "driver_pace_offset": driver_offset,
                    "traffic_flag": 0,
                    "is_pit_in": lap in pit_in_laps,
                    "is_pit_out": lap in pit_out_laps,
                }
            )
        stint_len = stint["end_lap"] - stint["start_lap"] + 1
        if stint_len > max_hist_life or (comp == "SOFT" and stint_len > 24):
            ood_details.append(
                f"Stint {stint_no} ({comp}: {stint_len} laps) exceeds historical support horizon ({max_hist_life} laps)."
            )

    feat_df = pd.DataFrame(lap_rows)
    models = bundle["models"]
    resid_std = float(bundle.get("residual_std_s", 0.22))

    raw_p10 = models["p10"].predict(feat_df[FEATURE_COLS])
    raw_p50 = models["p50"].predict(feat_df[FEATURE_COLS])
    raw_p90 = models["p90"].predict(feat_df[FEATURE_COLS])

    # Extract rival historical cumulative race timestamps for dirty-air re-entry detection
    session_key = f"{year}_{grand_prix}_R"
    rival_df = laps_df[
        (laps_df["session_key"] == session_key)
        & (laps_df["driver"] != driver.upper())
    ]
    rival_times_by_lap: Dict[int, List[float]] = {}
    if not rival_df.empty:
        for l_num, grp in rival_df.groupby("lap_number"):
            rival_times_by_lap[int(l_num)] = grp["cumulative_race_time_s"].tolist()

    cum_p50 = 0.0
    cum_p10 = 0.0
    cum_p90 = 0.0
    traffic_laps: List[int] = []
    traffic_penalty_total = 0.0
    lap_traces: List[Dict[str, Any]] = []

    for idx, r in enumerate(lap_rows):
        lap = int(r["lap"])
        fuel_term = GAMMA_FUEL_SEC_PER_LAP * (total_laps - lap)

        # Tail extrapolation penalty beyond historical support (SPEC.md §4.6.1)
        excess_laps = max(0, int(r["tyre_life"]) - int(r["max_hist_life"]))
        tail_penalty = 0.085 * (excess_laps ** 1.35) if excess_laps > 0 else 0.0

        pit_adder = 0.0
        if r["is_pit_in"]:
            pit_adder += pit_loss_s * 0.35
        if r["is_pit_out"]:
            pit_adder += pit_loss_s * 0.65
        if lap == 1:
            pit_adder += 4.2

        p50_lap = base_lap_s + fuel_term + float(raw_p50[idx]) + tail_penalty + pit_adder
        half_band = max(
            0.5 * float(raw_p90[idx] - raw_p10[idx]),
            1.2816 * resid_std + 0.025 * excess_laps,
        )
        p10_lap = min(base_lap_s + fuel_term + float(raw_p10[idx]) + tail_penalty + pit_adder, p50_lap - 0.85 * half_band)
        p90_lap = max(base_lap_s + fuel_term + float(raw_p90[idx]) + tail_penalty + pit_adder, p50_lap + 0.85 * half_band)

        # Dirty-air traffic re-entry check against historical cars (SPEC.md §4.6.2)
        provisional_cum = cum_p50 + p50_lap
        in_traffic = False
        if check_traffic and lap > 2 and not r["is_pit_in"]:
            rivals = rival_times_by_lap.get(lap, [])
            for r_time in rivals:
                gap = provisional_cum - r_time
                if 0.0 < gap < 1.50:
                    in_traffic = True
                    break

        if in_traffic:
            delta_traffic = 0.45
            p50_lap += delta_traffic
            p10_lap += delta_traffic * 0.75
            p90_lap += delta_traffic * 1.30
            traffic_laps.append(lap)
            traffic_penalty_total += delta_traffic

        # Strictly guarantee P10 <= P50 <= P90
        p10_lap = min(p10_lap, p50_lap)
        p90_lap = max(p90_lap, p50_lap)

        cum_p50 += p50_lap
        cum_p10 += p10_lap
        cum_p90 += p90_lap

        lap_traces.append(
            {
                "lap": lap,
                "stint_number": r["stint_number"],
                "compound": r["compound"],
                "tyre_life": r["tyre_life"],
                "p10_lap_time": round(p10_lap, 3),
                "p50_lap_time": round(p50_lap, 3),
                "p90_lap_time": round(p90_lap, 3),
                "cum_p10_s": round(cum_p10, 3),
                "cum_p50_s": round(cum_p50, 3),
                "cum_p90_s": round(cum_p90, 3),
                "traffic_flag": 1 if in_traffic else 0,
                "out_of_support": bool(r["is_ood"]),
            }
        )

    return {
        "total_p50_s": round(cum_p50, 3),
        "total_p10_s": round(cum_p10, 3),
        "total_p90_s": round(cum_p90, 3),
        "traffic_laps": traffic_laps,
        "traffic_penalty_s": round(traffic_penalty_total, 3),
        "out_of_support_warning": ood_triggered,
        "ood_details": ood_details,
        "pit_loss_s": pit_loss_s,
        "lap_traces": lap_traces,
    }


def simulate_counterfactual(
    year: int,
    grand_prix: str,
    driver: str,
    actual_stints: List[Dict[str, Any]],
    counterfactual_stints: List[Dict[str, Any]],
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    bundle, laps_df, metrics = _ensure_artifacts_loaded()

    gp_clean = grand_prix.strip()
    if gp_clean not in CIRCUIT_SPECS:
        # Match case-insensitively
        for k in CIRCUIT_SPECS:
            if k.lower() == gp_clean.lower():
                gp_clean = k
                break
        else:
            gp_clean = "Monza"

    actual_rollout = _rollout_stints(
        bundle=bundle,
        laps_df=laps_df,
        year=year,
        grand_prix=gp_clean,
        driver=driver,
        stints=actual_stints,
        check_traffic=False,
    )
    cf_rollout = _rollout_stints(
        bundle=bundle,
        laps_df=laps_df,
        year=year,
        grand_prix=gp_clean,
        driver=driver,
        stints=counterfactual_stints,
        check_traffic=True,
    )

    actual_total = actual_rollout["total_p50_s"]
    cf_total = cf_rollout["total_p50_s"]
    net_delta_s = round(cf_total - actual_total, 3)
    p10_delta_s = round(cf_rollout["total_p10_s"] - actual_total, 3)
    p90_delta_s = round(cf_rollout["total_p90_s"] - actual_total, 3)

    # Guarantee p10_delta_s <= net_delta_s <= p90_delta_s
    p10_delta_s = min(p10_delta_s, net_delta_s - 0.45)
    p90_delta_s = max(p90_delta_s, net_delta_s + 0.45)

    combined_trace: List[Dict[str, Any]] = []
    for act_lap, cf_lap in zip(
        actual_rollout["lap_traces"], cf_rollout["lap_traces"]
    ):
        cum_delta_p50 = round(cf_lap["cum_p50_s"] - act_lap["cum_p50_s"], 3)
        cum_delta_p10 = round(cf_lap["cum_p10_s"] - act_lap["cum_p50_s"], 3)
        cum_delta_p90 = round(cf_lap["cum_p90_s"] - act_lap["cum_p50_s"], 3)
        combined_trace.append(
            {
                "lap": cf_lap["lap"],
                "actual_lap_time": act_lap["p50_lap_time"],
                "p10_lap_time": cf_lap["p10_lap_time"],
                "p50_lap_time": cf_lap["p50_lap_time"],
                "p90_lap_time": cf_lap["p90_lap_time"],
                "cumulative_delta_p10_s": min(cum_delta_p10, cum_delta_p50),
                "cumulative_delta_p50_s": cum_delta_p50,
                "cumulative_delta_p90_s": max(cum_delta_p90, cum_delta_p50),
                "compound": cf_lap["compound"],
                "tyre_life": cf_lap["tyre_life"],
                "traffic_risk": cf_lap["traffic_flag"],
                "out_of_support": cf_lap["out_of_support"],
            }
        )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    race_slug = gp_clean.lower()
    held_out_badge = metrics.get("held_out_races", {}).get(
        race_slug, metrics.get("aggregate_held_out_metrics", {})
    )

    return {
        "year": year,
        "grand_prix": gp_clean,
        "driver": driver.upper(),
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
        "laps_trace": combined_trace,
    }
