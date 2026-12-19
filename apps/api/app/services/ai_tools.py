"""
Deterministic read-only tool wrappers for ApexAI.
"""

from __future__ import annotations

from typing import Any, Dict, List

from app.core.data_store import get_laps_partition
from app.ml.predictor import optimize_strategy, simulate_counterfactual
from app.services.telemetry import get_dual_driver_comparison


def run_strategy_simulation(
    year: int,
    grand_prix: str,
    driver: str,
    counterfactual_stints: List[Dict[str, Any]],
    track_condition: str = "DRY",
) -> Dict[str, Any]:
    res = simulate_counterfactual(
        year=int(year),
        grand_prix=grand_prix,
        driver=driver.upper(),
        actual_stints=[],
        counterfactual_stints=counterfactual_stints,
        track_condition=track_condition,
    )
    return {
        "grand_prix": res["grand_prix"],
        "driver": res["driver"],
        "net_delta_s": res["net_delta_s"],
        "p10_delta_s": res["p10_delta_s"],
        "p90_delta_s": res["p90_delta_s"],
        "pit_loss_s": res["pit_loss_s"],
        "regulation_compliant": res.get("regulation_compliant", True),
    }


def run_strategy_optimizer(
    year: int,
    grand_prix: str,
    driver: str,
    track_condition: str = "DRY",
    max_stops: int = 2,
) -> Dict[str, Any]:
    res = optimize_strategy(
        year=int(year),
        grand_prix=grand_prix,
        driver=driver.upper(),
        actual_stints=[],
        track_condition=track_condition,
        max_stops=max(1, min(3, int(max_stops))),
    )
    best = res.get("best_strategy") or {}
    return {
        "grand_prix": res["grand_prix"],
        "driver": res["driver"],
        "best_label": best.get("label"),
        "best_pit_laps": best.get("pit_laps"),
        "net_delta_s": best.get("net_delta_s"),
    }


def query_stint_degradation(year: int, grand_prix: str, compound: str | None = None) -> Dict[str, Any]:
    part = get_laps_partition(year=int(year), grand_prix=grand_prix)
    if part.empty:
        return {"year": year, "grand_prix": grand_prix, "lap_count": 0}
    if compound:
        comp_u = compound.upper().strip()
        col = part["_compound_upper"] if "_compound_upper" in part.columns else part["compound"].astype(str).str.upper()
        part = part[col == comp_u]
    if part.empty:
        return {"year": year, "grand_prix": grand_prix, "compound": compound, "lap_count": 0}
    return {
        "year": int(year),
        "grand_prix": grand_prix,
        "compound": compound or "ALL",
        "lap_count": int(len(part)),
        "mean_lap_time_s": round(float(part["lap_time_s"].mean()), 3),
        "fastest_lap_s": round(float(part["lap_time_s"].min()), 3),
    }


def compare_driver_telemetry(
    year: int,
    grand_prix: str,
    driver1: str,
    driver2: str,
    session_type: str = "R",
) -> Dict[str, Any]:
    res = get_dual_driver_comparison(
        year=int(year),
        grand_prix=grand_prix,
        session_type=session_type,
        driver1=driver1.upper(),
        driver2=driver2.upper(),
        step_meters=5.0,
        response_format="columnar",
    )
    if "error" in res:
        return {"error": res["error"]}
    return {
        "session": res["session"],
        "driver1": res["driver1"]["code"],
        "driver2": res["driver2"]["code"],
        "lap_time_delta_seconds": res["lap_time_delta_seconds"],
        "delta_convention": res.get("delta_convention", "driver1_minus_driver2"),
        "telemetry_source": res.get("telemetry_source"),
    }


AI_TOOLS = {
    "run_strategy_simulation": run_strategy_simulation,
    "run_strategy_optimizer": run_strategy_optimizer,
    "query_stint_degradation": query_stint_degradation,
    "compare_driver_telemetry": compare_driver_telemetry,
}
