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
from typing import Any, Dict, Optional, Tuple

import pandas as pd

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


def get_session_catalog() -> Dict[str, Any]:
    """Return the shared cached session_catalog.json dict."""
    global _CATALOG_DATA, _CATALOG_MTIME
    if not CATALOG_PATH.exists():
        return {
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
    mtime = CATALOG_PATH.stat().st_mtime
    if _CATALOG_DATA is None or _CATALOG_MTIME != mtime:
        try:
            _CATALOG_DATA = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        except Exception:
            _CATALOG_DATA = {}
        _CATALOG_MTIME = mtime
    return _CATALOG_DATA or {}
