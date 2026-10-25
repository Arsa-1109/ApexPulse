# ApexPulse: Master Product & Engineering Specification (`SPEC.md`)

**Created:** 2026-10-20  
**Course:** 24CIE554 — Full Stack Development (5th Semester B.Tech CSE AI & ML, Ramaiah Institute of Technology)  
**Team:** Arya Salimatt (`1MS24CI024`), Aditya Jibrael (`1MS24CI008`)  
**Faculty Guide:** Ms. Shrilaxmi Gidd  
**Ambiguity Score (`gsd-spec-phase`):** $0.080$ (Gate: $\le 0.20$ — **PASSED**)  
**Locked Requirements:** 11 Falsifiable Core Requirements (`REQ-01` to `REQ-11`) — See [`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)  
**Milestones:** Milestone 3 Complete Submission: `10-Nov-2026` (48h Freeze: `08-Nov-2026 23:59 IST`) | Report Review: `17-Nov-2026` | Final Viva: `30-Nov-2026` (48h Freeze: `28-Nov-2026 23:59 IST`)

---

## 1. Single-Sentence Product Definition (The Wedge)

> **ApexPulse** is a Formula 1 (F1) race-engineering workbench that pairs live-synced championship and session analytics with a backtested gradient-boosted **Counterfactual Pit-Stop Strategy Simulator** (`LightGBM` $\text{P10}/\text{P50}/\text{P90}$), a $\Delta d = 1.0\text{ m}$ **Spatial Telemetry Dissector** (`uPlot` HTML5 Canvas), and a **Data-Grounded AI Race Engineer** (`ApexAI`).

---

## 2. Competitive & Prior-Art Audit Verdict (`critical-idea-validator`)

Live competitive intelligence gathered via Firecrawl across commercial tools, community platforms, and open-source GitHub repositories established the following reality baseline:

| Competitor / Prior Art | Source | What Is Already Solved | Honest Gap Exploited by ApexPulse |
| :--- | :--- | :--- | :--- |
| **Jolpica-F1 & OpenF1 APIs** | [openf1.org](https://openf1.org/), [github.com/br-g/openf1](https://github.com/br-g/openf1) | Auto-updating season calendars, driver/constructor standings, and raw timing feeds after every Grand Prix. | Raw feeds provide zero counterfactual stint simulation or spatial corner-deficit attribution. |
| **F1-Tempo & TracingInsights** | [tracinginsights.com/data](https://tracinginsights.com/data/), [r/F1Technical](https://www.reddit.com/r/F1Technical/comments/135eksr/i_made_a_tool_to_visualise_f1_telemetry_data_in/) | Static/interactive FastF1 lap telemetry overlays (`Speed`, `Throttle`, `Brake`, `Gear`). | Disconnected from race strategy; cannot simulate how a different pit lap alters cumulative race time or traffic re-entry. |
| **Student GitHub Repos (`RaceBox`, `f1-race-prediction`, `f1_telemetry_manager`)** | [Sanaullah-Turab/F1-Simulator](https://github.com/Sanaullah-Turab/F1-Simulator), [mehmetkahya0/f1-race-prediction](https://github.com/mehmetkahya0/f1-race-prediction), [vforvitorio/f1_telemetry_manager](https://github.com/vforvitorio/f1_telemetry_manager) | Multi-page F1 portals with naive linear/random Monte Carlo loops (`lap_time += k * tyre_age + noise`). | **Zero out-of-sample backtesting on held-out races**, conflation of Newtonian fuel-burn physics with tyre wear, no monotonicity constraints, and no traffic re-entry check. |

---

## 3. First 48-Hour Vertical Slice Definition (Due: `22-Oct-2026 22:00 IST`)

Before building secondary views, Arya and Aditya must ship and click through this exact end-to-end vertical slice on `localhost:3000` $\leftrightarrow$ `localhost:8000` within 48 hours:

1. **Real Data (`apps/api/scripts/build_dataset.py`):**
   - Ingest clean green-flag racing laps (`TrackStatus == '1'`, `PitInTime.isna()`, `PitOutTime.isna()`, `IsAccurate == True`) via `FastF1` for an initial 3-race seed (`2024 Monza`, `2024 Bahrain`, `2024 Silverstone`, expanding to full `2023–2025` dry corpus in Week 1) into `apps/api/data/laps.parquet`.
2. **Real Model & Backtest (`apps/api/app/ml/train_and_backtest.py`):**
   - Compute fuel-corrected pace residuals $\tilde{T}_{i,l}$, train the `LightGBM` Quantile Regressor ($\alpha \in \{0.10, 0.50, 0.90\}$) with positive monotonicity on `tyre_life`, evaluate on held-out `2024 Monza` against the Linear Compound Slope baseline, and persist `models/lgbm_pace_v1.joblib` + `models/backtest_metrics.json`.
3. **Real API (`POST /api/v1/strategy/simulate` & `GET /api/v1/analytics/stints`):**
   - FastAPI endpoint that accepts `{ year, grand_prix, driver, actual_stints, counterfactual_stints }`, runs `lgbm_pace_v1.joblib`, applies circuit pit-lane loss $\Delta T_{\text{pit}}(c)$, checks dirty-air traffic re-entry against historical lap traces, and returns the lap-by-lap trace + $\text{P10}/\text{P50}/\text{P90}$ bounds + held-out backtest metrics in $< 100\text{ ms}$.
4. **Real UI (`apps/web/src/app/page.tsx` + `apps/web/src/lib/api.ts`):**
   - Single Next.js 14 workbench screen using the canonical `api.ts` client where the user filters `2024 Monza`, selects a driver (`LEC`, `PIA`, `VER`), adjusts the counterfactual pit lap and tyre compound (`SOFT`, `MEDIUM`, `HARD`), clicks **Simulate Counterfactual**, inspects the actual-vs-counterfactual cumulative time chart + honest backtest Mean Absolute Error ($\text{MAE}$) badge, and clicks **Save Strategy** to persist into SQLite via `POST /api/v1/strategies/`.

---

## 4. The Machine Learning (ML) Core Specification & Evaluation Plan

### 4.1 Data Source, Filtering & Volume
- **Source:** `FastF1` `session.laps` across `2023–2025` dry Grand Prix races ($\approx 45\text{–}60$ races, $\approx 45,000$ clean green-flag racing laps).
- **Filtering Invariant:** Exclude Safety Car (`SC`), Virtual Safety Car (`VSC`), yellow-flag anomalies (`TrackStatus != '1'`), in-laps (`PitInTime.notna()`), out-laps (`PitOutTime.notna()`), Lap 1 standing-start outlier, and wet/intermediate tyre laps (`Compound` $\notin \{\text{SOFT}, \text{MEDIUM}, \text{HARD}\}$).

### 4.2 Physics-Normalized Target Variable ($y$)
To prevent the tree model from conflating linear fuel mass reduction ($\sim 1.7\text{–}2.0\text{ kg/lap}$) with non-linear tyre compound degradation, we decompose raw lap time $T_{i,l}$ (for driver $i$ on lap $l$ of $L_{\text{total}}$ at circuit $c$) into deterministic fuel burn plus the target pace residual $\tilde{T}_{i,l}$:

$$\tilde{T}_{i, l} = T_{i, l} - T_{\text{base}}(c, s) - \gamma_{\text{fuel}}(c) \cdot (L_{\text{total}} - l)$$

where:
- $T_{\text{base}}(c, s)$ is the session's baseline fastest clean race lap (or driver/team rolling qualifying pace baseline),
- $\gamma_{\text{fuel}}(c) \approx 0.033\text{ s/lap}$ represents the Newtonian lap-time penalty per lap of fuel load remaining.

During counterfactual rollout, predicted lap time is reconstructed as:

$$\hat{T}_{i, l}^{(\alpha)} = T_{\text{base}}(c, s) + \gamma_{\text{fuel}}(c) \cdot (L_{\text{total}} - l) + \hat{f}_{\text{LGBM}}^{(\alpha)}(\mathbf{x}_{i, l}) + \mathbb{I}[\text{pit}(l)] \cdot \Delta T_{\text{pit}}(c) + \mathbb{I}[\text{traffic}(l)] \cdot \delta_{\text{traffic}}$$

### 4.3 Feature Matrix ($\mathbf{X}$) & Monotonicity Constraints
| Feature Name | Type | Description | Monotonic Constraint |
| :--- | :--- | :--- | :---: |
| `circuit_id` | Categorical | Normalized Grand Prix circuit identifier | $0$ (Unconstrained) |
| `compound_id` | Ordinal/Cat | Tyre hardness (`SOFT=0`, `MEDIUM=1`, `HARD=2`) | $0$ |
| `tyre_life` | Integer | Laps completed on the current tyre set ($1 \dots N$) | $+1$ (**Strictly non-decreasing pace loss with tyre age**) |
| `stint_number` | Integer | Stint index ($1, 2, 3, \dots$) capturing track rubbering-in evolution | $0$ |
| `lap_fraction` | Float | Normalized race progress $l / L_{\text{total}} \in [0, 1]$ | $0$ |
| `track_temp` | Float | Track surface temperature in $^{\circ}\text{C}$ | $0$ |
| `driver_pace_offset` | Float | Driver/Team median clean-air pace delta in session/qualifying ($\text{s}$) | $+1$ |
| `traffic_flag` | Binary | $\mathbb{I}[\text{gap\_ahead} < 1.5\text{ s}]$ capturing dirty-air turbulent wake | $+1$ |

### 4.4 Train / Validation Split (Zero Intra-Race Leakage)
- **Strict By-Race Group Holdout:** Partition exclusively by `session_key` (`GroupKFold` / temporal race holdout). All laps from a held-out evaluation race (e.g., `2024 Monza`, `2024 Bahrain`, `2024 Silverstone`, `2025 Australia`, `2025 China`) are **100% excluded from training** (except for pre-race qualifying/FP2 `driver_pace_offset`). Random row-wise 80/20 splits are strictly prohibited.

### 4.5 Proving the Model Is Not Nonsense (Baselines, Backtesting & Calibration)
1. **Baseline 0 (Naive Stint Median):** Predict constant pace equal to the driver's first 3 clean laps of the stint.
2. **Baseline 1 (Per-Circuit Linear Compound Slope — OLS):** Fit $\hat{y} = \beta_0(c, \text{comp}) + \beta_1(c, \text{comp}) \cdot \text{tyre\_life}$ via Ordinary Least Squares.
3. **Evaluation Metrics (Exposed in UI "Model Backtest & Diagnostics" Modal):**
   - **Single-Lap Mean Absolute Error ($\text{MAE}$):** $\frac{1}{N} \sum |\tilde{T}_{i,l} - \hat{\tilde{T}}_{i,l}^{(0.50)}|$ (Target: $< 0.45\text{ s/lap}$ on held-out dry races, beating Baseline 1).
   - **Single-Lap Root Mean Squared Error ($\text{RMSE}$):** $\sqrt{\frac{1}{N} \sum (\tilde{T}_{i,l} - \hat{\tilde{T}}_{i,l}^{(0.50)})^2}$.
   - **Cumulative Stint Time Error ($\text{s}$):** $\left| \sum_{l \in \text{stint}} (T_{i,l} - \hat{T}_{i,l}^{(0.50)}) \right|$ across full held-out stints.
   - **80% Quantile Calibration Coverage:** Empirical percentage of held-out laps falling within $[\hat{T}^{(0.10)}, \hat{T}^{(0.90)}]$ (Target: $75\%\text{–}85\%$).

### 4.6 Known Limits of Observational Counterfactuals & Explicit Guardrails
1. **Positivity / Tree Extrapolation Guardrail:** Gradient-boosted decision trees cannot extrapolate beyond the maximum `tyre_life` observed in training for a given `(circuit, compound)`.
   - *Mitigation:* Enforce `monotone_constraints` on `tyre_life`, add a linear tail-degradation penalty beyond the 90th percentile of historical stint length, and render an explicit amber **"Out-of-Distribution Stint Length Warning"** badge in the UI whenever $L_{\text{simulated}} > \max(L_{\text{historical}})$.
2. **Traffic Re-Entry Confounding Guardrail:** Changing a pit stop from Lap 28 to Lap 18 changes where the driver emerges in traffic.
   - *Mitigation:* Overlay the simulated cumulative race-time trajectory against the actual historical race-time trajectories of all other 19 cars. Whenever the simulated car falls within $1.5\text{ s}$ behind another car's historical timestamp on lap $l$, set `traffic_flag = 1` (applying $\delta_{\text{traffic}} \approx +0.45\text{ s/lap}$) and highlight the dirty-air laps on the chart.

---

## 5. Feature Triage: MUST / SHOULD / CUT Matrix

Every feature was audited against four gates: **(a) Serves the Wedge**, **(b) $< 60\text{ s}$ Live Demo**, **(c) 3-Week Feasibility**, and **(d) Honesty (Zero Fake Metrics)**.

### 5.1 MUST Have (Mandatory for `10-Nov-2026` Milestone 3)
1. **Dynamic Season, Standings & Multi-Filter Session Analytics Workbench (Aditya Lead):**
   - Auto-syncs 2024–2026 race schedules, driver/constructor standings, and session stint tables via Jolpica REST API + pre-materialized `laps.parquet`.
   - Multi-dimensional filters (`Year`, `Grand Prix`, `Session`, `Driver`, `Tyre Compound`, `Stint Number`) updating summary KPI cards (`Fastest Lap`, `Mean Stint Degradation s/lap`, `Pit Lane Loss`, `Total Race Time`) and stint tables.
2. **Backtested Counterfactual Pit-Stop Strategy Simulator (Arya Lead):**
   - Interactive stint editor allowing users to alter pit-stop laps and tyre compounds (`SOFT`, `MEDIUM`, `HARD`), outputting lap-by-lap pace and cumulative race-time delta with $\text{P10}/\text{P50}/\text{P90}$ uncertainty bands, traffic re-entry flags, out-of-distribution warnings, and a live "Model Backtest Proof" modal.
3. **$\Delta d = 1.0\text{ m}$ Spatial Telemetry Dissector via `uPlot` HTML5 Canvas (Arya Lead):**
   - Synchronized 5-track canvas (`Speed`, `Throttle`, `Brake`, `Gear`, `Cumulative Time Delta` $\Delta t(d)$) interpolated at uniform $\Delta d = 1.0\text{ m}$ distance steps across any two selected driver laps at $60\text{ fps}$.
4. **Relational Strategy & Telemetry Bookmark CRUD (Arya Backend / Aditya UI):**
   - Full `CREATE`, `READ`, `UPDATE`, `DELETE` persistence in SQLite/PostgreSQL via `SQLModel` for saved counterfactual race strategies (`RaceStrategy`) and corner telemetry bookmarks (`TelemetryBookmark`).
5. **Data-Grounded AI Race Engineer (`ApexAI` — Aditya Lead):**
   - Gemini structured tool-calling assistant (`POST /api/v1/ai/diagnose`) that ingests the **exact active JSON state** of the user's filtered stint table, counterfactual simulation output, and sector telemetry deltas to generate cited strategic diagnostics (fulfilling the CIE554 `AI + Data Analytics Demonstration` rubric).

### 5.2 SHOULD Have (Strictly Gated Until All 5 MUSTs Pass End-to-End Tests)
6. **2D SVG GPS Circuit Map (`X, Y` Track Dominance):**
   - Renders the circuit outline from `FastF1` `X, Y` positional coordinates coloured by mini-sector speed dominance, linked to the `uPlot` hover cursor.
7. **DuckDB In-Process Analytical Query Engine:**
   - Wraps `laps.parquet` in an in-memory/file DuckDB connection for sub-20ms SQL aggregations across multi-season filter combinations.

### 5.3 CUT List (Permanently Excluded from Scope)
- ❌ **20-Car Live WebSocket Animated Race Replay:** High socket-state bug risk, slow to demonstrate, already solved by Multiviewer.
- ❌ **Uncalibrated 10,000-Run Random Monte Carlo Loops:** Replaced by calibrated `LightGBM` Quantile Regression ($\text{P10}/\text{P50}/\text{P90}$) in $< 10\text{ ms}$.
- ❌ **200-Page FIA PDF Rulebook ChromaDB Vector RAG:** Bloats memory and distracts from telemetry/strategy analytics; replaced by deterministic context grounding over live filtered data.
- ❌ **Standalone Driver Bio / Constructor History / News Pages / 3D Three.js Car Preloaders:** Pure scope bloat; caused the `9ccd472` VRAM contention failure in TARS.

---

## 6. Falsifiable Requirements (`gsd-spec-phase` Format)

1. **REQ-01 — Dynamic Multi-Filter Analytics & Standings Sync**:
   - **Current:** No analytics filter endpoint or Jolpica standings sync exists in `apps/api`.
   - **Target:** `GET /api/v1/analytics/standings` (Jolpica-synced with local JSON fallback cache) and `GET /api/v1/analytics/stints?year=&gp=&driver=&compound=&stint=` return filtered stint summaries and KPI aggregates (`mean_lap_time`, `deg_slope_sec_per_lap`, `pit_loss_sec`, `lap_count`).
   - **Acceptance:** Automated `pytest` verifies filtering by `year=2024&gp=Monza&compound=HARD` returns non-empty stint rows and KPIs in $< 150\text{ ms}$ with `HTTP 200`.
2. **REQ-02 — Fuel-Corrected LightGBM Quantile Training & Held-Out Backtesting**:
   - **Current:** No ML pipeline or Parquet dataset exists in `apps/api`.
   - **Target:** `app/ml/train_and_backtest.py` trains `LightGBM` ($\alpha \in \{0.10, 0.50, 0.90\}$) with positive monotonicity on `tyre_life` using a by-race holdout split and writes `models/backtest_metrics.json`.
   - **Acceptance:** `models/backtest_metrics.json` exists, reports held-out single-lap $\text{MAE} < 0.50\text{ s}$, beats the OLS Linear Compound Slope baseline on held-out races, and achieves $70\%\text{–}90\%$ empirical coverage on the $\text{P10–P90}$ interval.
3. **REQ-03 — Counterfactual Pit-Stop Strategy Simulation API**:
   - **Current:** No counterfactual simulation endpoint exists.
   - **Target:** `POST /api/v1/strategy/simulate` computes actual vs counterfactual lap-by-lap pace and cumulative race-time deltas with $\text{P10}/\text{P50}/\text{P90}$ bands, circuit pit-lane loss $\Delta T_{\text{pit}}(c)$, `traffic_laps` flags, and `out_of_support_warning` boolean.
   - **Acceptance:** `pytest` verifies that simulating a 1-stop vs 2-stop at `2024 Monza` returns matching lap counts, valid $\text{P10} \le \text{P50} \le \text{P90}$ arrays for every lap, and sets `out_of_support_warning = True` when simulated `tyre_life > 50` on `SOFT`.
4. **REQ-04 — $\Delta d = 1.0\text{ m}$ Spatial Telemetry Resampling & `uPlot` Canvas**:
   - **Current:** [`apps/api/app/services/telemetry.py`](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/apps/api/app/services/telemetry.py) resamples at `step_meters=2.0` without cumulative time delta $\Delta t(d)$ or pre-cached fast fallback, and frontend lacks `uPlot`.
   - **Target:** Upgrade `resample_telemetry` to `step_meters=1.0` including cumulative time delta $\Delta t(d)$, pre-cache hero race telemetry in Parquet/JSON so cached responses return in $< 120\text{ ms}$, and render 5 synchronized `uPlot` HTML5 Canvas tracks in Next.js.
   - **Acceptance:** `GET /api/v1/telemetry/compare?year=2024&grand_prix=Monza&session_type=R&driver1=LEC&driver2=PIA` returns $\ge 5,000$ spatial samples (`Distance`, `Speed`, `Throttle`, `Brake`, `nGear`, `DeltaTime`) in $< 150\text{ ms}$ (cached), and UI renders without console errors.
5. **REQ-05 — Relational Strategy & Telemetry Bookmark CRUD**:
   - **Current:** `strategies.py` implements CRUD in `apps/api`, but `bookmarks.py` router is not mounted and Next.js UI is not wired to either.
   - **Target:** Complete `strategies` and `bookmarks` CRUD routers in FastAPI and wire Save/Load/Update/Delete controls in the Next.js workbench.
   - **Acceptance:** `pytest` and browser E2E test verify creating, reading, updating, and deleting both a `RaceStrategy` and a `TelemetryBookmark` persists across page reloads.
6. **REQ-06 — Data-Grounded AI Race Engineer (`ApexAI`)**:
   - **Current:** No AI endpoint exists.
   - **Target:** `POST /api/v1/ai/diagnose` accepts the active filter context, stint KPI summary, counterfactual simulation result, and telemetry sector deltas, returning a structured markdown diagnosis citing exact lap numbers, compounds, and time deltas (with deterministic rule-based analytical fallback if external LLM quota/network is unavailable during offline grading).
   - **Acceptance:** Calling `POST /api/v1/ai/diagnose` with filtered `2024 Monza` counterfactual state returns a response explicitly referencing the selected drivers, pit laps, and cumulative time delta in $< 3.5\text{ s}$.
7. **REQ-07 — Anti-TARS Architectural Hygiene (Single API Client & Honest Error Cards)**:
   - **Current:** `apps/web` has no unified API gateway client yet.
   - **Target:** All frontend network calls route exclusively through `apps/web/src/lib/api.ts`; `.catch(() => [])`, `alert()`, and fabricated latency fallbacks are banned.
   - **Acceptance:** `grep` audit confirms exactly 1 API client file in `apps/web/src/lib/`, 0 occurrences of `alert(`, and simulated backend 500s render a visible styled error banner with a retry button.
8. **REQ-08 — Multi-Page App Router Architecture & Contextual Slide-Over Drawers**:
   - **Current:** All features are stacked onto a single scrolling landing page (`apps/web/src/app/page.tsx`).
   - **Target:** Decouple into dedicated routes: `/` (Visual Landing Page), `/simulator` (Pit-Stop Strategy Simulator), `/telemetry` ($\Delta d = 1.0\text{ m}$ Spatial Telemetry & 2D Track Map), and `/analytics` (Season, Standings & Multi-Filter Stint Explorer), with **`ApexAI` Race Engineer** and **Saved Strategies / Bookmarks CRUD** mounted as global slide-over drawers accessible from all feature pages (see [`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)).
   - **Acceptance:** Navigating directly to `/simulator`, `/telemetry`, and `/analytics` renders each focused workspace without vertical scroll bloat, and clicking the header drawer triggers opens the `ApexAI` and `CRUD` slide-over drawers from any route.
