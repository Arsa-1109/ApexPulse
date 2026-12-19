"""
ApexPulse Jolpica F1 Season & Standings Sync Service

Provides live-synced driver and constructor standings from Jolpica F1 REST API
(https://api.jolpi.ca/ergast/f1/) across 2023, 2024, 2025, and 2026 seasons
with concurrent non-blocking requests, in-memory TTL caching, and multi-season
snapshot fallback.
"""

from __future__ import annotations

import asyncio
import copy
import json
import logging
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import httpx

from app.core.data_store import get_latest_catalog_year

logger = logging.getLogger("apexpulse.jolpica")

STANDINGS_TTL_SECONDS = 300.0
_STANDINGS_CACHE: Dict[int, Tuple[float, Dict[str, Any]]] = {}
_SNAPSHOT_DATA: Optional[Dict[str, Any]] = None
_SHARED_HTTP_CLIENT: Optional[httpx.AsyncClient] = None

API_ROOT = Path(__file__).resolve().parents[2]
SNAPSHOT_PATH = API_ROOT / "data" / "jolpica_standings_snapshot.json"


def set_shared_http_client(client: Optional[httpx.AsyncClient]) -> None:
    """Register or clear a process-wide shared httpx.AsyncClient (managed by FastAPI lifespan)."""
    global _SHARED_HTTP_CLIENT
    _SHARED_HTTP_CLIENT = client

FALLBACK_STANDINGS_2024: Dict[str, Any] = {
    "year": 2024,
    "source": "offline_cache",
    "drivers": [
        {"position": 1, "code": "VER", "name": "Max Verstappen", "nationality": "Dutch", "team": "Red Bull", "points": 437.0, "wins": 9},
        {"position": 2, "code": "NOR", "name": "Lando Norris", "nationality": "British", "team": "McLaren", "points": 374.0, "wins": 4},
        {"position": 3, "code": "LEC", "name": "Charles Leclerc", "nationality": "Monegasque", "team": "Ferrari", "points": 356.0, "wins": 3},
        {"position": 4, "code": "PIA", "name": "Oscar Piastri", "nationality": "Australian", "team": "McLaren", "points": 292.0, "wins": 2},
        {"position": 5, "code": "SAI", "name": "Carlos Sainz", "nationality": "Spanish", "team": "Ferrari", "points": 290.0, "wins": 2},
        {"position": 6, "code": "RUS", "name": "George Russell", "nationality": "British", "team": "Mercedes", "points": 245.0, "wins": 2},
        {"position": 7, "code": "HAM", "name": "Lewis Hamilton", "nationality": "British", "team": "Mercedes", "points": 223.0, "wins": 2},
        {"position": 8, "code": "PER", "name": "Sergio Perez", "nationality": "Mexican", "team": "Red Bull", "points": 152.0, "wins": 0},
        {"position": 9, "code": "ALO", "name": "Fernando Alonso", "nationality": "Spanish", "team": "Aston Martin", "points": 70.0, "wins": 0},
        {"position": 10, "code": "GAS", "name": "Pierre Gasly", "nationality": "French", "team": "Alpine", "points": 42.0, "wins": 0},
        {"position": 11, "code": "HUL", "name": "Nico Hulkenberg", "nationality": "German", "team": "Haas F1 Team", "points": 41.0, "wins": 0},
        {"position": 12, "code": "TSU", "name": "Yuki Tsunoda", "nationality": "Japanese", "team": "RB F1 Team", "points": 30.0, "wins": 0},
    ],
    "constructors": [
        {"position": 1, "name": "McLaren", "points": 666.0, "wins": 6},
        {"position": 2, "name": "Ferrari", "points": 652.0, "wins": 5},
        {"position": 3, "name": "Red Bull", "points": 589.0, "wins": 9},
        {"position": 4, "name": "Mercedes", "points": 468.0, "wins": 4},
        {"position": 5, "name": "Aston Martin", "points": 94.0, "wins": 0},
        {"position": 6, "name": "Alpine F1 Team", "points": 65.0, "wins": 0},
        {"position": 7, "name": "Haas F1 Team", "points": 58.0, "wins": 0},
        {"position": 8, "name": "RB F1 Team", "points": 46.0, "wins": 0},
        {"position": 9, "name": "Williams", "points": 17.0, "wins": 0},
        {"position": 10, "name": "Sauber", "points": 4.0, "wins": 0},
    ],
}


def _load_snapshot_cache() -> Dict[str, Any]:
    global _SNAPSHOT_DATA
    if _SNAPSHOT_DATA is not None:
        return _SNAPSHOT_DATA
    if SNAPSHOT_PATH.exists():
        try:
            loaded = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
            _SNAPSHOT_DATA = loaded if isinstance(loaded, dict) else {}
            return _SNAPSHOT_DATA
        except Exception:
            pass
    _SNAPSHOT_DATA = {}
    return _SNAPSHOT_DATA


