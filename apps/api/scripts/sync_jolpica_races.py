"""
ApexPulse Jolpica Race Archive Sync

Pulls the real-world race record used as ground truth across the app:
- Season calendars (round, date, circuit) -> which races have actually been run
- Race results (entry list, team, grid, finish, status, laps, race time, fastest lap)

Output: apps/api/data/jolpica/<year>.json (one file per season, committed to the
repo so the API runs 100% offline afterwards).
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

BASE_URL = "https://api.jolpi.ca/ergast/f1"
API_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = API_ROOT / "data" / "jolpica"
PAGE = 100
MIN_INTERVAL_S = 0.25

CIRCUIT_ID_TO_GP: Dict[str, str] = {
    "monza": "Monza",
    "bahrain": "Bahrain",
    "silverstone": "Silverstone",
    "albert_park": "Melbourne",
    "suzuka": "Suzuka",
    "spa": "Spa",
    "catalunya": "Barcelona",
    "americas": "Austin",
    "monaco": "Monaco",
    "interlagos": "Interlagos",
    "red_bull_ring": "Spielberg",
    "zandvoort": "Zandvoort",
    "marina_bay": "Singapore",
    "jeddah": "Jeddah",
    "miami": "Miami",
    "imola": "Imola",
    "villeneuve": "Montreal",
    "hungaroring": "Budapest",
    "baku": "Baku",
    "rodriguez": "Mexico City",
    "vegas": "Las Vegas",
    "losail": "Lusail",
    "yas_marina": "Yas Marina",
    "shanghai": "Shanghai",
}


class Throttled:
    def __init__(self) -> None:
        self.client = httpx.Client(timeout=30.0, headers={"User-Agent": "ApexPulse/1.0"})
        self._last = 0.0
        self.calls = 0

    def get(self, path: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        backoff = 4.0
        for _attempt in range(8):
            wait = MIN_INTERVAL_S - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            self.calls += 1
            resp = self.client.get(f"{BASE_URL}/{path}", params=params)
            if resp.status_code == 429:
                print(f"  429 rate limited on {path}; sleeping {backoff:.0f}s")
                time.sleep(backoff)
                backoff = min(backoff * 2, 60.0)
                continue
            resp.raise_for_status()
            return resp.json()["MRData"]
        raise RuntimeError(f"Gave up on {path} after repeated 429s")

    def paged(self, path: str, extract) -> List[Any]:
        items: List[Any] = []
        offset = 0
        while True:
            data = self.get(path, {"limit": PAGE, "offset": offset})
            items.extend(extract(data))
            total = int(data.get("total", 0))
            offset += PAGE
            if offset >= total:
                return items


def _time_to_seconds(value: Optional[str]) -> Optional[float]:
    if not value:
        return None
    parts = value.split(":")
    try:
        secs = 0.0
        for p in parts:
            secs = secs * 60.0 + float(p)
        return round(secs, 3)
    except ValueError:
        return None


def sync_season(api: Throttled, year: int, cutoff_date: str = "2026-11-06") -> Dict[str, Any]:
    races_raw = api.get(f"{year}/races.json", {"limit": PAGE})["RaceTable"]["Races"]

    results_by_round: Dict[int, List[Dict[str, Any]]] = {}

    def _extract_results(data: Dict[str, Any]) -> List[Any]:
        return data["RaceTable"]["Races"]

    for race in api.paged(f"{year}/results.json", _extract_results):
        rnd = int(race["round"])
        for res in race.get("Results", []):
            drv = res["Driver"]
            results_by_round.setdefault(rnd, []).append(
                {
                    "driver_id": drv["driverId"],
                    "code": drv.get("code") or drv["familyName"][:3].upper(),
                    "name": f"{drv['givenName']} {drv['familyName']}",
                    "number": drv.get("permanentNumber") or res.get("number"),
                    "team": res["Constructor"]["name"],
                    "constructor_id": res["Constructor"]["constructorId"],
                    "grid": int(res.get("grid", 0) or 0),
                    "position": int(res["position"]),
                    "position_text": res.get("positionText"),
                    "status": res.get("status", "Finished"),
                    "laps": int(res.get("laps", 0) or 0),
                    "race_time_s": (int(res["Time"]["millis"]) / 1000.0)
                    if res.get("Time", {}).get("millis")
                    else None,
                    "fastest_lap_s": _time_to_seconds(
                        res.get("FastestLap", {}).get("Time", {}).get("time")
                    ),
                    "points": float(res.get("points", 0) or 0),
                }
            )

    races_out: List[Dict[str, Any]] = []
    for race in races_raw:
        rnd = int(race["round"])
        circuit_id = race["Circuit"]["circuitId"]
        gp_key = CIRCUIT_ID_TO_GP.get(circuit_id)
        results = results_by_round.get(rnd, [])
        completed = bool(results) and race["date"] <= cutoff_date
        races_out.append(
            {
                "round": rnd,
                "race_name": race["raceName"],
                "circuit_id": circuit_id,
                "grand_prix": gp_key,
                "date": race["date"],
                "completed": completed,
                "results": results,
            }
        )

    comp = sum(1 for r in races_out if r["completed"] and r["grand_prix"])
    print(f"  Year {year}: {len(races_out)} calendar races, {comp} completed mapped GPs (calls={api.calls})")
    return {"year": year, "synced_on": cutoff_date, "source": "jolpica", "races": races_out}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--years", nargs="+", type=int, default=[2023, 2024, 2025, 2026])
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    api = Throttled()
    for year in args.years:
        path = OUT_DIR / f"{year}.json"
        if path.exists() and not args.force:
            print(f"skip {year} (exists)")
            continue
        print(f"Syncing {year} ...")
        season = sync_season(api, year)
        path.write_text(json.dumps(season, indent=2), encoding="utf-8")
        print(f"wrote {path} ({path.stat().st_size // 1024} KB)")
    print(f"done, {api.calls} API calls")


if __name__ == "__main__":
    main()
