# ApexPulse Product & UX Overhaul Checklist

> **Status:** Gathering requirements (Batch 1 logged below — awaiting Batch 2 additions before implementation).

---

## Batch 1: Core UX, Data Integrity & Simulation Overhaul (Items 1–8)

### 1. Championship Standings — Clean Layout & Full Roster (`/` & `/analytics`)
- **Current Issue:**
  - On [`apps/web/src/app/page.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/page.tsx#L170-L206), standings are rendered inside a cramped horizontal scrolling pill strip (`overflow-x-auto`) capped at `.slice(0, 12)` drivers and `.slice(0, 8)` constructors.
  - On [`apps/web/src/components/AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx#L252-L294), standings are truncated to `.slice(0, 8)` drivers and `.slice(0, 5)` constructors.
- **Target Fix:**
  - Replace the horizontal scroll strips with a clean, structured **Drivers / Constructors tabbed or two-column leaderboard table** (with team color accents, position, driver/team name, nationality/code, wins, and points bar).
  - Display **all drivers (20+)** and **all constructors (10–11)** for the selected season without arbitrary `.slice()` truncation.

---

### 2. Circuit Map Styling — Remove "Vibecoded" Rainbow Gradient (`/` & `/telemetry`)
- **Current Issue:**
  - [`apps/web/src/app/page.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/page.tsx#L277-L303) uses a diagonal `<linearGradient id="trackGrad">` (`#E10600` $\to$ `#38BDF8` $\to$ `#10B981`) across the SVG bounding box with oversized neon green/red/grey circles.
  - [`apps/web/src/components/TelemetryCanvas.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/TelemetryCanvas.tsx) colors track segments with basic red/blue strokes and oversized floating pills.
- **Target Fix:**
  - Replace the rainbow SVG gradient with a **precision FIA / F1 broadcast technical aesthetic**:
    - Dark asphalt track bed (`#18181E`) with crisp subtle kerb borders (`#2E2E38`) and a clean high-contrast racing line (`#E2E8F0` / `#F8FAFC`) or distinct, purposeful Sector 1 / Sector 2 / Sector 3 path segmentation.
    - Clean, minimal corner markers (`T1`–`Tn`) and a proper checkered/tick Start-Finish (`S/F`) line indicator instead of generic glowing blobs.
    - On `/telemetry`, color the racing line by actual local speed/time-gain dominance per micro-sector with a clean legend.

---

### 3. Multi-Stop Strategy Support & Default to Latest Race (`/simulator`)
- **Current Issue:**
  - [`apps/web/src/components/CounterfactualSimulator.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/CounterfactualSimulator.tsx) hardcodes `"Your plan"` to a single pit stop (`pitLap` slider + `First tyres` + `Second tyres`), even when `"What actually happened"` is a 2-stop or 3-stop race (`MEDIUM -> HARD -> HARD`).
  - Default race was set to `2024 Monza` instead of the **latest available race**.
- **Target Fix:**
  - Add a **Stop Count / Multi-Stint Builder** (`1-Stop`, `2-Stop`, `3-Stop` or `+ Add Pit Stop` / `- Remove Stop`):
    - Allow configuring `Pit Lap 1`, `Pit Lap 2` (and `Pit Lap 3`), plus the tyre compound (`SOFT`, `MEDIUM`, `HARD`) for each stint (`Stint 1`, `Stint 2`, `Stint 3`, etc.).
  - Default the simulator (and app-wide default session selector) to the **latest race** in the dataset.

---

### 4. Full Driver Roster & Strict Driver–Session Participation Validation (`/simulator`, `/telemetry`, `/analytics`)
- **Current Issue:**
  - [`apps/web/src/lib/racing.ts`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/lib/racing.ts) only lists 12 hardcoded drivers (`DRIVERS`).
  - [`apps/api/scripts/build_dataset.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/scripts/build_dataset.py#L320-L335) generates synthetic rows for all 12 drivers across every 2023–2026 circuit indiscriminately — allowing impossible combinations (e.g., showing data for Yuki Tsunoda in a 2026 race he hasn't driven, or Kimi Antonelli in 2023).
- **Target Fix:**
  - Expand the driver roster to include **all full-season and reserve drivers** across 2023–2026 (aligned with actual season entry lists / Jolpica participation).
  - Add a **Session Participation Matrix / Endpoint (`/api/v1/analytics/sessions` or valid driver-race map)**:
    - Block out / disable races that have not occurred yet or races where a selected driver did not participate (and vice-versa: when a specific Year + Grand Prix is selected, only enable drivers who actually took part in that session, marking non-participating drivers as `Did not participate` / disabled).

---

### 5. Overhaul "Where You Rejoin" Pit-Exit Traffic Module (`/simulator`)
- **Current Issue:**
  - [`apps/web/src/components/CounterfactualSimulator.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/CounterfactualSimulator.tsx#L415-L475) renders two static cartoon top-down car SVGs (`YOU` and `AHEAD`) and 53 tiny unlabeled squares. It provides no real race-engineering context.
- **Target Fix:**
  - Redesign into an **Interactive Pit-Window & Track Rejoin Gap Visualizer**:
    - Show the **exact field gap timeline around the pit exit lap** (e.g., which rival cars are ahead/behind on track when you exit the pit lane on Lap $L_{\text{pit}}$, their current tyre compound/age, and the exact gap in seconds e.g. `+0.8s behind NOR (Hard, 14L)` vs `-2.1s ahead of HAM`).
    - Show position change (`P3 -> P6 at pit exit -> projected P2 at flag`) and which specific laps have dirty-air wake loss (`gap < 1.5s`) vs clean air.

---

### 6. Overhaul "Time Won or Lost, Lap by Lap" Chart (`/simulator`)
- **Current Issue:**
  - Currently displays a single vague cumulative delta curve where users cannot easily read lap-by-lap pace differences, pit-stop time drops, tyre crossover points, or stint-by-stint time gains.
- **Target Fix:**
  - Upgrade into a **Dual-Mode / Multi-Layer Strategy Telemetry Chart**:
    - **View 1 — Cumulative Time Delta ($\Delta t$ vs Actual Race):** Annotate key inflection markers directly on the chart: Pit Stop Lap vertical markers, **Pit-Lane Loss drop (`-24.2s`)**, **Undercut / Overcut Crossover Lap** (where the new plan breaks even), and **Final Net Delta at Flag**.
    - **View 2 — Lap-by-Lap Pace Comparison (`Actual Lap Time (s)` vs `Simulated Plan Lap Time (s)`):** Show the exact predicted lap time in seconds (`e.g. 1:22.410 vs 1:23.050`) with P10–P90 bands and a hover/scrubber breakdown table by stint.

---

### 7. Audit & Fix Telemetry Engine Values (`/telemetry`)
- **Current Issue (Root Cause Identified in Code):**
  - In [`apps/api/scripts/build_dataset.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/scripts/build_dataset.py#L156-L231), `synthesize_driver_lap_telemetry()` uses a uniform Gaussian dip (`dip_width = 110.0`) and a flat constant `corner_bonus` per driver (`LEC = 2.8`, `PIA = 1.4`).
  - Because `2.8 - 1.4 = 1.4 km/h` at every single corner, **every corner badge on the map displays the exact same `LEC +1 km/h` value**, and [`apps/api/app/services/telemetry.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/telemetry.py#L141) didn't even filter `telemetry_cache.parquet` by `year`!
- **Target Fix:**
  - Fix [`telemetry.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/telemetry.py) to filter by `(year, grand_prix, driver)` and use real physics/telemetry profiles where corner speeds, braking points, gear shifts, throttle application, and sector deltas vary realistically by corner type (low-speed chicanes vs high-speed sweepers vs DRS straights) and by car/driver aero characteristics—or pull directly from cached FastF1 telemetry sessions.
  - Ensure `DeltaTime` ($\Delta t(d)$), apex speeds, minimum corner speeds, and gear traces reflect genuine corner-by-corner differences instead of flat constant offsets.

---

### 8. Clean Up Analytics Tab Filter Bar (`/analytics`)
- **Current Issue:**
  - [`apps/web/src/components/AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx#L300-L380) dumps ~50 individual pill buttons across 5 separate rows (`Season`, `Stint Number`, `24 Grand Prix pills`, `12 Driver pills`, `4 Tyre Compound pills`), creating visual clutter.
- **Target Fix:**
  - Replace the sprawling wall of 50+ chips with a **compact, high-density Control Bar**:
    - Clean dropdown selects (or searchable segmented controls) for **Season**, **Grand Prix**, and **Driver**, paired with compact inline segmented toggles for **Tyre Compound** (`All / S / M / H`) and **Stint** (`All / 1 / 2 / 3+`), plus a one-click `Reset Filters` button and active filter summary badge.

---

## Batch 2: Mobile Responsiveness, Deep Analytics & Custom UI Primitives (Items 9–12)

### 9. Mobile & Small-Screen Optimization (`/` · `/simulator` · `/telemetry` · `/analytics` · Navigation)
- **Current Issue:**
  - [`FluidIslandNav.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/FluidIslandNav.tsx) crowds brand, 4 nav links, `Under the Hood` switch, 3 theme buttons, AI button, CRUD button, and API status pill into a single top bar without a dedicated mobile layout or responsive drawer/sheet.
  - Charts, tables, and the 5-channel HTML5 Canvas in [`TelemetryCanvas.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/TelemetryCanvas.tsx) and [`AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx) overflow or squash on `< 640px` viewports, and touch scrubbing on the telemetry canvas is not wired (`onTouchMove` missing).
- **Target Fix:**
  - Responsive navigation bar with compact mobile controls / bottom or slide-over menu and 44px+ touch targets.
  - Touch-enabled scrubbing (`onTouchStart` / `onTouchMove`) on the 1.0m Telemetry Canvas and responsive aspect ratios for circuit SVGs.
  - Mobile-friendly card/table layouts and responsive grid breakpoints across all 4 routes (`375px` iPhone SE / `390px` iPhone 15 through desktop).

---

### 10. Deep Data Analysis on the Analytics Workbench (`/analytics`)
- **Current Issue:**
  - [`AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx) currently shows only 4 basic top-level numbers, 3 static compound bars, and a raw stint list—feeling surface-level rather than like a true F1 race-engineering analytics suite.
- **Target Fix:**
  - Add rich, interactive data-science & motorsport analytics visualizations driven by the filtered dataset:
    1. **Stint Pace & Tyre Degradation Curve Chart (`Lap Time / Fuel-Corrected Residual vs Tyre Age`):** Scatter/line trajectories showing how `SOFT`, `MEDIUM`, and `HARD` degrade lap-by-lap across the selected circuit/team/driver, highlighting the thermal cliff lap.
    2. **Driver & Constructor Pace Distribution (Box / Violin / Consistency Spread):** Median pace, IQR spread (consistency), fastest lap, and fuel-corrected pace delta per driver/team.
    3. **Undercut / Pit-Window Efficiency & Stint Strategy Breakdown:** Visual breakdown of optimal pit-stop windows, compound crossover laps, and stint length vs pace trade-offs.
    4. **Sortable, Searchable Stint Telemetry Table** with inline degradation sparklines/badges and one-click "Send Stint to Simulator".

---

### 11. Custom Frontend Dropdown / Select Components (`CustomSelect` UI Primitive)
- **Current Issue:**
  - [`CounterfactualSimulator.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/CounterfactualSimulator.tsx), [`TelemetryCanvas.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/TelemetryCanvas.tsx), and [`StrategyCrudDrawer.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/StrategyCrudDrawer.tsx) rely on native browser `<select>` / `<option>` elements (`appearance-none`), which render ugly OS-default menus, cannot display team color dots, tyre icons, or disabled reason badges (`Did not race`), and clash with the dark/light design system.
- **Target Fix:**
  - Build a reusable, accessible **`CustomSelect` / `Combobox` component** (`apps/web/src/components/ui/CustomSelect.tsx`):
    - Keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), outside-click dismissal, optional search input for long lists (24 circuits, 24+ drivers), custom rich option rendering (team color dot, driver code badge, circuit length, disabled/blocked-out state with badge for non-participating drivers/races), and smooth Dark/Light styling.
    - Replace all native `<select>` boxes across `/simulator`, `/telemetry`, `/analytics`, and `StrategyCrudDrawer`.

---

### 12. Team-Wise (Constructor) Filter in Analytics (`/analytics` & Backend API)
- **Current Issue:**
  - `GET /api/v1/analytics/stints` and [`AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx) only filter by `year`, `grand_prix`, `driver`, `compound`, and `stint_number`—there is no way to filter or compare by **Team / Constructor** (e.g., `McLaren`, `Ferrari`, `Red Bull`, `Mercedes`, `Williams`, etc.).
- **Target Fix:**
  - Add `team` (`constructor`) column/filtering to [`GET /api/v1/analytics/stints`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/api/v1/analytics.py) and [`FilteredStintItem`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/models/schemas.py).
  - Add a **Team / Constructor filter** (using the new custom dropdown) in [`AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx) that also dynamically scopes the Driver dropdown to that team's drivers (or shows all drivers with their team badge) and aggregates team-level degradation and pace KPIs.

