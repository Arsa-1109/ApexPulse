# ApexPulse Product & UX Overhaul Specification & Verification Log

> **Status:** Completed & Verified across all 12 modules on branch `feat/overhaul-12-point`.

---

## Batch 1: Core UX, Data Integrity & Simulation Overhaul (Items 1–8)

### 1. Championship Standings — Clean Layout & Full Roster (`/` & `/analytics`)
- **Background:**
  - Standings were previously constrained in horizontal scroll strips capped at arbitrary subset slices (`.slice(0, 12)` drivers and `.slice(0, 8)` constructors).
- **Target Specification:**
  - Replace horizontal scroll strips with a structured **Drivers / Constructors tabbed leaderboard** (`StandingsBoard.tsx`) showing team color accents, championship position, driver/team name, driver code, wins, and points.
  - Display all 24 drivers and all 11 constructors for the selected season (2023–2026) with zero horizontal scrollbars.
- **Verification:** Completed & verified across `/` and `/analytics`.

---

### 2. Circuit Map Styling — High-Contrast 3-Sector Broadcast Specification (`/` & `/telemetry`)
- **Background:**
  - Previous implementations used a diagonal rainbow linear gradient across the SVG bounding box with non-standard indicator geometry.
- **Target Specification:**
  - Adopt an authentic **FIA / F1 broadcast technical aesthetic** (`F1CircuitMap.tsx`):
    - Dark asphalt track bed (`#15151E`, `strokeWidth="16"`) with crisp kerb casing.
    - Discrete 3-sector path segmentation: **Sector 1 in Red (`#E10600`)**, **Sector 2 in Cyan (`#00C3FF`)**, and **Sector 3 in Yellow (`#F5C400`)**, complete with inline `SECTOR 1`, `SECTOR 2`, and `SECTOR 3` badges.
    - Zero-padded circular corner apex badges (`01`, `02`, ...), checkered Start/Finish line marker with direction chevrons (`>>>`), green dashed DRS zone lines with `DRS DETECTION` badges, and magenta `SPEED TRAP` markers.
- **Verification:** Completed & verified across all 24 championship circuits on `/` and `/telemetry`.

---

### 3. Multi-Stop Strategy Support & Default to Latest Race (`/simulator`)
- **Background:**
  - The counterfactual simulator was limited to single-stop strategies and defaulted to historic rounds rather than the latest completed Grand Prix.
- **Target Specification:**
  - Introduce a **Multi-Stint Strategy Builder** supporting:
    - **1-Stop (2 stints)**, **2-Stop (3 stints)**, and **3-Stop (4 stints)** architectures.
    - Independent pit-lap sliders with strict minimum/maximum lap bounds and tyre compound selectors (`SOFT`, `MEDIUM`, `HARD`) per stint.
  - Default the simulator and app-wide session selectors to the latest completed race (`2026 Mexico City`).
- **Verification:** Completed & verified in `POST /api/v1/strategy/simulate` and `CounterfactualSimulator.tsx`.

---

### 4. Full Driver Roster & Strict Driver–Session Participation Validation (`/simulator`, `/telemetry`, `/analytics`)
- **Background:**
  - Hardcoded driver subsets and unconstrained synthetic rows permitted invalid session combinations (e.g. Yuki Tsunoda appearing in sessions where he did not race, or future unrun rounds).
- **Target Specification:**
  - Expand the driver roster to 30 drivers across 2023–2026 aligned with real-world season entry lists and Jolpica participation records.
  - Build and enforce `session_catalog.json`:
    - Disable unrun future rounds and mark non-participating drivers as `(Did not participate)`, preventing invalid simulation requests.
- **Verification:** Completed & verified via `apps/api/data/session_catalog.json` and `CustomSelect.tsx`.

---

### 5. Overhaul "Where You Rejoin" Pit-Exit Traffic Module (`/simulator`)
- **Background:**
  - Static iconography did not communicate realistic race-engineering context or traffic delta dynamics.
- **Target Specification:**
  - Deploy an **Interactive Pit-Window & Track Rejoin Gap Visualizer** (`TrafficStrip.tsx`):
    - Real-time track position mapping: $P_{\text{before}} \to P_{\text{rejoin}} \to P_{\text{finish}}$.
    - Field gap window showing exact rival cars ahead and behind on pit exit with tyre compound, tyre age in laps, and gap in seconds.
    - Identification of dirty-air turbulent wake ($< 1.5\text{s}$) with cumulative time lost calculations and multi-stop tabbed inspection.
- **Verification:** Completed & verified in `CounterfactualSimulator.tsx`.

---

