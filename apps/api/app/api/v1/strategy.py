"""
ApexPulse Counterfactual Strategy Simulation Router
"""

from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from app.core.data_store import get_latest_race
from app.core.http_cache import CachePolicy, json_cached_response, serialize_json_compact
from app.core.rate_limit import rate_limit
from app.ml.predictor import get_backtest_metrics, optimize_strategy, simulate_counterfactual

router = APIRouter(prefix="/strategy", tags=["Counterfactual Strategy Simulator"])


class StintSpec(BaseModel):
    stint_number: Optional[int] = None
    compound: str = Field(
        default="HARD",
        description="SOFT, MEDIUM, HARD, INTERMEDIATE, or WET",
    )
    start_lap: Optional[int] = None
    end_lap: Optional[int] = None
    laps: Optional[int] = None
    initial_tyre_age: int = Field(default=0, ge=0, le=25, description="0 for fresh tyre set, >0 for scrubbed/used Q3 set")


class CautionWindow(BaseModel):
    caution_type: str = Field(default="VSC", description="'VSC' or 'SC'")
    start_lap: int = Field(default=18, ge=2, le=85)
    end_lap: int = Field(default=21, ge=2, le=85)


class CounterfactualSimulateRequest(BaseModel):
    year: Optional[int] = Field(default=None, ge=2018, le=2026)
    grand_prix: Optional[str] = Field(default=None, description="Grand Prix circuit name (defaults to latest race)")
    driver: str = Field(default="NOR", min_length=3, max_length=3)
    actual_stints: List[StintSpec] = Field(default_factory=list)
    counterfactual_stints: List[StintSpec] = Field(
        default_factory=lambda: [
            StintSpec(stint_number=1, compound="MEDIUM", start_lap=1, end_lap=24),
            StintSpec(stint_number=2, compound="HARD", start_lap=25, end_lap=71),
        ]
    )
    caution_windows: List[CautionWindow] = Field(default_factory=list)
    track_condition: str = Field(
        default="DRY",
        description="Track surface condition: DRY, DAMP, or WET",
    )
    monte_carlo_runs: int = Field(default=0, ge=0, le=200, description="Optional vectorized Monte Carlo simulation runs")


class StrategyOptimizeRequest(BaseModel):
    year: Optional[int] = Field(default=None, ge=2018, le=2026)
    grand_prix: Optional[str] = Field(default=None, description="Grand Prix circuit name (defaults to latest race)")
    driver: str = Field(default="NOR", min_length=3, max_length=3)
    actual_stints: List[StintSpec] = Field(default_factory=list)
    caution_windows: List[CautionWindow] = Field(default_factory=list)
    track_condition: str = Field(
        default="DRY",
        description="Track surface condition: DRY, DAMP, or WET",
    )
    monte_carlo_runs: int = Field(default=0, ge=0, le=200, description="Optional vectorized Monte Carlo simulation runs")
    max_stops: int = Field(default=3, ge=1, le=3)


@router.post("/simulate")
def simulate_strategy_endpoint(
    payload: CounterfactualSimulateRequest,
) -> Dict[str, Any]:
    """
    Execute fuel-corrected LightGBM Quantile (P10/P50/P90) counterfactual pit-stop
    strategy rollout (1-Stop, 2-Stop, or 3-Stop) with circuit pit-lane loss,
    pit-window track rejoin rival gap analysis (< 1.5s dirty air), stint comparison
    summaries, out-of-distribution stint length warnings, SC/VSC caution windows,
    and DRY/DAMP/WET track crossover physics.
    """
    try:
        latest_year, latest_gp = get_latest_race()
        target_year = int(payload.year) if payload.year is not None else latest_year
        target_gp = payload.grand_prix.strip() if payload.grand_prix and payload.grand_prix.strip() else latest_gp
        actual_dicts = [s.model_dump(exclude_none=True) for s in payload.actual_stints]
        cf_dicts = [
            s.model_dump(exclude_none=True) for s in payload.counterfactual_stints
        ]
        return simulate_counterfactual(
            year=target_year,
            grand_prix=target_gp,
            driver=payload.driver,
            actual_stints=actual_dicts,
            counterfactual_stints=cf_dicts,
            caution_windows=[cw.model_dump() for cw in payload.caution_windows],
            track_condition=payload.track_condition,
            monte_carlo_runs=payload.monte_carlo_runs,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail="Counterfactual simulation failed"
        ) from exc


@router.post("/optimize", dependencies=[Depends(rate_limit(20, 60, "strategy_optimize"))])
def optimize_strategy_endpoint(
    payload: StrategyOptimizeRequest,
) -> Dict[str, Any]:
    """
    Rapidly search candidate 1-stop, 2-stop, and 3-stop pit-window strategies
    under current weather/caution conditions and return the top 3 ranked plans.
    """
    try:
        latest_year, latest_gp = get_latest_race()
        target_year = int(payload.year) if payload.year is not None else latest_year
        target_gp = payload.grand_prix.strip() if payload.grand_prix and payload.grand_prix.strip() else latest_gp
        actual_dicts = [s.model_dump(exclude_none=True) for s in payload.actual_stints]
        return optimize_strategy(
            year=target_year,
            grand_prix=target_gp,
            driver=payload.driver,
            actual_stints=actual_dicts,
            caution_windows=[cw.model_dump() for cw in payload.caution_windows],
            track_condition=payload.track_condition,
            max_stops=payload.max_stops,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail="Strategy optimization failed"
        ) from exc


@router.get("/backtest")
def get_model_backtest_diagnostics(request: Request) -> Response:
    """
    Return held-out by-race group holdout backtest metrics (Single-Lap MAE, RMSE,
    Cumulative Stint Error, and 80% Quantile Calibration Coverage vs Naive & OLS).
    """
    data = get_backtest_metrics()
    payload_bytes = serialize_json_compact(data)
    return json_cached_response(
        request=request,
        content=payload_bytes,
        cache_control=CachePolicy.HISTORICAL,
    )
