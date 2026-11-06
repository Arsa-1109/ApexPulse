"""
ApexPulse Analytics Router (REQ-01, AC-04)
Owner: Aditya Jibrael (1MS24CI008)

Provides:
- GET /api/v1/analytics/standings: Live Jolpica-synced driver/constructor standings (2023-2026)
- GET /api/v1/analytics/catalog: Session participation matrix (seasons, completed/upcoming races, participating drivers & teams, latest_race)
- GET /api/v1/analytics/stints: Multi-filter stint analytics querying pre-materialized laps.parquet (< 150ms) with team filter, tyre degradation curves, and driver/constructor pace consistency summaries.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional
import numpy as np
import pandas as pd
from fastapi import APIRouter, Query

from app.models.schemas import (
    DegradationCurvePoint,
    DriverPaceItem,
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
CATALOG_PATH = API_ROOT / "data" / "session_catalog.json"

_LAPS_CACHE_DF: Optional[pd.DataFrame] = None
_CATALOG_CACHE: Optional[Dict[str, Any]] = None


def _get_laps_df() -> pd.DataFrame:
    global _LAPS_CACHE_DF
    if _LAPS_CACHE_DF is None:
        if LAPS_PATH.exists():
            _LAPS_CACHE_DF = pd.read_parquet(LAPS_PATH)
        else:
            _LAPS_CACHE_DF = pd.DataFrame()
    return _LAPS_CACHE_DF


def _get_session_catalog() -> Dict[str, Any]:
    global _CATALOG_CACHE
    if _CATALOG_CACHE is None:
        if CATALOG_PATH.exists():
            _CATALOG_CACHE = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        else:
            _CATALOG_CACHE = {
                "latest_race": {
                    "year": 2026,
                    "grand_prix": "Mexico City",
                    "round": 19,
                    "date": "2026-11-01",
                    "race_name": "Mexico City Grand Prix",
                },
                "seasons": {},
                "all_drivers": [],
            }
    return _CATALOG_CACHE


@router.get("/catalog")
def get_session_catalog_endpoint() -> Dict[str, Any]:
    """
    Return ground-truth session participation catalog across 2023-2026:
    latest completed race, per-season race calendar (completed vs upcoming),
    participating drivers and teams per race, and actual driver stint strategies.
    """
    return _get_session_catalog()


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
    gp: Optional[str] = Query(default=None, description="Grand Prix name (e.g. Mexico City, Monza)"),
    grand_prix: Optional[str] = Query(default=None, description="Alternative alias for Grand Prix name"),
    driver: Optional[str] = Query(default=None, description="3-letter driver code (e.g. PIA, LEC)"),
    team: Optional[str] = Query(default=None, description="Constructor/team name (e.g. Ferrari, McLaren)"),
    compound: Optional[str] = Query(default=None, description="Tyre compound (SOFT, MEDIUM, HARD)"),
    stint: Optional[int] = Query(default=None, description="Stint index (1, 2, 3...)"),
    stint_number: Optional[int] = Query(default=None, description="Alternative alias for stint number"),
) -> StintsResponse:
    """
    Multi-dimensional filter querying green-flag stint telemetry from laps.parquet.
    Computes instant KPI aggregates, compound tyre degradation curves, and driver/team
    pace consistency summaries across all 24 circuits.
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
                team=team,
                compound=compound,
                stint_number=target_stint,
            ),
            kpis=StintsKpiSummary(
                lap_count=0,
                mean_lap_time=0.0,
                fastest_lap=0.0,
                total_race_time=0.0,
                deg_slope_sec_per_lap=0.0,
                pit_loss_sec=22.1,
            ),
            stints=[],
            degradation_curves={},
            driver_pace_summary=[],
        )

    filtered = df.copy()

    if year is not None:
        filtered = filtered[filtered["year"] == year]

    if target_gp and target_gp.lower() != "all":
        filtered = filtered[filtered["grand_prix"].str.lower() == target_gp.strip().lower()]

    if team and team.lower() != "all":
        team_q = team.strip().lower()
        filtered = filtered[filtered["team"].str.lower().str.contains(team_q, regex=False)]

    if driver and driver.upper() != "ALL":
        filtered = filtered[filtered["driver"].str.upper() == driver.strip().upper()]

    # Compute compound degradation curves before filtering by compound so all 3 compounds can be compared when compound=="ALL"
    curve_source_df = filtered.copy()

    if compound and compound.upper() != "ALL":
        filtered = filtered[filtered["compound"].str.upper() == compound.strip().upper()]

    if target_stint is not None:
        filtered = filtered[filtered["stint_number"] == target_stint]

    lap_count = int(len(filtered))

    if target_gp and target_gp in CIRCUIT_SPECS:
        pit_loss_sec = float(CIRCUIT_SPECS[target_gp]["pit_loss_s"])
    elif not filtered.empty and "pit_loss_s" in filtered.columns:
        pit_loss_sec = round(float(filtered["pit_loss_s"].mean()), 1)
    else:
        pit_loss_sec = 22.1

    if lap_count == 0:
        return StintsResponse(
            filters=StintsFilterState(
                year=year,
                grand_prix=target_gp,
                driver=driver,
                team=team,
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
            degradation_curves={},
            driver_pace_summary=[],
        )

    mean_lap_time = round(float(filtered["lap_time_s"].mean()), 3)
    fastest_lap = round(float(filtered["lap_time_s"].min()), 3)
    if "cumulative_race_time_s" in filtered.columns:
        total_race_time = round(
            float(filtered.groupby(["session_key", "driver"])["cumulative_race_time_s"].max().mean()),
            2,
        )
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

    # 1. Build Degradation Curves per compound (tyre_life 1..40)
    degradation_curves: Dict[str, List[DegradationCurvePoint]] = {}
    deg_df = filtered if (compound and compound.upper() != "ALL") else curve_source_df
    for comp_name, comp_grp in deg_df.groupby("compound"):
        points: List[DegradationCurvePoint] = []
        by_age = comp_grp[comp_grp["tyre_life"] <= 42].groupby("tyre_life")
        for age, age_grp in by_age:
            if len(age_grp) < 1:
                continue
            points.append(
                DegradationCurvePoint(
                    tyre_life=int(age),
                    mean_lap_time=round(float(age_grp["lap_time_s"].mean()), 3),
                    mean_residual_s=round(float(age_grp[target_col].mean()), 3),
                    sample_count=int(len(age_grp)),
                )
            )
        if points:
            degradation_curves[str(comp_name)] = points

    # 2. Build Driver & Team Pace Consistency Summary
    driver_pace_summary: List[DriverPaceItem] = []
    for (drv_code, drv_team), d_grp in filtered.groupby(["driver", "team"]):
        laps_arr = d_grp["lap_time_s"].to_numpy(dtype=np.float64)
        if len(laps_arr) == 0:
            continue
        q75, q25 = np.percentile(laps_arr, [75, 25]) if len(laps_arr) >= 4 else (laps_arr.max(), laps_arr.min())
        dx = d_grp["tyre_life"].to_numpy(dtype=np.float64)
        dy = d_grp[target_col].to_numpy(dtype=np.float64)
        if len(dx) >= 3 and np.std(dx) > 0:
            d_slope, _ = np.polyfit(dx, dy, 1)
            d_deg = round(float(max(0.008, d_slope)), 4)
        else:
            d_deg = deg_slope
        dom_comp = str(d_grp["compound"].mode().iloc[0]) if not d_grp["compound"].empty else "HARD"
        driver_pace_summary.append(
            DriverPaceItem(
                driver=str(drv_code),
                team=str(drv_team),
                lap_count=int(len(laps_arr)),
                median_lap_time=round(float(np.median(laps_arr)), 3),
                fastest_lap=round(float(np.min(laps_arr)), 3),
                iqr_lap_time=round(float(max(0.08, q75 - q25)), 3),
                deg_slope_sec_per_lap=d_deg,
                dominant_compound=dom_comp,
            )
        )
    driver_pace_summary.sort(key=lambda item: item.median_lap_time)

    # 3. Build Stint Table
    stint_groups: List[FilteredStintItem] = []
    group_cols = ["session_key", "grand_prix", "year", "driver", "team", "stint_number", "compound"]
    for keys, grp in filtered.groupby(group_cols):
        session_k, gp_name, yr, drv, tm, st_no, comp = keys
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
                team=str(tm),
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

    stint_groups.sort(key=lambda s: (s.mean_lap_time, s.driver, s.stint_number))

    return StintsResponse(
        filters=StintsFilterState(
            year=year,
            grand_prix=target_gp,
            driver=driver,
            team=team,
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
        stints=stint_groups[:200],
        degradation_curves=degradation_curves,
        driver_pace_summary=driver_pace_summary[:30],
    )
