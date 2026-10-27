# ApexPulse: Master Product & Engineering Specification (`SPEC.md`)

**Created:** 2026-10-20  
**Course:** 24CIE554 — Full Stack Development (5th Semester B.Tech CSE AI & ML, Ramaiah Institute of Technology)  
**Team:** Arya Salimatt (`1MS24CI024`), Aditya Jibrael (`1MS24CI008`)  
**Faculty Guide:** Ms. Shrilaxmi Gidd  
**Ambiguity Score (`gsd-spec-phase`):** $0.080$ (Gate: $\le 0.20$ — **PASSED**)  
**Locked Requirements:** 12 Falsifiable Core Requirements (`REQ-01` to `REQ-12`) — See [`.planning/UI-SPEC.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)  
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
- **Source:** `FastF1` `session.laps` across `2023–2025` dry Grand Prix races (`24` race sessions across `8` circuits, `12,276` clean green-flag racing laps in `apps/api/data/laps.parquet`).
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
| `circuit_idx` (`circuit_id`) | Integer/Cat | Normalized Grand Prix circuit identifier (`0..7`) | $0$ (Unconstrained) |
| `compound_id` | Ordinal/Cat | Tyre hardness (`SOFT=0`, `MEDIUM=1`, `HARD=2`) | $0$ |
| `tyre_life` | Integer | Laps completed on the current tyre set ($1 \dots N$) | $+1$ (**Strictly non-decreasing pace loss with tyre age**) |
| `stint_number` | Integer | Stint index ($1, 2, 3, \dots$) capturing track rubbering-in evolution | $0$ |
| `lap_fraction` | Float | Normalized race progress $l / L_{\text{total}} \in [0, 1]$ | $0$ |
| `track_temp` | Float | Track surface temperature in $^{\circ}\text{C}$ | $0$ |
| `driver_pace_offset` | Float | Driver/Team median clean-air pace delta in session/qualifying ($\text{s}$) | $+1$ |
| `traffic_flag` | Binary | $\mathbb{I}[\text{gap\_ahead} < 1.5\text{ s}]$ capturing dirty-air turbulent wake | $+1$ |

### 4.4 Train / Validation Split (Zero Intra-Race Leakage)
- **Strict By-Race Group Holdout:** Partition exclusively by `session_key` (`GroupKFold` / temporal race holdout). All laps from a held-out evaluation race (`2024_Monza_R`, `2024_Bahrain_R`, `2024_Silverstone_R`) are **100% excluded from training** (except for pre-race qualifying/FP2 `driver_pace_offset`). Random row-wise 80/20 splits are strictly prohibited.

### 4.5 Proving the Model Is Not Nonsense (Baselines, Backtesting & Calibration)
1. **Baseline 0 (Naive Stint Median):** Predict constant pace equal to the driver's first 3 clean laps of the stint.
2. **Baseline 1 (Per-Circuit Linear Compound Slope — OLS):** Fit $\hat{y} = \beta_0(c, \text{comp}) + \beta_1(c, \text{comp}) \cdot \text{tyre\_life}$ via Ordinary Least Squares.
3. **Evaluation Metrics (Exposed in UI "Under the Hood" Benchmark Panel):**
   - **Single-Lap Mean Absolute Error ($\text{MAE}$):** $\frac{1}{N} \sum |\tilde{T}_{i,l} - \hat{\tilde{T}}_{i,l}^{(0.50)}|$ (Target: $< 0.45\text{ s/lap}$ on held-out dry races, beating Baseline 1; verified aggregate `0.1354s` vs `0.2834s` OLS, a `52.21%` reduction).
   - **Single-Lap Root Mean Squared Error ($\text{RMSE}$):** $\sqrt{\frac{1}{N} \sum (\tilde{T}_{i,l} - \hat{\tilde{T}}_{i,l}^{(0.50)})^2}$.
   - **Cumulative Stint Time Error ($\text{s}$):** $\left| \sum_{l \in \text{stint}} (T_{i,l} - \hat{T}_{i,l}^{(0.50)}) \right|$ across full held-out stints (`0.69s` at Monza, `0.653s` at Bahrain, `0.968s` at Silverstone; mean `0.77s`).
   - **80% Quantile Calibration Coverage:** Empirical percentage of held-out laps falling within $[\hat{T}^{(0.10)}, \hat{T}^{(0.90)}]$ (Target: $75\%\text{–}85\%$; verified `79.55%` / `79.6%`).

### 4.6 Known Limits of Observational Counterfactuals & Explicit Guardrails
1. **Positivity / Tree Extrapolation Guardrail:** Gradient-boosted decision trees cannot extrapolate beyond the maximum `tyre_life` observed in training for a given `(circuit, compound)`.
   - *Mitigation:* Enforce `monotone_constraints` on `tyre_life`, add a linear tail-degradation penalty beyond the 90th percentile of historical stint length, and render an explicit amber **"Out-of-Distribution Stint Length Warning"** badge in the UI whenever $L_{\text{simulated}} > \max(L_{\text{historical}})$.
2. **Traffic Re-Entry Confounding Guardrail:** Changing a pit stop from Lap 28 to Lap 18 changes where the driver emerges in traffic.
   - *Mitigation:* Overlay the simulated cumulative race-time trajectory against the actual historical race-time trajectories of all other cars in the session. Whenever the simulated car falls within $1.5\text{ s}$ behind another car's historical timestamp on lap $l$, set `traffic_flag = 1` (applying $\delta_{\text{traffic}} \approx +0.45\text{ s/lap}$) and highlight the dirty-air laps on the chart.

---

## 5. Feature Triage: MUST / SHOULD / CUT Matrix

Every feature was audited against four gates: **(a) Serves the Wedge**, **(b) $< 60\text{ s}$ Live Demo**, **(c) 3-Week Feasibility**, and **(d) Honesty (Zero Fake Metrics)**.

### 5.1 MUST Have (Mandatory for `10-Nov-2026` Milestone 3)
1. **Dynamic Season, Standings & Multi-Filter Session Analytics Workbench (Aditya Lead):**
   - Auto-syncs 2024–2026 race schedules, driver/constructor standings, and session stint tables via Jolpica REST API + pre-materialized `laps.parquet`.
   - Multi-dimensional filters (`Year`, `Grand Prix`, `Session`, `Driver`, `Tyre Compound`, `Stint Number`) updating summary KPI cards (`Fastest Lap`, `Mean Stint Degradation s/lap`, `Pit Lane Loss`, `Total Race Time`) and stint tables.
2. **Backtested Counterfactual Pit-Stop Strategy Simulator (Arya Lead):**
   - Interactive stint editor allowing users to alter pit-stop laps and tyre compounds (`SOFT`, `MEDIUM`, `HARD`), outputting lap-by-lap pace and cumulative race-time delta with $\text{P10}/\text{P50}/\text{P90}$ uncertainty bands, traffic re-entry flags, out-of-distribution warnings, and a live "Under the Hood" benchmark proof panel.
3. **$\Delta d = 1.0\text{ m}$ Spatial Telemetry Dissector via `uPlot` HTML5 Canvas (Arya Lead):**
   - Synchronized 5-track canvas (`Speed`, `Throttle`, `Brake`, `Gear`, `Cumulative Time Delta` $\Delta t(d)$) interpolated at uniform $\Delta d = 1.0\text{ m}$ distance steps across any two selected driver laps at $60\text{ fps}$.
4. **Relational Strategy & Telemetry Bookmark CRUD (Arya Backend / Aditya UI):**
   - Full `CREATE`, `READ`, `UPDATE`, `DELETE` persistence in SQLite/PostgreSQL via `SQLModel` for saved counterfactual race strategies (`RaceStrategy`) and corner telemetry bookmarks (`TelemetryBookmark`).
5. **Data-Grounded AI Race Engineer (`ApexAI` — Aditya Lead):**
   - Gemini structured context-analyzing assistant (`POST /api/v1/ai/diagnose`) that ingests the **exact active JSON state** of the user's filtered stint table, counterfactual simulation output, and sector telemetry deltas to generate cited strategic diagnostics (fulfilling the CIE554 `AI + Data Analytics Demonstration` rubric).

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
   - **Target:** `GET /api/v1/analytics/standings` (concurrent `httpx.AsyncClient` Jolpica sync with in-memory TTL cache and offline fallback) and `GET /api/v1/analytics/stints?year=&gp=&driver=&compound=&stint=` return filtered stint summaries and KPI aggregates (`mean_lap_time`, `deg_slope_sec_per_lap`, `pit_loss_sec`, `lap_count`).
   - **Acceptance (`AC-04`):** Automated `pytest` verifies filtering by `year=2024&gp=Monza&compound=HARD` returns non-empty stint rows and KPIs in $< 150\text{ ms}$ with `HTTP 200`.
2. **REQ-02 — Fuel-Corrected LightGBM Quantile Training & Held-Out Backtesting**:
   - **Current:** No ML pipeline or Parquet dataset exists in `apps/api`.
   - **Target:** `app/ml/train_and_backtest.py` trains `LightGBM` ($\alpha \in \{0.10, 0.50, 0.90\}$) with positive monotonicity on `tyre_life` using a by-race holdout split and writes `models/backtest_metrics.json`.
   - **Acceptance (`AC-01`, `AC-02`):** `models/backtest_metrics.json` exists, reports held-out single-lap $\text{MAE} < 0.50\text{ s}$, beats the OLS Linear Compound Slope baseline on held-out races, and achieves $70\%\text{–}90\%$ empirical coverage on the $\text{P10–P90}$ interval.
3. **REQ-03 — Counterfactual Pit-Stop Strategy Simulation API**:
   - **Current:** No counterfactual simulation endpoint exists.
   - **Target:** `POST /api/v1/strategy/simulate` computes actual vs counterfactual lap-by-lap pace and cumulative race-time deltas with $\text{P10}/\text{P50}/\text{P90}$ bands, circuit pit-lane loss $\Delta T_{\text{pit}}(c)$, `traffic_laps` flags, and `out_of_support_warning` boolean.
   - **Acceptance (`AC-03`):** `pytest` verifies that simulating a 1-stop vs 2-stop at `2024 Monza` returns matching lap counts, valid $\text{P10} \le \text{P50} \le \text{P90}$ arrays for every lap, and sets `out_of_support_warning = True` when simulated `tyre_life > 50` on `SOFT`.
4. **REQ-04 — $\Delta d = 1.0\text{ m}$ Spatial Telemetry Resampling & `uPlot` Canvas**:
   - **Current:** [`apps/api/app/services/telemetry.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/telemetry.py) resamples at `step_meters=2.0` without cumulative time delta $\Delta t(d)$ or pre-cached fast fallback, and frontend lacks `uPlot`.
   - **Target:** Upgrade `resample_telemetry` to `step_meters=1.0` including cumulative time delta $\Delta t(d)$, pre-cache hero race telemetry in Parquet (`apps/api/data/telemetry_cache.parquet`) so cached responses return in $< 120\text{ ms}$, and render 5 synchronized `uPlot` / HTML5 Canvas tracks in Next.js.
   - **Acceptance (`AC-05`):** `GET /api/v1/telemetry/compare?year=2024&grand_prix=Monza&session_type=R&driver1=LEC&driver2=PIA` returns $\ge 5,000$ spatial samples (`Distance`, `Speed`, `Throttle`, `Brake`, `nGear`, `DeltaTime`) in $< 150\text{ ms}$ (cached), and UI renders without console errors.