9. **REQ-09 — Dual Theme System (`Dark` / `Light` / `Follow System Preference`)**:
   - **Current:** Frontend is hardcoded to a dark-only `#060608` palette.
   - **Target:** Implement a semantic CSS variable theme system supporting **Dark Mode (`Pit-Wall Carbon`)**, **Light Mode (`Daylight Paddock Alabaster`)**, and **Follow System Preference (`prefers-color-scheme`)** as the initial default, with a persistent header theme switcher (`System` / `Dark` / `Light`) and theme-aware HTML5 Canvas rendering.
   - **Acceptance:** Toggling between `Light`, `Dark`, and `System` in the top navigation bar updates all page backgrounds, cards, text contrast, and the `<canvas>` telemetry plot background without page reload.
10. **REQ-10 — Dual-Layer Layman-Friendly Interactive Tutorial System**:
    - **Current:** Feature views lack onboarding guidance and assume prior Formula 1 and ML domain expertise.
    - **Target:** Every feature page (`/simulator`, `/telemetry`, `/analytics`) includes **(a) a 3-Step Visual Welcome Card** on first visit with zero-jargon illustrations and a 1-click **"Load Demo Scenario"** button, and **(b) an Interactive Step-by-Step Spotlight Tour** (`Step 1 -> Step 2 -> Step 3`) triggerable anytime via a **"How It Works"** header button.
    - **Acceptance:** Visiting `/simulator`, `/telemetry`, or `/analytics` presents the 3-step visual welcome card, clicking **"Load Demo Scenario"** populates an interactive preset, and clicking **"Start Guided Tour"** steps through the 3 highlighted controls in plain English.
