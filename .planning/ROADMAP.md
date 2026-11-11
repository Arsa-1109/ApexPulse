# ApexPulse Execution Roadmap & Milestones

> **Project:** ApexPulse (Formula 1 Telemetry & Counterfactual Strategy Platform)  
> **Target Course:** 24CIE554 Full Stack Development (Ramaiah Institute of Technology)  
> **Primary Specifications:** [`SPEC.md`](../SPEC.md) · [`.planning/UI-SPEC.md`](UI-SPEC.md) · [`GUIDELINES.md`](../GUIDELINES.md)  
> **Course Milestones:** Milestone 2: Completed | Milestone 3: `10-Nov-2026` (48h Freeze: `08-Nov-2026`) | Final Viva: `30-Nov-2026`  

---

## Phase Breakdown

### Phase 1: Repository Scaffolding & Environment Initialization [COMPLETED]
- Monorepo scaffolding (`apps/api`, `apps/web`, `.planning/`), Python virtual environment, FastAPI & Next.js 14 initialization, and single typed API gateway (`apps/web/src/lib/api.ts`).

### Phase 2: Backend RESTful Core, ML Pipeline & Spatial Telemetry Cache [COMPLETED]
- **Deliverables:**
  - `apps/api/scripts/build_dataset.py` generating `laps.parquet` (`12,276` green-flag laps) and `telemetry_cache.parquet` (`134,244` rows at $\Delta d = 1.0\text{ m}$).
  - `apps/api/app/ml/train_and_backtest.py` training monotonic `LightGBM` Quantile Regressor ($\text{P10}/\text{P50}/\text{P90}$) with strict by-race group holdout (`MAE: 0.135s`, `-52.2%` vs OLS, `79.6%` coverage).
  - `POST /api/v1/strategy/simulate`, `GET /api/v1/strategy/backtest`, `GET /api/v1/telemetry/compare` ($\Delta d = 1.0\text{ m}$), and `SQLModel` strategy CRUD (`/api/v1/strategies/`).
  - Automated `pytest` verification suite (`5/5` tests passing in `apps/api/tests/test_api.py`).

### Phase 3: Multi-Page Visual UX Refactor, Dual Theme & Beginner Tutorials [ACTIVE — DUE: 01-NOV-2026] ⭐
- **Goal:** Refactor the Next.js 14 frontend from a single scrolling page into a **Visual-First, Multi-Page Application** defined in [`.planning/UI-SPEC.md`](UI-SPEC.md).
- **Deliverables:**
  - **Multi-Page Routes:**
    - `/simulator` — Visual Pit-Stop Strategy Simulator (visual tyre compound timeline, car traffic gap diagram, plain-English verdict banner).
    - `/telemetry` — $\Delta d = 1.0\text{ m}$ Spatial Telemetry Dissector (5-channel 60fps HTML5 Canvas + interactive 2D GPS Circuit Map with corner zones).
    - `/analytics` — Season Standings & Multi-Filter Stint Explorer (visual KPI cards, tyre wear comparison bars, multi-dimensional filter bar).
  - **Global Slide-Over Drawers:**
    - **`ApexAI` Race Engineer Drawer** (accessible from all routes, grounded on active page context).
    - **Saved Strategies & Bookmarks CRUD Drawer** (`SQLModel` SQLite persistence).
  - **Dual Theme System (`System` Default / `Dark` / `Light`):**
    - Semantic CSS variable tokens for **Pit-Wall Carbon (`Dark`)** and **Daylight Paddock Alabaster (`Light`)**, defaulting to `prefers-color-scheme` with a persistent header toggle.
  - **Dual-Layer Layman Tutorial System:**
    - **Layer 1:** 3-Step Visual Welcome Card on first visit to `/simulator`, `/telemetry`, and `/analytics` with a 1-click **"Load Demo Scenario"** button.
    - **Layer 2:** Interactive Step-by-Step Spotlight Tour (`Step 1 -> Step 2 -> Step 3`) with a **"How It Works"** header replay button.
  - **`"Under the Hood"` Evaluator Toggle:**
    - Global header switch that keeps default screens 100% visual and jargon-free while revealing the $\tilde{T}_{i,l}$ fuel-burn residual equation, `GroupKFold` proof, and held-out `LightGBM` benchmark tables when switched `ON` for faculty evaluation.

### Phase 4: Collaborative Visual Landing Page (`/`) Design [COMPLETED]
- **Goal:** Co-design and implement the bespoke, visual-first root Landing Page (`apps/web/src/app/page.tsx`) together with Arya once `/simulator`, `/telemetry`, and `/analytics` are isolated on their own routes.

### Phase 4A: Table Stakes, 2026 Active Aero & Analytics Upgrades [COMPLETED]
- **Specification:** [`04-SPEC.md`](phases/04-table-stakes-and-2026-aero/04-SPEC.md)
- **Execution Plan:** [`04-PLAN.md`](phases/04-table-stakes-and-2026-aero/04-PLAN.md)
- **Verified Deliverables (12/12 pytest passes, 0 tsc errors):**
  - **T1.1:** Dynamic 25-Micro-Sector Driver Dominance & Speed Heatmap coloring on [`F1CircuitMap.tsx`](../apps/web/src/components/visual/F1CircuitMap.tsx).
  - **T1.2:** Session Type (`R` / `Q` / `S`) & Specific Lap Number Picker (`GET /api/v1/telemetry/laps`) on [`TelemetryCanvas.tsx`](../apps/web/src/components/TelemetryCanvas.tsx).
  - **T1.3 & T3.4:** 6th Telemetry Channel (`DRS` + 2026 Active Aero `X-Mode`/`Z-Mode` & `350kW` Battery SoC auto-enabled on `2026` GPs) + interactive horizontal distance brush zooming and corner `±150m` zoom.
  - **T2.2 & T2.6:** Safety Car (SC) / VSC Caution-Window Injector (`0.52x` VSC / `0.42x` SC pit-loss discount + `0.35x` pack bunching) & Fresh vs. Used Q3 Tyre Set carryover (`initial_tyre_age`) in [`CounterfactualSimulator.tsx`](../apps/web/src/components/CounterfactualSimulator.tsx).
  - **T1.4 & T2.5:** Segmented [`AnalyticsWorkbench.tsx`](../apps/web/src/components/AnalyticsWorkbench.tsx) tabs for Full-Field "Race Trace" Worm Chart (`GET /api/v1/analytics/race-trace`) & Theoretical Ideal Lap Sector Matrix (`GET /api/v1/analytics/sector-matrix`).
  - **T1.6:** Curated GP Scenario Quick-Launch Bar & 2026 Next-Race Strip on `/` Home ([`page.tsx`](../apps/web/src/app/page.tsx)).

### Phase 5: Milestone 3 Demo Rehearsal & Final Submission [DUE: 10-NOV-2026 / 30-NOV-2026]
- **Goal:** Offline fault-injection verification, 60-second 4-Beat Hero Demo rehearsal across `/analytics` $\to$ `/simulator` $\to$ `/telemetry` $\to$ `ApexAI Drawer`, IEEE project report (`17-Nov`), and Final Viva (`30-Nov`).
