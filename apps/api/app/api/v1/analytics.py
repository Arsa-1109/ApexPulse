"""
ApexPulse Analytics Router (REQ-01, AC-04)
Owner: Aditya Jibrael (1MS24CI008)

Provides:
- GET /api/v1/analytics/standings: Live Jolpica-synced driver/constructor standings (2023-2026)
- GET /api/v1/analytics/stints: Multi-filter stint analytics querying pre-materialized laps.parquet (< 150ms)
"""

from __future__ import annotations

from pathlib import Path
from typing import List, Optional
import numpy as np
import pandas as pd
from fastapi import APIRouter, Query

from app.models.schemas import (
    FilteredStintItem,
    StandingsResponse,
    StintsFilterState,
    StintsKpiSummary,
    StintsResponse,
)
from app.services.jolpica_sync import fetch_jolpica_standings
from scripts.build_dataset import CIRCUIT_SPECS

router = APIRouter(prefix="/analytics", tags=["Season & Stint Analytics"])

API_ROOT = Path(__file__).resolve().parents[3]
LAPS_PATH = API_ROOT / "data" / "laps.parquet"

_LAPS_CACHE_DF: Optional[pd.DataFrame] = None


def _get_laps_df() -> pd.DataFrame:
    global _LAPS_CACHE_DF
    if _LAPS_CACHE_DF is None:
        if LAPS_PATH.exists():
            _LAPS_CACHE_DF = pd.read_parquet(LAPS_PATH)
        else:
            _LAPS_CACHE_DF = pd.DataFrame()
    return _LAPS_CACHE_DF


@router.get("/standings", response_model=StandingsResponse)
async def get_season_standings(
    year: int = Query(default=2026, ge=2018, le=2026, description="Championship season year")
) -> StandingsResponse:
    """
    Fetch driver & constructor championship standings synced with Jolpica F1 API
    across 2023, 2024, 2025, and 2026 seasons.
    """
    return StandingsResponse(**(await fetch_jolpica_standings(year=year)))


