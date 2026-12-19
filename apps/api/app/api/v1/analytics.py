"""
ApexPulse Analytics Router

Provides:
- GET /api/v1/analytics/standings: Live Jolpica-synced driver/constructor standings (2023-2026)
- GET /api/v1/analytics/catalog: Session participation matrix (seasons, completed/upcoming races, participating drivers & teams, latest_race)
- GET /api/v1/analytics/stints: Multi-filter stint analytics querying pre-indexed laps.parquet (< 150ms)
- GET /api/v1/analytics/race-trace: Full-field Lap 1..N worm chart
- GET /api/v1/analytics/sector-matrix: Theoretical ideal lap & sector execution matrix
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any, Dict, List, Optional
import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, Query, Request, Response
from app.core.rate_limit import rate_limit

from app.core.data_store import (
    get_catalog_json_bytes,
    get_catalog_summary_bytes,
    get_laps_mtime,
    get_laps_partition,
    get_latest_catalog_year,
    get_latest_race,
    get_session_catalog,
)
from app.core.http_cache import (
    CachePolicy,
    apply_cache_headers,
    json_cached_response,
    make_etag,
    serialize_json_compact,
)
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
from scripts.build_dataset import CIRCUIT_SPECS, DRIVER_PROFILES

router = APIRouter(prefix="/analytics", tags=["Season & Stint Analytics"])


def _get_session_catalog() -> Dict[str, Any]:
    return get_session_catalog()


def _resolve_slice_data_source(df: pd.DataFrame) -> str:
    if df.empty or "data_source" not in df.columns:
        return "physics_modelled"
    sources = {str(s) for s in df["data_source"].dropna().unique()}
    real_tags = {"openf1_real", "fastf1_real"}
    if sources and sources.issubset(real_tags):
        return "openf1_real"
    if sources & real_tags:
        return "mixed"
    return "physics_modelled"


@router.get("/catalog")
def get_session_catalog_endpoint(request: Request) -> Response:
    """
    Return ground-truth session participation catalog across 2023-2026:
    latest completed race, per-season race calendar (completed vs upcoming),
    participating drivers and teams per race, and actual driver stint strategies.
    """
    content, etag = get_catalog_json_bytes()
    return json_cached_response(
        request=request,
        content=content,
        cache_control=CachePolicy.ACTIVE,
        etag=etag,
    )


@router.get("/catalog/summary")
def get_catalog_summary_endpoint(request: Request) -> Response:
    """
    Return compact session catalog summary (~2 KB) for fast Home page ISR rendering.
    """
    content, etag = get_catalog_summary_bytes()
    return json_cached_response(
        request=request,
        content=content,
        cache_control=CachePolicy.ACTIVE,
        etag=etag,
    )


@router.get("/standings", response_model=StandingsResponse)
async def get_season_standings(
    request: Request,
    response: Response,
    year: int = Query(default=2026, ge=2018, le=2026, description="Championship season year"),
) -> Any:
    """
    Fetch driver & constructor championship standings synced with Jolpica F1 API
    across 2023, 2024, 2025, and 2026 seasons.
    """
    data = await fetch_jolpica_standings(year=year)
    payload_bytes = serialize_json_compact(data)
    etag = make_etag(payload_bytes)
    cache_control = CachePolicy.for_year(year, get_latest_catalog_year())
    return json_cached_response(request=request, content=payload_bytes, cache_control=cache_control, etag=etag)


@lru_cache(maxsize=256)
def _compute_stints_cached(
    laps_mtime: float,
    year: Optional[int],
    gp_norm: Optional[str],
    raw_gp: Optional[str],
    driver_norm: Optional[str],
    team_norm: Optional[str],
    compound_norm: Optional[str],
    target_stint: Optional[int],
) -> StintsResponse:
    _ = laps_mtime
    base_df = get_laps_partition(year=year, grand_prix=gp_norm)

    if base_df.empty:
        pit_loss_sec = (
            float(CIRCUIT_SPECS[raw_gp]["pit_loss_s"])
            if raw_gp and raw_gp in CIRCUIT_SPECS
            else 22.1
        )
        return StintsResponse(
            filters=StintsFilterState(
                year=year,
                grand_prix=raw_gp,
                driver=driver_norm,
                team=team_norm,
                compound=compound_norm,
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
            data_source="physics_modelled",
        )

    mask = np.ones(len(base_df), dtype=bool)
    if team_norm:
        mask &= base_df["_team_lower"].str.contains(team_norm, regex=False).to_numpy()
    if driver_norm:
        mask &= (base_df["_driver_upper"] == driver_norm).to_numpy()

    curve_source_df = base_df.iloc[mask] if not mask.all() else base_df

    filtered = curve_source_df
    if compound_norm:
        filtered = filtered[filtered["_compound_upper"] == compound_norm]
    if target_stint is not None:
        filtered = filtered[filtered["stint_number"] == target_stint]

    lap_count = int(len(filtered))

    if raw_gp and raw_gp in CIRCUIT_SPECS:
        pit_loss_sec = float(CIRCUIT_SPECS[raw_gp]["pit_loss_s"])
    elif not filtered.empty and "pit_loss_s" in filtered.columns:
        pit_loss_sec = round(float(filtered["pit_loss_s"].mean()), 1)
    else:
        pit_loss_sec = 22.1

    if lap_count == 0:
        return StintsResponse(
            filters=StintsFilterState(
                year=year,
                grand_prix=raw_gp,
                driver=driver_norm,
                team=team_norm,
                compound=compound_norm,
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
            data_source=_resolve_slice_data_source(curve_source_df),
        )

    data_source = _resolve_slice_data_source(filtered)
    mean_lap_time = round(float(filtered["lap_time_s"].mean()), 3)
    fastest_lap = round(float(filtered["lap_time_s"].min()), 3)
    if "cumulative_race_time_s" in filtered.columns:
        total_race_time = round(
            float(filtered.groupby(["session_key", "driver"], observed=True, sort=False)["cumulative_race_time_s"].max().mean()),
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

    # 1. Vectorized Degradation Curves per compound (tyre_life 1..42)
    degradation_curves: Dict[str, List[DegradationCurvePoint]] = {}
    deg_df = filtered if compound_norm else curve_source_df
    deg_sub = deg_df[deg_df["tyre_life"] <= 42]
    if not deg_sub.empty:
        agg_deg = (
            deg_sub.groupby(["compound", "tyre_life"], observed=True, sort=True)
            .agg(
                mean_lap_time=("lap_time_s", "mean"),
                mean_residual_s=(target_col, "mean"),
                sample_count=("lap_time_s", "size"),
            )
            .reset_index()
        )
        for comp_name, age, mlt, mres, cnt in zip(
            agg_deg["compound"],
            agg_deg["tyre_life"],
            agg_deg["mean_lap_time"],
            agg_deg["mean_residual_s"],
            agg_deg["sample_count"],
        ):
            degradation_curves.setdefault(str(comp_name), []).append(
                DegradationCurvePoint(
                    tyre_life=int(age),
                    mean_lap_time=round(float(mlt), 3),
                    mean_residual_s=round(float(mres), 3),
                    sample_count=int(cnt),
                )
            )

    # 2. Build Driver & Team Pace Consistency Summary
    driver_pace_summary: List[DriverPaceItem] = []
    for (drv_code, drv_team), d_grp in filtered.groupby(["driver", "team"], observed=True, sort=False):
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

    # 3. Build Stint Table (vectorized closed-form OLS + top-200 materialization)
    group_cols = ["session_key", "grand_prix", "year", "driver", "team", "stint_number", "compound"]
    x_arr = filtered["tyre_life"].to_numpy(dtype=np.float64)
    y_arr = filtered[target_col].to_numpy(dtype=np.float64)
    work = filtered[group_cols + ["lap_number", "lap_time_s"]].copy()
    work["_x"] = x_arr
    work["_y"] = y_arr
    work["_xx"] = x_arr * x_arr
    work["_xy"] = x_arr * y_arr

    agg_stints = (
        work.groupby(group_cols, observed=True, sort=False)
        .agg(
            lap_count=("lap_time_s", "size"),
            start_lap=("lap_number", "min"),
            end_lap=("lap_number", "max"),
            mean_lap_time=("lap_time_s", "mean"),
            fastest_lap=("lap_time_s", "min"),
            sum_x=("_x", "sum"),
            sum_y=("_y", "sum"),
            sum_xx=("_xx", "sum"),
            sum_xy=("_xy", "sum"),
        )
        .reset_index()
    )

    n = agg_stints["lap_count"].to_numpy(dtype=np.float64)
    sum_x = agg_stints["sum_x"].to_numpy(dtype=np.float64)
    sum_y = agg_stints["sum_y"].to_numpy(dtype=np.float64)
    sum_xx = agg_stints["sum_xx"].to_numpy(dtype=np.float64)
    sum_xy = agg_stints["sum_xy"].to_numpy(dtype=np.float64)
    denom = n * sum_xx - sum_x * sum_x
    raw_slope = np.divide(
        n * sum_xy - sum_x * sum_y,
        denom,
        out=np.full(len(agg_stints), deg_slope, dtype=np.float64),
        where=(n >= 3) & (denom > 1e-12),
    )
    clamped_slope = np.where(
        (n >= 3) & (denom > 1e-12),
        np.round(np.maximum(0.008, raw_slope), 4),
        deg_slope,
    )
    agg_stints["deg_slope_sec_per_lap"] = clamped_slope
    agg_stints["mean_lap_time_r"] = np.round(agg_stints["mean_lap_time"].to_numpy(dtype=np.float64), 3)
    agg_stints["fastest_lap_r"] = np.round(agg_stints["fastest_lap"].to_numpy(dtype=np.float64), 3)
    agg_stints["_drv_str"] = agg_stints["driver"].astype(str)

    top_stints = agg_stints.sort_values(
        ["mean_lap_time_r", "_drv_str", "stint_number"],
        ascending=[True, True, True],
        kind="mergesort",
    ).head(200)

    stint_groups: List[FilteredStintItem] = [
        FilteredStintItem(
            session_key=str(sk),
            grand_prix=str(gp_n),
            year=int(yr),
            driver=str(drv),
            team=str(tm),
            stint_number=int(st_no),
            compound=str(comp),
            lap_count=int(cnt),
            start_lap=int(s_lap),
            end_lap=int(e_lap),
            mean_lap_time=float(mlt),
            fastest_lap=float(fl),
            deg_slope_sec_per_lap=float(slp),
        )
        for sk, gp_n, yr, drv, tm, st_no, comp, cnt, s_lap, e_lap, mlt, fl, slp in zip(
            top_stints["session_key"],
            top_stints["grand_prix"],
            top_stints["year"],
            top_stints["_drv_str"],
            top_stints["team"],
            top_stints["stint_number"],
            top_stints["compound"],
            top_stints["lap_count"],
            top_stints["start_lap"],
            top_stints["end_lap"],
            top_stints["mean_lap_time_r"],
            top_stints["fastest_lap_r"],
            top_stints["deg_slope_sec_per_lap"],
        )
    ]

    return StintsResponse(
        filters=StintsFilterState(
            year=year,
            grand_prix=raw_gp,
            driver=driver_norm,
            team=team_norm,
            compound=compound_norm,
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
        stints=stint_groups,
        degradation_curves=degradation_curves,
        driver_pace_summary=driver_pace_summary[:30],
        data_source=data_source,
    )


@router.get("/stints", response_model=StintsResponse, dependencies=[Depends(rate_limit(30, 60, "analytics_stints"))])
def get_filtered_stints(
    request: Request,
    year: Optional[int] = Query(default=None, description="Season year (e.g. 2026)"),
    gp: Optional[str] = Query(default=None, description="Grand Prix name (e.g. Mexico City, Monza)"),
    grand_prix: Optional[str] = Query(default=None, description="Alternative alias for Grand Prix name"),
    driver: Optional[str] = Query(default=None, description="3-letter driver code (e.g. PIA, LEC)"),
    team: Optional[str] = Query(default=None, description="Constructor/team name (e.g. Ferrari, McLaren)"),
    compound: Optional[str] = Query(
        default=None, description="Tyre compound (SOFT, MEDIUM, HARD, INTERMEDIATE, WET)"
    ),
    stint: Optional[int] = Query(default=None, description="Stint index (1, 2, 3...)"),
    stint_number: Optional[int] = Query(default=None, description="Alternative alias for stint number"),
) -> Any:
    """
    Multi-dimensional filter querying green-flag stint telemetry from pre-indexed laps.parquet (< 150ms).
    """
    raw_gp = (gp or grand_prix)
    gp_clean = raw_gp.strip() if raw_gp and raw_gp.strip().lower() != "all" else None
    gp_norm = gp_clean.lower() if gp_clean else None
    driver_norm = driver.strip().upper() if driver and driver.strip().upper() != "ALL" else None
    team_norm = team.strip().lower() if team and team.strip().lower() != "all" else None
    compound_norm = compound.strip().upper() if compound and compound.strip().upper() != "ALL" else None
    target_stint = stint if stint is not None else stint_number
    mtime = get_laps_mtime()

    result = _compute_stints_cached(
        laps_mtime=mtime,
        year=year,
        gp_norm=gp_norm,
        raw_gp=gp_clean,
        driver_norm=driver_norm,
        team_norm=team_norm,
        compound_norm=compound_norm,
        target_stint=target_stint,
    )
    payload_bytes = serialize_json_compact(result.model_dump())
    cache_control = CachePolicy.for_year(year, get_latest_catalog_year())
    return json_cached_response(request=request, content=payload_bytes, cache_control=cache_control)


@lru_cache(maxsize=128)
def _compute_race_trace_cached(
    laps_mtime: float, year: int, target_gp: str
) -> Dict[str, Any]:
    _ = laps_mtime
    sub = get_laps_partition(year=int(year), grand_prix=target_gp)
    if sub.empty:
        return {
            "year": year,
            "grand_prix": target_gp,
            "total_laps": 0,
            "ref_lap_time_s": 0.0,
            "series": [],
            "data_source": "physics_modelled",
        }

    data_source = _resolve_slice_data_source(sub)
    max_lap = int(sub["lap_number"].max())
    final_laps = sub[sub["lap_number"] == max_lap]
    if not final_laps.empty and "cumulative_race_time_s" in final_laps.columns:
        winner_total_s = float(final_laps["cumulative_race_time_s"].min())
        ref_lap_s = winner_total_s / max(1, max_lap)
    else:
        ref_lap_s = float(sub["lap_time_s"].median())

    series: List[Dict[str, Any]] = []
    for (drv, tm), d_grp in sub.groupby(["driver", "team"], observed=True, sort=False):
        d_sorted = d_grp.sort_values("lap_number")
        if d_sorted.empty:
            continue
        laps_arr = d_sorted["lap_number"].to_numpy(dtype=int)
        stints_arr = d_sorted["stint_number"].to_numpy(dtype=int)
        cum_arr = d_sorted["cumulative_race_time_s"].to_numpy(dtype=float)
        lt_arr = d_sorted["lap_time_s"].to_numpy(dtype=float)
        comp_arr = d_sorted["compound"].astype(str).tolist()
        life_arr = d_sorted["tyre_life"].to_numpy(dtype=int)

        prev_stint = int(stints_arr[0])
        pts: List[Dict[str, Any]] = []
        for l_num, st_num, cum_s, lt_s, comp, life in zip(
            laps_arr, stints_arr, cum_arr, lt_arr, comp_arr, life_arr
        ):
            gap_to_ref = round((int(l_num) * ref_lap_s) - float(cum_s), 3)
            is_pit = int(st_num) != prev_stint
            prev_stint = int(st_num)
            pts.append(
                {
                    "lap": int(l_num),
                    "gap_to_ref_s": gap_to_ref,
                    "lap_time_s": round(float(lt_s), 3),
                    "compound": comp,
                    "tyre_life": int(life),
                    "is_pit_lap": is_pit,
                }
            )
        if pts:
            series.append(
                {
                    "driver": str(drv),
                    "team": str(tm),
                    "final_gap_s": pts[-1]["gap_to_ref_s"],
                    "laps": pts,
                }
            )

    series.sort(key=lambda s: -s["final_gap_s"])
    return {
        "year": year,
        "grand_prix": target_gp,
        "total_laps": max_lap,
        "ref_lap_time_s": round(ref_lap_s, 3),
        "series": series,
        "data_source": data_source,
    }


@router.get("/race-trace")
def get_race_trace_worm_chart(
    request: Request,
    year: Optional[int] = Query(default=None, ge=2018, le=2026),
    gp: Optional[str] = Query(default=None, description="Grand Prix name (defaults to latest completed race)"),
) -> Response:
    """
    Compute full-field Lap 1..N Race Trace ('Worm Chart') cumulative gap evolution
    relative to the race winner's average reference pace, including pit-stop markers.
    """
    latest_year, latest_gp = get_latest_race()
    target_year = int(year) if year is not None else latest_year
    target_gp = gp.strip() if gp and gp.strip() and gp.strip().lower() != "all" else latest_gp
    data = _compute_race_trace_cached(get_laps_mtime(), target_year, target_gp)
    payload_bytes = serialize_json_compact(data)
    cache_control = CachePolicy.for_year(target_year, get_latest_catalog_year())
    return json_cached_response(request=request, content=payload_bytes, cache_control=cache_control)


@lru_cache(maxsize=128)
def _compute_sector_matrix_cached(
    laps_mtime: float, year: int, target_gp: str
) -> Dict[str, Any]:
    _ = laps_mtime
    sub = get_laps_partition(year=int(year), grand_prix=target_gp)
    if sub.empty:
        return {"year": year, "grand_prix": target_gp, "drivers": [], "data_source": "physics_modelled"}

    has_real_sectors = (
        all(c in sub.columns for c in ("s1_time_s", "s2_time_s", "s3_time_s"))
        and float(sub["s1_time_s"].notna().mean()) >= 0.8
        and float(sub["s2_time_s"].notna().mean()) >= 0.8
        and float(sub["s3_time_s"].notna().mean()) >= 0.8
    )
    if has_real_sectors:
        data_source = "openf1_real"
        is_estimated = False
        provenance_note = "Aggregated from official S1/S2/S3 sector splits."
    else:
        data_source = "modeled_from_lap_times"
        is_estimated = True
        provenance_note = (
            "Estimated from official lap times; raw S1/S2/S3 sector timing unavailable for this session."
        )
    rows: List[Dict[str, Any]] = []
    for (drv, tm), d_grp in sub.groupby(["driver", "team"], observed=True, sort=False):
        if d_grp.empty:
            continue
        actual_best = float(d_grp["lap_time_s"].min())
        if has_real_sectors:
            s1_best = round(float(d_grp["s1_time_s"].dropna().min()), 3)
            s2_best = round(float(d_grp["s2_time_s"].dropna().min()), 3)
            s3_best = round(float(d_grp["s3_time_s"].dropna().min()), 3)
            ideal_lap_s = round(s1_best + s2_best + s3_best, 3)
            unclaimed_s = round(max(0.0, actual_best - ideal_lap_s), 3)
        else:
            prof = DRIVER_PROFILES.get(str(drv).upper(), {})
            s1_ratio = 0.285 - float(prof.get("top_speed_delta", 1.0)) * 0.0004
            s2_ratio = 0.382 - float(prof.get("med_speed_balance", 1.0)) * 0.0005

            laps_arr = d_grp["lap_time_s"].to_numpy(dtype=float)
            iqr_s = float(np.percentile(laps_arr, 75) - np.percentile(laps_arr, 25)) if len(laps_arr) >= 4 else 0.35
            unclaimed_s = round(min(0.42, max(0.04, iqr_s * 0.28)), 3)
            ideal_lap_s = round(actual_best - unclaimed_s, 3)

            s1_best = round(ideal_lap_s * s1_ratio, 3)
            s2_best = round(ideal_lap_s * s2_ratio, 3)
            s3_best = round(ideal_lap_s - s1_best - s2_best, 3)
        dom_comp = str(d_grp.loc[d_grp["lap_time_s"].idxmin(), "compound"])

        rows.append(
            {
                "driver": str(drv),
                "team": str(tm),
                "compound": dom_comp,
                "best_s1_s": s1_best,
                "best_s2_s": s2_best,
                "best_s3_s": s3_best,
                "ideal_lap_s": ideal_lap_s,
                "actual_best_s": round(actual_best, 3),
                "unclaimed_s": unclaimed_s,
            }
        )

    rows.sort(key=lambda r: r["actual_best_s"])
    if rows:
        min_s1 = min(r["best_s1_s"] for r in rows)
        min_s2 = min(r["best_s2_s"] for r in rows)
        min_s3 = min(r["best_s3_s"] for r in rows)
        for r in rows:
            r["is_purple_s1"] = abs(r["best_s1_s"] - min_s1) < 1e-3
            r["is_purple_s2"] = abs(r["best_s2_s"] - min_s2) < 1e-3
            r["is_purple_s3"] = abs(r["best_s3_s"] - min_s3) < 1e-3

    return {
        "year": year,
        "grand_prix": target_gp,
        "drivers": rows,
        "data_source": data_source,
        "is_estimated": is_estimated,
        "provenance_note": provenance_note,
    }


@router.get("/sector-matrix")
def get_ideal_lap_sector_matrix(
    request: Request,
    year: Optional[int] = Query(default=None, ge=2018, le=2026),
    gp: Optional[str] = Query(default=None, description="Grand Prix name (defaults to latest completed race)"),
) -> Response:
    """
    Compute Theoretical Ideal Lap (min S1 + min S2 + min S3) vs Actual Fastest Lap
    and Purple/Green sector execution matrix for all drivers in a Grand Prix.
    """
    latest_year, latest_gp = get_latest_race()
    target_year = int(year) if year is not None else latest_year
    target_gp = gp.strip() if gp and gp.strip() and gp.strip().lower() != "all" else latest_gp
    data = _compute_sector_matrix_cached(get_laps_mtime(), target_year, target_gp)
    payload_bytes = serialize_json_compact(data)
    cache_control = CachePolicy.for_year(target_year, get_latest_catalog_year())
    return json_cached_response(request=request, content=payload_bytes, cache_control=cache_control)
