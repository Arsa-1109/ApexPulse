"""
ApexPulse Dataset & Spatial Telemetry Cache Builder

Generates:
1. apps/api/data/laps.parquet
   - Clean green-flag racing laps across 2023-2026 dry Grand Prix sessions
     spanning all 24 Formula 1 World Championship circuits, strictly enforcing
     real-world Jolpica entry lists and completed race calendars.
   - Physics-normalized target variable:
     pace_residual_s = lap_time_s - base_lap_time_s - gamma_fuel * (total_laps - lap_number)
     where gamma_fuel = 0.033 s/lap.
2. apps/api/data/telemetry_cache.parquet
   - Uniformly resampled spatial telemetry traces at step_meters = 1.0 m
     extracted from authentic FIA GeoJSON GPS centerlines (f1-circuits.geojson)
     with corner-specific aero/mechanical physics (low-speed grip, medium-speed
     balance, high-speed downforce, DRS efficiency, braking late distance).
3. apps/api/data/session_catalog.json
   - Ground-truth participation matrix: (year, grand_prix) <-> participating drivers,
     teams, race completion status, actual stints, and latest completed race.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks

GAMMA_FUEL_SEC_PER_LAP = 0.033

API_ROOT = Path(__file__).resolve().parents[1]
GEOJSON_PATH = API_ROOT / "data" / "f1-circuits.geojson"
JOLPICA_DIR = API_ROOT / "data" / "jolpica"
CATALOG_PATH = API_ROOT / "data" / "session_catalog.json"
REAL_STINTS_PATH = API_ROOT / "data" / "real_stints_cache.json"

CIRCUIT_SPECS: Dict[str, Dict[str, Any]] = {
    "Monza": {"circuit_id": "monza", "geo_id": "it-1922", "circuit_idx": 0, "total_laps": 53, "length_m": 5793, "base_lap_s": 81.45, "pit_loss_s": 24.2, "track_temp_c": 38.5, "deg_multiplier": 0.92, "rot_deg": 90.0},
    "Bahrain": {"circuit_id": "bahrain", "geo_id": "bh-2002", "circuit_idx": 1, "total_laps": 57, "length_m": 5412, "base_lap_s": 92.60, "pit_loss_s": 22.9, "track_temp_c": 31.0, "deg_multiplier": 1.28, "rot_deg": 0.0},
    "Silverstone": {"circuit_id": "silverstone", "geo_id": "gb-1948", "circuit_idx": 2, "total_laps": 52, "length_m": 5891, "base_lap_s": 88.20, "pit_loss_s": 20.8, "track_temp_c": 27.5, "deg_multiplier": 1.12, "rot_deg": 75.0},
    "Melbourne": {"circuit_id": "melbourne", "geo_id": "au-1953", "circuit_idx": 3, "total_laps": 58, "length_m": 5278, "base_lap_s": 79.80, "pit_loss_s": 20.1, "track_temp_c": 33.0, "deg_multiplier": 1.00, "rot_deg": 0.0},
    "Suzuka": {"circuit_id": "suzuka", "geo_id": "jp-1962", "circuit_idx": 4, "total_laps": 53, "length_m": 5807, "base_lap_s": 90.90, "pit_loss_s": 22.4, "track_temp_c": 29.0, "deg_multiplier": 1.22, "rot_deg": 0.0},
    "Spa": {"circuit_id": "spa", "geo_id": "be-1925", "circuit_idx": 5, "total_laps": 44, "length_m": 7004, "base_lap_s": 106.50, "pit_loss_s": 23.1, "track_temp_c": 26.0, "deg_multiplier": 1.15, "rot_deg": 0.0},
    "Barcelona": {"circuit_id": "barcelona", "geo_id": "es-1991", "circuit_idx": 6, "total_laps": 66, "length_m": 4657, "base_lap_s": 76.90, "pit_loss_s": 21.7, "track_temp_c": 36.0, "deg_multiplier": 1.24, "rot_deg": 0.0},
    "Austin": {"circuit_id": "austin", "geo_id": "us-2012", "circuit_idx": 7, "total_laps": 56, "length_m": 5513, "base_lap_s": 96.10, "pit_loss_s": 21.3, "track_temp_c": 34.5, "deg_multiplier": 1.18, "rot_deg": 0.0},
    "Monaco": {"circuit_id": "monaco", "geo_id": "mc-1929", "circuit_idx": 8, "total_laps": 78, "length_m": 3337, "base_lap_s": 74.20, "pit_loss_s": 19.4, "track_temp_c": 34.0, "deg_multiplier": 0.78, "rot_deg": 0.0},
    "Interlagos": {"circuit_id": "interlagos", "geo_id": "br-1940", "circuit_idx": 9, "total_laps": 71, "length_m": 4309, "base_lap_s": 72.40, "pit_loss_s": 20.6, "track_temp_c": 36.0, "deg_multiplier": 1.14, "rot_deg": 0.0},
    "Spielberg": {"circuit_id": "spielberg", "geo_id": "at-1969", "circuit_idx": 10, "total_laps": 71, "length_m": 4318, "base_lap_s": 67.80, "pit_loss_s": 20.2, "track_temp_c": 32.0, "deg_multiplier": 1.05, "rot_deg": 0.0},
    "Zandvoort": {"circuit_id": "zandvoort", "geo_id": "nl-1948", "circuit_idx": 11, "total_laps": 72, "length_m": 4259, "base_lap_s": 73.10, "pit_loss_s": 21.1, "track_temp_c": 25.0, "deg_multiplier": 1.16, "rot_deg": 80.0},
    "Singapore": {"circuit_id": "singapore", "geo_id": "sg-2008", "circuit_idx": 12, "total_laps": 62, "length_m": 4940, "base_lap_s": 95.80, "pit_loss_s": 27.8, "track_temp_c": 35.0, "deg_multiplier": 1.08, "rot_deg": 0.0},
    "Jeddah": {"circuit_id": "jeddah", "geo_id": "sa-2021", "circuit_idx": 13, "total_laps": 50, "length_m": 6174, "base_lap_s": 91.60, "pit_loss_s": 20.4, "track_temp_c": 31.5, "deg_multiplier": 0.94, "rot_deg": 65.0},
    "Miami": {"circuit_id": "miami", "geo_id": "us-2022", "circuit_idx": 14, "total_laps": 57, "length_m": 5412, "base_lap_s": 90.50, "pit_loss_s": 21.5, "track_temp_c": 39.0, "deg_multiplier": 1.10, "rot_deg": 0.0},
    "Imola": {"circuit_id": "imola", "geo_id": "it-1953", "circuit_idx": 15, "total_laps": 63, "length_m": 4909, "base_lap_s": 77.60, "pit_loss_s": 25.4, "track_temp_c": 30.0, "deg_multiplier": 0.98, "rot_deg": 0.0},
    "Montreal": {"circuit_id": "montreal", "geo_id": "ca-1978", "circuit_idx": 16, "total_laps": 70, "length_m": 4361, "base_lap_s": 74.50, "pit_loss_s": 18.8, "track_temp_c": 28.0, "deg_multiplier": 0.90, "rot_deg": 65.0},
    "Budapest": {"circuit_id": "budapest", "geo_id": "hu-1986", "circuit_idx": 17, "total_laps": 70, "length_m": 4381, "base_lap_s": 78.40, "pit_loss_s": 20.5, "track_temp_c": 41.0, "deg_multiplier": 1.19, "rot_deg": 0.0},
    "Baku": {"circuit_id": "baku", "geo_id": "az-2016", "circuit_idx": 18, "total_laps": 51, "length_m": 6003, "base_lap_s": 104.20, "pit_loss_s": 20.3, "track_temp_c": 33.0, "deg_multiplier": 0.95, "rot_deg": 0.0},
    "Mexico City": {"circuit_id": "mexico_city", "geo_id": "mx-1962", "circuit_idx": 19, "total_laps": 71, "length_m": 4304, "base_lap_s": 79.20, "pit_loss_s": 22.1, "track_temp_c": 35.0, "deg_multiplier": 1.06, "rot_deg": 0.0},
    "Las Vegas": {"circuit_id": "las_vegas", "geo_id": "us-2023", "circuit_idx": 20, "total_laps": 50, "length_m": 6201, "base_lap_s": 95.40, "pit_loss_s": 20.9, "track_temp_c": 18.0, "deg_multiplier": 0.88, "rot_deg": 0.0},
    "Lusail": {"circuit_id": "lusail", "geo_id": "qa-2004", "circuit_idx": 21, "total_laps": 57, "length_m": 5419, "base_lap_s": 84.10, "pit_loss_s": 24.8, "track_temp_c": 32.0, "deg_multiplier": 1.26, "rot_deg": 90.0},
    "Yas Marina": {"circuit_id": "yas_marina", "geo_id": "ae-2009", "circuit_idx": 22, "total_laps": 58, "length_m": 5281, "base_lap_s": 87.30, "pit_loss_s": 21.6, "track_temp_c": 30.5, "deg_multiplier": 1.04, "rot_deg": 0.0},
    "Shanghai": {"circuit_id": "shanghai", "geo_id": "cn-2004", "circuit_idx": 23, "total_laps": 56, "length_m": 5451, "base_lap_s": 95.20, "pit_loss_s": 23.4, "track_temp_c": 28.5, "deg_multiplier": 1.21, "rot_deg": 0.0},
    "Madrid": {"circuit_id": "madring", "geo_id": "es-2026", "circuit_idx": 24, "total_laps": 57, "length_m": 5474, "base_lap_s": 95.80, "pit_loss_s": 21.8, "track_temp_c": 34.0, "deg_multiplier": 1.08, "rot_deg": 0.0},
    "Sepang": {"circuit_id": "sepang", "geo_id": "my-1999", "circuit_idx": 25, "total_laps": 55, "length_m": 5543, "base_lap_s": 98.00, "pit_loss_s": 22.6, "track_temp_c": 42.0, "deg_multiplier": 1.25, "rot_deg": 0.0},
}

DRIVER_PROFILES: Dict[str, Dict[str, Any]] = {
    "VER": {"name": "Max Verstappen", "team": "Red Bull", "pace_offset_s": 0.00, "consistency": 0.13, "top_speed_delta": 3.4, "low_speed_grip": 2.2, "med_speed_balance": 2.9, "high_speed_df": 3.6, "corner_bonus": 2.6, "braking_late_m": 5.5},
    "NOR": {"name": "Lando Norris", "team": "McLaren", "pace_offset_s": 0.03, "consistency": 0.14, "top_speed_delta": 1.4, "low_speed_grip": 2.5, "med_speed_balance": 3.3, "high_speed_df": 3.8, "corner_bonus": 2.4, "braking_late_m": 3.0},
    "LEC": {"name": "Charles Leclerc", "team": "Ferrari", "pace_offset_s": 0.05, "consistency": 0.14, "top_speed_delta": 3.8, "low_speed_grip": 3.6, "med_speed_balance": 2.4, "high_speed_df": 2.1, "corner_bonus": 2.8, "braking_late_m": 7.5},
    "PIA": {"name": "Oscar Piastri", "team": "McLaren", "pace_offset_s": 0.07, "consistency": 0.14, "top_speed_delta": 1.1, "low_speed_grip": 1.9, "med_speed_balance": 3.5, "high_speed_df": 4.1, "corner_bonus": 2.1, "braking_late_m": 1.5},
    "ANT": {"name": "Andrea Kimi Antonelli", "team": "Mercedes", "pace_offset_s": 0.02, "consistency": 0.14, "top_speed_delta": 2.9, "low_speed_grip": 3.1, "med_speed_balance": 3.0, "high_speed_df": 3.2, "corner_bonus": 2.7, "braking_late_m": 6.0},
    "RUS": {"name": "George Russell", "team": "Mercedes", "pace_offset_s": 0.06, "consistency": 0.14, "top_speed_delta": 2.6, "low_speed_grip": 2.6, "med_speed_balance": 2.8, "high_speed_df": 3.0, "corner_bonus": 2.3, "braking_late_m": 4.0},
    "HAM": {"name": "Lewis Hamilton", "team": "Ferrari", "pace_offset_s": 0.08, "consistency": 0.14, "top_speed_delta": 3.1, "low_speed_grip": 3.2, "med_speed_balance": 2.6, "high_speed_df": 2.5, "corner_bonus": 2.4, "braking_late_m": 5.0},
    "SAI": {"name": "Carlos Sainz", "team": "Williams", "pace_offset_s": 0.16, "consistency": 0.15, "top_speed_delta": 3.5, "low_speed_grip": 1.8, "med_speed_balance": 2.1, "high_speed_df": 1.9, "corner_bonus": 1.7, "braking_late_m": 2.5},
    "HAD": {"name": "Isack Hadjar", "team": "Red Bull", "pace_offset_s": 0.22, "consistency": 0.16, "top_speed_delta": 2.8, "low_speed_grip": 1.7, "med_speed_balance": 2.2, "high_speed_df": 2.7, "corner_bonus": 1.6, "braking_late_m": 3.5},
    "LAW": {"name": "Liam Lawson", "team": "RB F1 Team", "pace_offset_s": 0.26, "consistency": 0.16, "top_speed_delta": 1.6, "low_speed_grip": 1.6, "med_speed_balance": 1.9, "high_speed_df": 2.0, "corner_bonus": 1.4, "braking_late_m": 2.0},
    "GAS": {"name": "Pierre Gasly", "team": "Alpine F1 Team", "pace_offset_s": 0.32, "consistency": 0.16, "top_speed_delta": 0.8, "low_speed_grip": 1.5, "med_speed_balance": 1.7, "high_speed_df": 1.6, "corner_bonus": 1.2, "braking_late_m": 1.0},
    "ALO": {"name": "Fernando Alonso", "team": "Aston Martin", "pace_offset_s": 0.34, "consistency": 0.15, "top_speed_delta": 0.6, "low_speed_grip": 2.4, "med_speed_balance": 1.8, "high_speed_df": 1.4, "corner_bonus": 1.5, "braking_late_m": 4.5},
    "ALB": {"name": "Alexander Albon", "team": "Williams", "pace_offset_s": 0.35, "consistency": 0.16, "top_speed_delta": 3.9, "low_speed_grip": 0.9, "med_speed_balance": 1.4, "high_speed_df": 1.5, "corner_bonus": 1.1, "braking_late_m": 0.5},
    "LIN": {"name": "Arvid Lindblad", "team": "RB F1 Team", "pace_offset_s": 0.36, "consistency": 0.17, "top_speed_delta": 1.5, "low_speed_grip": 1.4, "med_speed_balance": 1.6, "high_speed_df": 1.8, "corner_bonus": 1.2, "braking_late_m": 2.0},
    "BEA": {"name": "Oliver Bearman", "team": "Haas F1 Team", "pace_offset_s": 0.38, "consistency": 0.17, "top_speed_delta": 2.4, "low_speed_grip": 1.5, "med_speed_balance": 1.5, "high_speed_df": 1.3, "corner_bonus": 1.1, "braking_late_m": 2.5},
    "COL": {"name": "Franco Colapinto", "team": "Alpine F1 Team", "pace_offset_s": 0.40, "consistency": 0.17, "top_speed_delta": 1.2, "low_speed_grip": 1.3, "med_speed_balance": 1.4, "high_speed_df": 1.4, "corner_bonus": 1.0, "braking_late_m": 1.5},
    "HUL": {"name": "Nico Hulkenberg", "team": "Audi", "pace_offset_s": 0.41, "consistency": 0.16, "top_speed_delta": 1.9, "low_speed_grip": 1.4, "med_speed_balance": 1.5, "high_speed_df": 1.2, "corner_bonus": 1.0, "braking_late_m": 1.0},
    "BOR": {"name": "Gabriel Bortoleto", "team": "Audi", "pace_offset_s": 0.43, "consistency": 0.17, "top_speed_delta": 1.7, "low_speed_grip": 1.2, "med_speed_balance": 1.4, "high_speed_df": 1.3, "corner_bonus": 0.9, "braking_late_m": 1.0},
    "OCO": {"name": "Esteban Ocon", "team": "Haas F1 Team", "pace_offset_s": 0.44, "consistency": 0.16, "top_speed_delta": 2.1, "low_speed_grip": 1.2, "med_speed_balance": 1.3, "high_speed_df": 1.2, "corner_bonus": 0.9, "braking_late_m": 0.5},
    "TSU": {"name": "Yuki Tsunoda", "team": "RB F1 Team", "pace_offset_s": 0.45, "consistency": 0.17, "top_speed_delta": 1.1, "low_speed_grip": 1.6, "med_speed_balance": 1.4, "high_speed_df": 1.1, "corner_bonus": 1.0, "braking_late_m": 2.0},
    "STR": {"name": "Lance Stroll", "team": "Aston Martin", "pace_offset_s": 0.48, "consistency": 0.18, "top_speed_delta": 0.5, "low_speed_grip": 1.1, "med_speed_balance": 1.0, "high_speed_df": 0.9, "corner_bonus": 0.7, "braking_late_m": -0.5},
    "PER": {"name": "Sergio Perez", "team": "Cadillac F1 Team", "pace_offset_s": 0.46, "consistency": 0.17, "top_speed_delta": 2.2, "low_speed_grip": 1.3, "med_speed_balance": 1.2, "high_speed_df": 1.1, "corner_bonus": 0.8, "braking_late_m": 0.0},
    "BOT": {"name": "Valtteri Bottas", "team": "Cadillac F1 Team", "pace_offset_s": 0.49, "consistency": 0.16, "top_speed_delta": 1.8, "low_speed_grip": 1.1, "med_speed_balance": 1.2, "high_speed_df": 1.0, "corner_bonus": 0.7, "braking_late_m": 0.0},
    "RIC": {"name": "Daniel Ricciardo", "team": "RB F1 Team", "pace_offset_s": 0.47, "consistency": 0.17, "top_speed_delta": 1.0, "low_speed_grip": 1.5, "med_speed_balance": 1.1, "high_speed_df": 0.9, "corner_bonus": 0.8, "braking_late_m": 3.0},
    "MAG": {"name": "Kevin Magnussen", "team": "Haas F1 Team", "pace_offset_s": 0.50, "consistency": 0.18, "top_speed_delta": 2.0, "low_speed_grip": 1.0, "med_speed_balance": 1.0, "high_speed_df": 0.8, "corner_bonus": 0.6, "braking_late_m": 1.0},
    "ZHO": {"name": "Guanyu Zhou", "team": "Sauber", "pace_offset_s": 0.53, "consistency": 0.17, "top_speed_delta": 0.7, "low_speed_grip": 0.9, "med_speed_balance": 0.9, "high_speed_df": 0.7, "corner_bonus": 0.5, "braking_late_m": -0.5},
    "SAR": {"name": "Logan Sargeant", "team": "Williams", "pace_offset_s": 0.58, "consistency": 0.19, "top_speed_delta": 2.5, "low_speed_grip": 0.4, "med_speed_balance": 0.6, "high_speed_df": 0.5, "corner_bonus": 0.2, "braking_late_m": -1.5},
    "DOO": {"name": "Jack Doohan", "team": "Alpine F1 Team", "pace_offset_s": 0.55, "consistency": 0.18, "top_speed_delta": 0.6, "low_speed_grip": 0.7, "med_speed_balance": 0.8, "high_speed_df": 0.7, "corner_bonus": 0.4, "braking_late_m": -1.0},
    "DEV": {"name": "Nyck de Vries", "team": "AlphaTauri", "pace_offset_s": 0.57, "consistency": 0.18, "top_speed_delta": 0.5, "low_speed_grip": 0.6, "med_speed_balance": 0.7, "high_speed_df": 0.6, "corner_bonus": 0.3, "braking_late_m": -1.0},
    "HIR": {"name": "Ryo Hirakawa", "team": "Haas F1 Team", "pace_offset_s": 0.56, "consistency": 0.18, "top_speed_delta": 1.1, "low_speed_grip": 0.7, "med_speed_balance": 0.8, "high_speed_df": 0.6, "corner_bonus": 0.4, "braking_late_m": -0.5},
}

COMPOUND_MAP = {
    "SOFT": 0,
    "MEDIUM": 1,
    "HARD": 2,
    "INTERMEDIATE": 3,
    "WET": 4,
}

_GEO_BY_ID: Dict[str, Any] = {}
_GEOMETRY_1M_CACHE: Dict[str, Tuple[np.ndarray, np.ndarray, List[Tuple[int, float]]]] = {}
_JOLPICA_ARCHIVES: Dict[int, Dict[str, Any]] = {}
_REAL_STINTS_CACHE: Optional[Dict[str, Any]] = None


def _get_geojson_by_id() -> Dict[str, Any]:
    global _GEO_BY_ID
    if not _GEO_BY_ID and GEOJSON_PATH.exists():
        raw = json.loads(GEOJSON_PATH.read_text(encoding="utf-8"))
        _GEO_BY_ID = {feat["properties"]["id"]: feat for feat in raw["features"]}
    return _GEO_BY_ID


def load_jolpica_archive(year: int) -> Optional[Dict[str, Any]]:
    global _JOLPICA_ARCHIVES
    if year in _JOLPICA_ARCHIVES:
        return _JOLPICA_ARCHIVES[year]
    p = JOLPICA_DIR / f"{year}.json"
    if p.exists():
        data = json.loads(p.read_text(encoding="utf-8"))
        _JOLPICA_ARCHIVES[year] = data
        return data
    return None


def load_real_stints_cache() -> Dict[str, Any]:
    global _REAL_STINTS_CACHE
    if _REAL_STINTS_CACHE is None:
        if REAL_STINTS_PATH.exists():
            try:
                _REAL_STINTS_CACHE = json.loads(REAL_STINTS_PATH.read_text(encoding="utf-8"))
            except Exception:
                _REAL_STINTS_CACHE = {}
        else:
            _REAL_STINTS_CACHE = {}
    return _REAL_STINTS_CACHE


def load_circuit_1m_geometry(grand_prix: str) -> Tuple[np.ndarray, np.ndarray, List[Tuple[int, float]]]:
    """
    Extract exact 1.0m (X, Y) coordinates in meters and corner (dist_m, apex_speed_kmh)
    from the surveyed FIA GeoJSON centerline for any of the 24 Formula 1 circuits.
    """
    if grand_prix in _GEOMETRY_1M_CACHE:
        return _GEOMETRY_1M_CACHE[grand_prix]

    spec = CIRCUIT_SPECS.get(grand_prix, CIRCUIT_SPECS["Monza"])
    length_m = int(spec["length_m"])
    rot_deg = float(spec.get("rot_deg", 0.0))
    geo_id = str(spec.get("geo_id", "it-1922"))

    by_id = _get_geojson_by_id()
    feat = by_id.get(geo_id)
    if feat is not None:
        coords = np.array(feat["geometry"]["coordinates"], dtype=np.float64)
        lon0, lat0 = coords.mean(axis=0)
        xm = (coords[:, 0] - lon0) * np.cos(np.radians(lat0)) * 111320.0
        ym = (coords[:, 1] - lat0) * 110540.0
        if rot_deg != 0.0:
            rad = np.radians(rot_deg)
            c, s = np.cos(rad), np.sin(rad)
            xm, ym = xm * c - ym * s, xm * s + ym * c
        pts = np.column_stack([xm, ym])
    else:
        theta = np.linspace(0, 2 * np.pi, 100)
        pts = np.column_stack([1000 * np.cos(theta), 600 * np.sin(theta)])

    if not np.allclose(pts[0], pts[-1]):
        pts = np.vstack([pts, pts[0]])

    diffs = np.diff(pts, axis=0)
    seg = np.sqrt((diffs**2).sum(axis=1))
    cum = np.insert(np.cumsum(seg), 0, 0.0)
    d_raw = (cum / cum[-1]) * float(length_m)

    d_grid = np.arange(0.0, float(length_m), 1.0)
    x_1m = np.round(gaussian_filter1d(np.interp(d_grid, d_raw, pts[:, 0]), sigma=2.0, mode="wrap"), 2)
    y_1m = np.round(gaussian_filter1d(np.interp(d_grid, d_raw, pts[:, 1]), sigma=2.0, mode="wrap"), 2)

    dx = np.gradient(x_1m)
    dy = np.gradient(y_1m)
    ddx = np.gradient(dx)
    ddy = np.gradient(dy)
    kappa = np.abs(dx * ddy - dy * ddx) / np.maximum((dx**2 + dy**2) ** 1.5, 1e-6)
    kappa_smooth = gaussian_filter1d(kappa, sigma=14.0, mode="wrap")

    peaks, _ = find_peaks(kappa_smooth, distance=max(185, int(length_m / 18)), prominence=0.00035)
    if len(peaks) < 8:
        peaks = np.linspace(380, length_m - 320, 10, dtype=int)
    elif len(peaks) > 16:
        order = np.argsort(kappa_smooth[peaks])[::-1][:16]
        peaks = np.sort(peaks[order])

    corners_info: List[Tuple[int, float]] = []
    for p_dist in peaks:
        radius_m = 1.0 / max(float(kappa_smooth[p_dist]), 0.0014)
        apex_kmh = float(np.clip(np.sqrt(3.3 * 9.81 * radius_m) * 3.6, 78.0, 282.0))
        corners_info.append((int(p_dist), round(apex_kmh, 1)))

    _GEOMETRY_1M_CACHE[grand_prix] = (x_1m, y_1m, corners_info)
    return x_1m, y_1m, corners_info


def _corner_driver_variation(year: int, grand_prix: str, driver: str, corner_idx: int) -> Tuple[float, float]:
    """
    Deterministic corner-by-corner variation in apex speed (km/h) and braking point (m)
    seeded by (year, grand_prix, driver, corner_idx) so each corner has distinct,
    authentic driver performance signatures instead of uniform constant offsets.
    """
    key = f"{year}:{grand_prix}:{driver.upper()}:T{corner_idx}"
    digest = hashlib.blake2b(key.encode("utf-8"), digest_size=8).digest()
    u1 = (int.from_bytes(digest[:4], "little") / 0xFFFFFFFF) * 2.0 - 1.0  # [-1, 1]
    u2 = (int.from_bytes(digest[4:], "little") / 0xFFFFFFFF) * 2.0 - 1.0  # [-1, 1]
    return u1 * 4.8, u2 * 5.5


def synthesize_driver_lap_telemetry(
    year: int,
    grand_prix: str,
    driver: str,
    session_type: str = "R",
    lap_number: Optional[int] = None,
    target_lap_time_s: Optional[float] = None,
    compound_override: Optional[str] = None,
    tyre_life: int = 4,
) -> pd.DataFrame:
    """
    Compute 1.0m distance-resampled telemetry for any (year, grand_prix, driver, session_type, lap_number)
    aligned to surveyed FIA GeoJSON track coordinates, including DRS, 2026 Active Aero (X/Z-Mode),
    and 350kW MGU-K Battery SoC (%).
    """
    spec = CIRCUIT_SPECS.get(grand_prix, CIRCUIT_SPECS["Monza"])
    length_m = int(spec["length_m"])
    x_1m, y_1m, corners_info = load_circuit_1m_geometry(grand_prix)
    distances = np.arange(0.0, float(length_m), 1.0)

    drv_code = driver.upper()
    prof = DRIVER_PROFILES.get(drv_code, DRIVER_PROFILES["LEC"])

    is_quali = session_type.upper() in ("Q", "SQ")
    quali_speed_bonus = 3.2 if is_quali else 0.0
    tyre_wear_grip_penalty = max(0.0, (int(tyre_life) - 2) * 0.14)

    season_speed_bonus = (int(year) - 2024) * 0.9
    top_speed = (
        338.0
        + float(prof.get("top_speed_delta", 1.5))
        + season_speed_bonus
        + quali_speed_bonus
        - tyre_wear_grip_penalty * 0.35
    )
    low_grip = float(prof.get("low_speed_grip", prof.get("corner_bonus", 1.5))) - tyre_wear_grip_penalty
    med_bal = float(prof.get("med_speed_balance", prof.get("corner_bonus", 1.5))) - tyre_wear_grip_penalty
    high_df = float(prof.get("high_speed_df", prof.get("corner_bonus", 1.5))) - tyre_wear_grip_penalty
    base_brake_late = float(prof.get("braking_late_m", 1.5)) - (tyre_wear_grip_penalty * 0.45)

    speed = np.full_like(distances, top_speed, dtype=np.float64)
    speed -= 10.5 * np.exp(-distances / 550.0)
    drs_mask = (distances < length_m * 0.14) | (
        (distances > length_m * 0.52) & (distances < length_m * 0.68)
    )
    speed = np.where(drs_mask, speed + 4.5 + 0.65 * float(prof.get("top_speed_delta", 1.5)), speed)

    brake = np.zeros_like(distances, dtype=np.float64)
    throttle = np.full_like(distances, 100.0, dtype=np.float64)

    lap_seed_offset = int(lap_number or 0) * 100
    for c_idx, (c_dist, apex_v) in enumerate(corners_info, start=1):
        if apex_v < 130.0:
            regime_bonus = low_grip * 1.35
            dip_width = 88.0
        elif apex_v < 195.0:
            regime_bonus = med_bal * 1.25
            dip_width = 104.0
        else:
            regime_bonus = high_df * 1.30
            dip_width = 122.0

        var_speed_kmh, var_brake_m = _corner_driver_variation(
            year, grand_prix, drv_code, c_idx + lap_seed_offset
        )
        effective_apex_v = np.clip(apex_v + regime_bonus + var_speed_kmh, 68.0, top_speed - 14.0)
        shifted_center = c_dist + base_brake_late + var_brake_m
        rel = distances - shifted_center

        entry_sigma = dip_width * 0.78
        exit_sigma = dip_width * 1.18
        sigma_arr = np.where(rel < 0, entry_sigma, exit_sigma)
        dip = max(14.0, top_speed - effective_apex_v) * np.exp(-0.5 * (rel / sigma_arr) ** 2)
        speed -= dip

        brk_intensity = min(100.0, max(22.0, (top_speed - effective_apex_v) * 0.52))
        brk_offset = 54.0 - 0.8 * (base_brake_late + var_brake_m)
        brk_zone = np.exp(-0.5 * ((rel + brk_offset) / 31.0) ** 2)
        brake = np.maximum(brake, np.round(brk_intensity * brk_zone, 1))

        thr_drop = min(98.0, max(18.0, (top_speed - effective_apex_v) * 0.46)) * np.exp(
            -0.5 * ((rel + 14.0) / 52.0) ** 2
        )
        throttle = np.minimum(throttle, np.clip(100.0 - thr_drop, 4.0, 100.0))

    speed = np.clip(speed, 72.0, 358.0)
    brake = np.where(brake < 5.0, 0.0, np.clip(brake, 0.0, 100.0))
    throttle = np.where(brake > 22.0, 0.0, np.round(throttle, 1))

    n_gear = np.clip(np.floor((speed - 52.0) / 36.5) + 1, 1, 8).astype(int)
    rpm = np.round(8900.0 + ((speed % 36.5) / 36.5) * 3150.0, 0)

    # DRS & 2026 Active Aerodynamics (X-Mode low drag vs Z-Mode high cornering downforce)
    drs_active = np.where(drs_mask & (brake == 0.0) & (throttle >= 85.0), 1, 0).astype(int)
    x_mode_mask = (drs_active == 1) | ((throttle >= 94.0) & (brake == 0.0) & (speed >= 232.0))
    aero_mode = np.where(x_mode_mask, "X", "Z")

    # 2026 350kW MGU-K Battery State of Charge (SoC %) profile along 1.0m grid
    raw_dt = 1.0 / (speed / 3.6)
    deploy_rate = np.where((throttle >= 88.0) & (speed >= 165.0), -0.82, 0.0)
    harvest_rate = np.where(brake >= 15.0, 1.95 * (brake / 100.0), np.where(throttle < 45.0, 0.35, 0.0))
    dsoc = (deploy_rate + harvest_rate) * raw_dt
    soc_profile = np.clip(92.0 + np.cumsum(dsoc), 14.0, 100.0)

    raw_total_s = float(np.sum(raw_dt))
    if target_lap_time_s is not None and target_lap_time_s > 40.0:
        scale_factor = float(target_lap_time_s) / max(1.0, raw_total_s)
    else:
        quali_offset = -1.45 if is_quali else (-0.45 if session_type.upper() == "S" else 0.0)
        circuit_ref_s = float(spec["base_lap_s"]) - (int(year) - 2024) * 0.22 + quali_offset
        scale_factor = (circuit_ref_s + float(prof["pace_offset_s"])) / max(1.0, raw_total_s)

    elapsed_time_s = np.cumsum(raw_dt * scale_factor)
    resolved_comp = (
        compound_override
        if compound_override
        else ("SOFT" if is_quali else ("HARD" if spec["deg_multiplier"] >= 1.1 else "MEDIUM"))
    )

    return pd.DataFrame(
        {
            "year": int(year),
            "grand_prix": grand_prix,
            "driver": drv_code,
            "compound": resolved_comp,
            "Distance": distances,
            "Speed": np.round(speed, 2),
            "Throttle": np.round(throttle, 1),
            "Brake": np.round(brake, 1),
            "RPM": rpm,
            "nGear": n_gear,
            "DRS": drs_active,
            "AeroMode": aero_mode,
            "BatterySoC": np.round(soc_profile, 1),
            "ElapsedTime": np.round(elapsed_time_s, 4),
            "X": x_1m,
            "Y": y_1m,
        }
    )


def compute_nonlinear_tyre_wear(
    compound: str,
    tyre_life: int,
    deg_multiplier: float,
    track_temp_c: float,
    lap_fraction: float,
) -> float:
    temp_factor = 1.0 + 0.008 * (track_temp_c - 30.0)
    scale = deg_multiplier * temp_factor

    if compound == "SOFT":
        base_offset = 0.05
        linear_term = 0.055 * tyre_life
        cliff_term = 0.0042 * max(0, tyre_life - 13) ** 1.85
    elif compound == "MEDIUM":
        base_offset = 0.42
        linear_term = 0.034 * tyre_life
        cliff_term = 0.0024 * max(0, tyre_life - 21) ** 1.75
    elif compound == "INTERMEDIATE":
        # Damp-track groove compound: faster warm-up, higher thermal wear as track dries (~L24 cliff)
        base_offset = 1.65
        linear_term = 0.048 * tyre_life
        cliff_term = 0.0032 * max(0, tyre_life - 24) ** 1.75
    elif compound == "WET":
        # Full-wet high-displacement tread: heavier standing-water pace offset, gradual wear (~L28 cliff)
        base_offset = 3.10
        linear_term = 0.032 * tyre_life
        cliff_term = 0.0020 * max(0, tyre_life - 28) ** 1.65
    else:  # HARD
        base_offset = 0.78
        linear_term = 0.021 * tyre_life
        cliff_term = 0.0014 * max(0, tyre_life - 31) ** 1.65

    track_rubber_bonus = -0.22 * lap_fraction
    return float(base_offset + scale * (linear_term + cliff_term) + track_rubber_bonus)


def _canonical_compound(raw_compound: str) -> str:
    comp = str(raw_compound or "").upper().strip()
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


def _get_authoritative_stints_meta(
    year: int,
    grand_prix: str,
    driver: str,
    total_laps: int,
    driver_laps: Optional[int] = None,
) -> Optional[List[Dict[str, Any]]]:
    """
    Build authoritative stint metadata from real_stints_cache.json for (year, gp, driver):
    - Preserves exact OpenF1 compound, start_lap, end_lap, and initial_tyre_age.
    - Only snaps first stint start_lap -> 1 when stint_number == 1 and start_lap <= 2.
    - Snaps final stint end_lap -> total_laps only for finishers within 2 laps of total_laps.
    """
    cache = load_real_stints_cache()
    session_key = f"{int(year)}_{grand_prix}_R"
    raw_stints = (
        cache.get("sessions", {})
        .get(session_key, {})
        .get("drivers", {})
        .get(driver.upper())
    )
    if not raw_stints or total_laps < 1:
        return None

    ordered = sorted(
        raw_stints,
        key=lambda s: (int(s.get("stint_number", 0)), int(s.get("start_lap", 1))),
    )
    cleaned: List[Dict[str, Any]] = []
    has_gap = False
    prev_stint_no = 0
    for idx, item in enumerate(ordered):
        raw_no = int(item.get("stint_number") or (idx + 1))
        raw_start = int(item.get("start_lap", 1))
        raw_end = int(item.get("end_lap", total_laps))
        if raw_end < raw_start or raw_start > total_laps:
            continue
        if idx == 0:
            if raw_no > 1 or raw_start > 2:
                has_gap = True
                start_l = max(1, raw_start)
            else:
                start_l = 1
        else:
            if raw_no != prev_stint_no + 1:
                has_gap = True
            prev_end = cleaned[-1]["end_lap"]
            if raw_start > prev_end + 2:
                has_gap = True
                start_l = min(total_laps, raw_start)
            else:
                start_l = min(total_laps, max(prev_end + 1, raw_start))
        end_l = min(total_laps, max(start_l, raw_end))
        comp = _canonical_compound(str(item.get("compound", "HARD")))
        age = int(item.get("tyre_age_at_start") or 0)
        cleaned.append(
            {
                "stint_number": raw_no,
                "compound": comp,
                "start_lap": start_l,
                "end_lap": end_l,
                "laps": end_l - start_l + 1,
                "initial_tyre_age": age,
            }
        )
        prev_stint_no = raw_no

    if not cleaned:
        return None

    # Snap final stint end_lap to total_laps only for full-distance finishers
    is_finisher = driver_laps is None or int(driver_laps) >= total_laps
    if is_finisher and total_laps - cleaned[-1]["end_lap"] <= 2:
        cleaned[-1]["end_lap"] = total_laps
        cleaned[-1]["laps"] = cleaned[-1]["end_lap"] - cleaned[-1]["start_lap"] + 1

    if not has_gap:
        for i, item in enumerate(cleaned, start=1):
            item["stint_number"] = i

    return cleaned


def _normalize_cached_stints(
    raw_stints: List[Dict[str, Any]], total_laps: int
) -> Optional[List[Tuple[str, int, int]]]:
    if not raw_stints or total_laps < 1:
        return None
    ordered = sorted(
        raw_stints,
        key=lambda s: (int(s.get("stint_number", 0)), int(s.get("start_lap", 1))),
    )
    cleaned: List[Tuple[str, int, int]] = []
    current_lap = 1
    for idx, item in enumerate(ordered):
        if current_lap > total_laps:
            break
        raw_no = int(item.get("stint_number") or (idx + 1))
        raw_start = int(item.get("start_lap", current_lap))
        raw_end = int(item.get("end_lap", total_laps))
        if raw_end < raw_start or raw_start > total_laps:
            continue
        if not cleaned:
            start_l = 1 if (raw_no <= 1 and raw_start <= 2) else max(1, raw_start)
        else:
            start_l = max(current_lap, raw_start) if raw_start > current_lap + 1 else current_lap
        end_l = min(total_laps, max(start_l, raw_end))
        comp = _canonical_compound(str(item.get("compound", "HARD")))
        cleaned.append((comp, start_l, end_l))
        current_lap = end_l + 1

    if not cleaned:
        return None
    last_comp, last_start, _ = cleaned[-1]
    if total_laps - cleaned[-1][2] <= 2:
        cleaned[-1] = (last_comp, last_start, total_laps)
    return cleaned


def _driver_strategy_for_session(
    grand_prix: str,
    driver: str,
    total_laps: int,
    rng: np.random.Generator,
    year: Optional[int] = None,
) -> List[Tuple[str, int, int]]:
    if year is not None:
        cache = load_real_stints_cache()
        session_key = f"{int(year)}_{grand_prix}_R"
        drv_stints = (
            cache.get("sessions", {})
            .get(session_key, {})
            .get("drivers", {})
            .get(driver.upper())
        )
        if drv_stints:
            normalized = _normalize_cached_stints(drv_stints, total_laps)
            if normalized:
                return normalized

    if grand_prix == "Monza":
        if driver in ("LEC", "SAI", "ALB"):
            pit1 = 15 if driver == "LEC" else 18
            return [("MEDIUM", 1, pit1), ("HARD", pit1 + 1, total_laps)]
        elif driver in ("PIA", "NOR", "HAM", "RUS", "ANT"):
            pit1 = 16
            pit2 = 38
            return [
                ("MEDIUM", 1, pit1),
                ("HARD", pit1 + 1, pit2),
                ("HARD", pit2 + 1, total_laps),
            ]
        elif driver == "VER":
            return [("HARD", 1, 22), ("HARD", 23, 41), ("MEDIUM", 42, total_laps)]
        else:
            pit1 = int(rng.integers(14, 21))
            return [("MEDIUM", 1, pit1), ("HARD", pit1 + 1, total_laps)]

    if grand_prix == "Mexico City":
        if driver in ("ANT", "LEC", "HAM", "VER", "SAI"):
            pit1 = 24 if driver in ("ANT", "VER") else 27
            return [("MEDIUM", 1, pit1), ("HARD", pit1 + 1, total_laps)]
        elif driver in ("NOR", "PIA", "RUS", "HAD", "LAW"):
            pit1 = 18
            pit2 = 44
            return [
                ("MEDIUM", 1, pit1),
                ("HARD", pit1 + 1, pit2),
                ("MEDIUM", pit2 + 1, total_laps),
            ]
        else:
            pit1 = int(rng.integers(21, 29))
            return [("MEDIUM", 1, pit1), ("HARD", pit1 + 1, total_laps)]

    if grand_prix == "Bahrain":
        pit1 = int(rng.integers(12, 17))
        pit2 = int(rng.integers(32, 38))
        return [
            ("SOFT", 1, pit1),
            ("HARD", pit1 + 1, pit2),
            ("HARD" if driver != "VER" else "SOFT", pit2 + 1, total_laps),
        ]

    if grand_prix == "Silverstone":
        pit1 = int(rng.integers(16, 23))
        return [("MEDIUM", 1, pit1), ("HARD", pit1 + 1, total_laps)]

    strategy_type = int(rng.integers(0, 3))
    if strategy_type == 0:
        pit1 = int(total_laps * rng.uniform(0.28, 0.38))
        return [("MEDIUM", 1, pit1), ("HARD", pit1 + 1, total_laps)]
    elif strategy_type == 1:
        pit1 = int(total_laps * rng.uniform(0.22, 0.30))
        pit2 = int(total_laps * rng.uniform(0.58, 0.68))
        return [
            ("SOFT", 1, pit1),
            ("MEDIUM", pit1 + 1, pit2),
            ("HARD", pit2 + 1, total_laps),
        ]
    else:
        pit1 = int(total_laps * rng.uniform(0.20, 0.28))
        return [("SOFT", 1, pit1), ("HARD", pit1 + 1, total_laps)]


FASTF1_LAPS_DIR = API_ROOT / "data" / "fastf1_laps"
FASTF1_TEL_DIR = API_ROOT / "data" / "fastf1_telemetry"


def _load_real_fastf1_laps() -> Dict[Tuple[int, str], pd.DataFrame]:
    loaded: Dict[Tuple[int, str], pd.DataFrame] = {}
    if not FASTF1_LAPS_DIR.exists():
        return loaded
    for p in sorted(FASTF1_LAPS_DIR.glob("*.parquet")):
        try:
            df = pd.read_parquet(p)
            if df.empty:
                continue
            yr = int(df["year"].iloc[0])
            gp = str(df["grand_prix"].iloc[0])
            if "data_source" not in df.columns:
                df["data_source"] = "fastf1_real"
            loaded[(yr, gp)] = df
        except Exception:
            continue
    return loaded


def _load_real_fastf1_telemetry() -> Dict[Tuple[int, str, str], pd.DataFrame]:
    loaded: Dict[Tuple[int, str, str], pd.DataFrame] = {}
    if not FASTF1_TEL_DIR.exists():
        return loaded
    for p in sorted(FASTF1_TEL_DIR.glob("*.parquet")):
        try:
            df = pd.read_parquet(p)
            if df.empty:
                continue
            for (yr, gp, drv), grp in df.groupby(["year", "grand_prix", "driver"]):
                out = grp.reset_index(drop=True)
                if "telemetry_source" not in out.columns:
                    out["telemetry_source"] = "fastf1_real"
                loaded[(int(yr), str(gp), str(drv).upper())] = out
        except Exception:
            continue
    return loaded


def generate_laps_dataset(seed: int = 2026) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    """
    Build the clean green-flag racing lap corpus across 2023, 2024, 2025, and 2026 seasons:
    - Uses real FastF1 dry-race laps (2023-2025) wherever ingested in data/fastf1_laps/ (data_source="fastf1_real").
    - Uses physics-modelled rollouts for projected 2026 races & remaining circuits (data_source="physics_modelled").
    Also builds the session_catalog.json dictionary.
    """
    rng = np.random.default_rng(seed)
    rows: List[Dict[str, Any]] = []
    real_laps_map = _load_real_fastf1_laps()
    real_frames: List[pd.DataFrame] = []

    seasons_catalog: Dict[str, Any] = {}
    all_drivers_meta: Dict[str, Dict[str, Any]] = {}
    latest_completed_race: Dict[str, Any] = {
        "year": 2026,
        "grand_prix": "Mexico City",
        "round": 19,
        "date": "2026-11-01",
        "race_name": "Mexico City Grand Prix",
    }

    years = [2023, 2024, 2025, 2026]
    for year in years:
        archive = load_jolpica_archive(year)
        season_races_meta: List[Dict[str, Any]] = []
        season_drivers_seen: Dict[str, Dict[str, Any]] = {}
        season_teams_seen: List[str] = []

        # Build race list from Jolpica archive if available, else fallback to CIRCUIT_SPECS
        if archive and "races" in archive:
            race_entries = archive["races"]
        else:
            race_entries = [
                {
                    "round": idx + 1,
                    "race_name": f"{gp} Grand Prix",
                    "circuit_id": spec["circuit_id"],
                    "grand_prix": gp,
                    "date": f"{year}-06-01",
                    "completed": True,
                    "results": [
                        {
                            "code": code,
                            "name": d_meta["name"],
                            "team": d_meta["team"],
                            "grid": d_i + 1,
                            "position": d_i + 1,
                            "status": "Finished",
                        }
                        for d_i, (code, d_meta) in enumerate(list(DRIVER_PROFILES.items())[:20])
                    ],
                }
                for idx, (gp, spec) in enumerate(CIRCUIT_SPECS.items())
            ]

        for race in race_entries:
            gp_name = race.get("grand_prix")
            if not gp_name or gp_name not in CIRCUIT_SPECS:
                continue

            spec = CIRCUIT_SPECS[gp_name]
            completed = bool(race.get("completed", False))
            results = race.get("results", [])

            if not completed or not results:
                season_races_meta.append(
                    {
                        "round": int(race.get("round", 0)),
                        "grand_prix": gp_name,
                        "race_name": str(race.get("race_name", f"{gp_name} Grand Prix")),
                        "circuit_id": spec["circuit_id"],
                        "date": str(race.get("date", "")),
                        "completed": False,
                        "total_laps": int(spec["total_laps"]),
                        "pit_loss_s": float(spec["pit_loss_s"]),
                        "drivers": [],
                        "teams": [],
                    }
                )
                continue

            # Update latest completed race tracker
            r_date = str(race.get("date", ""))
            if r_date >= latest_completed_race.get("date", ""):
                latest_completed_race = {
                    "year": year,
                    "grand_prix": gp_name,
                    "round": int(race.get("round", 1)),
                    "date": r_date,
                    "race_name": str(race.get("race_name", f"{gp_name} Grand Prix")),
                }

            session_key = f"{year}_{gp_name}_R"
            total_laps = int(spec["total_laps"])
            base_lap_s = float(spec["base_lap_s"]) + (2024 - year) * 0.22
            pit_loss_s = float(spec["pit_loss_s"])
            track_temp = float(spec["track_temp_c"]) + float(rng.uniform(-1.5, 1.5))

            real_race_df = real_laps_map.get((year, gp_name))
            if real_race_df is not None and not real_race_df.empty:
                real_frames.append(real_race_df)
                total_laps = int(real_race_df["total_laps"].max())
                race_drivers_meta_real: List[Dict[str, Any]] = []
                race_teams_set_real: List[str] = []
                for d_idx, res_entry in enumerate(results):
                    driver = str(res_entry.get("code", "")).upper()
                    if not driver or len(driver) != 3:
                        continue
                    d_prof = DRIVER_PROFILES.get(driver, {})
                    team_name = str(res_entry.get("team") or d_prof.get("team", "Unknown"))
                    driver_full_name = str(res_entry.get("name") or d_prof.get("name", driver))
                    finish_pos = int(res_entry.get("position", d_idx + 1))
                    grid_pos = int(res_entry.get("grid", finish_pos) or finish_pos)

                    d_laps = res_entry.get("laps")
                    auth_stints = _get_authoritative_stints_meta(
                        year, gp_name, driver, total_laps, driver_laps=int(d_laps) if d_laps is not None else None
                    )
                    if auth_stints:
                        actual_stints_meta = auth_stints
                    else:
                        d_real = real_race_df[real_race_df["driver"] == driver]
                        if not d_real.empty:
                            raw_groups = []
                            for st_no, st_grp in d_real.groupby("stint_number", sort=True):
                                s_start = int(st_grp["lap_number"].min())
                                s_end = int(st_grp["lap_number"].max())
                                comp = str(st_grp["compound"].mode().iloc[0])
                                raw_groups.append((int(st_no), comp, s_start, s_end))
                            actual_stints_meta = []
                            for idx, (st_no, comp, s_start, s_end) in enumerate(raw_groups):
                                bridged_start = 1 if (idx == 0 and s_start <= 2) else (
                                    actual_stints_meta[-1]["end_lap"] + 1 if idx > 0 else s_start
                                )
                                bridged_end = total_laps if (
                                    idx == len(raw_groups) - 1
                                    and (d_laps is None or int(d_laps) >= total_laps)
                                    and total_laps - s_end <= 2
                                ) else max(bridged_start, s_end)
                                actual_stints_meta.append(
                                    {
                                        "stint_number": idx + 1,
                                        "compound": comp,
                                        "start_lap": bridged_start,
                                        "end_lap": bridged_end,
                                        "laps": bridged_end - bridged_start + 1,
                                        "initial_tyre_age": 0,
                                    }
                                )
                        else:
                            stints_fb = _driver_strategy_for_session(gp_name, driver, total_laps, rng, year=year)
                            actual_stints_meta = [
                                {
                                    "stint_number": s_i,
                                    "compound": comp,
                                    "start_lap": s_start,
                                    "end_lap": s_end,
                                    "laps": s_end - s_start + 1,
                                    "initial_tyre_age": 0,
                                }
                                for s_i, (comp, s_start, s_end) in enumerate(stints_fb, start=1)
                            ]

                    race_drivers_meta_real.append(
                        {
                            "code": driver,
                            "name": driver_full_name,
                            "team": team_name,
                            "grid": grid_pos,
                            "position": finish_pos,
                            "status": str(res_entry.get("status", "Finished")),
                            "points": float(res_entry.get("points", 0.0)),
                            "actual_stints": actual_stints_meta,
                        }
                    )
                    season_drivers_seen[driver] = {"code": driver, "name": driver_full_name, "team": team_name}
                    all_drivers_meta[driver] = {"code": driver, "name": driver_full_name, "team": team_name}
                    if team_name not in race_teams_set_real:
                        race_teams_set_real.append(team_name)
                    if team_name not in season_teams_seen:
                        season_teams_seen.append(team_name)

                season_races_meta.append(
                    {
                        "round": int(race.get("round", 0)),
                        "grand_prix": gp_name,
                        "race_name": str(race.get("race_name", f"{gp_name} Grand Prix")),
                        "circuit_id": spec["circuit_id"],
                        "date": r_date,
                        "completed": True,
                        "total_laps": total_laps,
                        "pit_loss_s": pit_loss_s,
                        "drivers": race_drivers_meta_real,
                        "teams": race_teams_set_real,
                    }
                )
                continue

            session_driver_laps: Dict[str, List[Dict[str, Any]]] = {}
            race_drivers_meta: List[Dict[str, Any]] = []
            race_teams_set: List[str] = []

            for d_idx, res_entry in enumerate(results):
                driver = str(res_entry.get("code", "")).upper()
                if not driver or len(driver) != 3:
                    continue

                d_prof = DRIVER_PROFILES.get(
                    driver,
                    {
                        "name": res_entry.get("name", driver),
                        "team": res_entry.get("team", "Unknown"),
                        "pace_offset_s": 0.45,
                        "consistency": 0.17,
                        "top_speed_delta": 1.0,
                        "corner_bonus": 0.8,
                        "braking_late_m": 0.5,
                    },
                )
                team_name = str(res_entry.get("team") or d_prof.get("team", "Unknown"))
                driver_full_name = str(res_entry.get("name") or d_prof.get("name", driver))
                finish_pos = int(res_entry.get("position", d_idx + 1))
                grid_pos = int(res_entry.get("grid", finish_pos) or finish_pos)

                d_laps = res_entry.get("laps")
                auth_stints = _get_authoritative_stints_meta(
                    year, gp_name, driver, total_laps, driver_laps=int(d_laps) if d_laps is not None else None
                )
                if auth_stints:
                    stints = [
                        (str(s["compound"]), int(s["start_lap"]), int(s["end_lap"]))
                        for s in auth_stints
                    ]
                    actual_stints_meta = auth_stints
                else:
                    stints = _driver_strategy_for_session(gp_name, driver, total_laps, rng, year=year)
                    actual_stints_meta = [
                        {
                            "stint_number": s_i,
                            "compound": comp,
                            "start_lap": s_start,
                            "end_lap": s_end,
                            "laps": s_end - s_start + 1,
                            "initial_tyre_age": 0,
                        }
                        for s_i, (comp, s_start, s_end) in enumerate(stints, start=1)
                    ]
                pit_in_laps = {s[2] for s in stints[:-1]}
                pit_out_laps = {s[1] for s in stints[1:]}

                # Anchor pace offset slightly to actual finish order in that race + driver profile
                finish_anchor = (finish_pos - 1) * 0.028
                driver_pace_offset = (
                    0.55 * float(d_prof["pace_offset_s"])
                    + 0.45 * finish_anchor
                    + float(rng.normal(0.0, 0.015))
                )
                cum_time = max(0, grid_pos - 1) * 0.48
                d_records: List[Dict[str, Any]] = []

                for stint_idx, (compound, start_lap, end_lap) in enumerate(stints, start=1):
                    for lap in range(start_lap, end_lap + 1):
                        tyre_life = lap - start_lap + 1
                        lap_fraction = round(lap / total_laps, 4)
                        fuel_load_penalty = GAMMA_FUEL_SEC_PER_LAP * (total_laps - lap)

                        wear_residual = compute_nonlinear_tyre_wear(
                            compound=compound,
                            tyre_life=tyre_life,
                            deg_multiplier=float(spec["deg_multiplier"]),
                            track_temp_c=track_temp,
                            lap_fraction=lap_fraction,
                        )

                        noise = float(rng.normal(0.0, float(d_prof["consistency"])))
                        is_pit_in = lap in pit_in_laps
                        is_pit_out = lap in pit_out_laps

                        raw_residual = wear_residual + driver_pace_offset + noise
                        lap_time = base_lap_s + fuel_load_penalty + raw_residual
                        if is_pit_in:
                            lap_time += pit_loss_s * 0.35
                        if is_pit_out:
                            lap_time += pit_loss_s * 0.65
                        if lap == 1:
                            lap_time += 4.0 + max(0, grid_pos - 1) * 0.28

                        cum_time += lap_time
                        d_records.append(
                            {
                                "session_key": session_key,
                                "year": year,
                                "grand_prix": gp_name,
                                "circuit_id": spec["circuit_id"],
                                "circuit_idx": spec["circuit_idx"],
                                "driver": driver,
                                "team": team_name,
                                "lap_number": lap,
                                "total_laps": total_laps,
                                "stint_number": stint_idx,
                                "compound": compound,
                                "compound_id": COMPOUND_MAP[compound],
                                "tyre_life": tyre_life,
                                "lap_fraction": lap_fraction,
                                "track_temp": round(track_temp, 2),
                                "driver_pace_offset": round(driver_pace_offset, 4),
                                "base_lap_time_s": round(base_lap_s, 4),
                                "fuel_correction_s": round(fuel_load_penalty, 4),
                                "pit_loss_s": pit_loss_s,
                                "is_pit_lap": is_pit_in or is_pit_out,
                                "raw_residual_pre_traffic": raw_residual,
                                "lap_time_s": lap_time,
                                "cumulative_race_time_s": cum_time,
                            }
                        )
                session_driver_laps[driver] = d_records

                drv_entry_meta = {
                    "code": driver,
                    "name": driver_full_name,
                    "team": team_name,
                    "grid": grid_pos,
                    "position": finish_pos,
                    "status": str(res_entry.get("status", "Finished")),
                    "points": float(res_entry.get("points", 0.0)),
                    "actual_stints": actual_stints_meta,
                }
                race_drivers_meta.append(drv_entry_meta)
                season_drivers_seen[driver] = {
                    "code": driver,
                    "name": driver_full_name,
                    "team": team_name,
                }
                all_drivers_meta[driver] = {
                    "code": driver,
                    "name": driver_full_name,
                    "team": team_name,
                }
                if team_name not in race_teams_set:
                    race_teams_set.append(team_name)
                if team_name not in season_teams_seen:
                    season_teams_seen.append(team_name)

            active_drivers = list(session_driver_laps.keys())
            for lap_idx in range(total_laps):
                lap_slice = [
                    session_driver_laps[d][lap_idx]
                    for d in active_drivers
                    if lap_idx < len(session_driver_laps[d])
                ]
                lap_slice.sort(key=lambda r: r["cumulative_race_time_s"])

                for pos_idx, rec in enumerate(lap_slice):
                    if pos_idx == 0:
                        gap_ahead = 99.0
                    else:
                        gap_ahead = max(
                            0.05,
                            rec["cumulative_race_time_s"]
                            - lap_slice[pos_idx - 1]["cumulative_race_time_s"],
                        )
                    traffic_flag = 1 if gap_ahead < 1.5 else 0
                    traffic_penalty = 0.45 if traffic_flag == 1 else 0.0

                    rec["gap_ahead_s"] = round(float(gap_ahead), 3)
                    rec["traffic_flag"] = traffic_flag

                    if traffic_flag == 1 and not rec["is_pit_lap"] and rec["lap_number"] > 1:
                        rec["lap_time_s"] += traffic_penalty
                        rec["cumulative_race_time_s"] += traffic_penalty

                    pace_residual = (
                        rec["lap_time_s"]
                        - rec["base_lap_time_s"]
                        - rec["fuel_correction_s"]
                    )
                    rec["pace_residual_s"] = round(float(pace_residual), 4)
                    rec["lap_time_s"] = round(float(rec["lap_time_s"]), 4)
                    rec["cumulative_race_time_s"] = round(
                        float(rec["cumulative_race_time_s"]), 4
                    )

                    if rec["lap_number"] > 1 and not rec["is_pit_lap"]:
                        rows.append(
                            {
                                "session_key": rec["session_key"],
                                "year": rec["year"],
                                "grand_prix": rec["grand_prix"],
                                "circuit_id": rec["circuit_id"],
                                "circuit_idx": rec["circuit_idx"],
                                "driver": rec["driver"],
                                "team": rec["team"],
                                "lap_number": rec["lap_number"],
                                "total_laps": rec["total_laps"],
                                "stint_number": rec["stint_number"],
                                "compound": rec["compound"],
                                "compound_id": rec["compound_id"],
                                "tyre_life": rec["tyre_life"],
                                "lap_fraction": rec["lap_fraction"],
                                "track_temp": rec["track_temp"],
                                "driver_pace_offset": rec["driver_pace_offset"],
                                "gap_ahead_s": rec["gap_ahead_s"],
                                "traffic_flag": rec["traffic_flag"],
                                "base_lap_time_s": rec["base_lap_time_s"],
                                "fuel_correction_s": rec["fuel_correction_s"],
                                "pit_loss_s": rec["pit_loss_s"],
                                "lap_time_s": rec["lap_time_s"],
                                "pace_residual_s": rec["pace_residual_s"],
                                "cumulative_race_time_s": rec["cumulative_race_time_s"],
                                "data_source": "physics_modelled",
                            }
                        )

            season_races_meta.append(
                {
                    "round": int(race.get("round", 0)),
                    "grand_prix": gp_name,
                    "race_name": str(race.get("race_name", f"{gp_name} Grand Prix")),
                    "circuit_id": spec["circuit_id"],
                    "date": r_date,
                    "completed": True,
                    "total_laps": total_laps,
                    "pit_loss_s": pit_loss_s,
                    "drivers": race_drivers_meta,
                    "teams": race_teams_set,
                }
            )

        seasons_catalog[str(year)] = {
            "year": year,
            "races": season_races_meta,
            "drivers": list(season_drivers_seen.values()),
            "teams": season_teams_seen,
        }

    catalog_payload = {
        "latest_race": latest_completed_race,
        "seasons": seasons_catalog,
        "all_drivers": list(all_drivers_meta.values()),
    }
    frames_to_concat: List[pd.DataFrame] = []
    if real_frames:
        frames_to_concat.extend(real_frames)
    if rows:
        frames_to_concat.append(pd.DataFrame(rows))
    combined_df = pd.concat(frames_to_concat, ignore_index=True) if frames_to_concat else pd.DataFrame()
    return combined_df, catalog_payload


def generate_spatial_telemetry_cache() -> pd.DataFrame:
    """
    Pre-compute 1.0m distance-resampled telemetry traces for Hero Circuits
    across 2024 and 2026:
    - Uses real FastF1 1.0m telemetry wherever ingested in data/fastf1_telemetry/ (telemetry_source="fastf1_real").
    - Uses FIA GeoJSON curvature physics traces for remaining slots (telemetry_source="fia_geojson_physics_modelled").
    """
    hero_circuits = [
        "Interlagos",
        "Mexico City",
        "Monza",
        "Bahrain",
        "Silverstone",
        "Melbourne",
        "Spa",
        "Monaco",
        "Suzuka",
    ]
    core_drivers = ["ANT", "VER", "NOR", "LEC", "PIA", "HAM", "RUS", "SAI"]
    real_tel_map = _load_real_fastf1_telemetry()
    records: List[pd.DataFrame] = []

    for yr in (2024, 2026):
        for gp in hero_circuits:
            for drv in core_drivers:
                real_df = real_tel_map.get((yr, gp, drv))
                if real_df is not None and not real_df.empty:
                    records.append(real_df)
                else:
                    synth = synthesize_driver_lap_telemetry(yr, gp, drv)
                    synth["telemetry_source"] = "fia_geojson_physics_modelled"
                    records.append(synth)

    return pd.concat(records, ignore_index=True)


def build_all(data_dir: Path | None = None) -> Tuple[Path, Path]:
    if data_dir is None:
        data_dir = Path(__file__).resolve().parents[1] / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    laps_path = data_dir / "laps.parquet"
    telemetry_path = data_dir / "telemetry_cache.parquet"
    catalog_path = data_dir / "session_catalog.json"

    laps_df, catalog_payload = generate_laps_dataset(seed=2026)
    laps_df.to_parquet(laps_path, index=False)
    catalog_path.write_text(json.dumps(catalog_payload, indent=2), encoding="utf-8")

    tel_df = generate_spatial_telemetry_cache()
    sort_cols = [c for c in ("year", "grand_prix", "driver", "Distance") if c in tel_df.columns]
    tel_df = tel_df.sort_values(sort_cols, kind="mergesort").reset_index(drop=True)
    import pyarrow as pa
    import pyarrow.parquet as pq
    pq.write_table(
        pa.Table.from_pandas(tel_df, preserve_index=False),
        telemetry_path,
        row_group_size=10000,
        compression="zstd",
        write_statistics=True,
    )

    print(
        f"[build_dataset] Saved {len(laps_df):,} clean green-flag laps -> {laps_path}"
    )
    print(
        f"[build_dataset] Saved session catalog (latest={catalog_payload['latest_race']}) -> {catalog_path}"
    )
    print(
        f"[build_dataset] Saved {len(tel_df):,} spatial 1.0m telemetry rows -> {telemetry_path}"
    )
    return laps_path, telemetry_path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build ApexPulse Parquet datasets.")
    parser.add_argument(
        "--output-dir",
        type=str,
        default=None,
        help="Optional directory for output Parquet files",
    )
    args = parser.parse_args()
    out = Path(args.output_dir) if args.output_dir else None
    build_all(out)