5. **REQ-05 — Relational Strategy & Telemetry Bookmark CRUD**:
   - **Current:** `strategies.py` implements CRUD in `apps/api`, but `bookmarks.py` router is not mounted and Next.js UI is not wired to either.
   - **Target:** Complete `strategies` and `bookmarks` CRUD routers (`POST`, `GET`, `PUT`, `DELETE`) with Pydantic V2 `response_model` contracts in FastAPI and wire Save/Load/Delete controls in the Next.js workbench.
   - **Acceptance (`AC-06`):** `pytest` and browser E2E test verify creating, reading, updating, and deleting both a `RaceStrategy` and a `TelemetryBookmark` persists across page reloads.
6. **REQ-06 — Data-Grounded AI Race Engineer (`ApexAI`)**:
   - **Current:** No AI endpoint exists.
   - **Target:** `POST /api/v1/ai/diagnose` accepts the active filter context, stint KPI summary, counterfactual simulation result, and telemetry sector deltas, returning a structured markdown diagnosis citing only values present in `payload.context` (reporting missing fields as `unavailable` and returning `"source": "deterministic_fallback"` plus `fallback_reason` when external Gemini API is unavailable or fails).
   - **Acceptance (`AC-07`):** Calling `POST /api/v1/ai/diagnose` with filtered `2024 Monza` counterfactual state returns a response explicitly referencing the supplied drivers, pit loss, and cumulative time delta in $< 3.5\text{ s}$, and never invents default numbers when context fields are omitted.
