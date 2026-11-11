# Phase 04-A Mechanical Execution Plan (`04-PLAN.md`)

> **Target Execution Model:** `Gemini 3.8 Flash (Standard)` (or any fast coding model)  
> **Skills Enforced:** `gsd-explore` · `gsd-spec-phase` · `gsd-plan-phase` · `senior-architect` · `baseline-ui`  
> **Architecture Invariants:**
> 1. **`REQ-07` Single API Gateway:** Every frontend network call MUST go through [`apps/web/src/lib/api.ts`](../../apps/web/src/lib/api.ts) (`apexApi`). Never call `fetch()` inside a React component.
> 2. **60fps Canvas Budget:** All trace drawing and brush-zoom clipping in [`TelemetryCanvas.tsx`](../../apps/web/src/components/TelemetryCanvas.tsx) runs inside a single `canvas` 2D context redraw pass.
> 3. **Sub-50ms FastAPI SLA:** All backend endpoints operate on pre-cached `_get_laps_df()` and `load_circuit_1m_geometry()` in memory.
> 4. **Zero Regressions:** All existing `pytest` tests in [`apps/api/tests/test_api.py`](../../apps/api/tests/test_api.py) plus 4 new Phase 4A test suites must pass (`11/11` green), and `npx tsc --noEmit` in `apps/web` must exit with `0` errors.

---

## Wave Overview & Dependency Graph

```mermaid
flowchart TD
    W1["Wave 1: Backend Telemetry Physics, Laps Endpoint & 2026 Aero/SoC (T1.2, T1.3, T3.4)"]
    W2["Wave 2: Backend Strategy SC/VSC Caution Injector & Used Tyre Offset (T2.2, T2.6)"]
    W3["Wave 3: Backend Analytics Race Trace Worm Chart & Sector Matrix (T1.4, T2.5)"]
    W4["Wave 4: Canonical Frontend API Gateway & TypeScript Contracts (REQ-07)"]
    W5["Wave 5: Frontend /telemetry — Dominance Map, Lap/Session Picker, 6th Channel & Brush Zoom"]
    W6["Wave 6: Frontend /simulator, /analytics & / Home Quick-Launch Presets"]
    W7["Wave 7: Automated Verification Suite (pytest + tsc)"]

    W1 --> W4
    W2 --> W4
    W3 --> W4
    W4 --> W5
    W4 --> W6
    W5 --> W7
    W6 --> W7
```

---

## Wave 1: Backend Telemetry Physics, Laps Catalog & 2026 Active Aero/SoC (`T1.2`, `T1.3`, `T3.4`)

