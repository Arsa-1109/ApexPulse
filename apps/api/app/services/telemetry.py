import os
import fastf1
import pandas as pd
import numpy as np
from typing import Dict, Any, List
from app.core.config import settings

# Configure FastF1 cache directory
os.makedirs(settings.FASTF1_CACHE_DIR, exist_ok=True)
fastf1.Cache.enable_cache(settings.FASTF1_CACHE_DIR)


def resample_telemetry(telemetry_df: pd.DataFrame, step_meters: float = 2.0) -> pd.DataFrame:
    """
    Resample driver lap telemetry onto a uniform spatial distance grid.
    This enables 1:1 delta calculation against another driver regardless of sample timestamps.
    """
    if telemetry_df.empty or "Distance" not in telemetry_df.columns:
        return telemetry_df

    max_dist = telemetry_df["Distance"].max()
    new_distance = np.arange(0, max_dist, step_meters)

    resampled = pd.DataFrame({"Distance": new_distance})
    
    # Interpolate speed, throttle, brake, RPM, gear
    for col in ["Speed", "Throttle", "Brake", "RPM", "nGear"]:
        if col in telemetry_df.columns:
            if col == "nGear":
                # Nearest neighbour for discrete gear shifts
                resampled[col] = np.round(np.interp(new_distance, telemetry_df["Distance"], telemetry_df[col])).astype(int)
            else:
                resampled[col] = np.interp(new_distance, telemetry_df["Distance"], telemetry_df[col])
                
    return resampled


def get_dual_driver_comparison(
    year: int,
    grand_prix: str,
    session_type: str,
    driver1: str,
    driver2: str
) -> Dict[str, Any]:
    """
    Ingest qualifying/race session via FastF1, select fastest valid lap per driver,
    resample over uniform distance coordinates, and return comparison traces.
    """
    try:
        session = fastf1.get_session(year, grand_prix, session_type)
        session.load(telemetry=True, laps=True, weather=False)

        # Fastest lap for driver 1
        d1_laps = session.laps.pick_driver(driver1)
        d1_fastest = d1_laps.pick_fastest()
        d1_tel = d1_fastest.get_telemetry()
        d1_resampled = resample_telemetry(d1_tel)

        # Fastest lap for driver 2
        d2_laps = session.laps.pick_driver(driver2)
        d2_fastest = d2_laps.pick_fastest()
        d2_tel = d2_fastest.get_telemetry()
        d2_resampled = resample_telemetry(d2_tel)

        d1_lap_time = d1_fastest["LapTime"].total_seconds() if pd.notnull(d1_fastest["LapTime"]) else None
        d2_lap_time = d2_fastest["LapTime"].total_seconds() if pd.notnull(d2_fastest["LapTime"]) else None
        delta_seconds = round(d1_lap_time - d2_lap_time, 3) if d1_lap_time and d2_lap_time else None

        return {
            "session": f"{year} {grand_prix} - {session_type}",
            "driver1": {
                "code": driver1,
                "lap_time": d1_lap_time,
                "compound": d1_fastest["Compound"] if "Compound" in d1_fastest else "UNKNOWN",
                "samples": len(d1_resampled),
                "telemetry": d1_resampled.to_dict(orient="records")
            },
            "driver2": {
                "code": driver2,
                "lap_time": d2_lap_time,
                "compound": d2_fastest["Compound"] if "Compound" in d2_fastest else "UNKNOWN",
                "samples": len(d2_resampled),
                "telemetry": d2_resampled.to_dict(orient="records")
            },
            "lap_time_delta_seconds": delta_seconds
        }
    except Exception as e:
        return {
            "error": str(e),
            "fallback_note": "If session data is unavailable offline, test using cached sample sessions."
        }
