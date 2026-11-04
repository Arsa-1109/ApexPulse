# ApexPulse: Teammate Onboarding & Operational Guidelines

**Document Purpose:** Ground rules and integration invariants for pairing between **Arya Salimatt** (`1MS24CI024`) and **Aditya Jibrael** (`1MS24CI008`) on **ApexPulse** (Course: 24CIE554 Full Stack Development, Ramaiah Institute of Technology).  
**Target Milestone:** Milestone 3 Complete Project Submission (10-Nov-2026; 48-hour freeze: **08-Nov-2026 23:59 IST**).  
**Primary Reference:** [`SPEC.md`](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/.planning/SPEC.md)

---

## 1. Context & The Core Philosophy

We are building a standout engineering artifact that simultaneously achieves:
1. **Academic Excellence:** Maximum marks (20/20) under Ms. Shrilaxmi Gidd's rubric (CRUD persistence, dynamic data analytics/filtering, and AI integrated directly with filtered project data).
2. **Portfolio Grade:** A production-grade systems project showcasing high-performance full-stack web engineering, distributed ML pipelines, and real-time telemetry processing.

To avoid the architectural failure patterns observed during our ASYNC '26 hackathon post-mortem (silent error masks, nine conflicting API clients, late-stage cosmetic refactors, and unintegrated parallel tracks), both teammates must adhere strictly to the following six operational rules.

---

## 2. The 6 Non-Negotiable Operational Rules

### Rule 1: The Single `apps/web/src/lib/api.ts` Gateway (Zero Client Fragmentation)
- **The Failure Mode:** Writing ad-hoc `fetch()` calls or isolated service files (`liveApi.ts`, `mockApi.ts`, `analyticsService.ts`) in frontend components causes duplicate state, broken caching, and silent mock drift.
- **The Invariant:** All network requests in Next.js **must** route exclusively through `apps/web/src/lib/api.ts`.
- **Banned Coding Patterns:**
  - `fetch()` called directly inside React components or hooks.
  - Silent try/catch blocks that swallow backend 500s or network drops (e.g., `.catch(() => [])` or returning empty mock arrays).
  - Blocking UI modals like `window.alert()` or `confirm()`.
  - Synthetic client-side latency counters (e.g., hardcoding `latency_ms: 8.0`).
- **Required Behavior:** Every failed API call must throw or return a structured error that renders an honest, styled warning banner with an HTTP status code and a retry trigger.

### Rule 2: Contract-First Synchronization (Schemas Locked on Day 1)
- **The Failure Mode:** Developing UI components against assumed JSON payloads while backend routes use different parameter names.
- **The Invariant:** Before writing route logic or UI components, commit and merge:
  1. FastAPI Pydantic V2 schemas in [`apps/api/app/models/schemas.py`](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/apps/api/app/models/schemas.py).
  2. Matching TypeScript interfaces in `apps/web/src/lib/api.ts`.
- Neither teammate starts feature implementation until the schema definitions are committed to `main`.

