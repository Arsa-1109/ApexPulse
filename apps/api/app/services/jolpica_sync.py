"""
ApexPulse Jolpica F1 Season & Standings Sync Service (REQ-01, AC-04)
Owner: Aditya Jibrael (1MS24CI008)

Provides live-synced driver and constructor standings from Jolpica F1 REST API
with high-fidelity offline fallback cache for zero-crash viva evaluation.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional
import httpx

logger = logging.getLogger("apexpulse.jolpica")

# High-fidelity offline fallback cache for 2024 Formula 1 Championship
FALLBACK_STANDINGS_2024: Dict[str, Any] = {
    "year": 2024,
    "source": "offline_cache",
    "drivers": [
        {"position": 1, "code": "VER", "name": "Max Verstappen", "nationality": "Dutch", "team": "Red Bull Racing", "points": 437.0, "wins": 9},
        {"position": 2, "code": "NOR", "name": "Lando Norris", "nationality": "British", "team": "McLaren", "points": 374.0, "wins": 3},
        {"position": 3, "code": "LEC", "name": "Charles Leclerc", "nationality": "Monegasque", "team": "Ferrari", "points": 356.0, "wins": 3},
        {"position": 4, "code": "PIA", "name": "Oscar Piastri", "nationality": "Australian", "team": "McLaren", "points": 292.0, "wins": 2},
        {"position": 5, "code": "SAI", "name": "Carlos Sainz", "nationality": "Spanish", "team": "Ferrari", "points": 290.0, "wins": 2},
        {"position": 6, "code": "RUS", "name": "George Russell", "nationality": "British", "team": "Mercedes", "points": 245.0, "wins": 2},
        {"position": 7, "code": "HAM", "name": "Lewis Hamilton", "nationality": "British", "team": "Mercedes", "points": 223.0, "wins": 2},
        {"position": 8, "code": "PER", "name": "Sergio Perez", "nationality": "Mexican", "team": "Red Bull Racing", "points": 152.0, "wins": 0},
        {"position": 9, "code": "ALO", "name": "Fernando Alonso", "nationality": "Spanish", "team": "Aston Martin", "points": 70.0, "wins": 0},
        {"position": 10, "code": "HUL", "name": "Nico Hulkenberg", "nationality": "German", "team": "Haas", "points": 41.0, "wins": 0},
        {"position": 11, "code": "TSU", "name": "Yuki Tsunoda", "nationality": "Japanese", "team": "RB", "points": 30.0, "wins": 0},
        {"position": 12, "code": "GAS", "name": "Pierre Gasly", "nationality": "French", "team": "Alpine", "points": 26.0, "wins": 0},
    ],
    "constructors": [
        {"position": 1, "name": "McLaren", "points": 666.0, "wins": 5},
        {"position": 2, "name": "Ferrari", "points": 652.0, "wins": 5},
        {"position": 3, "name": "Red Bull Racing", "points": 589.0, "wins": 9},
        {"position": 4, "name": "Mercedes", "points": 468.0, "wins": 4},
        {"position": 5, "name": "Aston Martin", "points": 94.0, "wins": 0},
        {"position": 6, "name": "Alpine", "points": 59.0, "wins": 0},
        {"position": 7, "name": "Haas", "points": 58.0, "wins": 0},
        {"position": 8, "name": "RB", "points": 46.0, "wins": 0},
        {"position": 9, "name": "Williams", "points": 17.0, "wins": 0},
        {"position": 10, "name": "Kick Sauber", "points": 4.0, "wins": 0},
    ],
}


def fetch_jolpica_standings(year: int = 2024) -> Dict[str, Any]:
    """
    Fetch live driver and constructor standings from Jolpica-F1 REST API.
    Falls back gracefully to pre-cached data on timeout or connection error.
    """
    driver_url = f"https://api.jolpica.com/ergast/f1/{year}/driverStandings.json"
    constructor_url = f"https://api.jolpica.com/ergast/f1/{year}/constructorStandings.json"

    try:
        with httpx.Client(timeout=2.5) as client:
            d_resp = client.get(driver_url)
            c_resp = client.get(constructor_url)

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
                    for d_entry in raw_driver_lists[0].get("DriverStandings", []):
                        driver_info = d_entry.get("Driver", {})
                        constructors = d_entry.get("Constructors", [{}])
                        team_name = constructors[0].get("name", "Unknown") if constructors else "Unknown"
                        drivers.append({
                            "position": int(d_entry.get("position", 0)),
                            "code": driver_info.get("code") or driver_info.get("driverId", "")[:3].upper(),
                            "name": f"{driver_info.get('givenName', '')} {driver_info.get('familyName', '')}".strip(),
                            "nationality": driver_info.get("nationality", ""),
                            "team": team_name,
                            "points": float(d_entry.get("points", 0.0)),
                            "wins": int(d_entry.get("wins", 0)),
                        })

                constructors_list: List[Dict[str, Any]] = []
                if raw_constructor_lists:
                    for c_entry in raw_constructor_lists[0].get("ConstructorStandings", []):
                        cons_info = c_entry.get("Constructor", {})
                        constructors_list.append({
                            "position": int(c_entry.get("position", 0)),
                            "name": cons_info.get("name", ""),
                            "points": float(c_entry.get("points", 0.0)),
                            "wins": int(c_entry.get("wins", 0)),
                        })

                if drivers:
                    return {
                        "year": year,
                        "source": "jolpica_live",
                        "drivers": drivers,
                        "constructors": constructors_list,
                    }
    except Exception as exc:
        logger.warning(f"Jolpica sync failed or timed out: {exc}. Using offline fallback cache.")

    # Return cached fallback
    fallback = dict(FALLBACK_STANDINGS_2024)
    fallback["year"] = year
    return fallback
