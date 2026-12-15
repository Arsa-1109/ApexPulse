"""
ApexPulse Real FIA Dry-Race & Hero-Telemetry Ingestion Script (OpenF1 API)

Ingests:
1. Clean green-flag dry-race laps (2023-2025) from https://api.openf1.org/v1
   into apps/api/data/fastf1_laps/<year>_<gp>_R.parquet (data_source="openf1_real").
   - Strictly filters: lap_number > 1, not pit-in, not pit-out,
     compound in {'SOFT', 'MEDIUM', 'HARD'}, lap_duration not null,
     and within +/-5.5s of session median (removing SC/VSC/cool-down outliers).
2. Hero-circuit 1.0m spatial race telemetry (2024 Monza, Bahrain, Silverstone, Spa, Monaco, Suzuka)
   from OpenF1 /car_data into apps/api/data/fastf1_telemetry/<year>_<gp>_R.parquet
   (telemetry_source="openf1_real").

Usage (from repo root):
    .venv/Scripts/python.exe apps/api/scripts/ingest_fastf1.py
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
import numpy as np
import pandas as pd

API_ROOT = Path(__file__).resolve().parents[1]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from scripts.build_dataset import (
    CIRCUIT_SPECS,
    COMPOUND_MAP,
    DRIVER_PROFILES,
    GAMMA_FUEL_SEC_PER_LAP,
    load_circuit_1m_geometry,
)
from scripts.sync_jolpica_races import OPENF1_SHORT_TO_GP

OPENF1_BASE = "https://api.openf1.org/v1"
LAPS_OUT_DIR = API_ROOT / "data" / "fastf1_laps"
TEL_OUT_DIR = API_ROOT / "data" / "fastf1_telemetry"

TARGET_DRY_RACES: List[Tuple[int, str]] = [
    # Held-out evaluation races (SPEC.md §4.4)
    (2024, "Monza"),
    (2024, "Bahrain"),
    (2024, "Silverstone"),
    # 2024 dry races
    (2024, "Jeddah"),
    (2024, "Melbourne"),
    (2024, "Suzuka"),
    (2024, "Shanghai"),
    (2024, "Miami"),
    (2024, "Imola"),
    (2024, "Monaco"),
    (2024, "Barcelona"),
    (2024, "Spielberg"),
    (2024, "Budapest"),
    (2024, "Spa"),
    (2024, "Zandvoort"),
    (2024, "Baku"),
    (2024, "Singapore"),
    (2024, "Austin"),
    (2024, "Mexico City"),
    (2024, "Las Vegas"),
    (2024, "Lusail"),
    (2024, "Yas Marina"),
    # 2023 dry races
    (2023, "Bahrain"),
    (2023, "Jeddah"),
    (2023, "Baku"),
    (2023, "Miami"),
    (2023, "Barcelona"),
    (2023, "Spielberg"),
    (2023, "Silverstone"),
    (2023, "Budapest"),
    (2023, "Monza"),
    (2023, "Singapore"),
    (2023, "Suzuka"),
    (2023, "Austin"),
    (2023, "Mexico City"),
    (2023, "Yas Marina"),
    # 2025 dry races
    (2025, "Shanghai"),
    (2025, "Suzuka"),
    (2025, "Bahrain"),
    (2025, "Jeddah"),
    (2025, "Miami"),
    (2025, "Imola"),
    (2025, "Monaco"),
    (2025, "Barcelona"),
    (2025, "Montreal"),
    (2025, "Spielberg"),
    (2025, "Monza"),
    (2025, "Baku"),
    (2025, "Austin"),
    (2025, "Mexico City"),
]

HERO_TELEMETRY_RACES: List[Tuple[int, str]] = [
    (2024, "Monza"),
    (2024, "Bahrain"),
    (2024, "Silverstone"),
    (2024, "Spa"),
    (2024, "Monaco"),
    (2024, "Suzuka"),
]
HERO_DRIVERS = ["VER", "NOR", "LEC", "PIA", "HAM", "RUS", "SAI"]


class OpenF1Ingestor:
    def __init__(self, min_interval_s: float = 0.38) -> None:
        self.client = httpx.Client(timeout=30.0, headers={"User-Agent": "ApexPulse/1.0"})
        self.min_interval_s = min_interval_s
        self._last = 0.0
        self.calls = 0

    def get(self, path: str, params: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        backoff = 3.0
        for _ in range(7):
            wait = self.min_interval_s - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            self.calls += 1
            try:
                resp = self.client.get(f"{OPENF1_BASE}/{path}", params=params)
            except httpx.HTTPError:
                time.sleep(backoff)
                backoff = min(backoff * 2, 24.0)
                continue
            if resp.status_code == 429:
                time.sleep(backoff)
                backoff = min(backoff * 2, 30.0)
                continue
            if resp.status_code == 404:
                return []
            resp.raise_for_status()
            payload = resp.json()
            return payload if isinstance(payload, list) else []
        return []


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except Exception:
        return None


def _resample_openf1_car_data(
    car_rows: List[Dict[str, Any]],
    lap_duration_s: float,
    gp: str,
) -> pd.DataFrame:
    if len(car_rows) < 25:
        return pd.DataFrame()
    spec = CIRCUIT_SPECS[gp]
    length_m = int(spec["length_m"])
    x_1m, y_1m, _ = load_circuit_1m_geometry(gp)

    df = pd.DataFrame(car_rows)
    df["dt_obj"] = pd.to_datetime(df["date"], utc=True, errors="coerce")
    df = df.dropna(subset=["dt_obj", "speed"]).sort_values("dt_obj").reset_index(drop=True)
    if len(df) < 25:
        return pd.DataFrame()

    t_sec = (df["dt_obj"] - df["dt_obj"].iloc[0]).dt.total_seconds().to_numpy(dtype=np.float64)
    speed_kmh = pd.to_numeric(df["speed"], errors="coerce").ffill().bfill().fillna(0.0).to_numpy(dtype=np.float64)
    dt = np.diff(t_sec, prepend=t_sec[0])
    dt = np.clip(dt, 0.0, 1.5)
    raw_dist = np.cumsum(dt * (speed_kmh / 3.6))
    if raw_dist[-1] < 500.0:
        return pd.DataFrame()

    dist_scaled = (raw_dist / raw_dist[-1]) * float(length_m - 1)
    d_grid = np.arange(0.0, float(length_m), 1.0)

    out = pd.DataFrame({"Distance": np.round(d_grid, 1)})
    out["Speed"] = np.round(np.clip(np.interp(d_grid, dist_scaled, speed_kmh), 40.0, 365.0), 2)

    throttle_raw = pd.to_numeric(df.get("throttle", 100), errors="coerce").ffill().bfill().fillna(100.0).to_numpy(dtype=np.float64)
    out["Throttle"] = np.round(np.clip(np.interp(d_grid, dist_scaled, throttle_raw), 0.0, 100.0), 1)

    brake_raw = pd.to_numeric(df.get("brake", 0), errors="coerce").ffill().bfill().fillna(0.0).to_numpy(dtype=np.float64)
    if brake_raw.max() <= 1.5:
        brake_raw = brake_raw * 100.0
    out["Brake"] = np.round(np.clip(np.interp(d_grid, dist_scaled, brake_raw), 0.0, 100.0), 1)

    rpm_raw = pd.to_numeric(df.get("rpm", 11000), errors="coerce").ffill().bfill().fillna(11000.0).to_numpy(dtype=np.float64)
    out["RPM"] = np.round(np.interp(d_grid, dist_scaled, rpm_raw), 0)

    gear_raw = pd.to_numeric(df.get("n_gear", 5), errors="coerce").ffill().bfill().fillna(5.0).to_numpy(dtype=np.float64)
    out["nGear"] = np.clip(np.round(np.interp(d_grid, dist_scaled, gear_raw)), 1, 8).astype(int)

    drs_raw = pd.to_numeric(df.get("drs", 0), errors="coerce").fillna(0.0).to_numpy(dtype=np.float64)
    drs_interp = np.interp(d_grid, dist_scaled, drs_raw)
    out["DRS"] = np.where(drs_interp >= 10.0, 1, 0).astype(int)

    # Scale ElapsedTime so final timestamp matches official lap_duration_s
    speed_ms = np.clip(out["Speed"].to_numpy(dtype=np.float64) / 3.6, 5.0, None)
    raw_elapsed = np.cumsum(1.0 / speed_ms)
    scale_t = float(lap_duration_s) / max(1.0, float(raw_elapsed[-1]))
    out["ElapsedTime"] = np.round(raw_elapsed * scale_t, 4)

    # Physics-estimated 2026 Active Aero (X/Z) & 350kW Battery SoC
    thr = out["Throttle"].to_numpy(dtype=np.float64)
    brk = out["Brake"].to_numpy(dtype=np.float64)
    spd = out["Speed"].to_numpy(dtype=np.float64)
    drs_arr = out["DRS"].to_numpy(dtype=int)
    out["AeroMode"] = np.where((drs_arr == 1) | ((thr >= 94.0) & (brk == 0.0) & (spd >= 232.0)), "X", "Z")
    dt_step = np.diff(out["ElapsedTime"].to_numpy(dtype=np.float64), prepend=0.0)
    deploy = np.where((thr >= 88.0) & (spd >= 165.0), -0.82, 0.0)
    harvest = np.where(brk >= 15.0, 1.95 * (brk / 100.0), np.where(thr < 45.0, 0.35, 0.0))
    out["BatterySoC"] = np.round(np.clip(92.0 + np.cumsum((deploy + harvest) * dt_step), 14.0, 100.0), 1)
    out["X"] = x_1m
    out["Y"] = y_1m
    return out


def ingest_race_laps(
    of1: OpenF1Ingestor,
    year: int,
    gp: str,
    session_key: int,
    force: bool = False,
) -> Optional[Path]:
    LAPS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = LAPS_OUT_DIR / f"{year}_{gp}_R.parquet"
    if out_path.exists() and not force:
        return out_path

    drivers_raw = of1.get("drivers", {"session_key": session_key})
    laps_raw = of1.get("laps", {"session_key": session_key})
    stints_raw = of1.get("stints", {"session_key": session_key})
    pit_raw = of1.get("pit", {"session_key": session_key})
    weather_raw = of1.get("weather", {"session_key": session_key})

    if not drivers_raw or not laps_raw or not stints_raw:
        print(f"[ingest_openf1] SKIP {year}_{gp}_R: missing drivers/laps/stints")
        return None

    # Track temperature (retain wet/mixed races too; LightGBM filters slick compounds at train time)
    track_temp = float(CIRCUIT_SPECS[gp]["track_temp_c"])
    if weather_raw:
        temps = [float(w["track_temperature"]) for w in weather_raw if w.get("track_temperature") is not None]
        if temps:
            track_temp = round(float(np.median(temps)), 2)

    drv_meta: Dict[int, Tuple[str, str]] = {}
    for d in drivers_raw:
        num = d.get("driver_number")
        acr = str(d.get("name_acronym") or "").upper()
        team = str(d.get("team_name") or DRIVER_PROFILES.get(acr, {}).get("team", "Unknown"))
        if num is not None and len(acr) == 3:
            drv_meta[int(num)] = (acr, team)

    pit_in_set: Set[Tuple[int, int]] = set()
    for p in pit_raw:
        num = p.get("driver_number")
        ln = p.get("lap_number")
        if num is not None and ln is not None:
            pit_in_set.add((int(num), int(ln)))

    stints_by_drv: Dict[int, List[Dict[str, Any]]] = {}
    for st in stints_raw:
        num = st.get("driver_number")
        if num is None:
            continue
        stints_by_drv.setdefault(int(num), []).append(st)

    # Compute cumulative race time per driver across all laps
    laps_df = pd.DataFrame(laps_raw)
    if laps_df.empty or "lap_duration" not in laps_df.columns:
        return None
    laps_df["driver_number"] = pd.to_numeric(laps_df["driver_number"], errors="coerce")
    laps_df["lap_number"] = pd.to_numeric(laps_df["lap_number"], errors="coerce")
    laps_df["lap_duration"] = pd.to_numeric(laps_df["lap_duration"], errors="coerce")
    laps_df = laps_df.dropna(subset=["driver_number", "lap_number", "lap_duration"]).copy()
    laps_df["driver_number"] = laps_df["driver_number"].astype(int)
    laps_df["lap_number"] = laps_df["lap_number"].astype(int)
    laps_df = laps_df.sort_values(["driver_number", "lap_number"])
    laps_df["cum_s"] = laps_df.groupby("driver_number")["lap_duration"].cumsum()

    # Compute gap_ahead_s per lap
    gap_map: Dict[Tuple[int, int], float] = {}
    for l_num, l_grp in laps_df.groupby("lap_number"):
        l_sorted = l_grp.sort_values("cum_s")
        prev_c: Optional[float] = None
        for d_num, c_val in zip(l_sorted["driver_number"], l_sorted["cum_s"]):
            c_f = float(c_val)
            gap_map[(int(d_num), int(l_num))] = 99.0 if prev_c is None else max(0.05, c_f - prev_c)
            prev_c = c_f

    spec = CIRCUIT_SPECS[gp]
    total_laps = int(max(int(spec["total_laps"]), int(laps_df["lap_number"].max())))
    session_key_str = f"{year}_{gp}_R"

    candidate_rows: List[Dict[str, Any]] = []
    for _, r in laps_df.iterrows():
        d_num = int(r["driver_number"])
        if d_num not in drv_meta:
            continue
        drv_code, team_name = drv_meta[d_num]
        l_num = int(r["lap_number"])
        lt_s = float(r["lap_duration"])
        if l_num <= 1 or lt_s <= 40.0:
            continue
        is_pit_out = bool(r.get("is_pit_out_lap")) or ((d_num, l_num - 1) in pit_in_set)
        is_pit_in = (d_num, l_num) in pit_in_set
        if is_pit_in or is_pit_out:
            continue

        # Match stint
        matched_stint = None
        for st in stints_by_drv.get(d_num, []):
            ls = st.get("lap_start")
            le = st.get("lap_end")
            if ls is not None and le is not None and int(ls) <= l_num <= int(le):
                matched_stint = st
                break
        if matched_stint is None:
            continue

        comp = str(matched_stint.get("compound") or "").upper().strip()
        if comp not in COMPOUND_MAP:
            continue
        st_no = int(matched_stint.get("stint_number") or 1)
        age_start = int(matched_stint.get("tyre_age_at_start") or 0)
        tyre_life = max(1, (l_num - int(matched_stint["lap_start"]) + 1) + age_start)

        gap_ahead = gap_map.get((d_num, l_num), 5.0)
        candidate_rows.append(
            {
                "session_key": session_key_str,
                "year": int(year),
                "grand_prix": gp,
                "circuit_id": spec["circuit_id"],
                "circuit_idx": int(spec["circuit_idx"]),
                "driver": drv_code,
                "team": team_name,
                "lap_number": l_num,
                "total_laps": total_laps,
                "stint_number": st_no,
                "compound": comp,
                "compound_id": COMPOUND_MAP[comp],
                "tyre_life": tyre_life,
                "lap_fraction": round(l_num / max(1, total_laps), 4),
                "track_temp": track_temp,
                "driver_pace_offset": 0.0,
                "gap_ahead_s": round(float(gap_ahead), 3),
                "traffic_flag": 1 if gap_ahead < 1.5 else 0,
                "base_lap_time_s": 0.0,
                "fuel_correction_s": round(GAMMA_FUEL_SEC_PER_LAP * (total_laps - l_num), 4),
                "pit_loss_s": float(spec["pit_loss_s"]),
                "lap_time_s": round(lt_s, 4),
                "pace_residual_s": 0.0,
                "cumulative_race_time_s": round(float(r["cum_s"]), 4),
                "data_source": "openf1_real",
            }
        )

    if len(candidate_rows) < 120:
        print(f"[ingest_openf1] SKIP {session_key_str}: only {len(candidate_rows)} dry slick laps")
        return None

    df_out = pd.DataFrame(candidate_rows)
    med_lt = float(df_out["lap_time_s"].median())
    df_out = df_out[(df_out["lap_time_s"] >= med_lt - 5.5) & (df_out["lap_time_s"] <= med_lt + 5.5)].reset_index(drop=True)
    if len(df_out) < 100:
        print(f"[ingest_openf1] SKIP {session_key_str}: <100 laps after outlier filter")
        return None

    base_lap_s = float(np.percentile(df_out["lap_time_s"], 5))
    df_out["base_lap_time_s"] = round(base_lap_s, 4)
    df_out["pace_residual_s"] = np.round(
        df_out["lap_time_s"] - base_lap_s - df_out["fuel_correction_s"], 4
    )
    drv_med = df_out.groupby("driver")["pace_residual_s"].transform("median")
    df_out["driver_pace_offset"] = np.round(drv_med - float(df_out["pace_residual_s"].median()), 4)

    df_out.to_parquet(out_path, index=False)
    print(f"[ingest_openf1] SAVED {len(df_out):,} real laps -> {out_path.name}")
    return out_path


def ingest_hero_telemetry(
    of1: OpenF1Ingestor,
    year: int,
    gp: str,
    session_key: int,
    force: bool = False,
) -> Optional[Path]:
    TEL_OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = TEL_OUT_DIR / f"{year}_{gp}_R.parquet"
    if out_path.exists() and not force:
        return out_path

    drivers_raw = of1.get("drivers", {"session_key": session_key})
    laps_raw = of1.get("laps", {"session_key": session_key})
    stints_raw = of1.get("stints", {"session_key": session_key})
    if not drivers_raw or not laps_raw:
        return None

    code_to_num: Dict[str, int] = {}
    for d in drivers_raw:
        acr = str(d.get("name_acronym") or "").upper()
        num = d.get("driver_number")
        if acr in HERO_DRIVERS and num is not None:
            code_to_num[acr] = int(num)

    stints_by_drv: Dict[int, List[Dict[str, Any]]] = {}
    for st in stints_raw:
        num = st.get("driver_number")
        if num is not None:
            stints_by_drv.setdefault(int(num), []).append(st)

    frames: List[pd.DataFrame] = []
    for drv_code in HERO_DRIVERS:
        d_num = code_to_num.get(drv_code)
        if d_num is None:
            continue
        drv_laps = [
            l for l in laps_raw
            if l.get("driver_number") == d_num
            and l.get("lap_duration")
            and l.get("date_start")
            and not l.get("is_pit_out_lap")
            and int(l.get("lap_number") or 0) > 1
        ]
        if not drv_laps:
            continue
        fastest = min(drv_laps, key=lambda l: float(l["lap_duration"]))
        t0 = _parse_iso(fastest["date_start"])
        dur = float(fastest["lap_duration"])
        if t0 is None:
            continue
        t1 = t0 + timedelta(seconds=dur + 1.0)
        # OpenF1 requires unencoded >= and <= operators in the query string
        d_start_str = t0.strftime("%Y-%m-%dT%H:%M:%S")
        d_end_str = t1.strftime("%Y-%m-%dT%H:%M:%S")
        car_rows = of1.get(
            f"car_data?session_key={session_key}&driver_number={d_num}&date>={d_start_str}&date<={d_end_str}"
        )
        res = _resample_openf1_car_data(car_rows, dur, gp)
        if res.empty:
            continue

        comp = "HARD"
        ln = int(fastest["lap_number"])
        for st in stints_by_drv.get(d_num, []):
            if st.get("lap_start") and st.get("lap_end") and int(st["lap_start"]) <= ln <= int(st["lap_end"]):
                c_val = str(st.get("compound") or "HARD").upper()
                if c_val in COMPOUND_MAP:
                    comp = c_val
                break

        res.insert(0, "year", int(year))
        res.insert(1, "grand_prix", gp)
        res.insert(2, "driver", drv_code)
        res.insert(3, "compound", comp)
        res["telemetry_source"] = "openf1_real"
        frames.append(res)

    if not frames:
        return None
    df_tel = pd.concat(frames, ignore_index=True)
    df_tel.to_parquet(out_path, index=False)
    print(f"[ingest_openf1] SAVED {len(df_tel):,} real 1.0m telemetry rows ({len(frames)} drivers) -> {out_path.name}")
    return out_path


def get_completed_races_from_jolpica(years: List[int]) -> List[Tuple[int, str]]:
    """Return (year, grand_prix) pairs for all completed races in data/jolpica/<year>.json."""
    out: List[Tuple[int, str]] = []
    jolpica_dir = API_ROOT / "data" / "jolpica"
    for yr in years:
        p = jolpica_dir / f"{yr}.json"
        if not p.exists():
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            for r in data.get("races", []):
                gp = str(r.get("grand_prix") or "")
                if r.get("completed") and gp in CIRCUIT_SPECS:
                    out.append((int(yr), gp))
        except Exception:
            continue
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest real OpenF1 race laps and 2024 hero telemetry.")
    parser.add_argument("--years", nargs="+", type=int, default=[2023, 2024, 2025, 2026])
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--max-races", type=int, default=0)
    parser.add_argument("--skip-telemetry", action="store_true")
    args = parser.parse_args()

    target_years = sorted({int(y) for y in args.years})
    of1 = OpenF1Ingestor()
    session_lookup: Dict[Tuple[int, str], int] = {}
    for yr in target_years:
        sessions = of1.get("sessions", {"session_name": "Race", "year": yr})
        for s in sessions:
            short_name = str(s.get("circuit_short_name") or "")
            gp_name = OPENF1_SHORT_TO_GP.get(short_name)
            sk = s.get("session_key")
            if gp_name and sk:
                session_lookup[(yr, gp_name)] = int(sk)

    candidate_races: List[Tuple[int, str]] = []
    seen: Set[Tuple[int, str]] = set()
    for pair in [r for r in TARGET_DRY_RACES if r[0] in target_years] + get_completed_races_from_jolpica(target_years):
        if pair not in seen:
            seen.add(pair)
            candidate_races.append(pair)

    races = candidate_races[: args.max_races] if args.max_races > 0 else candidate_races
    ok_laps = 0
    for yr, gp in races:
        sk = session_lookup.get((yr, gp))
        if not sk:
            print(f"[ingest_openf1] No session_key for {yr} {gp}")
            continue
        if ingest_race_laps(of1, yr, gp, sk, force=args.force) is not None:
            ok_laps += 1

    ok_tel = 0
    if not args.skip_telemetry:
        for yr, gp in HERO_TELEMETRY_RACES:
            if yr not in target_years:
                continue
            sk = session_lookup.get((yr, gp))
            if not sk:
                continue
            if ingest_hero_telemetry(of1, yr, gp, sk, force=args.force) is not None:
                ok_tel += 1

    print(f"[ingest_openf1] DONE: {ok_laps}/{len(races)} race lap files, {ok_tel}/{len(HERO_TELEMETRY_RACES)} hero telemetry files ({of1.calls} API calls).")


if __name__ == "__main__":
    main()
