"""
ApexPulse Shared Process-Wide Data Cache

Keeps a single in-memory copy of laps.parquet and session_catalog.json across
all routers and services (instead of per-module duplicates) so the FastAPI
worker stays comfortably within Render's 512 MB Free-tier memory budget, and
pre-indexes laps by (year, grand_prix) for < 50ms analytics queries.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd

from app.core.http_cache import make_etag, serialize_json_compact

API_ROOT = Path(__file__).resolve().parents[2]
LAPS_PATH = API_ROOT / "data" / "laps.parquet"
CATALOG_PATH = API_ROOT / "data" / "session_catalog.json"

_LAPS_DF: Optional[pd.DataFrame] = None
_LAPS_MTIME: Optional[float] = None
_LAPS_BY_YEAR: Dict[int, pd.DataFrame] = {}
_LAPS_BY_YEAR_GP: Dict[Tuple[int, str], pd.DataFrame] = {}
_LAPS_BY_GP: Dict[str, pd.DataFrame] = {}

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


def _ensure_laps_loaded() -> None:
    global _LAPS_DF, _LAPS_MTIME, _LAPS_BY_YEAR, _LAPS_BY_YEAR_GP, _LAPS_BY_GP
    if not LAPS_PATH.exists():
        _LAPS_DF = pd.DataFrame()
        _LAPS_MTIME = 0.0
        _LAPS_BY_YEAR = {}
        _LAPS_BY_YEAR_GP = {}
        _LAPS_BY_GP = {}
        return

    mtime = LAPS_PATH.stat().st_mtime
    if _LAPS_DF is not None and _LAPS_MTIME == mtime:
        return

    df = pd.read_parquet(LAPS_PATH)
    for col in df.select_dtypes(include=["int64"]).columns:
        df[col] = df[col].astype("int32")

    if "data_source" not in df.columns:
        df["data_source"] = "physics_modelled"

    df["_gp_lower"] = df["grand_prix"].astype(str).str.strip().str.lower()
    df["_team_lower"] = df["team"].astype(str).str.strip().str.lower()
    df["_driver_upper"] = df["driver"].astype(str).str.strip().str.upper()
    df["_compound_upper"] = df["compound"].astype(str).str.strip().str.upper()

    by_year: Dict[int, pd.DataFrame] = {}
    for yr, grp in df.groupby("year", sort=False):
        by_year[int(yr)] = grp

    by_year_gp: Dict[Tuple[int, str], pd.DataFrame] = {}
    for (yr, gp_l), grp in df.groupby(["year", "_gp_lower"], sort=False):
        by_year_gp[(int(yr), str(gp_l))] = grp

    by_gp: Dict[str, pd.DataFrame] = {}
    for gp_l, grp in df.groupby("_gp_lower", sort=False):
        by_gp[str(gp_l)] = grp

    _LAPS_DF = df
    _LAPS_MTIME = mtime
    _LAPS_BY_YEAR = by_year
    _LAPS_BY_YEAR_GP = by_year_gp
    _LAPS_BY_GP = by_gp


def get_laps_mtime() -> float:
    """Return the mtime of laps.parquet (loading/refreshing cache if needed)."""
    _ensure_laps_loaded()
    return float(_LAPS_MTIME or 0.0)


def get_laps_df() -> pd.DataFrame:
    """Return the shared cached laps DataFrame (downcasting int64 -> int32 to save RAM)."""
    _ensure_laps_loaded()
    return _LAPS_DF if _LAPS_DF is not None else pd.DataFrame()


def get_laps_partition(year: Optional[int] = None, grand_prix: Optional[str] = None) -> pd.DataFrame:
    """O(1) pre-indexed partition lookup by (year, grand_prix) without copying."""
    _ensure_laps_loaded()
    if _LAPS_DF is None or _LAPS_DF.empty:
        return pd.DataFrame()
    gp_norm = grand_prix.strip().lower() if grand_prix and grand_prix.strip().lower() != "all" else None
    if year is not None and gp_norm is not None:
        return _LAPS_BY_YEAR_GP.get((int(year), gp_norm), _LAPS_DF.iloc[0:0])
    if year is not None:
        return _LAPS_BY_YEAR.get(int(year), _LAPS_DF.iloc[0:0])
    if gp_norm is not None:
        return _LAPS_BY_GP.get(gp_norm, _LAPS_DF.iloc[0:0])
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

    mtime = CATALOG_PATH.stat().st_mtime
    if _CATALOG_DATA is None or _CATALOG_MTIME != mtime:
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
        global _CATALOG_RACE_INDEX, _CATALOG_RACE_DRIVER_INDEX
        _CATALOG_RACE_INDEX = race_idx
        _CATALOG_RACE_DRIVER_INDEX = drv_idx


def get_catalog_race_driver_index() -> Tuple[Dict[Tuple[int, str], Dict[str, Any]], Dict[Tuple[int, str, str], Dict[str, Any]]]:
    """Return O(1) lookup maps for (year, gp_lower) -> race and (year, gp_lower, driver_upper) -> driver meta."""
    _ensure_catalog_loaded()
    return _CATALOG_RACE_INDEX, _CATALOG_RACE_DRIVER_INDEX


def get_race_rival_index(year: int, grand_prix: str) -> Dict[int, List[Dict[str, Any]]]:
    """Lazily build and cache per-lap rival arrays for a (year, grand_prix) race."""
    global _RIVAL_INDEX_CACHE, _RIVAL_INDEX_MTIME
    _ensure_laps_loaded()
    if _RIVAL_INDEX_MTIME != _LAPS_MTIME:
        _RIVAL_INDEX_CACHE = {}
        _RIVAL_INDEX_MTIME = _LAPS_MTIME

    key = (int(year), grand_prix.strip().lower())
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


def get_session_catalog() -> Dict[str, Any]:
    """Return the shared cached session_catalog.json dict."""
    _ensure_catalog_loaded()
    return _CATALOG_DATA or {}


def get_latest_catalog_year() -> int:
    """Return the latest season year present in the session catalog."""
    _ensure_catalog_loaded()
    return _LATEST_YEAR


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
    if _CATALOG_SUMMARY is not None and _CATALOG_SUMMARY.get("total_laps", 0) == 0 and _LAPS_DF is not None and not _LAPS_DF.empty:
        _CATALOG_SUMMARY = _build_catalog_summary(_CATALOG_DATA or {})
        _CATALOG_SUMMARY_BYTES = serialize_json_compact(_CATALOG_SUMMARY)
        _CATALOG_SUMMARY_ETAG = make_etag(_CATALOG_SUMMARY_BYTES)
    assert _CATALOG_SUMMARY_BYTES is not None and _CATALOG_SUMMARY_ETAG is not None
    return _CATALOG_SUMMARY_BYTES, _CATALOG_SUMMARY_ETAG