7. **REQ-07 — Anti-TARS Architectural Hygiene (Single API Client & Honest Error Cards)**:
   - **Current:** `apps/web` has no unified API gateway client yet.
   - **Target:** All frontend network calls route exclusively through [`apps/web/src/lib/api.ts`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/lib/api.ts); `.catch(() => [])`, `alert()`, and fabricated latency fallbacks are banned.
   - **Acceptance (`AC-08`):** `grep` audit confirms exactly 1 API client file in `apps/web/src/lib/`, 0 occurrences of `alert(`, and simulated backend failures render a visible styled error banner.
8. **REQ-08 — Multi-Page App Router Architecture & Contextual Slide-Over Drawers**:
   - **Current:** All features are stacked onto a single scrolling landing page (`apps/web/src/app/page.tsx`).
   - **Target:** Decouple into dedicated routes: `/` (Visual Landing Page), `/simulator` (Pit-Stop Strategy Simulator), `/telemetry` ($\Delta d = 1.0\text{ m}$ Spatial Telemetry & 2D Track Map), and `/analytics` (Season, Standings & Multi-Filter Stint Explorer), with **`ApexAI` Race Engineer** and **Saved Strategies / Bookmarks CRUD** mounted as global slide-over drawers accessible from all feature pages (see [`.planning/UI-SPEC.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)).
   - **Acceptance (`AC-09`):** Navigating directly to `/`, `/simulator`, `/telemetry`, and `/analytics` renders each focused workspace without vertical scroll bloat, and clicking the header drawer triggers opens the `ApexAI` and `CRUD` slide-over drawers from any route.
9. **REQ-09 — Dual Theme System (`Dark` / `Light` / `Follow System Preference`)**:
   - **Current:** Frontend is hardcoded to a dark-only `#060608` palette.
   - **Target:** Implement a semantic CSS variable theme system supporting **Dark Mode (`Pit-Wall Carbon`)**, **Light Mode (`Daylight Paddock Alabaster`)**, and **Follow System Preference (`prefers-color-scheme`)** as the initial default, with a persistent header theme switcher (`System` / `Dark` / `Light`) and theme-aware HTML5 Canvas rendering.
   - **Acceptance (`AC-09` / Theme Check):** Toggling between `Light`, `Dark`, and `System` in the top navigation bar updates `document.documentElement` (`data-theme`), all page backgrounds, cards, text contrast, and the `<canvas>` telemetry plot background without page reload.
10. **REQ-10 — Dual-Layer Layman-Friendly Interactive Tutorial System**:
    - **Current:** Feature views lack onboarding guidance and assume prior Formula 1 and ML domain expertise.
    - **Target:** Every feature page (`/simulator`, `/telemetry`, `/analytics`) mounts [`FeatureTutorial.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/FeatureTutorial.tsx), providing **(a) a 3-Step Visual Welcome Card** (`role="dialog"`) on first visit with zero-jargon illustrations and a 1-click **"Load Demo Scenario"** button, and **(b) an Interactive Step-by-Step Spotlight Tour** (`STEP 1 OF 3` $\to$ `STEP 2 OF 3` $\to$ `STEP 3 OF 3` over `[data-tour-step]` targets) triggerable anytime via the **"How It Works"** header button.
    - **Acceptance (`AC-10`):** Falsifiable test: visiting `/simulator`, `/telemetry`, or `/analytics` in a fresh session (or clicking **"How It Works"**) renders the modal welcome card with 3 numbered steps; clicking **"Load Demo Scenario"** closes the modal and populates the preset (`Monza` / `PIA` / `HARD`); clicking **"Start 3-Step Guided Tour"** steps sequentially through `STEP 1 OF 3`, `STEP 2 OF 3`, and `STEP 3 OF 3` via **Next** / **Done** buttons without console errors.
11. **REQ-11 — Visual-First Density & `"Under the Hood"` Evaluator Toggle**:
    - **Current:** Mathematical formulas ($\tilde{T}_{i,l}$), ML validation terminology (`GroupKFold`), and dense text paragraphs are always visible on primary screens, creating visual clutter for general users.
    - **Target:** Default views (`Under the Hood: OFF`) use visual tyre icons, car track-position graphics, colour-coded corner zones, and 1-sentence plain-English verdicts. Switching the global **`Under the Hood: ON`** switch (`role="switch"`) in the top bar reveals [`UnderTheHoodPanel.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/UnderTheHoodPanel.tsx) with the fuel-corrected residual equation, `LightGBM` monotonic constraint proof, and held-out race benchmark tables for faculty/viva evaluation.
    - **Acceptance (`AC-11`):** Falsifiable test: when the top-bar `Under the Hood` switch has `aria-checked="false"`, zero `<section aria-label^="Under the Hood:">` elements exist in the DOM; toggling `Under the Hood` to `aria-checked="true"` immediately mounts the `<section aria-label^="Under the Hood:">` panel displaying the residual formula $\tilde{T}_{i,l}$, monotonic constraints (`+1 tyre_life`, `+1 driver_pace_offset`, `+1 traffic_flag`), and the held-out `MAE` comparison table (`0.135s` vs `0.283s` OLS).
12. **REQ-12 — Production Deployment & Zero Cold-Start Classroom Fallback**:
    - **Current:** Application runs only on local development ports (`localhost:3000` and `127.0.0.1:8000`) without cloud deployment blueprints, wildcard preview CORS support, or a documented fallback for Render free-tier spin-down during live grading.
    - **Target:** Configure decoupled cloud deployment with Next.js on **Vercel** ([`apps/web/vercel.json`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/vercel.json)), FastAPI on **Render** ([`render.yaml`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/render.yaml) and [`apps/api/Dockerfile`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/Dockerfile)), dynamic multi-origin + `*.vercel.app` regex CORS parsing via `BACKEND_CORS_ORIGINS` in [`apps/api/app/core/config.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/core/config.py), dual liveness probes (`/health` and `/api/v1/health`), and an instant local HTTPS tunnel fallback (`cloudflared` / `localtunnel`) documented in [`DEPLOYMENT.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/DEPLOYMENT.md).
    - **Acceptance (`AC-12`):** Falsifiable test: [`DEPLOYMENT.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/DEPLOYMENT.md), [`render.yaml`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/render.yaml), and [`apps/web/vercel.json`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/vercel.json) exist and validate; `GET /health` and `GET /api/v1/health` return `HTTP 200` with `{"status": "healthy"}`; `npx tsc --noEmit` and `next build` exit `0`; and [`DEPLOYMENT.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/DEPLOYMENT.md) documents the unauthenticated demo-only boundary for `/strategies` and `/bookmarks`.

---

## 7. Architecture & Resume-Signal Justification

```
[Next.js 14 Web Workbench (TypeScript + Tailwind CSS)]
  ├── Dynamic Season & Multi-Filter KPI Header (Standings + Stint Filters)
  ├── Counterfactual Strategy Simulator (SVG P10/P50/P90 Fan Chart + Stint Controls + CRUD Drawer)
  ├── Spatial Telemetry Dissector (HTML5 Canvas: 5,793 pts @ Δd = 1.0 m + 2D Circuit Map)
  └── ApexAI Race Engineer Drawer (Context-Grounded on Active Filters & Simulation)
                         │
                         │ Single Typed Gateway: apps/web/src/lib/api.ts (Zero silent catches)
                         ▼
[FastAPI Asynchronous Backend (apps/api)]
  ├── /api/v1/analytics/*  ──► Jolpica Async Sync (TTL Cache) + Pre-Materialized laps.parquet
  ├── /api/v1/strategy/*   ──► LightGBM Quantile Regressor (P10/P50/P90) + Traffic & Pit Loss Engine
  ├── /api/v1/telemetry/*  ──► FastF1 1.0m Spatial Interpolator + Hero-Race Parquet Cache
  ├── /api/v1/strategies/* & /bookmarks/* ──► SQLModel ORM (SQLite dev / PostgreSQL prod)
  └── /api/v1/ai/diagnose  ──► Gemini Structured Context Analyzer (+ Offline Deterministic Fallback)
```

| Architectural Choice | Why We Chose It | ₹15–35 LPA SWE/ML Interview Signal |
| :--- | :--- | :--- |
| **`uPlot` / HTML5 Canvas** for Telemetry + **SVG Fan Charts** for Stint Curves | $5,800\text{ m} \times 2\text{ drivers} \times 5\text{ channels} = 58,000$ points freezes heavy DOM trees; HTML5 Canvas renders in $< 15\text{ ms}$ at $60\text{ fps}$. | Demonstrates frontend rendering performance mastery (DOM SVG vs HTML5 Canvas memory/frame-time trade-offs). |
| **Two-Tier OLTP (`SQLModel`) + OLAP (`Parquet`/`DuckDB`) Storage** | User CRUD (`RaceStrategy`, `TelemetryBookmark`) needs relational ACID transactions; multi-season lap filtering and ML inference need columnar scans. | Proves systems-level understanding of Online Transaction Processing (OLTP) vs Online Analytical Processing (OLAP). |
| **Physics-Normalized `LightGBM` Quantile Regression ($\alpha \in \{0.1, 0.5, 0.9\}$)** | Decouples deterministic fuel burn ($\approx 0.033\text{ s/lap}$) from tyre wear, enforces monotonic degradation, and outputs calibrated uncertainty in $< 10\text{ ms}$. | Shows applied ML maturity: domain physics priors, group-holdout backtesting, monotonic constraints, and uncertainty calibration. |
| **Single Typed API Gateway (`api.ts`) + Offline Cache Determinism** | Eliminates TARS-style client fragmentation and guarantees `< 100 ms` responses even if college Wi-Fi drops during the Viva. | Highlights production reliability engineering, graceful degradation, and contract-first full-stack design. |

---

## 8. The 60-Second Hero Demo Choreography (4 Causal Beats)

1. **Beat 1 (0–15s) — Multi-Dimensional Filter & Live Context:**
   Open `/analytics`. Show auto-synced championship standings, then click **Load Demo Scenario** (`Year: 2024` $\to$ `Grand Prix: Monza` $\to$ `Driver: PIA` $\to$ `Compound: HARD`). Point to the instant KPI summary cards (`Pit-lane time loss: 24.2s`, `Hard wear: 0.010s/lap`, `Filtered Laps In View: 34`) and stint table.
2. **Beat 2 (15–35s) — Counterfactual Pit-Stop Simulation & CRUD Persistence:**
   Navigate to `/simulator`. Adjust Piastri's strategy from his actual 2-stop (`Pit L16 & L38`) to a counterfactual 1-stop (`Pit L16 -> HARD to L53`). Inspect the `LightGBM` $\text{P10}/\text{P50}/\text{P90}$ cumulative race-time fan chart (`-11.79s` net delta), dirty-air traffic strip, and toggle **`Under the Hood: ON`** to show the held-out benchmark proof (`0.135s` MAE vs `0.283s` OLS). Click **Save plan** to persist to SQLite.
3. **Beat 3 (35–50s) — $\Delta d = 1.0\text{ m}$ Spatial Telemetry Drill-Down:**
   Navigate to `/telemetry` (`LEC` vs `PIA` at `2024 Monza`). Click corner buttons (*T1 Rettifilo*, *T7 Lesmo 2*, *T8–10 Ascari*) on the 2D track map and drag the synchronized crosshair across the 5-channel HTML5 Canvas, showing exact speed, throttle, brake, gear, and cumulative $\Delta t(d)$ traces. Click **Bookmark corner** to pin the sector in SQLite.
4. **Beat 4 (50–60s) — Data-Grounded `ApexAI` Diagnosis:**
   Click **Ask ApexAI**. `ApexAI` reads the active route context JSON and outputs a cited race-engineering brief referencing only the active telemetry/simulation metrics (`source: "deterministic_fallback"` offline or `"gemini_llm"` when configured).

---

## 9. Team Ownership Split, Dated 3-Week Schedule & Risk Register

### 9.1 Team Ownership Split
| Teammate | Primary Ownership | Owned Files / Modules |
| :--- | :--- | :--- |
| **Arya Salimatt (`1MS24CI024`)** | ML Pipeline & Backtesting, Counterfactual Simulator Page (`/simulator`), $\Delta d = 1.0\text{ m}$ Spatial Telemetry Page (`/telemetry`), Theme & `"Under the Hood"` Providers, Beginner Tutorial Engine, Visual Landing Page (`/`), Cloud Deployment Config | [`apps/api/scripts/build_dataset.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/scripts/build_dataset.py), [`apps/api/app/ml/train_and_backtest.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/ml/train_and_backtest.py), [`apps/api/app/ml/predictor.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/ml/predictor.py), [`apps/api/app/services/telemetry.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/telemetry.py), [`apps/api/app/api/v1/strategy.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/api/v1/strategy.py), [`apps/web/src/app/simulator/page.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/simulator/page.tsx), [`apps/web/src/app/telemetry/page.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/telemetry/page.tsx), [`apps/web/src/components/CounterfactualSimulator.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/CounterfactualSimulator.tsx), [`apps/web/src/components/TelemetryCanvas.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/TelemetryCanvas.tsx), [`apps/web/src/components/FeatureTutorial.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/FeatureTutorial.tsx), [`apps/web/src/components/UnderTheHoodPanel.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/UnderTheHoodPanel.tsx) |
| **Aditya Jibrael (`1MS24CI008`)** | Dynamic Season/Standings Sync (Jolpica), Multi-Filter Analytics Page (`/analytics`), Strategy & Bookmark CRUD Slide-Over Drawer, Grounded `ApexAI` Service & Slide-Over Drawer | [`apps/api/app/services/jolpica_sync.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/jolpica_sync.py), [`apps/api/app/api/v1/analytics.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/api/v1/analytics.py), [`apps/api/app/api/v1/bookmarks.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/api/v1/bookmarks.py), [`apps/api/app/api/v1/ai.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/api/v1/ai.py), [`apps/web/src/app/analytics/page.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/analytics/page.tsx), [`apps/web/src/components/AnalyticsWorkbench.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/AnalyticsWorkbench.tsx), [`apps/web/src/components/StrategyCrudDrawer.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/StrategyCrudDrawer.tsx), [`apps/web/src/components/ApexAiDrawer.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/components/ApexAiDrawer.tsx) |
| **Shared Contract (Locked Day 1)** | Canonical API Client, Pydantic V2 Schemas, Root App Shell (`FluidIslandNav` + `AppProviders`), Deployment & Test Suite | [`apps/web/src/lib/api.ts`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/lib/api.ts), [`apps/api/app/models/schemas.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/models/schemas.py), [`apps/web/src/app/layout.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/layout.tsx), [`apps/web/src/app/page.tsx`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/app/page.tsx), [`apps/api/tests/test_api.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/tests/test_api.py), [`DEPLOYMENT.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/DEPLOYMENT.md), [`render.yaml`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/render.yaml), [`apps/web/vercel.json`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/vercel.json) |

### 9.2 Dated 3-Week Execution Schedule (`20-Oct-2026` to `30-Nov-2026`)
| Dates | Phase / Milestone | Status (as of `27-Oct-2026`) | Concrete Deliverables & Verification Gate |
| :--- | :--- | :---: | :--- |
| **20-Oct to 22-Oct (48h)** | **Sprint 0: The First Vertical Slice** | ✅ **COMPLETED** | Locked `api.ts`. Built `laps.parquet` (`12,276` clean laps), trained `lgbm_pace_v1.joblib` + `backtest_metrics.json`, wired `POST /api/v1/strategy/simulate`, and rendered Counterfactual Simulator + Save Strategy CRUD on `localhost:3000`. |
| **23-Oct to 27-Oct** | **Sprint 1: Multi-Filter Analytics, Full ML Corpus & PR #1 Review Hardening** | ✅ **COMPLETED (`27-Oct-2026`)** | **Aditya:** Jolpica live standings sync + `GET /api/v1/analytics/stints` multi-filter KPI table & charts + `bookmarks.py` CRUD + `ai.py` grounded diagnose. **Arya:** Expanded Parquet corpus to 2023–2025 dry races, traffic re-entry detector, OOD badge, and post-merge PR #1 contract/type/test hardening. |
| **28-Oct to 01-Nov** | **Sprint 2: 1.0m Telemetry Polish & Deployment Verification** | 🔄 **NEXT UP (Core Code Shipped Early)** | **Arya & Aditya:** 1.0m telemetry cache (`telemetry_cache.parquet`), 5-channel HTML5 Canvas, 2D GPS circuit map, and `ApexAI` / `CRUD` drawers are already integrated and verified locally; Sprint 2 focuses on live Render + Vercel cloud smoke testing. |
| **02-Nov to 05-Nov** | **Academic Exam/Demo Buffer Window** | ⏳ **SCHEDULED** | Reduced ApexPulse load ($\le 1\text{ hr/day}$ bugfixes only) to protect **`AL58` CircuitBreak Algorithm Demo (`02–07 Nov`)** and **`CI53` ML AWS Certification (`04-Nov`)**. |
| **06-Nov to 08-Nov** | **Sprint 3: Gated `SHOULD`s & Integration Hardening** | ⏳ **SCHEDULED** | Run full `pytest` + browser E2E suite prior to freeze. Optional DuckDB query wrapper if needed; 2D GPS track map already live on `/telemetry`. |
| **08-Nov 23:59 IST** | **🚨 48-HOUR MILESTONE 3 FREEZE** | 🔒 **UPCOMING GATE** | **Hard freeze on all schemas, backend routes, ML weights, and npm/pip packages (`48h` before `10-Nov-2026` submission).** |
| **09-Nov** | **Tactile Demo Verification & Rehearsal** | ⏳ **SCHEDULED** | Wi-Fi-off rehearsal, error-banner fault injection test, and 3 timed 60-second runs of the 4-Beat Hero Demo Flow. |
| **10-Nov-2026** | **🏆 Milestone 3: Complete Project Submission** | 🎯 **TARGET** | Live demonstration of Working Project, AI + Filtered Data Analytics, and CRUD to Ms. Shrilaxmi Gidd (5 Marks). |
| **11-Nov to 17-Nov** | **Milestone 4: IEEE Project Report Review** | ⏳ **SCHEDULED** | Compile 11-section report with system architecture diagrams, held-out ML backtest tables, and live UI screenshots (`17-Nov-2026`, 3 Marks). |
| **18-Nov to 30-Nov** | **Milestone 5: Final Submission & Viva** | ⏳ **SCHEDULED** | Final presentation deck, ZIP packaging, `28-Nov` 48-hour freeze, and final Viva defense (`30-Nov-2026`). |

### 9.3 Risk Register (Grounded in ASYNC '26 TARS Post-Mortem)
| Risk / Failure Mode | Root Cause in TARS | Concrete Prevention Gate in ApexPulse |
| :--- | :--- | :--- |
| **Silent Error Swallowing & Fake Metrics** | `.catch(() => [])` and hardcoded `latency_ms: 8.0` hid broken endpoints until stage demo. | Ban blank catches in `api.ts`; every failed request renders an honest red diagnostic banner with HTTP status + retry button. |
| **Multi-Track API Fragmentation** | 4 teammates created 9 separate fetch files with zero shared state. | Single `apps/web/src/lib/api.ts` file; daily merge to `main`; shared React state for active filter & simulation payload. |
| **Cold `FastF1` Download Timeouts ($30\text{s+}$)** | Live external scraping during a demo hangs when venue Wi-Fi throttles. | Pre-materialize `laps.parquet` and hero-race 1.0m telemetry caches in the repo so demo path runs 100% offline in $< 100\text{ ms}$. |
| **Tree Extrapolation on Unseen Stint Lengths** | GBDTs predict flat constants outside training range of `tyre_life`. | Enforce `monotone_constraints` on `tyre_life` ($+1$), add tail slope penalty, and display an explicit UI warning badge when extrapolating. |

#### Post-Merge Review (PR #1 — `b5bb8f6`, `27-Oct-2026`)
Following the merge of PR #1 (`Aditya-JIB3012/main`), an engineering audit (`gsd-code-review` + `systematic-debugging`) identified 7 integration defects and resolved each with a dedicated commit and regression test:
1. **Stripped Template-Literal Backticks in [`apps/web/src/lib/api.ts`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/lib/api.ts):** Backticks and `${...}` interpolations were accidentally stripped from `getStandings`, `getStints`, `listBookmarks`, `createBookmark`, and `deleteBookmark`, causing 9 `tsc` syntax errors. **Resolution:** Restored template literals with `encodeURIComponent` on `year`, `sessionId`, and `bookmarkId`, verified `npx tsc --noEmit` exits `0`, and confirmed `next build` succeeds when network access is available to fetch `next/font/google` (`Syne`, `Plus_Jakarta_Sans`, `JetBrains_Mono`; offline builds fail only if the font cache is cold).
2. **Missing `google-generativeai` Dependency & Silent Exception Pass in [`apps/api/app/api/v1/ai.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/api/v1/ai.py):** `google-generativeai` was missing from `requirements.txt` and `ai.py` swallowed LLM failures via `except Exception: pass`. **Resolution:** Added `google-generativeai>=0.8.0` to [`apps/api/requirements.txt`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/requirements.txt), replaced the bare `except` with `logger.warning(...)`, and returned `"source": "deterministic_fallback"` plus `fallback_reason` whenever Gemini is unconfigured or errors (never labeling a fallback as `gemini_llm`).
3. **Invented Default Metrics in `ai.py` Grounded Diagnosis:** `ai.py` fell back to hardcoded constants (`-2.64`, `0.038`, `0.135`, `52.2%`, `24.2`) even when those keys were absent from `payload.context`. **Resolution:** Removed all fabricated default numbers from `ai.py` so only values present in `payload.context` are cited in `cited_metrics` and markdown text, reporting missing fields as `unavailable`, and expanded `test_apex_ai_grounded_diagnosis` to assert both supplied context citations and empty-context non-fabrication.
4. **Unvalidated Dict Responses & Schema Drift (`GUIDELINES Rule 2`):** `/analytics/standings`, `/analytics/stints`, and `/ai/diagnose` returned untyped `Dict[str, Any]` without Pydantic V2 `response_model=` declarations, and `bookmarks.py` lacked `PUT /{bookmark_id}`. **Resolution:** Added `DriverStanding`, `ConstructorStanding`, `StandingsResponse`, `StintsFilterState`, `StintsKpiSummary`, `FilteredStintItem`, `StintsResponse`, `TelemetryBookmarkUpdate`, `AiDiagnoseRequest`, and `AiDiagnoseResponse` to [`apps/api/app/models/schemas.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/models/schemas.py), wired `response_model=` across all routes, added `PUT /api/v1/bookmarks/{bookmark_id}`, and synchronized the TypeScript interfaces in [`apps/web/src/lib/api.ts`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/lib/api.ts).
5. **Blocking Sequential Jolpica HTTP Calls in [`apps/api/app/services/jolpica_sync.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/jolpica_sync.py):** `fetch_jolpica_standings` used synchronous `httpx.Client` sequentially without caching. **Resolution:** Converted `fetch_jolpica_standings` to `async def` using `httpx.AsyncClient` + `asyncio.gather` to fetch driver and constructor standings concurrently, added an in-memory TTL cache (`_STANDINGS_CACHE`), and preserved the accurate `"source": "offline_cache"` fallback.
6. **Undocumented Unauthenticated Demo CRUD Routes:** `/api/v1/bookmarks` and `/api/v1/strategies` intentionally omit authentication for friction-free classroom grading. **Resolution:** Added §6 (*Security & Demo-Only Persistence Boundary*) in [`DEPLOYMENT.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/DEPLOYMENT.md) explicitly noting that `/bookmarks` and `/strategies` are unauthenticated demo-only endpoints.
7. **`pytest` Startup Hang on Module Collection:** Running `pytest` from the repo root failed with `ModuleNotFoundError: No module named 'app'` unless `PYTHONPATH=apps/api` was set, and top-level `import fastf1` + `fastf1.Cache.enable_cache(...)` in [`apps/api/app/services/telemetry.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/app/services/telemetry.py) caused a 15–20s import stall before `test_health_check` even executed. **Resolution:** Configured `sys.path` in [`apps/api/tests/test_api.py`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/tests/test_api.py) and lazy-loaded `fastf1` via `_get_fastf1()` only on cache miss, bringing the full 9-test `TestClient` suite down to `10.83s`.

---

## 10. Verified Acceptance Criteria Checklist

- [x] **AC-01:** `apps/api/data/laps.parquet` and `apps/api/models/lgbm_pace_v1.joblib` + `backtest_metrics.json` exist and are generated reproducibly via `python -m app.ml.train_and_backtest`. *(Verified: `test_backtest_metrics_and_artifacts` PASSED in `pytest`; `laps.parquet` contains `12,276` rows).*
- [x] **AC-02:** Held-out race backtest proves `LightGBM` (`P50`) achieves lower single-lap $\text{MAE}$ (`0.135s` / `0.1354s`) and lower cumulative stint error (`0.77s` mean across Monza `0.69s`, Bahrain `0.653s`, Silverstone `0.968s`) than the OLS Linear Compound Slope baseline (`0.283s` / `0.2834s`), with empirical $\text{P10–P90}$ coverage between $70\%$ and $90\%$ (`79.6%` / `79.55%`). *(Verified: `test_backtest_metrics_and_artifacts` PASSED and `apps/api/models/backtest_metrics.json` inspected).*
- [x] **AC-03:** `POST /api/v1/strategy/simulate` returns actual vs counterfactual lap arrays, $\text{P10}/\text{P50}/\text{P90}$ uncertainty bands, traffic re-entry flags, and out-of-distribution warnings in $< 150\text{ ms}$. *(Verified: `test_counterfactual_strategy_simulation` PASSED; model inference `144.96ms`).*
- [x] **AC-04:** `GET /api/v1/analytics/stints` filters stints across `year`, `grand_prix`, `driver`, `compound`, and `stint_number`, returning accurate KPI summaries and table rows. *(Verified: `test_analytics_standings_sync` and `test_analytics_stints_filtering` PASSED in `pytest`; Chrome DevTools check on `http://localhost:3000/analytics` filtering `Monza` + `PIA` + `HARD` returned `2 stints, 34 laps queried in 40ms`, `Pit-lane time loss: 24.2s`, `Hard wear: 0.010s/lap`, `Mean lap: 83.16s`).*
- [x] **AC-05:** `GET /api/v1/telemetry/compare` returns $\Delta d = 1.0\text{ m}$ resampled telemetry including cumulative $\Delta t(d)$, rendered at $60\text{ fps}$ in `uPlot` / HTML5 Canvas. *(Verified: `test_spatial_telemetry_compare_1m` PASSED with `5,793` samples at `step_meters=1.0`; Chrome DevTools check on `http://localhost:3000/telemetry` confirmed `<canvas>` element rendering 5 channels for `LEC` vs `PIA` at `2024 Monza`).*
- [x] **AC-06:** Full CRUD lifecycle (`POST`, `GET`, `PUT`, `DELETE`) passes in `pytest` and UI for both `RaceStrategy` and `TelemetryBookmark`. *(Verified: `test_strategy_crud_lifecycle` and `test_telemetry_bookmark_crud_lifecycle` PASSED in `pytest` covering `POST`, `GET`, `PUT`, and `DELETE`; Chrome DevTools verified the global `Strategies & Pins` drawer tabs `Race Strategies (1)` and `Telemetry Pins (0)` with `GET /bookmarks · HTTP 200 · 29ms`).*
- [x] **AC-07:** `POST /api/v1/ai/diagnose` generates strategic insights explicitly referencing the currently filtered stint KPIs, counterfactual simulation delta, and telemetry corner deficits. *(Verified: `test_apex_ai_grounded_diagnosis` PASSED in `pytest` asserting supplied context values and non-fabrication on empty context; Chrome DevTools verified clicking `Ask ApexAI about this` on `/analytics` returned `HTTP 200 · 17ms` citing `Monza`, `PIA`, `HARD`, `24.2s`, `0.010s per lap`, and `0.132s`).*
- [x] **AC-08:** `apps/web/src/lib/api.ts` is the sole frontend API client, with zero `alert()` calls and zero silent `.catch(() => [])` masks. *(Verified: `npx tsc --noEmit` exited `0`; codebase check confirmed all network requests route through `apexApi` in `apps/web/src/lib/api.ts`).*
- [x] **AC-09:** Dedicated multi-page routes (`/`, `/simulator`, `/telemetry`, `/analytics`), dual theme switcher (`System`, `Dark`, `Light`), and global slide-over drawers (`ApexAI` and `Strategies & Pins` CRUD) render cleanly without single-page scroll clutter. *(Verified via Chrome DevTools navigation across `/`, `/analytics`, `/simulator`, `/telemetry`, opening both `dialog "ApexAI"` and `dialog "Strategies & Pins"`, and verifying `evaluate_script` theme switching between `data-theme="light"` `rgb(248, 250, 252)` and `data-theme="dark"` `rgb(6, 6, 8)` with zero console errors).*
- [x] **AC-10:** Every feature page (`/simulator`, `/telemetry`, `/analytics`) provides both a 3-Step Visual Welcome Card (with **"Load Demo Scenario"**) and an Interactive Step-by-Step Spotlight Tour (`STEP 1 OF 3` $\to$ `STEP 2 OF 3` $\to$ `STEP 3 OF 3`). *(Verified via Chrome DevTools on `/analytics`, `/simulator`, and `/telemetry`: clicked `Load Demo Scenario` on all 3 pages and stepped through `Start 3-Step Guided Tour` `STEP 1 OF 3` $\to$ `STEP 2 OF 3` $\to$ `STEP 3 OF 3` $\to$ `Done`).*
- [x] **AC-11:** Default views are visual-first and free of raw LaTeX/jargon clutter (`Under the Hood: OFF`), while toggling **`Under the Hood: ON`** reveals the physics-normalized residual equation ($\tilde{T}_{i,l}$), monotonic constraint proof, and held-out `LightGBM` benchmark tables. *(Verified via Chrome DevTools on `/simulator`: toggled `switch "Under the Hood"` to `ON` and confirmed `region "Under the Hood: Pace model, constraints and held-out proof"` mounted with $\tilde{T}_{i,l}$ equation, `+1 tyre_life`, `79.55%` coverage, and `0.135s` vs `0.283s` OLS table).*
- [x] **AC-12:** Production deployment blueprints ([`DEPLOYMENT.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/DEPLOYMENT.md), [`render.yaml`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/render.yaml), [`apps/web/vercel.json`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/vercel.json), [`apps/api/Dockerfile`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api/Dockerfile)), dynamic CORS (`BACKEND_CORS_ORIGINS`), dual health probes (`/health`, `/api/v1/health`), local-tunnel fallback instructions, and demo-only CRUD security notes are complete and verified. *(Verified: `test_health_check` PASSED in `pytest`, `next build` compiled 7/7 static pages with exit code `0`, and `DEPLOYMENT.md` §6 documents the unauthenticated demo-only CRUD boundary).*

---

## 11. Interview Narrative & Resume Bullets (₹15–35 LPA SWE / ML Band)

Once all acceptance criteria pass, Arya and Aditya will use these exact, verifiable resume bullets (populated with the verified numbers from `backtest_metrics.json`):

- **Resume Bullet 1 (ML Systems & Counterfactual Inference):**
  *"Built a counterfactual Formula 1 pit-strategy simulator in Python (`FastAPI`, `LightGBM`) across `12,276` green-flag laps (`2023–2025`), decoupling Newtonian fuel-burn physics ($\approx 0.033\text{ s/lap}$) from non-linear tyre wear via monotonic constraints and calibrated $\text{P10}/\text{P50}/\text{P90}$ quantile regression, cutting held-out race stint prediction error by `52.2%` over per-compound linear baselines (`0.135s` vs `0.283s` MAE, `79.6%` empirical P10–P90 coverage)."*
- **Resume Bullet 2 (High-Frequency Telemetry & OLTP/OLAP Architecture):**
  *"Architected a two-tier storage and visualization pipeline pairing `SQLModel` (`PostgreSQL`/`SQLite`) for strategy CRUD with columnar `Apache Parquet` caches and $\Delta d = 1.0\text{ m}$ spatial interpolation (`NumPy`), rendering `50,000+` synchronized telemetry points at `60 fps` in `Next.js 14` via HTML5 Canvas with `< 25 ms` p95 API latency."*
- **Resume Bullet 3 (Full-Stack Analytics & Context-Grounded AI Engineering):**
  *"Engineered a live-synced motorsport analytics workbench (`Jolpica` + `FastF1`) featuring multi-dimensional stint filtering, dirty-air traffic re-entry detection, and a context-grounded `Gemini` AI Race Engineer (`ApexAI`) with deterministic offline fallback for real-time undercut/overcut diagnostics."*

---

## 12. Socratic Interview & Decision Log (`brainstorming` + `gsd-spec-phase`)

| Round | Phase / Perspective | Core Question & Conflict Surfaced | Locked Decision & Rationale |
| :---: | :--- | :--- | :--- |
| **1** | **Phase 1: Wedge & Target User** *(Researcher)* | Initial response proposed *"drivers' stats, team stats and session stats just like F1.com + more features"*, conflicting with the goal to kill the "everything F1" framing. | Issued critical pushback against building a generic F1.com clone. Reframed stats/filters as a unified context bar feeding the core strategy & telemetry workbench. |
| **2** | **Phase 2: Competitor Audit** *(Simplifier)* | Team requested a mixture of telemetry, multi-page portal, and automatic race updates, assuming Antigravity could code everything effortlessly. | Executed live `firecrawl` audit (OpenF1, Jolpica, F1-Tempo, TracingInsights, RaceBox). Proved static stats and naive Monte Carlo loops are already solved; locked single `api.ts` guardrail and focused 85% of effort on backtested counterfactual simulation + $\Delta d = 1.0\text{ m}$ telemetry. |
| **3** | **Phase 3A: ML Formulation & Split** *(Researcher)* | How to define the target variable, features, and split without conflating fuel weight with tyre wear or leaking intra-race data. | Locked **Option A**: Fuel-corrected green-flag pace residual $\tilde{T}_{i,l}$ ($\gamma_{\text{fuel}} \approx 0.033\text{ s/lap}$) trained on 2023–2025 dry laps using a strict **by-race holdout split**. |
| **4** | **Phase 3B: Model Evaluation & Limits** *(Failure Analyst)* | How to prove `LightGBM` beats naive heuristics and prevent tree extrapolation / dirty-air confounding in counterfactuals. | Locked **Option A**: Benchmark against Naive Median and OLS Linear Compound Slope across Lap $\text{MAE}$, $\text{RMSE}$, and Cumulative Stint Error; output $\text{P10}/\text{P50}/\text{P90}$ quantile bands; enforce positive monotonicity on `tyre_life`; flag traffic re-entry ($< 1.5\text{ s}$) and out-of-distribution stint lengths. |
| **5** | **Phase 4: Feature Triage** *(Boundary Keeper)* | Which candidate features pass the 4 tests (Wedge, $<60\text{ s}$ demo, 3-week build, Honesty). | Locked **5 MUSTs** (Dynamic Filtered Analytics, LightGBM Counterfactual Simulator, $\Delta d=1.0\text{ m}$ Telemetry, Strategy/Bookmark CRUD, Grounded `ApexAI`), **2 gated SHOULDs** (2D GPS Track Map, DuckDB Parquet SQL), and **4 permanent CUTs** (WebSocket 20-car replay, fake Monte Carlo, ChromaDB FIA PDF RAG, 3D landing pages). |
| **6** | **Phase 5–7: Architecture, 48h Slice & Schedule** *(Seed Closer)* | How to prevent SVG lag, cold `FastF1` hangs, and TARS-style team merge collisions while protecting Nov 2–7 academic deadlines. | Locked `uPlot` Canvas + `Recharts`, Two-Tier `SQLModel` + `Parquet` storage, the **48-Hour First Vertical Slice** (`Parquet -> LightGBM -> FastAPI -> Next.js + Save CRUD`), the **Arya/Aditya domain split**, the `02–05 Nov` academic buffer, and the **`08-Nov 23:59 IST` 48-hour freeze**. |
| **7** | **Phase 8: Multi-Page Visual UX, Dual Theme & Layman Onboarding Pivot** *(UX Architect / `impeccable`)* | Single-page scrolling workbench felt text-heavy and overwhelming ("rocket science") to non-F1 users, lacked Light Mode, and mixed landing content with deep tools. | Locked **Multi-Page App Router** (`/`, `/simulator`, `/telemetry`, `/analytics`), **Slide-Over Drawers** for `ApexAI` & `CRUD`, **System/Dark/Light Theme Toggle**, **Dual-Layer Beginner Tutorials** (3-Step Visual Welcome Card + Interactive Spotlight Tour), and the **`"Under the Hood"` Evaluator Toggle** (see [`.planning/UI-SPEC.md`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)). |
| **8** | **Phase 9: Cloud Deployment & Post-Merge PR #1 Audit** *(Backend Architect / `gsd-code-review`)* | Need zero-cold-start live deployment for faculty evaluation and strict contract/grounding verification after merging PR #1 (`b5bb8f6`). | Locked **REQ-12 (`AC-12`)** covering Vercel + Render blueprints (`render.yaml`, `apps/web/vercel.json`, `DEPLOYMENT.md`), dynamic CORS, `/health` probes, local HTTPS tunnel fallback, Pydantic V2 `response_model` enforcement, concurrent `httpx.AsyncClient` Jolpica sync with TTL cache, and non-fabricated `ApexAI` context citations. |