11. **REQ-11 — Visual-First Density & `"Under the Hood"` Evaluator Toggle**:
    - **Current:** Mathematical formulas ($\tilde{T}_{i,l}$), ML validation terminology (`GroupKFold`), and dense text paragraphs are always visible on primary screens, creating visual clutter for general users.
    - **Target:** Default views (`Under the Hood: OFF`) use visual tyre icons, car track-position graphics, colour-coded corner zones, and 1-sentence plain-English verdicts. Switching the global **`Under the Hood: ON`** toggle in the top bar reveals the fuel-corrected residual equation, `LightGBM` monotonic constraint proof, and held-out race benchmark tables for faculty/viva evaluation.
    - **Acceptance:** With `Under the Hood: OFF`, zero raw equations or benchmark tables clutter the primary workspace; toggling `Under the Hood: ON` immediately reveals the mathematical formulation and held-out `MAE` comparison table.

---

## 7. Architecture & Resume-Signal Justification

```
[Next.js 14 Web Workbench (TypeScript + Tailwind CSS)]
  ├── Dynamic Season & Multi-Filter KPI Header (Standings + Stint Filters)
  ├── Counterfactual Strategy Simulator (Recharts P10/P50/P90 + Stint Controls + CRUD Drawer)
  ├── Spatial Telemetry Dissector (uPlot 60fps HTML5 Canvas: 5,800 pts @ Δd = 1.0 m)
  └── ApexAI Race Engineer Drawer (Context-Grounded on Active Filters & Simulation)
                         │
                         │ Single Typed Gateway: apps/web/src/lib/api.ts (Zero silent catches)
                         ▼
[FastAPI Asynchronous Backend (apps/api)]
  ├── /api/v1/analytics/*  ──► Jolpica Live Sync + Pre-Materialized laps.parquet (Pandas/DuckDB)
  ├── /api/v1/strategy/*   ──► LightGBM Quantile Regressor (P10/P50/P90) + Traffic & Pit Loss Engine
  ├── /api/v1/telemetry/*  ──► FastF1 1.0m Spatial Interpolator + Hero-Race Parquet Cache
  ├── /api/v1/strategies/* & /bookmarks/* ──► SQLModel ORM (SQLite dev / PostgreSQL prod)
  └── /api/v1/ai/diagnose  ──► Gemini Structured Context Analyzer (+ Offline Deterministic Fallback)
```