### 6. Overhaul "Time Won or Lost, Lap by Lap" Chart (`/simulator`)
- **Background:**
  - Cumulative curves lacked granular delta breakdowns, pit-lane losses, and tyre crossover points.
- **Target Specification:**
  - Implement a **Dual-Mode Interactive Telemetry Chart**:
    - **Cumulative Time Delta ($\Delta t$ vs Actual Race):** Annotated with pit stops, pit turnaround loss ($-24.2\text{s}$), and undercut/overcut break-even crossover lap.
    - **Lap-by-Lap Pace (s):** Actual vs simulated lap traces with P10–P90 quantile confidence intervals.
    - **Stint-by-Stint Summary Table:** Lap count, compound, mean pace, degradation slope, and net race delta.
- **Verification:** Completed & verified in `CounterfactualSimulator.tsx`.

---

### 7. Telemetry Engine Physics & Corner Delta Realism (`/telemetry`)
- **Background:**
  - Telemetry synthesis previously used a uniform Gaussian dip and constant driver offsets, resulting in uniform corner deltas.
- **Target Specification:**
  - Upgrade `telemetry.py` to filter strictly by `(year, grand_prix, driver)` and model authentic aerodynamic, mechanical, and DRS corner regimes.
  - Compute distinct corner apex speeds, minimum corner speeds, and sector time deltas per turn.
- **Verification:** Completed & verified in `apps/api/app/services/telemetry.py` and `TelemetryCanvas.tsx`.

---

### 8. Compact Analytics Filter Control Bar (`/analytics`)
- **Background:**
  - Filter options were previously presented across sprawling rows of over 50 unorganized buttons.
- **Target Specification:**
  - Replace button sprawl with a **compact, high-density Control Bar**:
    - Searchable custom selects for **Season**, **Grand Prix**, **Constructor**, and **Driver**.
    - Segmented inline toggles for **Compound** (`All`, `Soft`, `Medium`, `Hard`) and **Stint** (`All`, `S1`, `S2`, `S3`).
- **Verification:** Completed & verified in `AnalyticsWorkbench.tsx`.

---

## Batch 2: Mobile Responsiveness, Deep Analytics & Custom UI Primitives (Items 9–12)

### 9. Mobile & Small-Screen Optimization (`/` · `/simulator` · `/telemetry` · `/analytics` · Navigation)
- **Background:**
  - Dense desktop layouts and canvas interactions lacked mobile touch optimization and responsive grid wrapping.
- **Target Specification:**
  - Responsive navigation with compact mobile controls.
  - Touch scrubbing (`onTouchStart` / `onTouchMove`) on the 1.0m Telemetry Canvas.
  - Responsive layout refactoring with zero horizontal scrollbar overflow evaluated at $375\text{px}$–$390\text{px}$ viewports.
- **Verification:** Completed & verified across all routes on mobile viewports.

---

### 10. Deep Data Analysis on the Analytics Workbench (`/analytics`)
- **Background:**
  - Analytics views were previously limited to high-level summaries and raw tabular logs.
- **Target Specification:**
  - Deliver advanced race-engineering analytical modules:
    1. **Multi-Compound Tyre Degradation Curves:** Empirical fuel-corrected pace loss across tyre age (Soft vs Medium vs Hard) with thermal degradation thresholds.
    2. **Constructor & Driver Race Pace Consistency:** Median race pace ranking and interquartile range (IQR) consistency spreads.
    3. **Sortable Historical Stint Telemetry Table:** Column-sorted telemetry runs with one-click "Simulate" routing directly into the simulator.
- **Verification:** Completed & verified in `AnalyticsWorkbench.tsx`.

---

### 11. Custom Accessible Dropdown Primitive (`CustomSelect.tsx`)
- **Background:**
  - Native browser `<select>` elements restricted custom styling, team color indicators, and disabled participation indicators.
- **Target Specification:**
  - Author an accessible **`CustomSelect` UI primitive** (`apps/web/src/components/ui/CustomSelect.tsx`):
    - Full keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), ARIA `listbox` compliance, option search filtering, team color dots, driver code pills, and disabled states for non-participating sessions.
- **Verification:** Completed & verified across all application workbenches.

---

### 12. Constructor (Team) Filter in Analytics (`/analytics` & Backend API)
- **Background:**
  - Stint endpoints and analytical interfaces lacked team/constructor-level aggregation.
- **Target Specification:**
  - Add `team` query filtering to `GET /api/v1/analytics/stints` and `FilteredStintItem`.
  - Integrate constructor filtering into the `AnalyticsWorkbench.tsx` control bar to allow team-scoped comparisons and metrics.
- **Verification:** Completed & verified across API endpoints and workbench interfaces.
