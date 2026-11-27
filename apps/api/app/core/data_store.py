"""
ApexPulse Shared Process-Wide Data Cache

Keeps a single in-memory copy of laps.parquet and session_catalog.json across
all routers and services (instead of per-module duplicates) so the FastAPI
worker stays comfortably within Render's 512 MB Free-tier memory budget.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, Optional

import pandas as pd

API_ROOT = Path(__file__).resolve().parents[2]
LAPS_PATH = API_ROOT / "data" / "laps.parquet"
CATALOG_PATH = API_ROOT / "data" / "session_catalog.json"

_LAPS_DF: Optional[pd.DataFrame] = None
_LAPS_MTIME: Optional[float] = None
_CATALOG_DATA: Optional[Dict[str, Any]] = None
_CATALOG_MTIME: Optional[float] = None


def get_laps_df() -> pd.DataFrame:
    """Return the shared cached laps DataFrame (downcasting int64 -> int32 to save RAM)."""
    global _LAPS_DF, _LAPS_MTIME
    if not LAPS_PATH.exists():
        return pd.DataFrame()
    mtime = LAPS_PATH.stat().st_mtime
    if _LAPS_DF is None or _LAPS_MTIME != mtime:
        df = pd.read_parquet(LAPS_PATH)
        for col in df.select_dtypes(include=["int64"]).columns:
            df[col] = df[col].astype("int32")
        _LAPS_DF = df
        _LAPS_MTIME = mtime
    return _LAPS_DF


def get_session_catalog() -> Dict[str, Any]:
    """Return the shared cached session_catalog.json dict."""
    global _CATALOG_DATA, _CATALOG_MTIME
    if not CATALOG_PATH.exists():
        return {
            "latest_race": {
                "year": 2026,
                "grand_prix": "Las Vegas",
                "round": 21,
                "date": "2026-11-22",
                "race_name": "Las Vegas Grand Prix",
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