| Architectural Choice | Why We Chose It | ₹15–35 LPA SWE/ML Interview Signal |
| :--- | :--- | :--- |
| **`uPlot` HTML5 Canvas** for Telemetry + **`Recharts`** for Stint Curves | $5,800\text{ m} \times 2\text{ drivers} \times 5\text{ channels} = 58,000$ points freezes SVG DOM (`Recharts`); Canvas renders in $< 15\text{ ms}$ at $60\text{ fps}$. | Demonstrates frontend rendering performance mastery (DOM SVG vs HTML5 Canvas memory/frame-time trade-offs). |
| **Two-Tier OLTP (`SQLModel`) + OLAP (`Parquet`/`DuckDB`) Storage** | User CRUD (`RaceStrategy`, `TelemetryBookmark`) needs relational ACID transactions; multi-season lap filtering and ML inference need columnar scans. | Proves systems-level understanding of Online Transaction Processing (OLTP) vs Online Analytical Processing (OLAP). |
| **Physics-Normalized `LightGBM` Quantile Regression ($\alpha \in \{0.1, 0.5, 0.9\}$)** | Decouples deterministic fuel burn ($\sim 0.033\text{ s/lap}$) from tyre wear, enforces monotonic degradation, and outputs calibrated uncertainty in $< 10\text{ ms}$. | Shows applied ML maturity: domain physics priors, group-holdout backtesting, monotonic constraints, and uncertainty calibration. |
| **Single Typed API Gateway (`api.ts`) + Offline Cache Determinism** | Eliminates TARS-style client fragmentation and guarantees `< 100 ms` responses even if college Wi-Fi drops during the Viva. | Highlights production reliability engineering, graceful degradation, and contract-first full-stack design. |

