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
JOLPICA_DIR = API_ROOT / "data" / "jolpica"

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

_JOLPICA_YEAR_CACHE: Dict[int, Dict[str, Any]] = {}
_FINISH_STANDINGS_CACHE: Dict[Tuple[int, str], Dict[str, Any]] = {}
_FINISH_STANDINGS_MTIME: Optional[float] = None
_RACE_STRATEGY_CTX_CACHE: Dict[Tuple[int, str], Dict[str, Any]] = {}
_RACE_STRATEGY_CTX_MTIME: Optional[float] = None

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


def _load_jolpica_year(year: int) -> Optional[Dict[str, Any]]:
    yr = int(year)
    with _LOCK:
        if yr in _JOLPICA_YEAR_CACHE:
            return _JOLPICA_YEAR_CACHE[yr]
        p = JOLPICA_DIR / f"{yr}.json"
        if not p.exists():
            return None
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            return None
        if isinstance(data, dict):
            _JOLPICA_YEAR_CACHE[yr] = data
            return data
        return None


def _is_classified_finish_status(status: str) -> bool:
    st = status.strip().lower()
    if not st:
        return False
    if st in ("finished", "lapped"):
        return True
    return st.startswith("+") and "lap" in st


def get_race_finish_standings(year: int, grand_prix: str) -> Dict[str, Any]:
    """
    Build and cache full-field official finishing times (on the real race clock)
    for a (year, grand_prix) race from Jolpica archives with laps.parquet fallback.
    Lapped finishers are projected onto full race distance using median green-flag
    lap time and strictly ordered to preserve official FIA classification.
    """
    global _FINISH_STANDINGS_CACHE, _FINISH_STANDINGS_MTIME
    _ensure_laps_loaded()
    key = (int(year), grand_prix.strip().lower())
    with _LOCK:
        if _FINISH_STANDINGS_MTIME != _LAPS_MTIME:
            _FINISH_STANDINGS_CACHE = {}
            _FINISH_STANDINGS_MTIME = _LAPS_MTIME
        cached = _FINISH_STANDINGS_CACHE.get(key)
        if cached is not None:
            return cached

        part = get_laps_partition(year=key[0], grand_prix=key[1])
        ref_lap_s = float(part["lap_time_s"].median()) if (not part.empty and "lap_time_s" in part.columns) else 88.0

        jolpica_yr = _load_jolpica_year(key[0])
        race_entry: Optional[Dict[str, Any]] = None
        if jolpica_yr:
            for r in jolpica_yr.get("races") or []:
                if str(r.get("grand_prix") or "").strip().lower() == key[1]:
                    race_entry = r
                    break

        finishers: List[Dict[str, Any]] = []
        by_driver: Dict[str, Dict[str, Any]] = {}
        race_laps = int(part["total_laps"].max()) if (not part.empty and "total_laps" in part.columns) else 0
        winner_time_s: Optional[float] = None

        if race_entry and race_entry.get("results"):
            results_sorted = sorted(
                [r for r in race_entry["results"] if isinstance(r, dict) and r.get("code")],
                key=lambda r: int(r.get("position") or 99),
            )
            max_res_laps = max((int(r.get("laps") or 0) for r in results_sorted), default=0)
            if max_res_laps > 0:
                race_laps = max_res_laps

            non_finishers: List[Dict[str, Any]] = []
            prev_eff_s: Optional[float] = None

            for res in results_sorted:
                code = str(res["code"]).strip().upper()
                pos = int(res.get("position") or 99)
                grid = int(res.get("grid") or pos)
                laps_done = int(res.get("laps") or 0)
                status = str(res.get("status") or "")
                team = str(res.get("team") or "Unknown")
                rt_raw = res.get("race_time_s")
                rt_val = float(rt_raw) if rt_raw is not None else None

                if _is_classified_finish_status(status):
                    laps_down = max(0, race_laps - laps_done) if race_laps > 0 else 0
                    if rt_val is not None:
                        eff_s = rt_val + laps_down * ref_lap_s
                    elif prev_eff_s is not None:
                        eff_s = prev_eff_s + max(2.5, laps_down * ref_lap_s * 0.15)
                    elif winner_time_s is not None:
                        eff_s = winner_time_s + max(1, laps_down) * ref_lap_s
                    else:
                        eff_s = float(race_laps or 55) * ref_lap_s + (pos - 1) * 2.5

                    if prev_eff_s is not None and eff_s <= prev_eff_s:
                        eff_s = prev_eff_s + 0.35
                    if winner_time_s is None:
                        winner_time_s = eff_s
                    prev_eff_s = eff_s

                    entry = {
                        "driver": code,
                        "team": team,
                        "position": pos,
                        "grid": grid,
                        "laps": laps_done,
                        "status": status,
                        "official_race_time_s": rt_val,
                        "effective_finish_s": round(eff_s, 3),
                        "is_classified": True,
                    }
                    finishers.append(entry)
                    by_driver[code] = entry
                else:
                    non_finishers.append(
                        {
                            "driver": code,
                            "team": team,
                            "position": pos,
                            "grid": grid,
                            "laps": laps_done,
                            "status": status,
                            "official_race_time_s": rt_val,
                            "is_classified": False,
                        }
                    )

            tail_anchor = prev_eff_s if prev_eff_s is not None else float(race_laps or 55) * ref_lap_s
            for nf_idx, nf in enumerate(non_finishers, start=1):
                nf["effective_finish_s"] = round(tail_anchor + 4.0 + nf_idx * 2.5, 3)
                by_driver[nf["driver"]] = nf

        elif not part.empty and "lap_number" in part.columns:
            # Fallback to laps.parquet if Jolpica archive lacks this race
            max_lap_per_drv = part.groupby("driver", observed=True)["lap_number"].max()
            if not max_lap_per_drv.empty:
                race_laps = max(race_laps, int(max_lap_per_drv.max()))
                rows_fb: List[Tuple[int, float, str, str]] = []
                for drv, grp in part.groupby("driver", observed=True):
                    last_row = grp.loc[grp["lap_number"].idxmax()]
                    l_done = int(last_row["lap_number"])
                    cum_t = float(last_row["cumulative_race_time_s"])
                    eff_t = cum_t + max(0, race_laps - l_done) * ref_lap_s
                    rows_fb.append((-l_done, eff_t, str(drv).upper(), str(last_row.get("team", "Unknown"))))
                rows_fb.sort(key=lambda item: (item[0], item[1]))
                prev_eff: Optional[float] = None
                for pos_i, (_, eff_t, code, team) in enumerate(rows_fb, start=1):
                    if prev_eff is not None and eff_t <= prev_eff:
                        eff_t = prev_eff + 0.35
                    if winner_time_s is None:
                        winner_time_s = eff_t
                    prev_eff = eff_t
                    entry = {
                        "driver": code,
                        "team": team,
                        "position": pos_i,
                        "grid": pos_i,
                        "laps": race_laps,
                        "status": "Finished",
                        "official_race_time_s": round(eff_t, 3),
                        "effective_finish_s": round(eff_t, 3),
                        "is_classified": True,
                    }
                    finishers.append(entry)
                    by_driver[code] = entry

        out = {
            "race_laps": race_laps,
            "ref_lap_s": round(ref_lap_s, 3),
            "winner_time_s": round(winner_time_s, 3) if winner_time_s is not None else None,
            "finishers": finishers,
            "by_driver": by_driver,
        }
        _FINISH_STANDINGS_CACHE[key] = out
        return out


