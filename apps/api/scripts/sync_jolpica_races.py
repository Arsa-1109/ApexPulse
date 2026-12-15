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
from datetime import date
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

BASE_URL = "https://api.jolpi.ca/ergast/f1"
API_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = API_ROOT / "data" / "jolpica"
STANDINGS_SNAPSHOT_PATH = API_ROOT / "data" / "jolpica_standings_snapshot.json"
REAL_STINTS_CACHE_PATH = API_ROOT / "data" / "real_stints_cache.json"
OPENF1_BASE_URL = "https://api.openf1.org/v1"
PAGE = 100
MIN_INTERVAL_S = 0.25

OPENF1_SHORT_TO_GP: Dict[str, str] = {
    "Austin": "Austin",
    "Baku": "Baku",
    "Catalunya": "Barcelona",
    "Hungaroring": "Budapest",
    "Imola": "Imola",
    "Interlagos": "Interlagos",
    "Jeddah": "Jeddah",
    "Kuala Lumpur": "Sepang",
    "Las Vegas": "Las Vegas",
    "Lusail": "Lusail",
    "Madrid": "Madrid",
    "Madring": "Madrid",
    "Melbourne": "Melbourne",
    "Mexico City": "Mexico City",
    "Miami": "Miami",
    "Monte Carlo": "Monaco",
    "Montreal": "Montreal",
    "Monza": "Monza",
    "Sakhir": "Bahrain",
    "Sepang": "Sepang",
    "Shanghai": "Shanghai",
    "Silverstone": "Silverstone",
    "Singapore": "Singapore",
    "Spa-Francorchamps": "Spa",
    "Spielberg": "Spielberg",
    "Suzuka": "Suzuka",
    "Yas Marina Circuit": "Yas Marina",
    "Zandvoort": "Zandvoort",
}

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
    "madring": "Madrid",
    "sepang": "Sepang",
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


def sync_season(
    api: Throttled, year: int, cutoff_date: Optional[str] = None
) -> Dict[str, Any]:
    effective_cutoff = cutoff_date or date.today().isoformat()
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
        completed = bool(results) and race["date"] <= effective_cutoff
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
    print(f"  Year {year}: {len(races_out)} calendar races, {comp} completed mapped GPs (cutoff={effective_cutoff}, calls={api.calls})")
    return {"year": year, "synced_on": effective_cutoff, "source": "jolpica", "races": races_out}


def sync_standings_snapshot(api: Throttled, years: List[int]) -> Path:
    snapshot: Dict[str, Any] = {}
    if STANDINGS_SNAPSHOT_PATH.exists():
        try:
            snapshot = json.loads(STANDINGS_SNAPSHOT_PATH.read_text(encoding="utf-8"))
        except Exception:
            snapshot = {}

    for year in years:
        d_data = api.get(f"{year}/driverStandings.json", {"limit": PAGE})
        c_data = api.get(f"{year}/constructorStandings.json", {"limit": PAGE})
        d_lists = d_data.get("StandingsTable", {}).get("StandingsLists", [])
        c_lists = c_data.get("StandingsTable", {}).get("StandingsLists", [])

        rnd = int(d_lists[0].get("round", 0)) if d_lists else 0
        drivers: List[Dict[str, Any]] = []
        if d_lists:
            for idx, entry in enumerate(d_lists[0].get("DriverStandings", []), start=1):
                drv = entry.get("Driver", {})
                cons = entry.get("Constructors", [{}])
                pos_raw = entry.get("position")
                pos = int(pos_raw) if pos_raw and str(pos_raw).isdigit() else idx
                drivers.append(
                    {
                        "position": pos,
                        "code": drv.get("code") or drv.get("driverId", "")[:3].upper(),
                        "name": f"{drv.get('givenName', '')} {drv.get('familyName', '')}".strip(),
                        "nationality": drv.get("nationality", ""),
                        "team": cons[0].get("name", "Unknown") if cons else "Unknown",
                        "points": float(entry.get("points", 0.0)),
                        "wins": int(entry.get("wins", 0)),
                    }
                )

        constructors: List[Dict[str, Any]] = []
        if c_lists:
            for idx, entry in enumerate(c_lists[0].get("ConstructorStandings", []), start=1):
                cons = entry.get("Constructor", {})
                pos_raw = entry.get("position")
                pos = int(pos_raw) if pos_raw and str(pos_raw).isdigit() else idx
                constructors.append(
                    {
                        "position": pos,
                        "name": cons.get("name", ""),
                        "points": float(entry.get("points", 0.0)),
                        "wins": int(entry.get("wins", 0)),
                    }
                )

        if drivers:
            snapshot[str(year)] = {
                "year": year,
                "round": rnd,
                "source": "jolpica_live",
                "drivers": drivers,
                "constructors": constructors,
            }
            print(f"  Standings {year}: round {rnd}, {len(drivers)} drivers, {len(constructors)} constructors")

    STANDINGS_SNAPSHOT_PATH.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    return STANDINGS_SNAPSHOT_PATH


