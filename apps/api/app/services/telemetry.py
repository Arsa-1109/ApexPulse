"""
ApexPulse Spatial Telemetry Resampler & 24-Circuit FIA GeoJSON Service

Upgrades:
- Uniform spatial interpolation at step_meters = 1.0 m across all 24 FIA Formula 1 circuits
- Computes cumulative time delta DeltaTime = t_driver2(d) - t_driver1(d) along distance grid
- Serves pre-materialized Parquet cache + instant 1.0m FIA GeoJSON curvature telemetry
  in < 50ms while preserving live FastF1 session ingestion.
"""

from __future__ import annotations

import logging
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from app.core.config import settings
from app.core.data_store import get_laps_df
from scripts.build_dataset import (
    CIRCUIT_SPECS,
    build_all,
    synthesize_driver_lap_telemetry,
)

logger = logging.getLogger(__name__)

API_ROOT = Path(__file__).resolve().parents[2]
TELEMETRY_CACHE_PATH = API_ROOT / "data" / "telemetry_cache.parquet"

_FASTF1_MODULE: Optional[Any] = None


def _get_fastf1() -> Any:
    """Lazy-import and configure FastF1 only when live uncached fallback is needed."""
    global _FASTF1_MODULE
    if _FASTF1_MODULE is None:
        import fastf1  # type: ignore

        os.makedirs(settings.FASTF1_CACHE_DIR, exist_ok=True)
        fastf1.Cache.enable_cache(settings.FASTF1_CACHE_DIR)
        _FASTF1_MODULE = fastf1
    return _FASTF1_MODULE


def _get_laps_df() -> pd.DataFrame:
    return get_laps_df()