def get_race_strategy_context(year: int, grand_prix: str) -> Dict[str, Any]:
    """
    Derive race-level strategy metadata from session_catalog.json:
    - red_flag_laps: laps where >= 45% of classified finishers ended a stint simultaneously
      (free tyre change under Red Flag neutralization).
    - observed_max_stint_len: maximum stint length actually completed per compound in this race.
    - typical_full_stints: representative clean full-distance stint plan (used as baseline for early DNFs).
    """
    global _RACE_STRATEGY_CTX_CACHE, _RACE_STRATEGY_CTX_MTIME
    _ensure_catalog_loaded()
    key = (int(year), grand_prix.strip().lower())
    with _LOCK:
        if _RACE_STRATEGY_CTX_MTIME != _CATALOG_MTIME:
            _RACE_STRATEGY_CTX_CACHE = {}
            _RACE_STRATEGY_CTX_MTIME = _CATALOG_MTIME
        cached = _RACE_STRATEGY_CTX_CACHE.get(key)
        if cached is not None:
            return cached

        race_meta = _CATALOG_RACE_INDEX.get(key) or {}
        total_laps = int(race_meta.get("total_laps") or 0)
        drivers = race_meta.get("drivers") or []

        finisher_count = 0
        pit_lap_counts: Dict[int, int] = {}
        observed_max_stint_len: Dict[str, int] = {}
        typical_full_stints: List[Dict[str, Any]] = []

        for d_meta in drivers:
            if not isinstance(d_meta, dict):
                continue
            status = str(d_meta.get("status") or "")
            stints = d_meta.get("actual_stints") or []
            if not stints or not _is_classified_finish_status(status):
                continue
            last_end = max(int(s.get("end_lap") or 0) for s in stints)
            if total_laps > 0 and last_end < total_laps - 3:
                continue

            finisher_count += 1
            seen_pit_laps: set[int] = set()
            for idx_s, st in enumerate(stints):
                comp = str(st.get("compound") or "").upper().strip()
                s_start = int(st.get("start_lap") or 1)
                s_end = int(st.get("end_lap") or s_start)
                s_len = max(1, s_end - s_start + 1)
                if comp:
                    observed_max_stint_len[comp] = max(observed_max_stint_len.get(comp, 0), s_len)
                if idx_s < len(stints) - 1 and 1 <= s_end < (total_laps or 999):
                    seen_pit_laps.add(s_end)

            for pl in seen_pit_laps:
                pit_lap_counts[pl] = pit_lap_counts.get(pl, 0) + 1

            if not typical_full_stints:
                typical_full_stints = [
                    {
                        "stint_number": idx_s + 1,
                        "compound": str(st.get("compound") or "HARD").upper().strip(),
                        "start_lap": int(st.get("start_lap") or 1),
                        "end_lap": int(st.get("end_lap") or total_laps),
                        "initial_tyre_age": int(st.get("initial_tyre_age") or 0),
                    }
                    for idx_s, st in enumerate(stints)
                ]

        red_flag_laps: set[int] = set()
        if finisher_count >= 5:
            threshold = max(4, int(np.ceil(finisher_count * 0.45)))
            for pl, cnt in pit_lap_counts.items():
                if cnt >= threshold:
                    red_flag_laps.add(pl)

        ctx = {
            "red_flag_laps": red_flag_laps,
            "observed_max_stint_len": observed_max_stint_len,
            "typical_full_stints": typical_full_stints,
        }
        _RACE_STRATEGY_CTX_CACHE[key] = ctx
        return ctx