@router.get("/stints", response_model=StintsResponse)
def get_filtered_stints(
    year: Optional[int] = Query(default=None, description="Season year (e.g. 2026)"),
    gp: Optional[str] = Query(default=None, description="Grand Prix name (e.g. Monza)"),
    grand_prix: Optional[str] = Query(default=None, description="Alternative alias for Grand Prix name"),
    driver: Optional[str] = Query(default=None, description="3-letter driver code (e.g. PIA, LEC)"),
    compound: Optional[str] = Query(default=None, description="Tyre compound (SOFT, MEDIUM, HARD)"),
    stint: Optional[int] = Query(default=None, description="Stint index (1, 2, 3...)"),
    stint_number: Optional[int] = Query(default=None, description="Alternative alias for stint number"),
) -> StintsResponse:
    """
    Multi-dimensional filter querying green-flag stint telemetry from laps.parquet.
    Computes instant KPI aggregates: mean_lap_time, fuel-corrected deg_slope_sec_per_lap,
    pit_loss_sec, and lap_count across all 24 circuits.
    """
    df = _get_laps_df()
    target_gp = gp or grand_prix
    target_stint = stint if stint is not None else stint_number

    if df.empty:
        return StintsResponse(
            filters=StintsFilterState(
                year=year,
                grand_prix=target_gp,
                driver=driver,
                compound=compound,
                stint_number=target_stint,
            ),
            kpis=StintsKpiSummary(
                lap_count=0,
                mean_lap_time=0.0,
                fastest_lap=0.0,
                total_race_time=0.0,
                deg_slope_sec_per_lap=0.0,
                pit_loss_sec=24.2,
            ),
            stints=[],
        )

    filtered = df.copy()

    if year is not None:
        filtered = filtered[filtered["year"] == year]

    if target_gp and target_gp.lower() != "all":
        filtered = filtered[filtered["grand_prix"].str.lower() == target_gp.strip().lower()]

    if driver and driver.upper() != "ALL":
        filtered = filtered[filtered["driver"].str.upper() == driver.strip().upper()]

    if compound and compound.upper() != "ALL":
        filtered = filtered[filtered["compound"].str.upper() == compound.strip().upper()]

    if target_stint is not None:
        filtered = filtered[filtered["stint_number"] == target_stint]

    lap_count = int(len(filtered))

    if target_gp and target_gp in CIRCUIT_SPECS:
        pit_loss_sec = float(CIRCUIT_SPECS[target_gp]["pit_loss_s"])
    elif not filtered.empty:
        pit_loss_sec = round(float(filtered["pit_loss_s"].mean()), 1) if "pit_loss_s" in filtered.columns else 22.1
    else:
        pit_loss_sec = 22.1

    if lap_count == 0:
        return StintsResponse(
            filters=StintsFilterState(
                year=year,
                grand_prix=target_gp,
                driver=driver,
                compound=compound,
                stint_number=target_stint,
            ),
            kpis=StintsKpiSummary(
                lap_count=0,
                mean_lap_time=0.0,
                fastest_lap=0.0,
                total_race_time=0.0,
                deg_slope_sec_per_lap=0.0,
                pit_loss_sec=pit_loss_sec,
            ),
            stints=[],
        )

    mean_lap_time = round(float(filtered["lap_time_s"].mean()), 3)
    fastest_lap = round(float(filtered["lap_time_s"].min()), 3)
    if "cumulative_race_time_s" in filtered.columns:
        total_race_time = round(float(filtered.groupby(["session_key", "driver"])["cumulative_race_time_s"].max().mean()), 2)
    else:
        total_race_time = round(float(mean_lap_time * 53), 2)

    target_col = "pace_residual_s" if "pace_residual_s" in filtered.columns else "lap_time_s"
    x = filtered["tyre_life"].to_numpy(dtype=np.float64)
    y = filtered[target_col].to_numpy(dtype=np.float64)
    if len(x) >= 3 and np.std(x) > 0:
        slope, _ = np.polyfit(x, y, 1)
        deg_slope = round(float(max(0.008, slope)), 4)
    else:
        deg_slope = 0.035

    stint_groups: List[FilteredStintItem] = []
    group_cols = ["session_key", "grand_prix", "year", "driver", "stint_number", "compound"]
    for keys, grp in filtered.groupby(group_cols):
        session_k, gp_name, yr, drv, st_no, comp = keys
        grp_x = grp["tyre_life"].to_numpy(dtype=np.float64)
        grp_y = grp[target_col].to_numpy(dtype=np.float64)
        if len(grp_x) >= 3 and np.std(grp_x) > 0:
            st_slope, _ = np.polyfit(grp_x, grp_y, 1)
            st_deg = round(float(max(0.008, st_slope)), 4)
        else:
            st_deg = deg_slope

        stint_groups.append(
            FilteredStintItem(
                session_key=str(session_k),
                grand_prix=str(gp_name),
                year=int(yr),
                driver=str(drv),
                stint_number=int(st_no),
                compound=str(comp),
                lap_count=int(len(grp)),
                start_lap=int(grp["lap_number"].min()),
                end_lap=int(grp["lap_number"].max()),
                mean_lap_time=round(float(grp["lap_time_s"].mean()), 3),
                fastest_lap=round(float(grp["lap_time_s"].min()), 3),
                deg_slope_sec_per_lap=st_deg,
            )
        )

    stint_groups.sort(key=lambda s: (s.driver, s.grand_prix, s.stint_number))

    return StintsResponse(
        filters=StintsFilterState(
            year=year,
            grand_prix=target_gp,
            driver=driver,
            compound=compound,
            stint_number=target_stint,
        ),
        kpis=StintsKpiSummary(
            lap_count=lap_count,
            mean_lap_time=mean_lap_time,
            fastest_lap=fastest_lap,
            total_race_time=total_race_time,
            deg_slope_sec_per_lap=deg_slope,
            pit_loss_sec=pit_loss_sec,
        ),
        stints=stint_groups[:150],
    )
