"""
ApexPulse Shared Process-Wide Data Cache

Keeps a single in-memory copy of laps.parquet and session_catalog.json across
all routers and services with categorical dtypes, zero-copy integer slice bounds,
double-checked threading.Lock initialization, and optional DEV_HOT_RELOAD mtime checks.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from app.core.http_cache import make_etag, serialize_json_compact

API_ROOT = Path(__file__).resolve().parents[2]
LAPS_PATH = API_ROOT / "data" / "laps.parquet"
CATALOG_PATH = API_ROOT / "data" / "session_catalog.json"

_LOCK = threading.RLock()
_DEV_HOT_RELOAD = os.getenv("DEV_HOT_RELOAD") == "1"

_LAPS_DF: Optional[pd.DataFrame] = None
_LAPS_MTIME: Optional[float] = None
_YEAR_BOUNDS: Dict[int, Tuple[int, int]] = {}
_YEAR_GP_BOUNDS: Dict[Tuple[int, str], Tuple[int, int]] = {}
_GP_POSITIONS: Dict[str, np.ndarray] = {}

_CATALOG_DATA: Optional[Dict[str, Any]] = None
_CATALOG_MTIME: Optional[float] = None
_CATALOG_BYTES: Optional[bytes] = None
_CATALOG_ETAG: Optional[str] = None
_CATALOG_SUMMARY: Optional[Dict[str, Any]] = None
_CATALOG_SUMMARY_BYTES: Optional[bytes] = None
_CATALOG_SUMMARY_ETAG: Optional[str] = None
_LATEST_YEAR: int = 2026
_CATALOG_RACE_INDEX: Dict[Tuple[int, str], Dict[str, Any]] = {}
_CATALOG_RACE_DRIVER_INDEX: Dict[Tuple[int, str, str], Dict[str, Any]] = {}

_RIVAL_INDEX_CACHE: Dict[Tuple[int, str], Dict[int, List[Dict[str, Any]]]] = {}
_RIVAL_INDEX_MTIME: Optional[float] = None

_CATEGORICAL_COLS = (
    "grand_prix",
    "driver",
    "team",
    "compound",
    "data_source",
    "circuit_id",
    "session_key",
)


def _should_reload(current_mtime: Optional[float], path: Path, is_loaded: bool) -> bool:
    if not is_loaded:
        return True
    if not _DEV_HOT_RELOAD:
        return False
    return current_mtime != path.stat().st_mtime


def _ensure_laps_loaded() -> None:
    global _LAPS_DF, _LAPS_MTIME, _YEAR_BOUNDS, _YEAR_GP_BOUNDS, _GP_POSITIONS
    if _LAPS_DF is not None and not _DEV_HOT_RELOAD:
        return
    with _LOCK:
        if not LAPS_PATH.exists():
            _LAPS_DF = pd.DataFrame()
            _LAPS_MTIME = 0.0
            _YEAR_BOUNDS = {}
            _YEAR_GP_BOUNDS = {}
            _GP_POSITIONS = {}
            return

        if not _should_reload(_LAPS_MTIME, LAPS_PATH, _LAPS_DF is not None):
            return

        mtime = LAPS_PATH.stat().st_mtime
        df = pd.read_parquet(LAPS_PATH)
        for col in df.select_dtypes(include=["int64"]).columns:
            df[col] = df[col].astype("int32")

        if "data_source" not in df.columns:
            df["data_source"] = "physics_modelled"

        # Normalize helper columns as categoricals to minimize RSS and speed groupby
        df["_gp_lower"] = df["grand_prix"].astype(str).str.strip().str.lower().astype("category")
        df["_team_lower"] = df["team"].astype(str).str.strip().str.lower().astype("category")
        df["_driver_upper"] = df["driver"].astype(str).str.strip().str.upper().astype("category")
        df["_compound_upper"] = df["compound"].astype(str).str.strip().str.upper().astype("category")

        for col in _CATEGORICAL_COLS:
            if col in df.columns:
                df[col] = df[col].astype("category")

        # Sort once by (year, _gp_lower, driver, lap_number) for zero-copy iloc slices
        df = df.sort_values(
            ["year", "_gp_lower", "_driver_upper", "lap_number"],
            kind="mergesort",
        ).reset_index(drop=True)

        years = df["year"].to_numpy()
        gps = df["_gp_lower"].astype(str).to_numpy()

        year_bounds: Dict[int, Tuple[int, int]] = {}
        year_gp_bounds: Dict[Tuple[int, str], Tuple[int, int]] = {}
        gp_pos_lists: Dict[str, List[Tuple[int, int]]] = {}

        n_rows = len(df)
        if n_rows > 0:
            yr_start = 0
            gp_start = 0
            cur_yr = int(years[0])
            cur_gp = str(gps[0])
            for i in range(1, n_rows):
                y_i = int(years[i])
                g_i = str(gps[i])
                if y_i != cur_yr:
                    year_bounds[cur_yr] = (yr_start, i)
                    year_gp_bounds[(cur_yr, cur_gp)] = (gp_start, i)
                    gp_pos_lists.setdefault(cur_gp, []).append((gp_start, i))
                    cur_yr = y_i
                    cur_gp = g_i
                    yr_start = i
                    gp_start = i
                elif g_i != cur_gp:
                    year_gp_bounds[(cur_yr, cur_gp)] = (gp_start, i)
                    gp_pos_lists.setdefault(cur_gp, []).append((gp_start, i))
                    cur_gp = g_i
                    gp_start = i
            year_bounds[cur_yr] = (yr_start, n_rows)
            year_gp_bounds[(cur_yr, cur_gp)] = (gp_start, n_rows)
            gp_pos_lists.setdefault(cur_gp, []).append((gp_start, n_rows))

        gp_positions: Dict[str, np.ndarray] = {
            gp_k: np.concatenate([np.arange(lo, hi, dtype=np.int32) for lo, hi in spans])
            for gp_k, spans in gp_pos_lists.items()
        }

        _LAPS_DF = df
        _LAPS_MTIME = mtime
        _YEAR_BOUNDS = year_bounds
        _YEAR_GP_BOUNDS = year_gp_bounds
        _GP_POSITIONS = gp_positions


def get_laps_mtime() -> float:
    """Return the mtime of laps.parquet (loading/refreshing cache if needed)."""
    _ensure_laps_loaded()
    return float(_LAPS_MTIME or 0.0)


def get_laps_df() -> pd.DataFrame:
    """Return the shared cached laps DataFrame (categorical + int32 downcast)."""
    _ensure_laps_loaded()
    return _LAPS_DF if _LAPS_DF is not None else pd.DataFrame()


def get_laps_partition(year: Optional[int] = None, grand_prix: Optional[str] = None) -> pd.DataFrame:
    """O(1) zero-copy partition lookup by (year, grand_prix) using integer slice bounds."""
    _ensure_laps_loaded()
    if _LAPS_DF is None or _LAPS_DF.empty:
        return pd.DataFrame()
    gp_norm = grand_prix.strip().lower() if grand_prix and grand_prix.strip().lower() != "all" else None
    if year is not None and gp_norm is not None:
        bounds = _YEAR_GP_BOUNDS.get((int(year), gp_norm))
        return _LAPS_DF.iloc[bounds[0]:bounds[1]] if bounds is not None else _LAPS_DF.iloc[0:0]
    if year is not None:
        bounds = _YEAR_BOUNDS.get(int(year))
        return _LAPS_DF.iloc[bounds[0]:bounds[1]] if bounds is not None else _LAPS_DF.iloc[0:0]
    if gp_norm is not None:
        pos = _GP_POSITIONS.get(gp_norm)
        return _LAPS_DF.iloc[pos] if pos is not None else _LAPS_DF.iloc[0:0]
    return _LAPS_DF


def _build_catalog_summary(catalog: Dict[str, Any]) -> Dict[str, Any]:
    seasons = catalog.get("seasons") or {}
    years = sorted(int(y) for y in seasons.keys() if str(y).isdigit())
    total_races = 0
    circuit_years: Dict[str, List[int]] = {}
    for y in years:
        season_obj = seasons.get(str(y)) or {}
        races = season_obj.get("races") if isinstance(season_obj, dict) else []
        for race in races or []:
            if not isinstance(race, dict):
                continue
            gp = str(race.get("grand_prix") or "").strip()
            if not gp:
                continue
            total_races += 1
            yr_list = circuit_years.setdefault(gp, [])
            if y not in yr_list:
                yr_list.append(y)

    latest_race = catalog.get("latest_race") or {}
    laps_df = _LAPS_DF if _LAPS_DF is not None else None
    total_laps = int(len(laps_df)) if laps_df is not None and not laps_df.empty else 0

    circuits = [
        {"grand_prix": gp, "years": sorted(yrs)}
        for gp, yrs in sorted(circuit_years.items(), key=lambda kv: kv[0])
    ]
    return {
        "latest_race": {
            "year": int(latest_race.get("year") or (years[-1] if years else 2026)),
            "grand_prix": str(latest_race.get("grand_prix") or ""),
            "round": int(latest_race.get("round") or 0),
        },
        "years": years,
        "total_races": total_races,
        "total_laps": total_laps,
        "circuits": circuits,
    }


def _ensure_catalog_loaded() -> None:
    global _CATALOG_DATA, _CATALOG_MTIME, _CATALOG_BYTES, _CATALOG_ETAG
    global _CATALOG_SUMMARY, _CATALOG_SUMMARY_BYTES, _CATALOG_SUMMARY_ETAG, _LATEST_YEAR
    global _CATALOG_RACE_INDEX, _CATALOG_RACE_DRIVER_INDEX
    if _CATALOG_DATA is not None and not _DEV_HOT_RELOAD:
        return
    with _LOCK:
        if not CATALOG_PATH.exists():
            if _CATALOG_DATA is None:
                _CATALOG_DATA = {
                    "latest_race": {
                        "year": 2026,
                        "grand_prix": "Lusail",
                        "round": 22,
                        "date": "2026-11-29",
                        "race_name": "Qatar Grand Prix",
                    },
                    "seasons": {},
                    "all_drivers": [],
                }
                _CATALOG_BYTES = serialize_json_compact(_CATALOG_DATA)
                _CATALOG_ETAG = make_etag(_CATALOG_BYTES)
                _CATALOG_SUMMARY = _build_catalog_summary(_CATALOG_DATA)
                _CATALOG_SUMMARY_BYTES = serialize_json_compact(_CATALOG_SUMMARY)
                _CATALOG_SUMMARY_ETAG = make_etag(_CATALOG_SUMMARY_BYTES)
                _LATEST_YEAR = 2026
            return

        if not _should_reload(_CATALOG_MTIME, CATALOG_PATH, _CATALOG_DATA is not None):
            return

        mtime = CATALOG_PATH.stat().st_mtime
        try:
            data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        except Exception:
            data = {}
        _CATALOG_DATA = data if isinstance(data, dict) else {}
        _CATALOG_MTIME = mtime
        _CATALOG_BYTES = serialize_json_compact(_CATALOG_DATA)
        _CATALOG_ETAG = make_etag(_CATALOG_BYTES)

        seasons = _CATALOG_DATA.get("seasons") or {}
        years = [int(y) for y in seasons.keys() if str(y).isdigit()]
        latest_race = _CATALOG_DATA.get("latest_race") or {}
        _LATEST_YEAR = int(latest_race.get("year") or (max(years) if years else 2026))

        _CATALOG_SUMMARY = _build_catalog_summary(_CATALOG_DATA)
        _CATALOG_SUMMARY_BYTES = serialize_json_compact(_CATALOG_SUMMARY)
        _CATALOG_SUMMARY_ETAG = make_etag(_CATALOG_SUMMARY_BYTES)

        race_idx: Dict[Tuple[int, str], Dict[str, Any]] = {}
        drv_idx: Dict[Tuple[int, str, str], Dict[str, Any]] = {}
        for yr_key, season_obj in seasons.items():
            if not str(yr_key).isdigit() or not isinstance(season_obj, dict):
                continue
            yr_int = int(yr_key)
            for race in season_obj.get("races") or []:
                if not isinstance(race, dict):
                    continue
                gp_l = str(race.get("grand_prix") or "").strip().lower()
                if not gp_l:
                    continue
                race_idx[(yr_int, gp_l)] = race
                for d_meta in race.get("drivers") or []:
                    if not isinstance(d_meta, dict):
                        continue
                    code_u = str(d_meta.get("code") or "").strip().upper()
                    if code_u:
                        drv_idx[(yr_int, gp_l, code_u)] = d_meta
        _CATALOG_RACE_INDEX = race_idx
        _CATALOG_RACE_DRIVER_INDEX = drv_idx


def get_session_catalog() -> Dict[str, Any]:
    """Return the shared cached session_catalog.json dict."""
    _ensure_catalog_loaded()
    return _CATALOG_DATA or {}


def get_latest_catalog_year() -> int:
    """Return the latest season year present in the session catalog."""
    _ensure_catalog_loaded()
    return _LATEST_YEAR


def get_latest_race() -> Tuple[int, str]:
    """Return (year, grand_prix) for the latest completed race in session_catalog.json."""
    catalog = get_session_catalog()
    latest = catalog.get("latest_race") or {}
    if latest.get("year") and latest.get("grand_prix"):
        return int(latest["year"]), str(latest["grand_prix"])
    seasons = catalog.get("seasons") or {}
    best: Tuple[int, int, str] = (2026, 0, "Yas Marina")
    for yr_k, s_obj in seasons.items():
        if not str(yr_k).isdigit() or not isinstance(s_obj, dict):
            continue
        yr = int(yr_k)
        for race in s_obj.get("races") or []:
            if isinstance(race, dict) and race.get("completed") and race.get("grand_prix"):
                rnd = int(race.get("round") or 0)
                if (yr, rnd) > (best[0], best[1]):
                    best = (yr, rnd, str(race["grand_prix"]))
    return best[0], best[2]


def get_catalog_json_bytes() -> Tuple[bytes, str]:
    """Return pre-serialized minified session catalog UTF-8 bytes and weak ETag."""
    _ensure_catalog_loaded()
    assert _CATALOG_BYTES is not None and _CATALOG_ETAG is not None
    return _CATALOG_BYTES, _CATALOG_ETAG


def get_catalog_summary() -> Dict[str, Any]:
    """Return compact catalog summary dict (~2 KB) for Home ISR."""
    _ensure_catalog_loaded()
    _ensure_laps_loaded()
    if _CATALOG_SUMMARY is not None and _CATALOG_SUMMARY.get("total_laps", 0) == 0 and _LAPS_DF is not None and not _LAPS_DF.empty:
        return _build_catalog_summary(_CATALOG_DATA or {})
    return _CATALOG_SUMMARY or {}


def get_catalog_summary_bytes() -> Tuple[bytes, str]:
    """Return pre-serialized compact catalog summary bytes and weak ETag."""
    global _CATALOG_SUMMARY, _CATALOG_SUMMARY_BYTES, _CATALOG_SUMMARY_ETAG
    _ensure_catalog_loaded()
    _ensure_laps_loaded()
    with _LOCK:
        if _CATALOG_SUMMARY is not None and _CATALOG_SUMMARY.get("total_laps", 0) == 0 and _LAPS_DF is not None and not _LAPS_DF.empty:
            _CATALOG_SUMMARY = _build_catalog_summary(_CATALOG_DATA or {})
            _CATALOG_SUMMARY_BYTES = serialize_json_compact(_CATALOG_SUMMARY)
            _CATALOG_SUMMARY_ETAG = make_etag(_CATALOG_SUMMARY_BYTES)
        assert _CATALOG_SUMMARY_BYTES is not None and _CATALOG_SUMMARY_ETAG is not None
        return _CATALOG_SUMMARY_BYTES, _CATALOG_SUMMARY_ETAG


def get_catalog_race_driver_index() -> Tuple[Dict[Tuple[int, str], Dict[str, Any]], Dict[Tuple[int, str, str], Dict[str, Any]]]:
    """Return O(1) lookup maps for (year, gp_lower) -> race and (year, gp_lower, driver_upper) -> driver meta."""
    _ensure_catalog_loaded()
    return _CATALOG_RACE_INDEX, _CATALOG_RACE_DRIVER_INDEX


def get_race_rival_index(year: int, grand_prix: str) -> Dict[int, List[Dict[str, Any]]]:
    """Lazily build and cache per-lap rival arrays for a (year, grand_prix) race."""
    global _RIVAL_INDEX_CACHE, _RIVAL_INDEX_MTIME
    _ensure_laps_loaded()
    key = (int(year), grand_prix.strip().lower())
    with _LOCK:
        if _RIVAL_INDEX_MTIME != _LAPS_MTIME:
            _RIVAL_INDEX_CACHE = {}
            _RIVAL_INDEX_MTIME = _LAPS_MTIME

        cached = _RIVAL_INDEX_CACHE.get(key)
        if cached is not None:
            return cached

        part = get_laps_partition(year=key[0], grand_prix=key[1])
        by_lap: Dict[int, List[Dict[str, Any]]] = {}
        if not part.empty and "lap_number" in part.columns:
            lap_nums = part["lap_number"].to_numpy()
            drivers = part["driver"].astype(str).tolist()
            teams = part["team"].astype(str).tolist()
            compounds = part["compound"].astype(str).tolist()
            tyre_lives = part["tyre_life"].to_numpy()
            cum_times = part["cumulative_race_time_s"].to_numpy(dtype=float)
            for ln, drv, tm, comp, tl, ct in zip(lap_nums, drivers, teams, compounds, tyre_lives, cum_times):
                by_lap.setdefault(int(ln), []).append(
                    {
                        "driver": drv,
                        "team": tm,
                        "compound": comp,
                        "tyre_life": int(tl),
                        "cumulative_race_time_s": float(ct),
                    }
                )
        _RIVAL_INDEX_CACHE[key] = by_lap
        return by_lap


def preload_data_store() -> None:
    """Warm laps.parquet and session_catalog.json once during FastAPI lifespan startup."""
    _ensure_laps_loaded()
    _ensure_catalog_loaded()
    get_catalog_summary_bytes()