---

## 8. The 60-Second Hero Demo Choreography (4 Causal Beats)

1. **Beat 1 (0–15s) — Multi-Dimensional Filter & Live Context:**
   Open the workbench. Show auto-synced championship standings, then filter `Year: 2024` $\to$ `Grand Prix: Monza` $\to$ `Drivers: LEC vs PIA` $\to$ `Compound: HARD`. Point to the instant KPI summary table (`Mean Degradation`, `Pit Loss: 24.2s`, `Stint Count`).
2. **Beat 2 (15–35s) — Counterfactual Pit-Stop Simulation & CRUD Persistence:**
   Adjust Piastri's strategy from his actual 2-stop (`Pit L16 & L38`) to a counterfactual 1-stop (`Pit L16 -> HARD to L53`). Click **Simulate Counterfactual**. Show the `LightGBM` $\text{P10}/\text{P50}/\text{P90}$ cumulative race-time fan chart, traffic re-entry markers, and the **Held-Out Backtest Proof Badge** ($\text{MAE}$ vs linear baseline). Click **Save Strategy** to persist to SQLite.
3. **Beat 3 (35–50s) — $\Delta d = 1.0\text{ m}$ Spatial Telemetry Drill-Down:**
   Click Lap 37 from the stint chart to load `LEC` vs `PIA` in the `uPlot` 5-channel canvas. Drag the synchronized crosshair through *Variante Ascari* and *Parabolica* at $60\text{ fps}$, showing exact speed, throttle, brake, and cumulative $\Delta t(d)$ traces. Bookmark the corner via **Save Telemetry Bookmark**.