def _enrich_aero_and_soc_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Ensure DRS, AeroMode ('X'|'Z'), and BatterySoC (0-100%) exist on any 1.0m telemetry slice."""
    if df.empty:
        return df
    out = df.copy()
    dist = out["Distance"].to_numpy(dtype=np.float64)
    max_d = float(dist.max()) if len(dist) > 0 else 5000.0
    speed = out["Speed"].to_numpy(dtype=np.float64)
    throttle = out["Throttle"].to_numpy(dtype=np.float64)
    brake = out["Brake"].to_numpy(dtype=np.float64)

    if "DRS" not in out.columns:
        drs_zone = (dist < max_d * 0.14) | ((dist > max_d * 0.52) & (dist < max_d * 0.68))
        out["DRS"] = np.where(drs_zone & (brake == 0.0) & (throttle >= 85.0), 1, 0).astype(int)
    if "AeroMode" not in out.columns:
        drs_arr = out["DRS"].to_numpy(dtype=int)
        x_mask = (drs_arr == 1) | ((throttle >= 94.0) & (brake == 0.0) & (speed >= 232.0))
        out["AeroMode"] = np.where(x_mask, "X", "Z")
    if "BatterySoC" not in out.columns:
        dt = 1.0 / np.clip(speed / 3.6, 5.0, None)
        deploy = np.where((throttle >= 88.0) & (speed >= 165.0), -0.82, 0.0)
        harvest = np.where(brake >= 15.0, 1.95 * (brake / 100.0), np.where(throttle < 45.0, 0.35, 0.0))
        out["BatterySoC"] = np.round(np.clip(92.0 + np.cumsum((deploy + harvest) * dt), 14.0, 100.0), 1)
    return out


def get_driver_session_laps(
    year: int,
    grand_prix: str,
    driver1: str,
    driver2: str,
) -> Dict[str, Any]:
    """Return available race laps for driver1 and driver2 from laps.parquet for lap-picker dropdowns."""
    canonical_gp = _resolve_canonical_gp(grand_prix) or grand_prix
    laps_df = _get_laps_df()
    result: Dict[str, List[Dict[str, Any]]] = {driver1.upper(): [], driver2.upper(): []}
    if laps_df.empty:
        return {"year": year, "grand_prix": canonical_gp, "drivers": result}

    sub = laps_df[
        (laps_df["year"] == int(year))
        & (laps_df["grand_prix"].str.lower() == canonical_gp.lower())
        & (laps_df["driver"].isin([driver1.upper(), driver2.upper()]))
    ].sort_values(["driver", "lap_number"])

    for drv_code in [driver1.upper(), driver2.upper()]:
        d_sub = sub[sub["driver"] == drv_code]
        if d_sub.empty:
            continue
        best_lap_s = float(d_sub["lap_time_s"].min())
        rows: List[Dict[str, Any]] = []
        for _, r in d_sub.iterrows():
            lt = round(float(r["lap_time_s"]), 3)
            rows.append(
                {
                    "lap_number": int(r["lap_number"]),
                    "lap_time_s": lt,
                    "compound": str(r["compound"]),
                    "tyre_life": int(r["tyre_life"]),
                    "stint_number": int(r["stint_number"]),
                    "is_personal_best": abs(lt - best_lap_s) < 1e-3,
                }
            )
        result[drv_code] = rows

    return {"year": year, "grand_prix": canonical_gp, "drivers": result}


def _load_telemetry_slice(year: int, canonical_gp: str, drivers: List[str]) -> pd.DataFrame:
    """Read only the requested (year, grand_prix, drivers) rows via Parquet predicate pushdown."""
    if not TELEMETRY_CACHE_PATH.exists():
        build_all(API_ROOT / "data")
    try:
        return pd.read_parquet(
            TELEMETRY_CACHE_PATH,
            filters=[
                ("year", "==", int(year)),
                ("grand_prix", "==", canonical_gp),
                ("driver", "in", drivers),
            ],
        )
    except Exception:
        return pd.DataFrame()


def _resolve_canonical_gp(grand_prix: str) -> Optional[str]:
    target = grand_prix.strip().lower()
    for key in CIRCUIT_SPECS.keys():
        if key.lower() == target or target in key.lower():
            return key
    return None


def resample_telemetry(
    telemetry_df: pd.DataFrame,
    step_meters: float = 1.0,
    reference_telemetry_df: Optional[pd.DataFrame] = None,
) -> pd.DataFrame:
    """
    Resample driver lap telemetry onto a uniform spatial distance grid (step_meters = 1.0m).
    Computes Speed, Throttle, Brake, RPM, nGear, ElapsedTime, and cumulative DeltaTime(d).
    """
    if telemetry_df.empty or "Distance" not in telemetry_df.columns:
        return telemetry_df

    max_dist = float(telemetry_df["Distance"].max())
    new_distance = np.arange(0.0, max_dist, step_meters)

    resampled = pd.DataFrame({"Distance": np.round(new_distance, 1)})

    for col in ["Speed", "Throttle", "Brake", "RPM", "nGear", "X", "Y"]:
        if col in telemetry_df.columns:
            vals = np.interp(
                new_distance,
                telemetry_df["Distance"].to_numpy(dtype=np.float64),
                telemetry_df[col].to_numpy(dtype=np.float64),
            )
            if col == "nGear":
                resampled[col] = np.clip(np.round(vals), 1, 8).astype(int)
            else:
                resampled[col] = np.round(vals, 2)

    if "Speed" in resampled.columns:
        speed_ms = np.clip(resampled["Speed"].to_numpy(dtype=np.float64) / 3.6, 5.0, None)
        dt = step_meters / speed_ms
        resampled["ElapsedTime"] = np.round(np.cumsum(dt), 4)
    else:
        resampled["ElapsedTime"] = np.zeros(len(resampled), dtype=np.float64)

    if reference_telemetry_df is not None and not reference_telemetry_df.empty:
        if "ElapsedTime" not in reference_telemetry_df.columns and "Speed" in reference_telemetry_df.columns:
            ref_res = resample_telemetry(reference_telemetry_df, step_meters=step_meters)
            ref_elapsed = np.interp(
                new_distance,
                ref_res["Distance"].to_numpy(dtype=np.float64),
                ref_res["ElapsedTime"].to_numpy(dtype=np.float64),
            )
        else:
            ref_elapsed = np.interp(
                new_distance,
                reference_telemetry_df["Distance"].to_numpy(dtype=np.float64),
                reference_telemetry_df["ElapsedTime"].to_numpy(dtype=np.float64),
            )
        resampled["DeltaTime"] = np.round(resampled["ElapsedTime"] - ref_elapsed, 4)
    else:
        resampled["DeltaTime"] = np.zeros(len(resampled), dtype=np.float64)

    return resampled


def get_dual_driver_comparison(
    year: int,
    grand_prix: str,
    session_type: str,
    driver1: str,
    driver2: str,
    step_meters: float = 1.0,
    driver1_lap: Optional[int] = None,
    driver2_lap: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Serve 1.0m distance-resampled dual-driver telemetry comparison with DeltaTime(d)
    and authentic FIA GeoJSON track coordinates (X, Y) across all 24 F1 circuits,
    including DRS, 2026 Active Aero (X/Z-Mode) and 350kW MGU-K Battery SoC (%).
    """
    t0 = time.perf_counter()
    d1_code = driver1.upper()
    d2_code = driver2.upper()
    canonical_gp = _resolve_canonical_gp(grand_prix) or grand_prix

    try:
        d1_df = pd.DataFrame()
        d2_df = pd.DataFrame()
        source_tag = "parquet_hero_cache"

        if session_type.upper() == "R" and (driver1_lap is None or driver2_lap is None) and canonical_gp is not None:
            gp_matches = _load_telemetry_slice(int(year), canonical_gp, [d1_code, d2_code])
            if not gp_matches.empty:
                if driver1_lap is None:
                    d1_df = gp_matches[gp_matches["driver"] == d1_code].reset_index(drop=True)
                if driver2_lap is None:
                    d2_df = gp_matches[gp_matches["driver"] == d2_code].reset_index(drop=True)

        laps_df = _get_laps_df()

        if d1_df.empty and canonical_gp is not None:
            source_tag = "fia_geojson_1m_engine"
            target_lap_s = None
            comp_override = None
            tyre_life = 4
            if not laps_df.empty:
                sub_laps = laps_df[
                    (laps_df["year"] == int(year))
                    & (laps_df["grand_prix"].str.lower() == canonical_gp.lower())
                    & (laps_df["driver"] == d1_code)
                ]
                if driver1_lap is not None:
                    match_row = sub_laps[sub_laps["lap_number"] == int(driver1_lap)]
                    if not match_row.empty:
                        r = match_row.iloc[0]
                        target_lap_s = float(r["lap_time_s"])
                        comp_override = str(r["compound"])
                        tyre_life = int(r["tyre_life"])
                elif not sub_laps.empty:
                    best_row = sub_laps.loc[sub_laps["lap_time_s"].idxmin()]
                    target_lap_s = float(best_row["lap_time_s"])
                    comp_override = str(best_row["compound"])
                    tyre_life = int(best_row["tyre_life"])

            d1_df = synthesize_driver_lap_telemetry(
                year=year,
                grand_prix=canonical_gp,
                driver=d1_code,
                session_type=session_type,
                lap_number=driver1_lap,
                target_lap_time_s=target_lap_s,
                compound_override=comp_override,
                tyre_life=tyre_life,
            )

        if d2_df.empty and canonical_gp is not None:
            source_tag = "fia_geojson_1m_engine"
            target_lap_s = None
            comp_override = None
            tyre_life = 4
            if not laps_df.empty:
                sub_laps = laps_df[
                    (laps_df["year"] == int(year))
                    & (laps_df["grand_prix"].str.lower() == canonical_gp.lower())
                    & (laps_df["driver"] == d2_code)
                ]
                if driver2_lap is not None:
                    match_row = sub_laps[sub_laps["lap_number"] == int(driver2_lap)]
                    if not match_row.empty:
                        r = match_row.iloc[0]
                        target_lap_s = float(r["lap_time_s"])
                        comp_override = str(r["compound"])
                        tyre_life = int(r["tyre_life"])
                elif not sub_laps.empty:
                    best_row = sub_laps.loc[sub_laps["lap_time_s"].idxmin()]
                    target_lap_s = float(best_row["lap_time_s"])
                    comp_override = str(best_row["compound"])
                    tyre_life = int(best_row["tyre_life"])

            d2_df = synthesize_driver_lap_telemetry(
                year=year,
                grand_prix=canonical_gp,
                driver=d2_code,
                session_type=session_type,
                lap_number=driver2_lap,
                target_lap_time_s=target_lap_s,
                compound_override=comp_override,
                tyre_life=tyre_life,
            )

        if not d1_df.empty and not d2_df.empty:
            min_len = min(len(d1_df), len(d2_df))
            d1_slice = d1_df.iloc[:min_len].copy()
            d2_slice = d2_df.iloc[:min_len].copy()

            d1_src = str(d1_slice["telemetry_source"].iloc[0]) if "telemetry_source" in d1_slice.columns else source_tag
            d2_src = str(d2_slice["telemetry_source"].iloc[0]) if "telemetry_source" in d2_slice.columns else source_tag
            if d1_src in ("openf1_real", "fastf1_real") and d2_src in ("openf1_real", "fastf1_real"):
                telemetry_source = "openf1_real"
            else:
                telemetry_source = "fia_geojson_physics_modelled"
            is_projected = (canonical_gp in ("Madrid", "Sepang")) or (int(year) >= 2026)

            d1_slice = _enrich_aero_and_soc_columns(d1_slice)
            d2_slice = _enrich_aero_and_soc_columns(d2_slice)

            delta_trace = np.round(
                d2_slice["ElapsedTime"].to_numpy(dtype=np.float64)
                - d1_slice["ElapsedTime"].to_numpy(dtype=np.float64),
                4,
            )
            d1_slice["DeltaTime"] = 0.0
            d2_slice["DeltaTime"] = delta_trace

            d1_lap_time = round(float(d1_slice["ElapsedTime"].iloc[-1]), 3)
            d2_lap_time = round(float(d2_slice["ElapsedTime"].iloc[-1]), 3)
            lap_delta = round(d1_lap_time - d2_lap_time, 3)

            cols = [
                "Distance",
                "Speed",
                "Throttle",
                "Brake",
                "RPM",
                "nGear",
                "DRS",
                "AeroMode",
                "BatterySoC",
                "DeltaTime",
                "X",
                "Y",
            ]
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

            return {
                "session": f"{year} {canonical_gp} - {session_type}",
                "source": source_tag,
                "telemetry_source": telemetry_source,
                "estimated_channels": ["AeroMode", "BatterySoC"],
                "is_projected_circuit": is_projected,
                "channel_provenance": {
                    "Speed": telemetry_source,
                    "Throttle": telemetry_source,
                    "Brake": telemetry_source,
                    "nGear": telemetry_source,
                    "DeltaTime": telemetry_source,
                    "AeroMode": "physics_estimated",
                    "BatterySoC": "physics_estimated",
                },
                "step_meters": 1.0,
                "latency_ms": elapsed_ms,
                "samples_count": min_len,
                "driver1": {
                    "code": d1_code,
                    "lap_time": d1_lap_time,
                    "compound": str(d1_slice["compound"].iloc[0]),
                    "samples": min_len,
                    "lap_number": driver1_lap,
                    "telemetry": d1_slice[cols].to_dict(orient="records"),
                },
                "driver2": {
                    "code": d2_code,
                    "lap_time": d2_lap_time,
                    "compound": str(d2_slice["compound"].iloc[0]),
                    "samples": min_len,
                    "lap_number": driver2_lap,
                    "telemetry": d2_slice[cols].to_dict(orient="records"),
                },
                "channels": {
                    "distance_m": d1_slice["Distance"].tolist(),
                    "driver1_speed": d1_slice["Speed"].tolist(),
                    "driver2_speed": d2_slice["Speed"].tolist(),
                    "driver1_throttle": d1_slice["Throttle"].tolist(),
                    "driver2_throttle": d2_slice["Throttle"].tolist(),
                    "driver1_brake": d1_slice["Brake"].tolist(),
                    "driver2_brake": d2_slice["Brake"].tolist(),
                    "driver1_gear": d1_slice["nGear"].tolist(),
                    "driver2_gear": d2_slice["nGear"].tolist(),
                    "driver1_drs": d1_slice["DRS"].tolist(),
                    "driver2_drs": d2_slice["DRS"].tolist(),
                    "driver1_aero": d1_slice["AeroMode"].tolist(),
                    "driver2_aero": d2_slice["AeroMode"].tolist(),
                    "driver1_soc": d1_slice["BatterySoC"].tolist(),
                    "driver2_soc": d2_slice["BatterySoC"].tolist(),
                    "delta_time_s": delta_trace.tolist(),
                    "track_x": d1_slice["X"].tolist(),
                    "track_y": d1_slice["Y"].tolist(),
                },
                "lap_time_delta_seconds": lap_delta,
            }
    except Exception as exc:
        logger.warning(
            "Cached/synthesized telemetry lookup failed for %s %s (%s vs %s): %s",
            year,
            grand_prix,
            d1_code,
            d2_code,
            exc,
        )

    if int(year) >= 2025:
        return {
            "error": f"Live FastF1 telemetry lookup skipped for {year} {grand_prix}.",
            "fallback_note": "Verify cached Parquet and FIA GeoJSON circuit assets are present.",
        }

    try:
        fastf1 = _get_fastf1()
        session = fastf1.get_session(year, grand_prix, session_type)
        session.load(telemetry=True, laps=True, weather=False)

        d1_laps = session.laps.pick_driver(d1_code)
        d1_fastest = d1_laps.pick_fastest()
        d1_tel = d1_fastest.get_telemetry()
        d1_resampled = resample_telemetry(d1_tel, step_meters=step_meters)

        d2_laps = session.laps.pick_driver(d2_code)
        d2_fastest = d2_laps.pick_fastest()
        d2_tel = d2_fastest.get_telemetry()
        d2_resampled = resample_telemetry(
            d2_tel, step_meters=step_meters, reference_telemetry_df=d1_resampled
        )

        d1_resampled = _enrich_aero_and_soc_columns(d1_resampled)
        d2_resampled = _enrich_aero_and_soc_columns(d2_resampled)

        d1_lap_time = (
            d1_fastest["LapTime"].total_seconds()
            if pd.notnull(d1_fastest["LapTime"])
            else None
        )
        d2_lap_time = (
            d2_fastest["LapTime"].total_seconds()
            if pd.notnull(d2_fastest["LapTime"])
            else None
        )
        delta_seconds = (
            round(d1_lap_time - d2_lap_time, 3)
            if d1_lap_time and d2_lap_time
            else None
        )

        return {
            "session": f"{year} {grand_prix} - {session_type}",
            "source": "fastf1_live",
            "step_meters": step_meters,
            "samples_count": len(d1_resampled),
            "driver1": {
                "code": d1_code,
                "lap_time": d1_lap_time,
                "compound": d1_fastest["Compound"]
                if "Compound" in d1_fastest
                else "UNKNOWN",
                "samples": len(d1_resampled),
                "lap_number": driver1_lap,
                "telemetry": d1_resampled.to_dict(orient="records"),
            },
            "driver2": {
                "code": d2_code,
                "lap_time": d2_lap_time,
                "compound": d2_fastest["Compound"]
                if "Compound" in d2_fastest
                else "UNKNOWN",
                "samples": len(d2_resampled),
                "lap_number": driver2_lap,
                "telemetry": d2_resampled.to_dict(orient="records"),
            },
            "lap_time_delta_seconds": delta_seconds,
        }
    except Exception as e:
        return {
            "error": str(e),
            "fallback_note": "If session data is unavailable offline, test using cached sample sessions.",
        }