def _load_snapshot_for_year(year: int) -> Dict[str, Any]:
    snap = _load_snapshot_cache()
    entry = snap.get(str(year)) or snap.get("2026") or snap.get("2025")
    if entry:
        out = copy.deepcopy(entry)
        out["year"] = year
        return out
    fallback = copy.deepcopy(FALLBACK_STANDINGS_2024)
    fallback["year"] = year
    fallback["source"] = "offline_cache"
    return fallback


def clear_jolpica_cache() -> None:
    """Clear the in-memory standings TTL cache (used in tests)."""
    _STANDINGS_CACHE.clear()


async def fetch_jolpica_standings(
    year: int = 2026,
    ttl_seconds: float = STANDINGS_TTL_SECONDS,
) -> Dict[str, Any]:
    """
    Asynchronously fetch live driver and constructor standings concurrently from
    Jolpica-F1 REST API (https://api.jolpi.ca/ergast/f1/) with in-memory TTL caching.
    Completed historical seasons return the cached snapshot immediately (zero HTTP).
    """
    now = time.monotonic()
    cached_entry = _STANDINGS_CACHE.get(year)
    if cached_entry is not None:
        expires_at, cached_payload = cached_entry
        if now < expires_at:
            return copy.deepcopy(cached_payload)

    if int(year) < get_latest_catalog_year():
        snap_payload = _load_snapshot_for_year(year)
        _STANDINGS_CACHE[year] = (now + ttl_seconds * 24, copy.deepcopy(snap_payload))
        return snap_payload

    driver_url = f"https://api.jolpi.ca/ergast/f1/{year}/driverStandings.json"
    constructor_url = f"https://api.jolpi.ca/ergast/f1/{year}/constructorStandings.json"

    try:
        if _SHARED_HTTP_CLIENT is not None:
            d_resp, c_resp = await asyncio.gather(
                _SHARED_HTTP_CLIENT.get(driver_url),
                _SHARED_HTTP_CLIENT.get(constructor_url),
            )
        else:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(3.5),
                limits=httpx.Limits(max_connections=20),
            ) as client:
                d_resp, c_resp = await asyncio.gather(
                    client.get(driver_url),
                    client.get(constructor_url),
                )

            if d_resp.status_code == 200 and c_resp.status_code == 200:
                d_data = d_resp.json()
                c_data = c_resp.json()

                raw_driver_lists = (
                    d_data.get("MRData", {})
                    .get("StandingsTable", {})
                    .get("StandingsLists", [])
                )
                raw_constructor_lists = (
                    c_data.get("MRData", {})
                    .get("StandingsTable", {})
                    .get("StandingsLists", [])
                )

                drivers: List[Dict[str, Any]] = []
                if raw_driver_lists:
                    for idx, d_entry in enumerate(raw_driver_lists[0].get("DriverStandings", []), start=1):
                        driver_info = d_entry.get("Driver", {})
                        constructors = d_entry.get("Constructors", [{}])
                        team_name = constructors[0].get("name", "Unknown") if constructors else "Unknown"
                        pos_raw = d_entry.get("position")
                        pos = int(pos_raw) if pos_raw and str(pos_raw).isdigit() else idx
                        drivers.append({
                            "position": pos,
                            "code": driver_info.get("code") or driver_info.get("driverId", "")[:3].upper(),
                            "name": f"{driver_info.get('givenName', '')} {driver_info.get('familyName', '')}".strip(),
                            "nationality": driver_info.get("nationality", ""),
                            "team": team_name,
                            "points": float(d_entry.get("points", 0.0)),
                            "wins": int(d_entry.get("wins", 0)),
                        })

                constructors_list: List[Dict[str, Any]] = []
                if raw_constructor_lists:
                    for idx, c_entry in enumerate(raw_constructor_lists[0].get("ConstructorStandings", []), start=1):
                        cons_info = c_entry.get("Constructor", {})
                        pos_raw = c_entry.get("position")
                        pos = int(pos_raw) if pos_raw and str(pos_raw).isdigit() else idx
                        constructors_list.append({
                            "position": pos,
                            "name": cons_info.get("name", ""),
                            "points": float(c_entry.get("points", 0.0)),
                            "wins": int(c_entry.get("wins", 0)),
                        })

                if drivers:
                    live_payload: Dict[str, Any] = {
                        "year": year,
                        "source": "jolpica_live",
                        "drivers": drivers,
                        "constructors": constructors_list,
                    }
                    _STANDINGS_CACHE[year] = (time.monotonic() + ttl_seconds, live_payload)
                    return copy.deepcopy(live_payload)
    except Exception as exc:
        logger.warning("Jolpica live sync failed or timed out for %s: %s", year, exc)

    fallback = _load_snapshot_for_year(year)
    fallback["source"] = "offline_cache"
    _STANDINGS_CACHE[year] = (time.monotonic() + min(60.0, ttl_seconds), fallback)
    return copy.deepcopy(fallback)
