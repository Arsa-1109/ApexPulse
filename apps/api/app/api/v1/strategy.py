"""
ApexPulse Counterfactual Strategy Simulation Router (REQ-02, REQ-03, AC-02, AC-03)
Owner: Arya Salimatt (1MS24CI024)
"""

from typing import Any, Dict, List, Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.ml.predictor import get_backtest_metrics, simulate_counterfactual

router = APIRouter(prefix="/strategy", tags=["Counterfactual Strategy Simulator"])


class StintSpec(BaseModel):
    stint_number: Optional[int] = None
    compound: str = Field(default="HARD", description="SOFT, MEDIUM, or HARD")
    start_lap: Optional[int] = None
    end_lap: Optional[int] = None
    laps: Optional[int] = None


class CounterfactualSimulateRequest(BaseModel):
    year: int = Field(default=2024, ge=2018, le=2026)
    grand_prix: str = Field(default="Monza", description="Grand Prix circuit name")
    driver: str = Field(default="PIA", min_length=3, max_length=3)
    actual_stints: List[StintSpec] = Field(
        default_factory=lambda: [
            StintSpec(stint_number=1, compound="MEDIUM", start_lap=1, end_lap=16),
            StintSpec(stint_number=2, compound="HARD", start_lap=17, end_lap=38),
            StintSpec(stint_number=3, compound="HARD", start_lap=39, end_lap=53),
        ]
    )
    counterfactual_stints: List[StintSpec] = Field(
        default_factory=lambda: [
            StintSpec(stint_number=1, compound="MEDIUM", start_lap=1, end_lap=16),
            StintSpec(stint_number=2, compound="HARD", start_lap=17, end_lap=53),
        ]
    )


@router.post("/simulate")
def simulate_strategy_endpoint(
    payload: CounterfactualSimulateRequest,
) -> Dict[str, Any]:
    """
    Execute fuel-corrected LightGBM Quantile (P10/P50/P90) counterfactual pit-stop
    strategy rollout with circuit pit-lane loss, dirty-air traffic re-entry
    detection (< 1.5s), and out-of-distribution stint length warnings.
    """
    try:
        actual_dicts = [s.model_dump(exclude_none=True) for s in payload.actual_stints]
        cf_dicts = [
            s.model_dump(exclude_none=True) for s in payload.counterfactual_stints
        ]
        return simulate_counterfactual(
            year=payload.year,
            grand_prix=payload.grand_prix,
            driver=payload.driver,
            actual_stints=actual_dicts,
            counterfactual_stints=cf_dicts,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"Counterfactual simulation failed: {exc}"
        ) from exc


@router.get("/backtest")
def get_model_backtest_diagnostics() -> Dict[str, Any]:
    """
    Return held-out by-race group holdout backtest metrics (Single-Lap MAE, RMSE,
    Cumulative Stint Error, and 80% Quantile Calibration Coverage vs Naive & OLS).
    """
    return get_backtest_metrics()