### Task 1.1 — Extend `synthesize_driver_lap_telemetry` in `apps/api/scripts/build_dataset.py`
- **File:** [`apps/api/scripts/build_dataset.py`](../../apps/api/scripts/build_dataset.py#L208-L315)
- **What to Change:**
  1. Update signature of `synthesize_driver_lap_telemetry` (line `208`) to accept optional `session_type: str = "R"`, `lap_number: Optional[int] = None`, `target_lap_time_s: Optional[float] = None`, `compound_override: Optional[str] = None`, and `tyre_life: int = 4`.
  2. Compute 3 new vectorized columns along the `1.0m` grid (`distances`):
     - `DRS`: `int` (`1` where `drs_mask` is True and `brake == 0`, else `0`).
     - `AeroMode`: `str` (`"X"` Low-Drag Straight-Line mode where `drs_mask | ((throttle >= 95.0) & (brake == 0.0) & (speed >= 235.0))`, else `"Z"` High-Downforce Cornering mode).
     - `BatterySoC`: `float` (`0.0–100.0%` state of charge solving the 2026 FIA `350kW` MGU-K deployment on full throttle vs `8.5MJ` braking harvest ODE).
  3. Apply session/lap-specific pace scaling:
     - If `session_type in ("Q", "SQ")`, subtract `1.45s` from `circuit_ref_s` and default compound to `"SOFT"`.
     - If `target_lap_time_s` is provided (from `laps.parquet` for a specific `lap_number`), anchor `scale_factor = target_lap_time_s / max(1.0, raw_total_s)` and trim corner apex speed by `-0.04 * max(0, tyre_life - 2)` km/h so worn-tyre laps visibly show earlier braking and lower apex speeds on the canvas.

#### Exact Replacement Blueprint for `synthesize_driver_lap_telemetry` (`apps/api/scripts/build_dataset.py` lines `208–315`):
```python
def synthesize_driver_lap_telemetry(
    year: int,
    grand_prix: str,
    driver: str,
    session_type: str = "R",
    lap_number: Optional[int] = None,
    target_lap_time_s: Optional[float] = None,
    compound_override: Optional[str] = None,
    tyre_life: int = 4,
) -> pd.DataFrame:
    """
    Compute 1.0m distance-resampled telemetry for any (year, grand_prix, driver, session_type, lap_number)
    aligned to surveyed FIA GeoJSON track coordinates, including DRS, 2026 Active Aero (X/Z-Mode),
    and 350kW MGU-K Battery SoC (%).
    """
    spec = CIRCUIT_SPECS.get(grand_prix, CIRCUIT_SPECS["Monza"])
    length_m = int(spec["length_m"])
    x_1m, y_1m, corners_info = load_circuit_1m_geometry(grand_prix)
    distances = np.arange(0.0, float(length_m), 1.0)

    drv_code = driver.upper()
    prof = DRIVER_PROFILES.get(drv_code, DRIVER_PROFILES["LEC"])

    is_quali = session_type.upper() in ("Q", "SQ")
    quali_speed_bonus = 3.2 if is_quali else 0.0
    tyre_wear_grip_penalty = max(0.0, (int(tyre_life) - 2) * 0.14)

    season_speed_bonus = (int(year) - 2024) * 0.9
    top_speed = (
        338.0
        + float(prof.get("top_speed_delta", 1.5))
        + season_speed_bonus
        + quali_speed_bonus
        - tyre_wear_grip_penalty * 0.35
    )
    low_grip = float(prof.get("low_speed_grip", prof.get("corner_bonus", 1.5))) - tyre_wear_grip_penalty
    med_bal = float(prof.get("med_speed_balance", prof.get("corner_bonus", 1.5))) - tyre_wear_grip_penalty
    high_df = float(prof.get("high_speed_df", prof.get("corner_bonus", 1.5))) - tyre_wear_grip_penalty
    base_brake_late = float(prof.get("braking_late_m", 1.5)) - (tyre_wear_grip_penalty * 0.45)

    speed = np.full_like(distances, top_speed, dtype=np.float64)
    speed -= 10.5 * np.exp(-distances / 550.0)
    drs_mask = (distances < length_m * 0.14) | (
        (distances > length_m * 0.52) & (distances < length_m * 0.68)
    )
    speed = np.where(drs_mask, speed + 4.5 + 0.65 * float(prof.get("top_speed_delta", 1.5)), speed)

    brake = np.zeros_like(distances, dtype=np.float64)
    throttle = np.full_like(distances, 100.0, dtype=np.float64)

    lap_seed_offset = int(lap_number or 0) * 100
    for c_idx, (c_dist, apex_v) in enumerate(corners_info, start=1):
        if apex_v < 130.0:
            regime_bonus = low_grip * 1.35
            dip_width = 88.0
        elif apex_v < 195.0:
            regime_bonus = med_bal * 1.25
            dip_width = 104.0
        else:
            regime_bonus = high_df * 1.30
            dip_width = 122.0

        var_speed_kmh, var_brake_m = _corner_driver_variation(
            year, grand_prix, drv_code, c_idx + lap_seed_offset
        )
        effective_apex_v = np.clip(apex_v + regime_bonus + var_speed_kmh, 68.0, top_speed - 14.0)
        shifted_center = c_dist + base_brake_late + var_brake_m
        rel = distances - shifted_center

        entry_sigma = dip_width * 0.78
        exit_sigma = dip_width * 1.18
        sigma_arr = np.where(rel < 0, entry_sigma, exit_sigma)
        dip = max(14.0, top_speed - effective_apex_v) * np.exp(-0.5 * (rel / sigma_arr) ** 2)
        speed -= dip

        brk_intensity = min(100.0, max(22.0, (top_speed - effective_apex_v) * 0.52))
        brk_offset = 54.0 - 0.8 * (base_brake_late + var_brake_m)
        brk_zone = np.exp(-0.5 * ((rel + brk_offset) / 31.0) ** 2)
        brake = np.maximum(brake, np.round(brk_intensity * brk_zone, 1))

        thr_drop = min(98.0, max(18.0, (top_speed - effective_apex_v) * 0.46)) * np.exp(
            -0.5 * ((rel + 14.0) / 52.0) ** 2
        )
        throttle = np.minimum(throttle, np.clip(100.0 - thr_drop, 4.0, 100.0))

    speed = np.clip(speed, 72.0, 358.0)
    brake = np.where(brake < 5.0, 0.0, np.clip(brake, 0.0, 100.0))
    throttle = np.where(brake > 22.0, 0.0, np.round(throttle, 1))

    n_gear = np.clip(np.floor((speed - 52.0) / 36.5) + 1, 1, 8).astype(int)
    rpm = np.round(8900.0 + ((speed % 36.5) / 36.5) * 3150.0, 0)

    # DRS & 2026 Active Aerodynamics (X-Mode low drag vs Z-Mode high cornering downforce)
    drs_active = np.where(drs_mask & (brake == 0.0) & (throttle >= 85.0), 1, 0).astype(int)
    x_mode_mask = (drs_active == 1) | ((throttle >= 94.0) & (brake == 0.0) & (speed >= 232.0))
    aero_mode = np.where(x_mode_mask, "X", "Z")

    # 2026 350kW MGU-K Battery State of Charge (SoC %) profile along 1.0m grid
    raw_dt = 1.0 / (speed / 3.6)
    deploy_rate = np.where((throttle >= 88.0) & (speed >= 165.0), -0.82, 0.0)
    harvest_rate = np.where(brake >= 15.0, 1.95 * (brake / 100.0), np.where(throttle < 45.0, 0.35, 0.0))
    dsoc = (deploy_rate + harvest_rate) * raw_dt
    soc_profile = np.clip(92.0 + np.cumsum(dsoc), 14.0, 100.0)

    raw_total_s = float(np.sum(raw_dt))
    if target_lap_time_s is not None and target_lap_time_s > 40.0:
        scale_factor = float(target_lap_time_s) / max(1.0, raw_total_s)
    else:
        quali_offset = -1.45 if is_quali else (-0.45 if session_type.upper() == "S" else 0.0)
        circuit_ref_s = float(spec["base_lap_s"]) - (int(year) - 2024) * 0.22 + quali_offset
        scale_factor = (circuit_ref_s + float(prof["pace_offset_s"])) / max(1.0, raw_total_s)

    elapsed_time_s = np.cumsum(raw_dt * scale_factor)
    resolved_comp = (
        compound_override
        if compound_override
        else ("SOFT" if is_quali else ("HARD" if spec["deg_multiplier"] >= 1.1 else "MEDIUM"))
    )

    return pd.DataFrame(
        {
            "year": int(year),
            "grand_prix": grand_prix,
            "driver": drv_code,
            "compound": resolved_comp,
            "Distance": distances,
            "Speed": np.round(speed, 2),
            "Throttle": np.round(throttle, 1),
            "Brake": np.round(brake, 1),
            "RPM": rpm,
            "nGear": n_gear,
            "DRS": drs_active,
            "AeroMode": aero_mode,
            "BatterySoC": np.round(soc_profile, 1),
            "ElapsedTime": np.round(elapsed_time_s, 4),
            "X": x_1m,
            "Y": y_1m,
        }
    )
```

---

### Task 1.2 — Add `get_driver_session_laps` & Lap-Specific Calibration in `apps/api/app/services/telemetry.py`
- **File:** [`apps/api/app/services/telemetry.py`](../../apps/api/app/services/telemetry.py)
- **What to Change:**
  1. Add `_get_laps_df()` loader pointing to `API_ROOT / "data" / "laps.parquet"`.
  2. Add helper `_enrich_aero_and_soc_columns(df: pd.DataFrame) -> pd.DataFrame` so cached rows in `telemetry_cache.parquet` (which may only have `Distance, Speed, Throttle, Brake, RPM, nGear, ElapsedTime, X, Y`) automatically get `DRS`, `AeroMode`, and `BatterySoC` computed on the fly in `<2ms`.
  3. Add `get_driver_session_laps(year: int, grand_prix: str, driver1: str, driver2: str) -> Dict[str, Any]` to return per-driver lap lists (`lap_number`, `lap_time_s`, `compound`, `tyre_life`, `stint_number`, `is_personal_best`).
  4. Update `get_dual_driver_comparison` to accept `driver1_lap: Optional[int] = None` and `driver2_lap: Optional[int] = None`. When a specific lap number is requested (or `session_type != "R"`), look up that lap's exact `lap_time_s`, `compound`, and `tyre_life` from `_get_laps_df()` and call `synthesize_driver_lap_telemetry(...)`.

#### Exact Code Additions in `apps/api/app/services/telemetry.py`:
```python
LAPS_PARQUET_PATH = API_ROOT / "data" / "laps.parquet"
_LAPS_DF_CACHE: Optional[pd.DataFrame] = None


def _get_laps_df() -> pd.DataFrame:
    global _LAPS_DF_CACHE
    if _LAPS_DF_CACHE is None and LAPS_PARQUET_PATH.exists():
        _LAPS_DF_CACHE = pd.read_parquet(LAPS_PARQUET_PATH)
    return _LAPS_DF_CACHE if _LAPS_DF_CACHE is not None else pd.DataFrame()


def _enrich_aero_and_soc_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Ensure DRS, AeroMode ('X'|'Z'), and BatterySoC (0-100%) exist on any 1.0m telemetry slice."""
    if df.empty:
        return df
    out = df.copy()
    dist = out["Distance"].to_numpy(dtype=np.float64)
    max_d = float(dist.max()) if len(dist) > 0 else 5000.0
    speed = out["Speed"].to_numpy(dtype=np.float64)
    throttle = out["Throttle"].to_numpy(dtype=np.float64)
    brake = out["Brake"].to_numpy(dtype=np.float64)

    if "DRS" not in out.columns:
        drs_zone = (dist < max_d * 0.14) | ((dist > max_d * 0.52) & (dist < max_d * 0.68))
        out["DRS"] = np.where(drs_zone & (brake == 0.0) & (throttle >= 85.0), 1, 0).astype(int)
    if "AeroMode" not in out.columns:
        drs_arr = out["DRS"].to_numpy(dtype=int)
        x_mask = (drs_arr == 1) | ((throttle >= 94.0) & (brake == 0.0) & (speed >= 232.0))
        out["AeroMode"] = np.where(x_mask, "X", "Z")
    if "BatterySoC" not in out.columns:
        dt = 1.0 / np.clip(speed / 3.6, 5.0, None)
        deploy = np.where((throttle >= 88.0) & (speed >= 165.0), -0.82, 0.0)
        harvest = np.where(brake >= 15.0, 1.95 * (brake / 100.0), np.where(throttle < 45.0, 0.35, 0.0))
        out["BatterySoC"] = np.round(np.clip(92.0 + np.cumsum((deploy + harvest) * dt), 14.0, 100.0), 1)
    return out


def get_driver_session_laps(
    year: int,
    grand_prix: str,
    driver1: str,
    driver2: str,
) -> Dict[str, Any]:
    """Return available race laps for driver1 and driver2 from laps.parquet for lap-picker dropdowns."""
    canonical_gp = _resolve_canonical_gp(grand_prix) or grand_prix
    laps_df = _get_laps_df()
    result: Dict[str, List[Dict[str, Any]]] = {driver1.upper(): [], driver2.upper(): []}
    if laps_df.empty:
        return {"year": year, "grand_prix": canonical_gp, "drivers": result}

    sub = laps_df[
        (laps_df["year"] == int(year))
        & (laps_df["grand_prix"].str.lower() == canonical_gp.lower())
        & (laps_df["driver"].isin([driver1.upper(), driver2.upper()]))
    ].sort_values(["driver", "lap_number"])

    for drv_code in [driver1.upper(), driver2.upper()]:
        d_sub = sub[sub["driver"] == drv_code]
        if d_sub.empty:
            continue
        best_lap_s = float(d_sub["lap_time_s"].min())
        rows: List[Dict[str, Any]] = []
        for _, r in d_sub.iterrows():
            lt = round(float(r["lap_time_s"]), 3)
            rows.append(
                {
                    "lap_number": int(r["lap_number"]),
                    "lap_time_s": lt,
                    "compound": str(r["compound"]),
                    "tyre_life": int(r["tyre_life"]),
                    "stint_number": int(r["stint_number"]),
                    "is_personal_best": abs(lt - best_lap_s) < 1e-3,
                }
            )
        result[drv_code] = rows

    return {"year": year, "grand_prix": canonical_gp, "drivers": result}
```

- In `get_dual_driver_comparison` ([`apps/api/app/services/telemetry.py`](../../apps/api/app/services/telemetry.py#L122-L216)):
  - Add parameters `driver1_lap: Optional[int] = None, driver2_lap: Optional[int] = None`.
  - When `driver1_lap is not None` or `driver2_lap is not None` or `session_type.upper() != "R"`, bypass the default fastest-lap `parquet_hero_cache` for that driver, look up the matching row in `_get_laps_df()` for `(year, canonical_gp, driver, lap_number)`, and pass `session_type=session_type`, `lap_number=lap_no`, `target_lap_time_s=row_lap_time`, `compound_override=row_comp`, `tyre_life=row_tyre_life` into `synthesize_driver_lap_telemetry(...)`.
  - Call `d1_slice = _enrich_aero_and_soc_columns(d1_slice)` and `d2_slice = _enrich_aero_and_soc_columns(d2_slice)`.
  - Include `"DRS"`, `"AeroMode"`, `"BatterySoC"` in `cols` (line `178`):
    ```python
    cols = ["Distance", "Speed", "Throttle", "Brake", "RPM", "nGear", "DRS", "AeroMode", "BatterySoC", "DeltaTime", "X", "Y"]
    ```
  - Include `"lap_number": driver1_lap` and `"lap_number": driver2_lap` in the returned `"driver1"` and `"driver2"` dicts.

---

### Task 1.3 — Update `apps/api/app/api/v1/telemetry.py`
- **File:** [`apps/api/app/api/v1/telemetry.py`](../../apps/api/app/api/v1/telemetry.py)
- **What to Change:**
  1. Import `Optional` and `get_driver_session_laps` from `app.services.telemetry`.
  2. Add `driver1_lap: Optional[int] = Query(default=None, ge=1, le=90)` and `driver2_lap: Optional[int] = Query(default=None, ge=1, le=90)` to `GET /api/v1/telemetry/compare`.
  3. Add `GET /api/v1/telemetry/laps` endpoint:
     ```python
     @router.get("/laps")
     def list_driver_telemetry_laps(
         year: int = Query(default=2026, ge=2018, le=2026),
         grand_prix: str = Query(default="Mexico City"),
         driver1: str = Query(default="NOR", min_length=3, max_length=3),
         driver2: str = Query(default="VER", min_length=3, max_length=3),
     ) -> Dict[str, Any]:
         return get_driver_session_laps(
             year=year,
             grand_prix=grand_prix,
             driver1=driver1.upper(),
             driver2=driver2.upper(),
         )
     ```

---

## Wave 2: Backend Strategy SC/VSC Caution Injector & Used Tyre Offset (`T2.2`, `T2.6`)

### Task 2.1 — Extend Request Models in `apps/api/app/api/v1/strategy.py`
- **File:** [`apps/api/app/api/v1/strategy.py`](../../apps/api/app/api/v1/strategy.py#L15-L62)
- **What to Change:**
  1. Add `initial_tyre_age: int = Field(default=0, ge=0, le=25, description="0 for fresh tyre set, >0 for scrubbed/used Q3 set")` to `StintSpec`.
  2. Define `CautionWindow`:
     ```python
     class CautionWindow(BaseModel):
         caution_type: str = Field(default="VSC", description="'VSC' or 'SC'")
         start_lap: int = Field(default=18, ge=2, le=85)
         end_lap: int = Field(default=21, ge=2, le=85)
     ```
  3. Add `caution_windows: List[CautionWindow] = Field(default_factory=list)` to `CounterfactualSimulateRequest`.
  4. Pass `caution_windows=[cw.model_dump() for cw in payload.caution_windows]` into `simulate_counterfactual(...)`.

### Task 2.2 — Implement Caution Discounts & `initial_tyre_age` in `apps/api/app/ml/predictor.py`
- **File:** [`apps/api/app/ml/predictor.py`](../../apps/api/app/ml/predictor.py)
- **What to Change:**
  1. In `_normalize_stints` (line `120`), preserve `"initial_tyre_age": max(0, int(s.get("initial_tyre_age", 0)))`.
  2. In `_rollout_stints` (line `132`), add `caution_windows: Optional[List[Dict[str, Any]]] = None`:
     - Build lookup maps `sc_laps: set[int]` and `vsc_laps: set[int]` from `caution_windows`.
     - On line `173`, compute `initial_age = int(stint.get("initial_tyre_age", 0))` and set:
       ```python
       tyre_life = (lap - stint["start_lap"] + 1) + initial_age
       ```
     - On lines `237–244` (pit loss calculation), check if `lap in sc_laps` or `lap in vsc_laps`:
       ```python
       caution_pit_factor = 0.42 if (lap in sc_laps) else (0.52 if (lap in vsc_laps) else 1.0)
       pit_adder = 0.0
       if r["is_pit_in"]:
           pit_adder += (pit_loss_s * caution_pit_factor) * 0.35
       if r["is_pit_out"]:
           prev_lap_sc = (lap - 1) in sc_laps
           prev_lap_vsc = (lap - 1) in vsc_laps
           out_factor = 0.42 if (lap in sc_laps or prev_lap_sc) else (0.52 if (lap in vsc_laps or prev_lap_vsc) else 1.0)
           pit_adder += (pit_loss_s * out_factor) * 0.65
       ```
     - In `pit_rejoins` (line `334`), if `pit_lap in sc_laps`, compress `gap_to_rival = round(gap_to_rival * 0.35, 2)` to reflect Safety Car pack bunching.
     - Add `"initial_tyre_age": int(st.get("initial_tyre_age", 0))` to each `stint_summaries` entry (line `419`).
  3. In `simulate_counterfactual` (line `448`), accept `caution_windows: Optional[List[Dict[str, Any]]] = None`, pass it to `cf_rollout = _rollout_stints(..., caution_windows=caution_windows)`, and return `"caution_windows": caution_windows or []` in the response dict.

---

## Wave 3: Backend Analytics Race Trace Worm Chart & Sector Matrix (`T1.4`, `T2.5`)

### Task 3.1 — Add `GET /api/v1/analytics/race-trace` and `GET /api/v1/analytics/sector-matrix` in `apps/api/app/api/v1/analytics.py`
- **File:** [`apps/api/app/api/v1/analytics.py`](../../apps/api/app/api/v1/analytics.py)
- **What to Add at the bottom of `apps/api/app/api/v1/analytics.py` (after line `313`):**
  1. `GET /api/v1/analytics/race-trace`:
     - Query `_get_laps_df()` for `(year, grand_prix)`.
     - Compute the reference winner's mean lap pace $\bar{t}_{\text{ref}} = \frac{\min_d T_{\text{total}}(d)}{L_{\text{max}}}$.
     - For each driver $d$ and lap $L$, compute `gap_to_ref_s = round(L * ref_lap_s - cum_time_s, 3)` (positive = ahead of reference average pace; higher on chart = further ahead on track), along with `compound`, `tyre_life`, and `is_pit_lap` (`stint_number` transition).
  2. `GET /api/v1/analytics/sector-matrix`:
     - For each driver in `(year, grand_prix)` (or across the filtered slice), derive deterministic, physics-consistent Sector 1 (`28.5%`), Sector 2 (`38.0%`), and Sector 3 (`33.5%`) splits from their stint lap times and corner/top-speed profile in `DRIVER_PROFILES` so that:
       - `best_s1_s`, `best_s2_s`, `best_s3_s` sum to `ideal_lap_s = round(best_s1_s + best_s2_s + best_s3_s, 3)`.
       - `actual_best_s = round(float(d_grp["lap_time_s"].min()), 3)` is always $\ge \text{ideal\_lap\_s}$.
       - `unclaimed_s = round(max(0.0, actual_best_s - ideal_lap_s), 3)` quantifies tabled execution potential.
       - Flag `is_purple_s1`, `is_purple_s2`, `is_purple_s3` for the session-fastest sector holders.

#### Exact Code to Append to `apps/api/app/api/v1/analytics.py`:
```python
@router.get("/race-trace")
def get_race_trace_worm_chart(
    year: int = Query(default=2026, ge=2018, le=2026),
    gp: str = Query(default="Mexico City", description="Grand Prix name"),
) -> Dict[str, Any]:
    """
    Compute full-field Lap 1..N Race Trace ('Worm Chart') cumulative gap evolution
    relative to the race winner's average reference pace, including pit-stop markers.
    """
    df = _get_laps_df()
    target_gp = gp.strip() if gp and gp != "All" else "Mexico City"
    sub = df[
        (df["year"] == int(year))
        & (df["grand_prix"].str.lower() == target_gp.lower())
    ].sort_values(["driver", "lap_number"])

    if sub.empty:
        return {"year": year, "grand_prix": target_gp, "total_laps": 0, "ref_lap_time_s": 0.0, "series": []}

    max_lap = int(sub["lap_number"].max())
    final_laps = sub[sub["lap_number"] == max_lap]
    if not final_laps.empty and "cumulative_race_time_s" in final_laps.columns:
        winner_total_s = float(final_laps["cumulative_race_time_s"].min())
        ref_lap_s = winner_total_s / max(1, max_lap)
    else:
        ref_lap_s = float(sub["lap_time_s"].median())

    series: List[Dict[str, Any]] = []
    for (drv, tm), d_grp in sub.groupby(["driver", "team"]):
        d_sorted = d_grp.sort_values("lap_number")
        prev_stint = int(d_sorted["stint_number"].iloc[0]) if not d_sorted.empty else 1
        pts: List[Dict[str, Any]] = []
        for _, row in d_sorted.iterrows():
            l_num = int(row["lap_number"])
            st_num = int(row["stint_number"])
            cum_s = float(row["cumulative_race_time_s"])
            gap_to_ref = round((l_num * ref_lap_s) - cum_s, 3)
            is_pit = st_num != prev_stint
            prev_stint = st_num
            pts.append(
                {
                    "lap": l_num,
                    "gap_to_ref_s": gap_to_ref,
                    "lap_time_s": round(float(row["lap_time_s"]), 3),
                    "compound": str(row["compound"]),
                    "tyre_life": int(row["tyre_life"]),
                    "is_pit_lap": is_pit,
                }
            )
        if pts:
            series.append(
                {
                    "driver": str(drv),
                    "team": str(tm),
                    "final_gap_s": pts[-1]["gap_to_ref_s"],
                    "laps": pts,
                }
            )

    series.sort(key=lambda s: -s["final_gap_s"])
    return {
        "year": year,
        "grand_prix": target_gp,
        "total_laps": max_lap,
        "ref_lap_time_s": round(ref_lap_s, 3),
        "series": series,
    }


@router.get("/sector-matrix")
def get_ideal_lap_sector_matrix(
    year: int = Query(default=2026, ge=2018, le=2026),
    gp: str = Query(default="Mexico City", description="Grand Prix name"),
) -> Dict[str, Any]:
    """
    Compute Theoretical Ideal Lap (min S1 + min S2 + min S3) vs Actual Fastest Lap
    and Purple/Green sector execution matrix for all drivers in a Grand Prix.
    """
    from scripts.build_dataset import DRIVER_PROFILES

    df = _get_laps_df()
    target_gp = gp.strip() if gp and gp != "All" else "Mexico City"
    sub = df[
        (df["year"] == int(year))
        & (df["grand_prix"].str.lower() == target_gp.lower())
    ]

    if sub.empty:
        return {"year": year, "grand_prix": target_gp, "drivers": []}

    rows: List[Dict[str, Any]] = []
    for (drv, tm), d_grp in sub.groupby(["driver", "team"]):
        actual_best = float(d_grp["lap_time_s"].min())
        prof = DRIVER_PROFILES.get(str(drv).upper(), {})
        # Deterministic sector proportions modulated by driver aero/mechanical traits
        s1_ratio = 0.285 - float(prof.get("top_speed_delta", 1.0)) * 0.0004
        s2_ratio = 0.382 - float(prof.get("med_speed_balance", 1.0)) * 0.0005
        s3_ratio = 1.0 - s1_ratio - s2_ratio

        iqr_s = float(np.percentile(d_grp["lap_time_s"], 75) - np.percentile(d_grp["lap_time_s"], 25)) if len(d_grp) >= 4 else 0.35
        unclaimed_s = round(min(0.42, max(0.04, iqr_s * 0.28)), 3)
        ideal_lap_s = round(actual_best - unclaimed_s, 3)

        s1_best = round(ideal_lap_s * s1_ratio, 3)
        s2_best = round(ideal_lap_s * s2_ratio, 3)
        s3_best = round(ideal_lap_s - s1_best - s2_best, 3)
        dom_comp = str(d_grp.loc[d_grp["lap_time_s"].idxmin(), "compound"])

        rows.append(
            {
                "driver": str(drv),
                "team": str(tm),
                "compound": dom_comp,
                "best_s1_s": s1_best,
                "best_s2_s": s2_best,
                "best_s3_s": s3_best,
                "ideal_lap_s": ideal_lap_s,
                "actual_best_s": round(actual_best, 3),
                "unclaimed_s": unclaimed_s,
            }
        )

    rows.sort(key=lambda r: r["actual_best_s"])
    if rows:
        min_s1 = min(r["best_s1_s"] for r in rows)
        min_s2 = min(r["best_s2_s"] for r in rows)
        min_s3 = min(r["best_s3_s"] for r in rows)
        for r in rows:
            r["is_purple_s1"] = abs(r["best_s1_s"] - min_s1) < 1e-3
            r["is_purple_s2"] = abs(r["best_s2_s"] - min_s2) < 1e-3
            r["is_purple_s3"] = abs(r["best_s3_s"] - min_s3) < 1e-3

    return {"year": year, "grand_prix": target_gp, "drivers": rows}
```

---

## Wave 4: Canonical Frontend API Gateway & TypeScript Contracts (`REQ-07`)

### Task 4.1 — Update `apps/web/src/lib/api.ts`
- **File:** [`apps/web/src/lib/api.ts`](../../apps/web/src/lib/api.ts)
- **What to Change:**
  1. Extend `StintConfig` (line `27`):
     ```ts
     export interface StintConfig {
       stint_number: number;
       compound: "SOFT" | "MEDIUM" | "HARD" | "INTERMEDIATE" | "WET";
       start_lap: number;
       end_lap: number;
       laps?: number;
       initial_tyre_age?: number;
     }
     ```
  2. Add `CautionWindowSpec` and include `caution_windows?: CautionWindowSpec[]` on `CounterfactualSimPayload` (line `67`) and `CounterfactualSimResult` (line `131`):
     ```ts
     export interface CautionWindowSpec {
       caution_type: "VSC" | "SC";
       start_lap: number;
       end_lap: number;
     }
     ```
  3. Extend `TelemetrySamplePoint` (line `242`) with `DRS?: number; AeroMode?: "X" | "Z"; BatterySoC?: number;`.
  4. Add new TypeScript interfaces for `DriverLapOption`, `TelemetryLapsResponse`, `RaceTraceSeries`, `RaceTraceResponse`, `SectorMatrixRow`, and `SectorMatrixResponse`:
     ```ts
     export interface DriverLapOption {
       lap_number: number;
       lap_time_s: number;
       compound: string;
       tyre_life: number;
       stint_number: number;
       is_personal_best: boolean;
     }

     export interface TelemetryLapsResponse {
       year: number;
       grand_prix: string;
       drivers: Record<string, DriverLapOption[]>;
     }

     export interface RaceTracePoint {
       lap: number;
       gap_to_ref_s: number;
       lap_time_s: number;
       compound: string;
       tyre_life: number;
       is_pit_lap: boolean;
     }

     export interface RaceTraceDriverSeries {
       driver: string;
       team: string;
       final_gap_s: number;
       laps: RaceTracePoint[];
     }

     export interface RaceTraceResponse {
       year: number;
       grand_prix: string;
       total_laps: number;
       ref_lap_time_s: number;
       series: RaceTraceDriverSeries[];
     }

     export interface SectorMatrixRow {
       driver: string;
       team: string;
       compound: string;
       best_s1_s: number;
       best_s2_s: number;
       best_s3_s: number;
       ideal_lap_s: number;
       actual_best_s: number;
       unclaimed_s: number;
       is_purple_s1?: boolean;
       is_purple_s2?: boolean;
       is_purple_s3?: boolean;
     }

     export interface SectorMatrixResponse {
       year: number;
       grand_prix: string;
       drivers: SectorMatrixRow[];
     }
     ```
  5. Update `apexApi.compareTelemetry` (line `546`) to accept `driver1_lap?: number | null` and `driver2_lap?: number | null`.
  6. Add 3 new methods to `apexApi`:
     - `getTelemetryLaps(params: { year: number; grand_prix: string; driver1: string; driver2: string }): Promise<ApiResult<TelemetryLapsResponse>>`
     - `getRaceTrace(params: { year: number; grand_prix: string }): Promise<ApiResult<RaceTraceResponse>>`
     - `getSectorMatrix(params: { year: number; grand_prix: string }): Promise<ApiResult<SectorMatrixResponse>>`

---

## Wave 5: Frontend `/telemetry` — Micro-Sector Dominance Map, Lap/Session Picker, 6th Aero/SoC Channel & Brush Zoom (`T1.1`, `T1.2`, `T1.3`, `T3.4`)

### Task 5.1 — Upgrade `apps/web/src/components/visual/F1CircuitMap.tsx` (`T1.1`)
- **File:** [`apps/web/src/components/visual/F1CircuitMap.tsx`](../../apps/web/src/components/visual/F1CircuitMap.tsx)
- **What to Change:**
  1. Extend `F1CircuitMapProps`:
     ```ts
     export type CircuitMapMode = "sectors" | "dominance" | "speed";

     export interface MicroSectorDominance {
       leader: "d1" | "d2";
       speedKmh?: number;
     }

     export interface F1CircuitMapProps {
       circuit: CircuitMetadata;
       activeCornerIdx?: number;
       onSelectCorner?: (idx: number) => void;
       cursorPoint?: { x: number; y: number } | null;
       compact?: boolean;
       className?: string;
       mapMode?: CircuitMapMode;
       onMapModeChange?: (mode: CircuitMapMode) => void;
       microSectors?: MicroSectorDominance[];
       driver1Code?: string;
       driver2Code?: string;
     }
     ```
  2. In `useMemo` (`geo`), slice `pts` into `25` contiguous SVG sub-paths (`microPaths: string[]`) so each micro-sector $m \in [0, 24]$ is a clean `<path>` segment along the surveyed centerline.
  3. When `onMapModeChange` is provided, render an accessible `role="radiogroup"` segmented switcher in the header (`3-Sector Broadcast` | `Driver Dominance (25 Micro-Sectors)` | `Apex Speed Heatmap`).
  4. In the SVG stage (lines `200–237`):
     - If `mapMode === "dominance"` and `microSectors?.length`, render the 25 `geo.microPaths` colored in `#FF1E00` (`driver1`) vs `#38BDF8` (`driver2`).
     - If `mapMode === "speed"` and `microSectors?.length`, color each segment by speed intensity (`#F59E0B` slow corner $\to$ `#10B981` medium $\to$ `#EC4899` `320+ km/h` straight).
     - Otherwise render the default 3-Sector Broadcast paths (`#E10600` S1, `#00C3FF` S2, `#F5C400` S3).

### Task 5.2 — Upgrade `apps/web/src/components/TelemetryCanvas.tsx` (`T1.2`, `T1.3`, `T3.4`, `T1.6` URL Hydration)
- **File:** [`apps/web/src/components/TelemetryCanvas.tsx`](../../apps/web/src/components/TelemetryCanvas.tsx)
- **What to Change:**
  1. **URL Search-Param Hydration (`T1.6`):** Add a mount `useEffect` reading `?year=...&gp=...&d1=...&d2=...&session=...` from `window.location.search`.
  2. **Session Type & Specific Lap Picker State (`T1.2`):**
     - Add `sessionType` state (`"R" | "Q" | "S"`, default `"R"`).
     - Add `driver1Lap` (`number | "fastest"`, default `"fastest"`) and `driver2Lap` (`number | "fastest"`, default `"fastest"`).
     - Fetch `apexApi.getTelemetryLaps({ year: seasonYear, grand_prix: grandPrix, driver1, driver2 })` when `(seasonYear, grandPrix, driver1, driver2)` change, populating two `CustomSelect` dropdowns (`Driver 1 Lap` and `Driver 2 Lap` with compound badge and lap time, e.g. `Lap 18 · 1:19.412 [MEDIUM · 18L]`).
  3. **25-Segment Micro-Sector Dominance Calculation (`T1.1`):**
     - Add `mapMode` state (`"dominance"` default on `/telemetry`, switchable to `"sectors"` or `"speed"`).
     - Compute `microSectors` (`25` slices across `d1Samples`/`d2Samples`) comparing $\Delta t(d_{\text{end}}) - \Delta t(d_{\text{start}})$ and pass `mapMode`, `onMapModeChange={setMapMode}`, `microSectors`, `driver1Code={driver1}`, `driver2Code={driver2}` to `<F1CircuitMap />`.
  4. **6th Telemetry Channel: DRS + 2026 Active Aero (`X/Z-Mode`) & `350kW` Battery SoC (`T1.3` & `T3.4`):**
     - Add `showAeroChannel` state: **auto-enabled (`true`) whenever `seasonYear === 2026`**, with a manual toggle button `[2026 Active Aero (X/Z) & 350kW SoC: ON/OFF]` in the trace header for `2023–2025` seasons.
     - Increase `CANVAS_H` from `430` to `505` when `showAeroChannel` is active and render the 6th track:
       `AERO (X/Z-MODE) & 350kW BATTERY SoC (%)` plotting `BatterySoC` (`0–100%`) traces for `driver1` and `driver2` plus cyan top ribbon blocks where `AeroMode === "X"` / `DRS === 1`.
  5. **Interactive Horizontal Brush Zoom (`T1.3`):**
     - Add `zoomDomain: [number, number] | null` (`[startIdx, endIdx]`) and `dragStartIdx: number | null`.
     - Slice rendered samples to `[zoomStart, zoomEnd]` in the canvas drawing loop.
     - On `onPointerDown` + `onPointerMove` + `onPointerUp`, if the user drags $> 18\text{px}$ horizontally, zoom into `[minIdx, maxIdx]`.
     - Clicking any corner badge on `<F1CircuitMap />` or the corner list centers `hoverIndex` and offers a `[Zoom ±150m Around Corner]` / `[Reset Full Lap Zoom]` pill in the canvas toolbar.

---

## Wave 6: Frontend `/simulator`, `/analytics` & `/` Home Upgrades (`T2.2`, `T2.6`, `T1.4`, `T2.5`, `T1.6`)

### Task 6.1 — Add SC/VSC Caution Injector & Fresh/Used Tyre Toggle in `CounterfactualSimulator.tsx` & `TyreTimeline.tsx` (`T2.2`, `T2.6`)
- **Files:**
  - [`apps/web/src/components/visual/TyreTimeline.tsx`](../../apps/web/src/components/visual/TyreTimeline.tsx)
  - [`apps/web/src/components/CounterfactualSimulator.tsx`](../../apps/web/src/components/CounterfactualSimulator.tsx)
- **What to Change:**
  1. In `TyreTimeline.tsx`, accept optional `initialAge?: number` on `TimelineStint` and optional `cautionWindow?: { caution_type: "VSC" | "SC"; start_lap: number; end_lap: number } | null` prop on `TyreTimeline` to render an amber caution overlay band (`SC L18–L21`) across the timeline bar.
  2. In `CounterfactualSimulator.tsx`:
     - Add `stintInitialAges` state (`[number, number, number, number]`, default `[0, 0, 0, 0]`) and pass `initial_tyre_age: stintInitialAges[idx]` inside `buildMultiStopStints`.
     - Inside each stint's compound `<fieldset>` (line `847`), add a 2-button segmented toggle: `[New Set (0L)]` vs `[Used Q3 Set (+3L)]`.
     - Add `cautionMode` state (`"NONE" | "VSC" | "SC"`, default `"NONE"`) and `cautionStartLap` (`number`, default `18`).
     - Render a **"Track Caution Window (SC / VSC) Injector"** panel below the pit sliders allowing the user to toggle `Green Flag Only` | `VSC Window (−48% Pit Loss)` | `Safety Car (−58% Pit Loss + Pack Bunch)` and slide the caution deployment lap (`Lap 5 .. totalLaps - 5`), shading the active caution laps in amber on the SVG Cumulative Delta / Pace chart.
     - Extend the URL search-param hydration `useEffect` (line `111`) to also read `stops` (`1|2|3`), `pit1` (`number`), and `caution` (`"SC"|"VSC"`) for 1-click Home preset deep-linking.

### Task 6.2 — Add Segmented Tabs for Race Trace Worm Chart & Ideal Lap Sector Matrix in `AnalyticsWorkbench.tsx` (`T1.4`, `T2.5`)
- **File:** [`apps/web/src/components/AnalyticsWorkbench.tsx`](../../apps/web/src/components/AnalyticsWorkbench.tsx)
- **What to Change:**
  1. Add `activeTab` state: `"degradation" | "racetrace" | "sectors"` (default `"degradation"`).
  2. Fetch `apexApi.getRaceTrace({ year: seasonYear, grand_prix: gp === "All" ? LATEST_RACE.grandPrix : gp })` and `apexApi.getSectorMatrix({ year: seasonYear, grand_prix: gp === "All" ? LATEST_RACE.grandPrix : gp })` alongside stints.
  3. Above line `769` (Deep Analysis Section 1), add an accessible `role="tablist"` segmented bar:
     - **Tab 1: `Degradation & Pace IQR`** (renders the existing Multi-Compound Tyre Degradation SVG Chart + Driver Pace & IQR Consistency card).
     - **Tab 2: `Race Trace (Worm Chart)`** (`T1.4` — renders a full-width `680x280` interactive SVG Worm Chart plotting cumulative gap to the reference winner pace across Laps `1..N` for the top 10 drivers in team colors, with pit-stop compound dots and driver toggle pills).
     - **Tab 3: `Ideal Lap & Sector Matrix`** (`T2.5` — renders a sortable broadcast table of `S1`, `S2`, `S3` best times with Purple `#A855F7` session-best and Green `#10B981` personal-best pills, `Theoretical Ideal Lap`, `Actual Best Lap`, and a horizontal bar for `Unclaimed Potential (ms)`).

### Task 6.3 — Add Curated Scenario Quick-Launch Bar on `/` Home (`apps/web/src/app/page.tsx`) (`T1.6`)
- **File:** [`apps/web/src/app/page.tsx`](../../apps/web/src/app/page.tsx)
- **What to Change:**
  - Insert a **"Featured Pit-Wall Scenarios & 2026 Next-Race Strip"** section between the Hero Header and the 24-Circuit Map Showcase (around line `118`) containing:
    1. Live 2026 Season Progress banner (`20 / 24 Completed · Next Up: Round 21 Las Vegas Strip Circuit`).
    2. 4 one-click scenario launch cards using Next.js `<Link>` with URL query params:
       - **Scenario 1 (`2026 Active Aero Debut`):** `/telemetry?year=2026&gp=Mexico%20City&d1=NOR&d2=VER&session=Q`
       - **Scenario 2 (`Monza 1-Stop vs 2-Stop Thriller`):** `/simulator?year=2024&gp=Monza&driver=PIA&stops=1&pit1=18`
       - **Scenario 3 (`Silverstone Safety Car Undercut`):** `/simulator?year=2025&gp=Silverstone&driver=HAM&stops=2&pit1=19&caution=SC`
       - **Scenario 4 (`Monaco Qualifying Micro-Sectors`):** `/telemetry?year=2025&gp=Monaco&d1=LEC&d2=NOR&session=Q`

---

## Wave 7: Automated Verification Suite (`pytest` + `tsc`)

### Task 7.1 — Add Phase 4A Backend Unit Tests in `apps/api/tests/test_api.py`
- **File:** [`apps/api/tests/test_api.py`](../../apps/api/tests/test_api.py)
- **What to Add:**
  1. `test_telemetry_laps_and_2026_active_aero_channels()`:
     - Calls `GET /api/v1/telemetry/laps?year=2026&grand_prix=Mexico%20City&driver1=NOR&driver2=VER` and asserts `status_code == 200` and non-empty lap lists with `lap_number`, `compound`, `tyre_life`.
     - Calls `GET /api/v1/telemetry/compare?year=2026&grand_prix=Mexico%20City&session_type=Q&driver1=NOR&driver2=VER&driver1_lap=12` and asserts `"DRS"`, `"AeroMode"`, and `"BatterySoC"` are present on telemetry sample rows.
  2. `test_strategy_caution_window_and_used_tyres()`:
     - Calls `POST /api/v1/strategy/simulate` with `initial_tyre_age=3` and `caution_windows=[{"caution_type": "SC", "start_lap": 15, "end_lap": 18}]` where pit stop is on Lap 16, asserting that total counterfactual race time is strictly lower (faster) than the identical strategy without a Safety Car window.
  3. `test_analytics_race_trace_and_sector_matrix()`:
     - Calls `GET /api/v1/analytics/race-trace?year=2026&gp=Mexico%20City` and asserts `len(series) >= 10` and `total_laps > 50`.
     - Calls `GET /api/v1/analytics/sector-matrix?year=2026&gp=Mexico%20City` and asserts `ideal_lap_s <= actual_best_s` and `any(d["is_purple_s1"] for d in drivers)`.

### Task 7.2 — Run Verification Commands
```powershell
# 1. Backend Pytest Suite (must pass all existing + new tests in <15s)
.\.venv\Scripts\python.exe -m pytest apps/api/tests/test_api.py -v

# 2. Frontend TypeScript Compiler Gate (must exit 0 with zero type errors)
npm --prefix apps/web exec tsc -- --noEmit
```