4. **Beat 4 (50–60s) — Data-Grounded `ApexAI` Diagnosis:**
   Click **Diagnose Filtered Strategy & Telemetry**. `ApexAI` reads the active filter state, counterfactual delta, and corner telemetry JSON, outputting a concise race-engineering brief explaining why Monza's $24.2\text{ s}$ pit loss and low thermal degradation favoured Leclerc's 1-stop.

---

## 9. Team Ownership Split, Dated 3-Week Schedule & Risk Register

### 9.1 Team Ownership Split
| Teammate | Primary Ownership | Owned Files / Modules |
| :--- | :--- | :--- |
| **Arya Salimatt (`1MS24CI024`)** | ML Pipeline & Backtesting, Counterfactual Simulator Page (`/simulator`), $\Delta d = 1.0\text{ m}$ Spatial Telemetry Page (`/telemetry`), Theme & `"Under the Hood"` Providers, Beginner Tutorial Engine, Visual Landing Page (`/`) | `apps/api/scripts/build_dataset.py`, `apps/api/app/ml/*`, `apps/api/app/services/telemetry.py`, `apps/api/app/api/v1/strategy.py`, `apps/web/src/app/simulator/page.tsx`, `apps/web/src/app/telemetry/page.tsx`, `apps/web/src/components/CounterfactualSimulator.tsx`, `apps/web/src/components/TelemetryCanvas.tsx`, `apps/web/src/components/FeatureTutorial.tsx` |
| **Aditya Jibrael (`1MS24CI008`)** | Dynamic Season/Standings Sync (Jolpica), Multi-Filter Analytics Page (`/analytics`), Strategy & Bookmark CRUD Slide-Over Drawer, Grounded `ApexAI` Service & Slide-Over Drawer | `apps/api/app/services/jolpica_sync.py`, `apps/api/app/api/v1/analytics.py`, `apps/api/app/api/v1/bookmarks.py`, `apps/api/app/api/v1/ai.py`, `apps/web/src/app/analytics/page.tsx`, `apps/web/src/components/AnalyticsFilterBar.tsx`, `apps/web/src/components/StrategyCrudDrawer.tsx`, `apps/web/src/components/ApexAiDrawer.tsx` |
| **Shared Contract (Locked Day 1)** | Canonical API Client, Root App Shell (`TopNav` + Theme/Mode Context) & Test Suite | `apps/web/src/lib/api.ts`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/page.tsx`, `apps/api/tests/test_api.py` |

### 9.2 Dated 3-Week Execution Schedule (`20-Oct-2026` to `30-Nov-2026`)
| Dates | Phase / Milestone | Concrete Deliverables & Verification Gate |
| :--- | :--- | :--- |
| **20-Oct to 22-Oct (48h)** | **Sprint 0: The First Vertical Slice** | Lock `api.ts`. Build `laps.parquet` (3 hero races), train `lgbm_pace_v1.joblib` + `backtest_metrics.json`, wire `POST /api/v1/strategy/simulate`, and render clickable Counterfactual Simulator + Save Strategy CRUD on `localhost:3000`. |
| **23-Oct to 27-Oct** | **Sprint 1: Multi-Filter Analytics & Full ML Corpus** | **Aditya:** Jolpica live standings sync + `GET /api/v1/analytics/stints` multi-filter KPI table & charts + `bookmarks.py` CRUD. **Arya:** Expand Parquet corpus to 2023–2025 dry races, add traffic re-entry detector, out-of-distribution badge, and Backtest Diagnostics modal. |
| **28-Oct to 01-Nov** | **Sprint 2: `uPlot` 1.0m Telemetry & Grounded `ApexAI`** | **Arya:** Upgrade telemetry resampler to $\Delta d = 1.0\text{ m}$ with $\Delta t(d)$, pre-cache hero telemetry, and mount 5-track `uPlot` canvas. **Aditya:** Build `POST /api/v1/ai/diagnose` (Gemini + deterministic fallback) and wire `ApexAI` drawer to active filter/simulation state. |
| **02-Nov to 05-Nov** | **Academic Exam/Demo Buffer Window** | Reduced ApexPulse load ($\le 1\text{ hr/day}$ bugfixes only) to protect **`AL58` CircuitBreak Algorithm Demo (`02–07 Nov`)** and **`CI53` ML AWS Certification (`04-Nov`)**. |
| **06-Nov to 08-Nov** | **Sprint 3: Gated `SHOULD`s & Integration Hardening** | Run full `pytest` + Playwright E2E suite. If all 5 MUSTs are 100% green on `06-Nov`, add 2D SVG GPS circuit map & DuckDB query wrapper. |
| **08-Nov 23:59 IST** | **🚨 48-HOUR MILESTONE 3 FREEZE** | **Hard freeze on all schemas, backend routes, ML weights, and npm/pip packages.** |
| **09-Nov** | **Tactile Demo Verification & Rehearsal** | Wi-Fi-off rehearsal, error-banner fault injection test, and 3 timed 60-second runs of the 4-Beat Hero Demo Flow. |
| **10-Nov-2026** | **🏆 Milestone 3: Complete Project Submission** | Live demonstration of Working Project, AI + Filtered Data Analytics, and CRUD to Ms. Shrilaxmi Gidd (5 Marks). |
| **11-Nov to 17-Nov** | **Milestone 4: IEEE Project Report Review** | Compile 11-section report with system architecture diagrams, held-out ML backtest tables, and live UI screenshots (`17-Nov-2026`, 3 Marks). |
| **18-Nov to 30-Nov** | **Milestone 5: Final Submission & Viva** | Final presentation deck, ZIP packaging, `28-Nov` 48-hour freeze, and final Viva defense (`30-Nov-2026`). |

### 9.3 Risk Register (Grounded in ASYNC '26 TARS Post-Mortem)
| Risk / Failure Mode | Root Cause in TARS | Concrete Prevention Gate in ApexPulse |
| :--- | :--- | :--- |
| **Silent Error Swallowing & Fake Metrics** | `.catch(() => [])` and hardcoded `latency_ms: 8.0` hid broken endpoints until stage demo. | Ban blank catches in `api.ts`; every failed request renders an honest red diagnostic banner with HTTP status + retry button. |
| **Multi-Track API Fragmentation** | 4 teammates created 9 separate fetch files with zero shared state. | Single `apps/web/src/lib/api.ts` file; daily merge to `main`; shared React state for active filter & simulation payload. |
| **Cold `FastF1` Download Timeouts ($30\text{s+}$)** | Live external scraping during a demo hangs when venue Wi-Fi throttles. | Pre-materialize `laps.parquet` and hero-race 1.0m telemetry caches in the repo so demo path runs 100% offline in $< 100\text{ ms}$. |
| **Tree Extrapolation on Unseen Stint Lengths** | GBDTs predict flat constants outside training range of `tyre_life`. | Enforce `monotone_constraints` on `tyre_life` ($+1$), add tail slope penalty, and display an explicit UI warning badge when extrapolating. |

---

## 10. Verified Acceptance Criteria Checklist

- [x] **AC-01:** `apps/api/data/laps.parquet` and `apps/api/models/lgbm_pace_v1.joblib` + `backtest_metrics.json` exist and are generated reproducibly via `python -m app.ml.train_and_backtest`.
- [x] **AC-02:** Held-out race backtest proves `LightGBM` (`P50`) achieves lower single-lap $\text{MAE}$ (`0.135s`) and lower cumulative stint error (`0.77s`) than the OLS Linear Compound Slope baseline (`0.283s`), with empirical $\text{P10–P90}$ coverage between $70\%$ and $90\%$ (`79.6%`).
- [x] **AC-03:** `POST /api/v1/strategy/simulate` returns actual vs counterfactual lap arrays, $\text{P10}/\text{P50}/\text{P90}$ uncertainty bands, traffic re-entry flags, and out-of-distribution warnings in $< 150\text{ ms}$.
- [ ] **AC-04:** `GET /api/v1/analytics/stints` filters stints across `year`, `grand_prix`, `driver`, `compound`, and `stint_number`, returning accurate KPI summaries and table rows.
- [x] **AC-05:** `GET /api/v1/telemetry/compare` returns $\Delta d = 1.0\text{ m}$ resampled telemetry including cumulative $\Delta t(d)$, rendered at $60\text{ fps}$ in `uPlot` / HTML5 Canvas.
- [ ] **AC-06:** Full CRUD lifecycle (`POST`, `GET`, `PUT`, `DELETE`) passes in `pytest` and UI for both `RaceStrategy` and `TelemetryBookmark`.
- [ ] **AC-07:** `POST /api/v1/ai/diagnose` generates strategic insights explicitly referencing the currently filtered stint KPIs, counterfactual simulation delta, and telemetry corner deficits.
- [x] **AC-08:** `apps/web/src/lib/api.ts` is the sole frontend API client, with zero `alert()` calls and zero silent `.catch(() => [])` masks.
- [ ] **AC-09:** Dedicated multi-page routes (`/`, `/simulator`, `/telemetry`, `/analytics`) and global slide-over drawers (`ApexAI` and `Saved Strategies CRUD`) render cleanly without single-page scroll clutter.
- [ ] **AC-10:** Theme switcher supports `System` (default via `prefers-color-scheme`), `Dark`, and `Light` modes across all pages and the HTML5 telemetry canvas.
- [ ] **AC-11:** Every feature page (`/simulator`, `/telemetry`, `/analytics`) provides both a 3-Step Visual Welcome Card (with **"Load Demo Scenario"**) and an Interactive Step-by-Step Spotlight Tour.
- [ ] **AC-12:** Default views are visual-first and free of raw LaTeX/jargon clutter, while toggling **`Under the Hood: ON`** reveals the physics-normalized residual equation ($\tilde{T}_{i,l}$) and held-out `LightGBM` benchmark tables.

---

## 11. Interview Narrative & Resume Bullets (₹15–35 LPA SWE / ML Band)

Once all acceptance criteria pass, Arya and Aditya will use these exact, verifiable resume bullets (populated with the verified numbers from `backtest_metrics.json`):

- **Resume Bullet 1 (ML Systems & Counterfactual Inference):**
  *"Built a counterfactual Formula 1 pit-strategy simulator in Python (`FastAPI`, `LightGBM`) across `12,276+` green-flag laps (`2023–2025`), decoupling Newtonian fuel-burn physics ($\approx 0.033\text{ s/lap}$) from non-linear tyre wear via monotonic constraints and calibrated $\text{P10}/\text{P50}/\text{P90}$ quantile regression, cutting held-out race stint prediction error by `52.2%` over per-compound linear baselines (`0.135s` vs `0.283s` MAE, `79.6%` empirical P10–P90 coverage)."*
- **Resume Bullet 2 (High-Frequency Telemetry & OLTP/OLAP Architecture):**
  *"Architected a two-tier storage and visualization pipeline pairing `SQLModel` (`PostgreSQL`/`SQLite`) for strategy CRUD with columnar `Apache Parquet` caches and $\Delta d = 1.0\text{ m}$ spatial interpolation (`NumPy`), rendering `50,000+` synchronized telemetry points at `60 fps` in `Next.js 14` via HTML5 Canvas with `< 25 ms` p95 API latency."*
- **Resume Bullet 3 (Full-Stack Analytics & Context-Grounded AI Engineering):**
  *"Engineered a live-synced motorsport analytics workbench (`Jolpica` + `FastF1`) featuring multi-dimensional stint filtering, dirty-air traffic re-entry detection, and a tool-grounded `Gemini` AI Race Engineer (`ApexAI`) with deterministic offline fallback for real-time undercut/overcut diagnostics."*

---

## 12. Socratic Interview & Decision Log (`brainstorming` + `gsd-spec-phase`)

| Round | Phase / Perspective | Core Question & Conflict Surfaced | Locked Decision & Rationale |
| :---: | :--- | :--- | :--- |
| **1** | **Phase 1: Wedge & Target User** *(Researcher)* | Initial response proposed *"drivers' stats, team stats and session stats just like F1.com + more features"*, conflicting with the goal to kill the "everything F1" framing. |Issued critical pushback against building a generic F1.com clone. Reframed stats/filters as a unified context bar feeding the core strategy & telemetry workbench. |
| **2** | **Phase 2: Competitor Audit** *(Simplifier)* | Team requested a mixture of telemetry, multi-page portal, and automatic race updates, assuming Antigravity could code everything effortlessly. | Executed live `firecrawl` audit (OpenF1, Jolpica, F1-Tempo, TracingInsights, RaceBox). Proved static stats and naive Monte Carlo loops are already solved; locked single `api.ts` guardrail and focused 85% of effort on backtested counterfactual simulation + $\Delta d = 1.0\text{ m}$ telemetry. |
| **3** | **Phase 3A: ML Formulation & Split** *(Researcher)* | How to define the target variable, features, and split without conflating fuel weight with tyre wear or leaking intra-race data. | Locked **Option A**: Fuel-corrected green-flag pace residual $\tilde{T}_{i,l}$ ($\gamma_{\text{fuel}} \approx 0.033\text{ s/lap}$) trained on 2023–2025 dry laps using a strict **by-race holdout split**. |
| **4** | **Phase 3B: Model Evaluation & Limits** *(Failure Analyst)* | How to prove `LightGBM` beats naive heuristics and prevent tree extrapolation / dirty-air confounding in counterfactuals. | Locked **Option A**: Benchmark against Naive Median and OLS Linear Compound Slope across Lap $\text{MAE}$, $\text{RMSE}$, and Cumulative Stint Error; output $\text{P10}/\text{P50}/\text{P90}$ quantile bands; enforce positive monotonicity on `tyre_life`; flag traffic re-entry ($< 1.5\text{ s}$) and out-of-distribution stint lengths. |
| **5** | **Phase 4: Feature Triage** *(Boundary Keeper)* | Which candidate features pass the 4 tests (Wedge, $<60\text{ s}$ demo, 3-week build, Honesty). | Locked **5 MUSTs** (Dynamic Filtered Analytics, LightGBM Counterfactual Simulator, $\Delta d=1.0\text{ m}$ Telemetry, Strategy/Bookmark CRUD, Grounded `ApexAI`), **2 gated SHOULDs** (2D GPS Track Map, DuckDB Parquet SQL), and **4 permanent CUTs** (WebSocket 20-car replay, fake Monte Carlo, ChromaDB FIA PDF RAG, 3D landing pages). |
| **6** | **Phase 5–7: Architecture, 48h Slice & Schedule** *(Seed Closer)* | How to prevent SVG lag, cold `FastF1` hangs, and TARS-style team merge collisions while protecting Nov 2–7 academic deadlines. | Locked `uPlot` Canvas + `Recharts`, Two-Tier `SQLModel` + `Parquet` storage, the **48-Hour First Vertical Slice** (`Parquet -> LightGBM -> FastAPI -> Next.js + Save CRUD`), the **Arya/Aditya domain split**, the `02–05 Nov` academic buffer, and the **`08-Nov 23:59 IST` 48-hour freeze**. |
| **7** | **Phase 8: Multi-Page Visual UX, Dual Theme & Layman Onboarding Pivot** *(UX Architect / `impeccable`)* | Single-page scrolling workbench felt text-heavy and overwhelming ("rocket science") to non-F1 users, lacked Light Mode, and mixed landing content with deep tools. | Locked **Multi-Page App Router** (`/`, `/simulator`, `/telemetry`, `/analytics`), **Slide-Over Drawers** for `ApexAI` & `CRUD`, **System/Dark/Light Theme Toggle**, **Dual-Layer Beginner Tutorials** (3-Step Visual Welcome Card + Interactive Spotlight Tour), and the **`"Under the Hood"` Evaluator Toggle** (see [`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)). |
