# Phase 04-A Specification: Table Stakes, 2026 Active Aero & Analytics Upgrades (`04-SPEC.md`)

> **Phase:** `04-table-stakes-and-2026-aero`  
> **Skills Applied:** `gsd-explore` · `gsd-spec-phase` · `senior-architect` · `baseline-ui`  
> **Ambiguity Gate Score:** `0.06 <= 0.20` (PASSED — Scope: `0.05`, Data/API Contracts: `0.05`, Mathematical Physics: `0.08`, UI/UX Constraints: `0.06`)  
> **Status:** LOCKED FOR WAVE EXECUTION

---

## 1. Objective & Falsifiable Deliverables

Upgrade ApexPulse across `/`, `/telemetry`, `/simulator`, and `/analytics` with 8 high-ROI deliverables grouped into 6 cohesive feature pillars while strictly preserving `REQ-07` (single typed API client in `apps/web/src/lib/api.ts`), 60fps HTML5 Canvas rendering, and `<50ms` FastAPI inference latency:

| ID | Deliverable | Route | Falsifiable Acceptance Criterion |
| :--- | :--- | :--- | :--- |
| **T1.1** | Dynamic Micro-Sector Driver Dominance Map Coloring | `/telemetry` | `F1CircuitMap.tsx` exposes a 3-mode segmented switcher (`3-Sector Broadcast` \| `Driver Dominance` \| `Speed Heatmap`). In `Driver Dominance` mode, the track is partitioned into `25` equal-length micro-sectors colored by whichever driver has the negative local $\Delta t$ slope ($\Delta t(d_{\text{end}}) - \Delta t(d_{\text{start}})$). |
| **T1.2** | Session Type (`R` / `Q` / `S`) & Specific Lap Number Picker | `/telemetry` | `GET /api/v1/telemetry/laps` returns all valid laps for `driver1` and `driver2` in `<35ms`. `GET /api/v1/telemetry/compare` accepts optional `driver1_lap` and `driver2_lap` integers and calibrates `synthesize_driver_lap_telemetry` to that exact lap's time, compound, and tyre age. |
| **T1.3 & T3.4** | 6th Telemetry Channel (`DRS` + 2026 Active Aero `X-Mode`/`Z-Mode` & `350kW` Battery SoC) + Distance Brush Zoom | `/telemetry` | `TelemetrySamplePoint` includes `DRS` (`0`\|`1`), `AeroMode` (`"X"`\|`"Z"`), and `BatterySoC` (`0.0–100.0`). `TelemetryCanvas.tsx` auto-enables the 6th Aero/SoC strip when `seasonYear === 2026` (with a manual toggle pill for `2023–2025`), and supports click-and-drag horizontal brush zooming (`zoomDomain`) + 1-click corner zoom (`±150m`) + `[Reset Zoom]`. |
| **T2.2 & T2.6** | Safety Car (SC) / VSC Caution-Window Injector & Fresh vs. Used Tyre Set Toggle | `/simulator` | `StintSpec` accepts `initial_tyre_age: int = 0` (`0` for New Set, `3` for Used Q3 Set). `CounterfactualSimulateRequest` accepts `caution_windows: list[CautionWindow]`. Pit stops inside a `VSC` window apply a `0.52x` pit-loss factor; pit stops inside an `SC` window apply a `0.42x` pit-loss factor and compress rival gaps by `0.35x`. |
| **T1.4 & T2.5** | Segmented Analytics Views: Full-Field "Race Trace" Worm Chart & Ideal Lap Sector Matrix | `/analytics` | `GET /api/v1/analytics/race-trace` returns lap-by-lap cumulative gap to the reference winner pace (`Δt_ref(L)`) for all drivers in a GP. `GET /api/v1/analytics/sector-matrix` returns each driver's best `S1`, `S2`, `S3`, `ideal_lap_s`, `actual_best_s`, and `unclaimed_s`. `AnalyticsWorkbench.tsx` organizes these into 3 segmented tabs (`Degradation & IQR` \| `Race Trace Worm Chart` \| `Ideal Lap & Sector Matrix`). |
| **T1.6** | Curated GP Scenario Quick-Launch Presets & Next-Race Strip | `/` (Home) | `apps/web/src/app/page.tsx` renders a 4-card **Scenario Quick-Launch Bar** that deep-links to `/telemetry` and `/simulator` via URL query parameters (`?year=...&gp=...&d1=...&d2=...` and `?year=...&gp=...&driver=...&stops=...&pit1=...`), and `TelemetryCanvas.tsx` / `CounterfactualSimulator.tsx` auto-hydrate state from `window.location.search` on mount. |

---

## 2. Explicit Scope Boundaries (`senior-architect` + `baseline-ui`)

### In Scope
- Modifying only the 10 target files listed in `04-PLAN.md` across `apps/api/` and `apps/web/`.
- Extending `apps/api/tests/test_api.py` with deterministic unit tests for every new endpoint and parameter.
- Adhering strictly to `baseline-ui` rules:
  - `tabular-nums` on all numeric telemetry readouts, lap times, deltas, and battery SoC percentages.
  - `text-balance` on headings and `text-pretty` on descriptions.
  - Accessible `role="radiogroup"` / `role="tab"` + `aria-checked` / `aria-selected` on all segmented switchers.
  - Zero layout property animations (`width`/`height`/`top`/`left`); only compositor-safe transitions or immediate canvas redraws (`<= 200ms`).

### Out of Scope (Deferred to Phase 5)
- Multi-agent game-theoretic Nash rival response matrix (`T3.2`).
- Bidirectional telemetry-to-strategy wear-tax integral (`T3.1`).
- `ApexAI` generative UI mutation cards (`T3.5`).
- Database schema migrations requiring SQLite table drops (all new fields are stateless request/response Pydantic models or backward-compatible optional fields).
