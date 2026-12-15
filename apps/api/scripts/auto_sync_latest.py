"""
ApexPulse Automatic Post-Race Data Sync & Artifact Rebuild

Fetches the latest season calendar, results, and championship standings from Jolpica F1.
Whenever a newly completed Grand Prix is detected (or --force is passed):
1. Syncs OpenF1 per-driver stint compounds/ages (best-effort, non-blocking).
2. Rebuilds laps.parquet, telemetry_cache.parquet, and session_catalog.json.
3. Retrains/backtests the LightGBM P10/P50/P90 pace model and metrics.
4. Updates LATEST_RACE in apps/web/src/lib/racing.ts so the frontend default stays current.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

API_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = API_ROOT.parent.parent
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from app.ml.train_and_backtest import run_training_and_backtest
from scripts.build_dataset import build_all
from scripts.ingest_fastf1 import LAPS_OUT_DIR, OpenF1Ingestor, ingest_race_laps
from scripts.sync_jolpica_races import (
    OPENF1_SHORT_TO_GP,
    OUT_DIR,
    REAL_STINTS_CACHE_PATH,
    Throttled,
    _session_stints_are_incomplete,
    sync_real_stints_cache,
    sync_season,
    sync_standings_snapshot,
)

CATALOG_PATH = API_ROOT / "data" / "session_catalog.json"
LAPS_PATH = API_ROOT / "data" / "laps.parquet"
RACING_TS_PATH = REPO_ROOT / "apps" / "web" / "src" / "lib" / "racing.ts"


def _missing_completed_gps_in_laps(target_year: int, completed_gps: List[str]) -> List[str]:
    """Return any completed GPs for target_year that are missing from laps.parquet."""
    if not completed_gps:
        return []
    if not LAPS_PATH.exists():
        return list(completed_gps)
    try:
        import pandas as pd

        df = pd.read_parquet(LAPS_PATH, columns=["year", "grand_prix"])
        present = set(df.loc[df["year"] == target_year, "grand_prix"].astype(str).unique())
        return [gp for gp in completed_gps if gp not in present]
    except Exception:
        return list(completed_gps)


def _has_incomplete_stints_in_cache(target_year: int, completed_gps: List[str]) -> List[str]:
    """Return any completed GPs for target_year that are missing or incomplete in real_stints_cache.json."""
    if not completed_gps:
        return []
    if not REAL_STINTS_CACHE_PATH.exists():
        return list(completed_gps)
    try:
        cache = json.loads(REAL_STINTS_CACHE_PATH.read_text(encoding="utf-8"))
        sessions = cache.get("sessions", {})
        return [
            gp
            for gp in completed_gps
            if _session_stints_are_incomplete(sessions.get(f"{target_year}_{gp}_R"))
        ]
    except Exception:
        return list(completed_gps)


def _read_catalog_state() -> Tuple[Optional[Dict[str, Any]], int]:
    """Return (latest_race, completed_count_for_latest_year) from session_catalog.json."""
    if not CATALOG_PATH.exists():
        return None, 0
    try:
        data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        latest = data.get("latest_race")
        year_key = str((latest or {}).get("year") or date.today().year)
        races = data.get("seasons", {}).get(year_key, {}).get("races", [])
        completed = sum(1 for r in races if r.get("completed"))
        return latest, completed
    except Exception:
        return None, 0


def _update_frontend_latest_race(latest_race: Dict[str, Any]) -> bool:
    """Update LATEST_RACE and UPCOMING_2026_RACES in apps/web/src/lib/racing.ts from catalog."""
    if not RACING_TS_PATH.exists() or not latest_race:
        return False

    year = int(latest_race["year"])
    gp = str(latest_race["grand_prix"])
    rnd = int(latest_race["round"])
    race_date = str(latest_race.get("date") or "")
    race_name = str(latest_race.get("race_name") or f"{gp} Grand Prix")

    content = RACING_TS_PATH.read_text(encoding="utf-8")
    pattern = re.compile(
        r"export const LATEST_RACE = \{[^}]*\};",
        re.MULTILINE | re.DOTALL,
    )
    replacement = (
        "export const LATEST_RACE = {\n"
        f"  year: {year} as SeasonYear,\n"
        f'  grandPrix: "{gp}" as GrandPrixName,\n'
        f"  round: {rnd},\n"
        f'  date: "{race_date}",\n'
        f'  raceName: "{race_name}",\n'
        "};"
    )
    updated, count = pattern.subn(replacement, content, count=1)
    if count == 0:
        updated = content

    if CATALOG_PATH.exists():
        try:
            catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
            races_2026 = catalog.get("seasons", {}).get("2026", {}).get("races", [])
            upcoming = [str(r["grand_prix"]) for r in races_2026 if not r.get("completed")]
            upcoming_lines = ",\n".join(f'  "{name}"' for name in upcoming)
            upcoming_block = (
                "export const UPCOMING_2026_RACES = new Set<string>([\n"
                + (f"{upcoming_lines},\n" if upcoming_lines else "")
                + "]);"
            )
            upcoming_pat = re.compile(
                r"export const UPCOMING_2026_RACES = new Set<string>\(\[[^\]]*\]\);",
                re.MULTILINE | re.DOTALL,
            )
            updated, _ = upcoming_pat.subn(upcoming_block, updated, count=1)

            completed_count = sum(1 for r in races_2026 if r.get("completed"))
            total_count = len(races_2026)
            next_upcoming = next((r for r in races_2026 if not r.get("completed")), None)
            next_round_val = int(next_upcoming["round"]) if next_upcoming else "null"
            next_name_val = json.dumps(str(next_upcoming["race_name"])) if next_upcoming else "null"
            status_block = (
                "export const SEASON_2026_STATUS = {\n"
                f"  completed: {completed_count},\n"
                f"  total: {total_count},\n"
                f"  nextRound: {next_round_val} as number | null,\n"
                f"  nextRaceName: {next_name_val} as string | null,\n"
                "};"
            )
            status_pat = re.compile(
                r"export const SEASON_2026_STATUS = \{[^}]*\};",
                re.MULTILINE | re.DOTALL,
            )
            updated, _ = status_pat.subn(status_block, updated, count=1)
        except Exception:
            pass

    if updated == content:
        return False
    RACING_TS_PATH.write_text(updated, encoding="utf-8")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Auto-sync latest F1 race data for ApexPulse.")
    parser.add_argument("--year", type=int, default=max(2026, date.today().year))
    parser.add_argument("--force", action="store_true", help="Force full Parquet/model rebuild.")
    parser.add_argument("--skip-retrain", action="store_true", help="Skip LightGBM retraining.")
    args = parser.parse_args()

    target_year = int(args.year)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    prev_latest, prev_completed = _read_catalog_state()
    prev_round = int((prev_latest or {}).get("round") or 0) if (prev_latest or {}).get("year") == target_year else 0

    api = Throttled()
    print(f"[auto_sync] Syncing {target_year} calendar & results from Jolpica ...")
    season = sync_season(api, target_year)
    season_path = OUT_DIR / f"{target_year}.json"
    season_path.write_text(json.dumps(season, indent=2), encoding="utf-8")

    standings_years: List[int] = sorted({2023, 2024, 2025, target_year})
    sync_standings_snapshot(api, standings_years)

    completed_races = [r for r in season.get("races", []) if r.get("completed") and r.get("grand_prix")]
    new_completed = len(completed_races)
    new_latest_round = max((int(r.get("round") or 0) for r in completed_races), default=0)
    completed_gps = [str(r["grand_prix"]) for r in completed_races]
    missing_gps = _missing_completed_gps_in_laps(target_year, completed_gps)
    incomplete_stint_gps = _has_incomplete_stints_in_cache(target_year, completed_gps)

    has_new_race = (new_completed > prev_completed) or (new_latest_round > prev_round)
    if not has_new_race and not missing_gps and not incomplete_stint_gps and not args.force:
        print(
            f"SYNC_STATUS=UP_TO_DATE (year={target_year}, completed={new_completed}, latest_round={new_latest_round})"
        )
        return

    print(
        f"[auto_sync] New race data detected (completed {prev_completed}->{new_completed}, "
        f"round {prev_round}->{new_latest_round}, missing_gps={missing_gps}, "
        f"incomplete_stints={incomplete_stint_gps}, force={args.force}). Rebuilding artifacts ..."
    )

    try:
        sync_real_stints_cache([target_year], force=False)
    except Exception as exc:
        print(f"[auto_sync] Warning: OpenF1 stint sync skipped due to error: {exc}")

    # Best-effort OpenF1 real lap ingestion for any completed target_year GP missing from fastf1_laps/
    try:
        missing_lap_files = [
            gp for gp in completed_gps if not (LAPS_OUT_DIR / f"{target_year}_{gp}_R.parquet").exists()
        ]
        if missing_lap_files:
            of1 = OpenF1Ingestor()
            sessions = of1.get("sessions", {"session_name": "Race", "year": target_year})
            sk_by_gp = {
                OPENF1_SHORT_TO_GP[str(s.get("circuit_short_name") or "")]: int(s["session_key"])
                for s in sessions
                if str(s.get("circuit_short_name") or "") in OPENF1_SHORT_TO_GP and s.get("session_key")
            }
            for gp in missing_lap_files:
                sk = sk_by_gp.get(gp)
                if sk:
                    ingest_race_laps(of1, target_year, gp, sk, force=False)
    except Exception as exc:
        print(f"[auto_sync] Warning: OpenF1 lap ingestion skipped due to error: {exc}")

    build_all()

    if not args.skip_retrain:
        run_training_and_backtest()

    new_latest, _ = _read_catalog_state()
    if new_latest:
        if _update_frontend_latest_race(new_latest):
            print(f"[auto_sync] Updated LATEST_RACE in {RACING_TS_PATH}")

    print(f"SYNC_STATUS=UPDATED latest_race={new_latest}")


if __name__ == "__main__":
    main()