### Rule 3: Repository Setup & Fast Offline Bootstrapping
- **The Failure Mode:** A teammate pulls the repository but cannot run it locally because FastF1 hangs for 40 minutes downloading raw multi-gigabyte session caches over home Wi-Fi.
- **The Invariant:**
  - Maintain the repository on GitHub with clean `.gitignore` exclusions (`.venv/`, `node_modules/`, `.next/`, and FastF1's `.cache/`).
  - Pre-generate and track a lightweight sample dataset (`apps/api/data/laps.parquet`, ~3 MB) covering the core hero races (e.g., 2024 Monza, Bahrain, Silverstone).
  - Include the pre-trained LightGBM model weights (`apps/api/models/lgbm_pace_v1.joblib`).
  - Ensure that cloning the repository and running `uvicorn` and `npm run dev` yields an interactive working application in under 60 seconds without mandatory live network downloads.

### Rule 4: Clear Scope Ownership & Multi-Page UX Invariants (See [`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md))
- **Multi-Page App Router & Contextual Drawers (No Single-Page Scroll Dump):**
  - `/` — Visual Landing Page (collaborative visual design led by Arya).
  - `/simulator` — Pit-Stop Strategy Simulator (Arya Lead).
  - `/telemetry` — $\Delta d = 1.0\text{ m}$ Spatial Telemetry & 2D Circuit Map (Arya Lead).
  - `/analytics` — Season, Standings & Multi-Filter Stint Explorer (Aditya Lead).
  - **Global Slide-Over Drawers:** Both **`ApexAI` Race Engineer** and **Saved Strategies / Bookmarks CRUD** live as contextual slide-over drawers accessible from all feature pages.
- **Visual-First, Beginner Tutorials & `"Under the Hood"` Toggle:**
  - Every feature page (`/simulator`, `/telemetry`, `/analytics`) must include **(a) a 3-Step Visual Welcome Card** on first visit with a 1-click **"Load Demo Scenario"** button and **(b) an Interactive Spotlight Tour**.
  - Default views must remain visual-first and free of raw equations/jargon; mathematical equations ($\tilde{T}_{i,l}$), `GroupKFold` validation proofs, and held-out `LightGBM` benchmark tables are revealed when the global **`Under the Hood: ON`** toggle is activated.
  - All views must support **Dark Mode**, **Light Mode**, and **Follow System Preference (Default)**.
- **Aditya's Domain (`/analytics`, Filtering, Slide-Over CRUD & Grounded `ApexAI`):**
  - Live season calendar and standings sync via Jolpica REST API + FastF1 schedules.
  - Multi-dimensional session filtering UI (`Year`, `Grand Prix`, `Driver`, `Tyre Compound`, `Stint Number`) and visual KPI cards on `/analytics`.
  - Strategy and Bookmark CRUD slide-over drawer (persisting user plans to SQLite/PostgreSQL).
  - Data-Grounded AI Race Engineer (`ApexAI`) slide-over drawer that analyses the active route's filtered table, counterfactual simulation, and telemetry output.
- **Arya's Domain (ML Core, `/simulator`, `/telemetry`, Theme/Tutorial Engine & `/` Landing Page):**
  - FastF1 lap ingestion and fuel-corrected pace residual dataset pipeline.
  - LightGBM Quantile Regressor ($\text{P10}/\text{P50}/\text{P90}$) with monotonic tyre life constraints and out-of-sample backtesting against linear baselines.
  - Counterfactual simulation API (`POST /api/v1/strategy/simulate`) and `/simulator` visual workbench with circuit pit loss and dirty-air traffic detection.
  - High-frequency spatial telemetry resampling ($\Delta d = 1.0\text{ m}$) and `/telemetry` 5-channel HTML5 Canvas + 2D GPS Circuit Map at 60 fps.

### Rule 5: Zero "Black-Box" Code (The Viva Defense Invariant)
- **The Requirement:** Course evaluators and technical interviewers will probe line-by-line mechanics.
- **The Agreement:** AI assistants (Antigravity, Cursor) may be used for rapid scaffolding, but no code is merged to `main` unless the author can explain from first principles:
  1. Exactly which endpoint or component is touched.
  2. The underlying mathematical, relational, or algorithmic transformation (e.g., why $\Delta d = 1.0\text{ m}$ distance interpolation avoids time-warping errors, or how quantile loss $\alpha=0.1, 0.9$ establishes confidence bounds).
  3. How the code is validated via `pytest` or a tactile browser interaction in under 30 seconds.

### Rule 6: Daily Integration & The 48-Hour Hard Freeze
- **Daily Rehearsal:** At 22:00 IST daily, merge active topic branches into `main`. Both teammates must boot both servers:
  - Backend: `uvicorn app.main:app --reload --port 8000` (verifying `pytest` passes).
  - Frontend: `npm run dev` on `http://localhost:3000`.
- **48-Hour High-Stakes Deadline Freeze:**
  - **Milestone 3 Freeze Date:** **08-Nov-2026 at 23:59 IST** (ahead of the 10-Nov-2026 evaluation).
  - **Final Viva Freeze Date:** **28-Nov-2026 at 23:59 IST** (ahead of the 30-Nov-2026 evaluation).
  - *Freeze Invariant:* During the final 48 hours, **zero** schema changes, route rewires, dependency updates, or UI component refactors are permitted. The remaining time is reserved entirely for offline fallback verification, slide preparation, and timed 60-second hero demo rehearsals.

---

## 3. The 48-Hour First Vertical Slice Milestone (`20-Oct` to `22-Oct`)

Before expanding into secondary charts, both teammates must deliver this working vertical loop:

```
[Raw Data: FastF1]
       │
       ▼ (apps/api/scripts/build_dataset.py)
[laps.parquet (3 Hero Races)]
       │
       ▼ (apps/api/app/ml/train_and_backtest.py)
[LightGBM P10/P50/P90 Model + backtest_metrics.json]
       │
       ▼ (POST /api/v1/strategy/simulate)
[FastAPI REST Engine]
       │
       ▼ (Single Gateway: apps/web/src/lib/api.ts)
[Next.js 14 Workbench UI]
       │
       ├── 1. Filter 2024 Monza & Pick Driver (LEC / VER / PIA)
       ├── 2. Adjust Stint Slider (Pit Lap + Compound)
       ├── 3. Click 'Simulate Counterfactual' -> View Delta Curve + Backtest Badge
       └── 4. Click 'Save Strategy' -> Persist to SQLite via SQLModel
```

---

## 4. Quick-Start Commands

### Backend (`apps/api`)
```bash
cd apps/api
python -m venv .venv
.\.venv\Scripts\activate   # Windows
pip install -r requirements.txt
pytest tests/
uvicorn app.main:app --reload --port 8000
```
*Health Check:* `http://127.0.0.1:8000/health`  
*Interactive API Docs:* `http://127.0.0.1:8000/docs`

### Frontend (`apps/web`)
```bash
cd apps/web
npm install
npm run dev
```
*Application URL:* `http://localhost:3000`

---

## 5. Ready-to-Send Handoff Message

Copy and share this message with Aditya alongside this document:

> "Hey Aditya, here are our core operational guidelines and architectural ground rules for **ApexPulse** (`24CIE554`, Milestone 3 on `10-Nov`). 
> 
> Key points:
> 1. We have locked a single-sentence wedge combining live-synced race stats, our ML counterfactual strategy simulator, 1.0m telemetry, and the grounded AI race engineer.
> 2. You own the dynamic season/standings sync, the multi-filter stint analytics table, the strategy CRUD UI, and the data-grounded `ApexAI` assistant (covering 100% of ma'am's rubric).
> 3. I own the ML dataset pipeline, the LightGBM backtesting engine, the simulation API, and the 1.0m `uPlot` telemetry canvas.
> 4. We are sharing one typed API gateway (`api.ts`), merging daily, and locking our first end-to-end vertical slice within 48 hours.
> 
> Check out [`GUIDELINES.md`](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/GUIDELINES.md) and [`SPEC.md`](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/SPEC.md) for full details."