class OpenF1Client:
    def __init__(self) -> None:
        self.client = httpx.Client(timeout=30.0, headers={"User-Agent": "ApexPulse/1.0"})
        self._last = 0.0
        self.calls = 0

    def get(self, path: str, params: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        backoff = 3.0
        for _attempt in range(8):
            wait = 0.40 - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            self.calls += 1
            resp = self.client.get(f"{OPENF1_BASE_URL}/{path}", params=params)
            if resp.status_code == 429:
                print(f"  OpenF1 429 on {path}; sleeping {backoff:.0f}s")
                time.sleep(backoff)
                backoff = min(backoff * 2, 30.0)
                continue
            resp.raise_for_status()
            payload = resp.json()
            if isinstance(payload, list):
                return payload
            return []
        raise RuntimeError(f"OpenF1 gave up on {path} after repeated 429s")


def _session_stints_are_incomplete(session_obj: Optional[Dict[str, Any]]) -> bool:
    """Detect partial/truncated OpenF1 stint caches (e.g. missing Stint 1 for >= 2 drivers)."""
    if not isinstance(session_obj, dict):
        return True
    drivers = session_obj.get("drivers")
    if not isinstance(drivers, dict) or len(drivers) < 10:
        return True
    missing_first_stint = 0
    for stints in drivers.values():
        if not isinstance(stints, list) or not stints:
            missing_first_stint += 1
            continue
        ordered = sorted(stints, key=lambda s: (int(s.get("stint_number", 0)), int(s.get("start_lap", 1))))
        first = ordered[0]
        if int(first.get("stint_number", 1)) > 1 or int(first.get("start_lap", 1)) > 2:
            missing_first_stint += 1
    return missing_first_stint >= 2


def sync_real_stints_cache(
    years: List[int], force: bool = False, gps: Optional[List[str]] = None
) -> Path:
    cache: Dict[str, Any] = {
        "source": "openf1",
        "generated_on": date.today().isoformat(),
        "sessions": {},
    }
    gp_filter = {g.strip().lower() for g in gps} if gps else None
    if REAL_STINTS_CACHE_PATH.exists() and (not force or gp_filter):
        try:
            existing = json.loads(REAL_STINTS_CACHE_PATH.read_text(encoding="utf-8"))
            if isinstance(existing.get("sessions"), dict):
                cache["sessions"] = existing["sessions"]
        except Exception:
            pass

    of1 = OpenF1Client()
    for year in years:
        jolpica_path = OUT_DIR / f"{year}.json"
        if not jolpica_path.exists():
            continue
        jolpica_data = json.loads(jolpica_path.read_text(encoding="utf-8"))
        completed_races = [
            r for r in jolpica_data.get("races", [])
            if r.get("completed") and r.get("grand_prix")
            and (not gp_filter or str(r["grand_prix"]).lower() in gp_filter)
        ]

        sessions_raw = of1.get("sessions", {"session_name": "Race", "year": year})
        session_by_gp: Dict[str, Dict[str, Any]] = {}
        for sess in sessions_raw:
            short_name = str(sess.get("circuit_short_name") or "")
            gp_name = OPENF1_SHORT_TO_GP.get(short_name)
            if gp_name:
                session_by_gp[gp_name] = sess

        synced_count = 0
        for race in completed_races:
            gp_name = str(race["grand_prix"])
            cache_key = f"{year}_{gp_name}_R"
            if (
                not force
                and cache_key in cache["sessions"]
                and not _session_stints_are_incomplete(cache["sessions"][cache_key])
            ):
                continue

            sess = session_by_gp.get(gp_name)
            if not sess:
                print(f"  [stints] No OpenF1 session for {cache_key}")
                continue
            sk = sess["session_key"]

            drivers_raw = of1.get("drivers", {"session_key": sk})
            stints_raw = of1.get("stints", {"session_key": sk})

            # Map OpenF1 driver_number -> 3-letter code, cross-checking Jolpica number->code
            jolpica_num_to_code = {
                str(res.get("number")): str(res.get("code", "")).upper()
                for res in race.get("results", [])
                if res.get("number") and res.get("code")
            }
            num_to_code: Dict[int, str] = {}
            for d in drivers_raw:
                d_num = d.get("driver_number")
                if d_num is None:
                    continue
                acronym = str(d.get("name_acronym") or "").upper()
                code = jolpica_num_to_code.get(str(d_num)) or acronym
                if code and len(code) == 3:
                    num_to_code[int(d_num)] = code

            drivers_stints: Dict[str, List[Dict[str, Any]]] = {}
            compounds_seen: set[str] = set()
            for st in sorted(stints_raw, key=lambda x: (int(x.get("driver_number", 0)), int(x.get("stint_number", 0)))):
                d_num = st.get("driver_number")
                if d_num is None:
                    continue
                code = num_to_code.get(int(d_num))
                if not code:
                    continue
                lap_start = st.get("lap_start")
                lap_end = st.get("lap_end")
                comp = str(st.get("compound") or "").upper().strip()
                if lap_start is None or lap_end is None or not comp or comp == "UNKNOWN":
                    continue
                s_l = int(lap_start)
                e_l = int(lap_end)
                if e_l < s_l:
                    continue
                compounds_seen.add(comp)
                drivers_stints.setdefault(code, []).append(
                    {
                        "stint_number": int(st.get("stint_number") or len(drivers_stints.get(code, [])) + 1),
                        "compound": comp,
                        "start_lap": s_l,
                        "end_lap": e_l,
                        "tyre_age_at_start": int(st.get("tyre_age_at_start") or 0),
                    }
                )

            if drivers_stints:
                cache["sessions"][cache_key] = {
                    "year": year,
                    "grand_prix": gp_name,
                    "round": int(race.get("round", 0)),
                    "openf1_session_key": int(sk),
                    "has_wet_compounds": bool(compounds_seen & {"INTERMEDIATE", "WET"}),
                    "compounds_used": sorted(compounds_seen),
                    "drivers": drivers_stints,
                }
                synced_count += 1

        print(f"  [stints] Year {year}: synced {synced_count} sessions (openf1 calls={of1.calls})")
        # Incremental write after each year for resilience
        REAL_STINTS_CACHE_PATH.write_text(json.dumps(cache, indent=2), encoding="utf-8")

    return REAL_STINTS_CACHE_PATH


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--years", nargs="+", type=int, default=[2023, 2024, 2025, 2026])
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--cutoff-date", type=str, default=None)
    parser.add_argument("--skip-standings", action="store_true")
    parser.add_argument("--sync-stints", action="store_true")
    parser.add_argument("--stints-only", action="store_true")
    parser.add_argument("--gps", nargs="+", default=None, help="Optional Grand Prix filter for stint sync")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if not args.stints_only:
        api = Throttled()
        for year in args.years:
            path = OUT_DIR / f"{year}.json"
            if path.exists() and not args.force:
                print(f"skip {year} (exists)")
                continue
            print(f"Syncing {year} ...")
            season = sync_season(api, year, cutoff_date=args.cutoff_date)
            path.write_text(json.dumps(season, indent=2), encoding="utf-8")
            print(f"wrote {path} ({path.stat().st_size // 1024} KB)")
        if not args.skip_standings:
            sync_standings_snapshot(api, args.years)
            print(f"wrote {STANDINGS_SNAPSHOT_PATH} ({STANDINGS_SNAPSHOT_PATH.stat().st_size // 1024} KB)")
        print(f"done jolpica, {api.calls} API calls")

    if args.sync_stints or args.stints_only:
        print("Syncing real per-driver stints from OpenF1 ...")
        out_stints = sync_real_stints_cache(args.years, force=args.force, gps=args.gps)
        print(f"wrote {out_stints} ({out_stints.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