def get_race_rival_index(year: int, grand_prix: str) -> Dict[int, List[Dict[str, Any]]]:
    """Lazily build and cache FIA-clock-calibrated per-lap rival arrays for a (year, grand_prix) race."""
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
            standings = get_race_finish_standings(key[0], key[1])
            by_drv_standings = standings.get("by_driver") or {}
            ref_lap_s = float(standings.get("ref_lap_s") or 88.0)

            # Compute per-driver clock shift so OpenF1 cumsum matches official FIA race clock
            # (fixes Lap 1/2 Red Flag dropped-duration inversions like 2024 Monaco / 2023 Spa).
            drv_shift: Dict[str, float] = {}
            for drv_code, grp in part.groupby("driver", observed=True):
                code_u = str(drv_code).strip().upper()
                st_info = by_drv_standings.get(code_u)
                if not st_info or not st_info.get("is_classified"):
                    continue
                official_rt = st_info.get("official_race_time_s")
                fin_laps = int(st_info.get("laps") or 0)
                if official_rt is None or fin_laps <= 0:
                    continue
                idx_max = grp["lap_number"].idxmax()
                max_pq_lap = int(grp.loc[idx_max, "lap_number"])
                max_pq_cum = float(grp.loc[idx_max, "cumulative_race_time_s"])
                laps_missing = max(0, fin_laps - max_pq_lap)
                if laps_missing <= 3:
                    drv_med_lap = float(grp["lap_time_s"].median()) if "lap_time_s" in grp.columns else ref_lap_s
                    expected_at_max = float(official_rt) - laps_missing * drv_med_lap
                    drv_shift[code_u] = expected_at_max - max_pq_cum

            lap_nums = part["lap_number"].to_numpy()
            drivers = part["driver"].astype(str).tolist()
            teams = part["team"].astype(str).tolist()
            compounds = part["compound"].astype(str).tolist()
            tyre_lives = part["tyre_life"].to_numpy()
            cum_times = part["cumulative_race_time_s"].to_numpy(dtype=float)
            for ln, drv, tm, comp, tl, ct in zip(lap_nums, drivers, teams, compounds, tyre_lives, cum_times):
                drv_u = drv.strip().upper()
                aligned_ct = float(ct) + drv_shift.get(drv_u, 0.0)
                by_lap.setdefault(int(ln), []).append(
                    {
                        "driver": drv_u,
                        "team": tm,
                        "compound": comp,
                        "tyre_life": int(tl),
                        "cumulative_race_time_s": aligned_ct,
                    }
                )
        _RIVAL_INDEX_CACHE[key] = by_lap
        return by_lap


def get_driver_race_clock_curve(
    year: int,
    grand_prix: str,
    driver: str,
    total_laps: int,
    driver_pace_offset_s: float = 0.0,
) -> Dict[int, float]:
    """
    Return the driver's real FIA race-clock cumulative time per lap (1..total_laps),
    interpolated from calibrated laps.parquet slices and anchored at total_laps to
    official full-distance finish time so counterfactual deltas map accurately onto
    real track positions, pit rejoins, and dirty-air traffic windows.
    """
    drv_u = driver.strip().upper()
    standings = get_race_finish_standings(year, grand_prix)
    rival_index = get_race_rival_index(year, grand_prix)
    ref_lap_s = float(standings.get("ref_lap_s") or 88.0)

    by_drv = standings.get("by_driver") or {}
    drv_standing = by_drv.get(drv_u)
    winner_time_s = standings.get("winner_time_s")
    if drv_standing is not None:
        target_finish_s = float(drv_standing["effective_finish_s"])
    elif winner_time_s is not None:
        target_finish_s = float(winner_time_s) + max(0.0, driver_pace_offset_s) * total_laps
    else:
        target_finish_s = float(total_laps) * ref_lap_s

    obs_laps: List[int] = []
    obs_times: List[float] = []
    for l_num in sorted(rival_index.keys()):
        for rv in rival_index[l_num]:
            if rv["driver"] == drv_u:
                obs_laps.append(int(l_num))
                obs_times.append(float(rv["cumulative_race_time_s"]))
                break

    # If the driver completed substantial laps in this race, interpolate directly from their real curve
    if len(obs_laps) >= max(5, int(total_laps * 0.35)):
        xp = list(obs_laps)
        fp = list(obs_times)
        if xp[0] > 1:
            est_l1 = max(ref_lap_s * 0.8, fp[0] - (xp[0] - 1) * ref_lap_s)
            xp.insert(0, 1)
            fp.insert(0, est_l1)
        if xp[-1] < total_laps:
            xp.append(total_laps)
            fp.append(max(fp[-1] + ref_lap_s * 0.5, target_finish_s))
        elif xp[-1] == total_laps:
            fp[-1] = target_finish_s
        lap_grid = np.arange(1, total_laps + 1, dtype=np.float64)
        interp_vals = np.interp(lap_grid, np.asarray(xp, dtype=np.float64), np.asarray(fp, dtype=np.float64))
        return {int(l): float(v) for l, v in zip(range(1, total_laps + 1), interp_vals)}

    # Otherwise (early DNF / DNS / driver not in race), build curve from field median timeline scaled to target_finish_s
    field_laps: List[int] = []
    field_meds: List[float] = []
    for l_num in sorted(rival_index.keys()):
        rows = rival_index[l_num]
        if rows:
            field_laps.append(int(l_num))
            field_meds.append(float(np.median([r["cumulative_race_time_s"] for r in rows])))

    if field_laps:
        xp = list(field_laps)
        fp = list(field_meds)
        if xp[0] > 1:
            xp.insert(0, 1)
            fp.insert(0, max(ref_lap_s * 0.8, fp[0] - (xp[0] - 1) * ref_lap_s))
        if xp[-1] < total_laps:
            xp.append(total_laps)
            fp.append(fp[-1] + (total_laps - xp[-2]) * ref_lap_s)
        lap_grid = np.arange(1, total_laps + 1, dtype=np.float64)
        base_curve = np.interp(lap_grid, np.asarray(xp, dtype=np.float64), np.asarray(fp, dtype=np.float64))
        end_gap = target_finish_s - float(base_curve[-1])
        # Ramp the gap smoothly from Lap 1 to total_laps
        ramp = (lap_grid / float(max(1, total_laps))) * end_gap
        curve = base_curve + ramp
        return {int(l): float(v) for l, v in zip(range(1, total_laps + 1), curve)}

    return {l: (target_finish_s * (l / float(max(1, total_laps)))) for l in range(1, total_laps + 1)}


def preload_data_store() -> None:
    """Warm laps.parquet and session_catalog.json once during FastAPI lifespan startup."""
    _ensure_laps_loaded()
    _ensure_catalog_loaded()
    get_catalog_summary_bytes()
