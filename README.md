<div align="center">

# ApexPulse

**Formula 1 Race-Engineering, 1.0 m Spatial Telemetry & Counterfactual Pit-Stop Strategy Platform**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-apex--pulse--f1.vercel.app-E10600?style=for-the-badge&logo=vercel&logoColor=white)](https://apex-pulse-f1.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-14.2-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![LightGBM](https://img.shields.io/badge/LightGBM-Quantile%20P10%2FP50%2FP90-2E7D32?style=for-the-badge)](https://lightgbm.readthedocs.io/)
[![Deploy](https://img.shields.io/badge/Deploy-Vercel%20%2B%20Render-10B981?style=for-the-badge)](https://render.com/)

<br />

<img src="docs/screenshots/hero-overview.png" alt="ApexPulse Platform Overview in Pit-Wall Dark Theme" width="100%" />

</div>

---

## Engineering Highlights

- **Calibrated Quantile ML Strategy Engine (`lgbm_pace_v2`):** Trained on **70,166 real race laps across 72 Grands Prix (2023–2026)** using LightGBM with native C++ monotonicity constraints (`tyre_life`, `driver_pace_offset`, `traffic_flag`) and a non-crossing `P10 / P50 / P90` quantile envelope—achieving **0.4765 s** held-out single-lap MAE (**39.35% error reduction** vs. OLS baseline) and **84.71%** empirical interval coverage under strict by-race group holdout.
- **60fps Spatial Telemetry Dissector (`Δd = 1.0 m`):** Custom HTML5 Canvas renderer (`TelemetryCanvas.tsx`) synchronizing 6 telemetry channels (`Speed`, `Throttle`, `Brake`, `Gear`, `Cumulative Δt`, and `2026 Active Aero X/Z + 350kW MGU-K SoC`) with horizontal brush-zoom, ghost-lap playback, corner-delta tables, and interactive circuit mapping across 26 FIA circuits.
- **Counterfactual Pit-Stop & Pit-Exit Traffic Simulator:** Interactive multi-stop planner modeling tyre compound transitions, fuel-burn corrections (`γ = 0.033 s/lap`), Safety Car / VSC pit-loss discounts, and lap-by-lap wake/dirty-air rejoin windows (`<1.5 s` gap).
- **Context-Grounded `ApexAI` Race Engineer:** Server-Sent Events (SSE) streaming assistant (`POST /api/v1/ai/diagnose/stream`) backed by Google Gemini (`google-genai`) grounded on the active workbench's live numbers, with an automatic deterministic rule-based offline fallback when no API key is present.
- **Automated Data Pipeline & Production Hardening:** Scheduled GitHub Actions workflow (`sync-race-data.yml`) syncing FastF1/OpenF1/Jolpica datasets into columnar Parquet caches (`laps.parquet`, `telemetry_cache.parquet`), SQLModel CRUD persistence (SQLite WAL / PostgreSQL), sliding-window rate limiting (`X-Forwarded-For` aware), GZip middleware, and 4 pytest verification suites.

---

## Feature Showcase

### 1. Counterfactual Pit-Stop Simulator (`/simulator`)
Compare real race stints against custom 1-stop, 2-stop, or 3-stop counterfactuals with pit-exit rejoin traffic visualization (`<1.5 s` wake window), lap-by-lap air-quality strip, Safety Car / VSC injection, and LightGBM `P10–P90` uncertainty bands.

<img src="docs/screenshots/simulator.png" alt="Counterfactual Pit-Stop Simulator showing Pit-Exit Traffic and P10-P90 Cumulative Delta Chart" width="100%" />

---

### 2. Spatial Telemetry Dissector (`/telemetry`)
Metre-by-metre (`Δd = 1.0 m`) multi-driver telemetry comparison rendered on a 60fps HTML5 Canvas with ghost-lap scrubbing (`0.5x / 1x / 2x`), live cursor readouts, brush-to-zoom corner inspection, and 2026 active-aero / 350kW battery SoC channels.

<img src="docs/screenshots/telemetry.png" alt="Spatial Telemetry Dissector showing 6 synchronized HTML5 Canvas channels for NOR vs VER" width="100%" />

---

### 3. Season & Stint Degradation Analytics (`/analytics`)
Fuel-corrected tyre degradation curves (`Soft`, `Medium`, `Hard`, `Inter`, `Wet`) with empirical thermal-cliff markers, calibrated wear-rate crossover guides, race-trace worm charts, and circuit sector matrices.

<img src="docs/screenshots/analytics.png" alt="Season and Stint Analytics showing Tyre Degradation Curves and Compound Wear Guide" width="100%" />

---

### 4. `ApexAI` Race Engineer & Saved Strategies
Slide-over AI diagnostics grounded directly on the active simulator or telemetry slice, paired with a full `CREATE / READ / UPDATE / DELETE` Saved Strategies & Telemetry Bookmarks drawer persisted via SQLModel.

<img src="docs/screenshots/apexai-drawer.png" alt="ApexAI Race Engineer slide-over drawer explaining a 1-stop Yas Marina strategy" width="100%" />

---

### 5. Championship Standings (`/standings`) & Platform UX
- **Live-Synced Championship Tables:** Drivers and Constructors standings across the 2023–2026 seasons backed by Jolpica/Ergast snapshots.
- **Adaptive Theming & Navigation:** Instant switching between **Pit-Wall Dark**, **Daylight Paddock Light**, and system preference (`prefers-color-scheme`), paired with a floating navigation island, command palette, and guided per-workbench onboarding tours.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend · Next.js 14 (Vercel)"]
        UI["App Router Workbenches\n/ · /standings · /simulator · /telemetry · /analytics"]
        Canvas["60fps HTML5 Canvas\n1.0m Spatial Telemetry & Circuit Map"]
        Drawers["Slide-Over Drawers\nApexAI (SSE) · Saved Strategies CRUD"]
    end

    subgraph API["Backend · FastAPI + Uvicorn (Render / Docker)"]
        MW["CORS Regex · GZip Middleware\nSliding-Window Rate Limiter"]
        Routers["REST + SSE Routers (/api/v1)\nstrategy · telemetry · analytics · ai · strategies · bookmarks"]
        ML["LightGBM Quantile Engine\nlgbm_pace_v2 (P10 / P50 / P90)"]
        AI["ApexAI Service\nGoogle Gemini + Deterministic Fallback"]
    end

    subgraph Data["Storage & Automated Sync"]
        Parquet["Columnar Parquet & GeoJSON\nlaps.parquet · telemetry_cache.parquet · f1-circuits.geojson"]
        DB["SQLModel Persistence\nSQLite (WAL) / PostgreSQL"]
        GHA["GitHub Actions Cron\nsync-race-data.yml (FastF1 · OpenF1 · Jolpica)"]
    end

    UI --> MW
    Canvas --> MW
    Drawers --> MW
    MW --> Routers
    Routers --> ML
    Routers --> AI
    Routers --> Parquet
    Routers --> DB
    GHA -. "Auto-sync & pytest gate" .-> Parquet
```

---

## ML Model & Backtest Validation

The pace simulator runs **`lgbm_pace_v2`**, an ensemble of three LightGBM text boosters (`p10`, `p50`, `p90`) trained on **70,166 real laps across 72 races (2023–2026)** using 12 engineered features (`circuit_idx`, `compound_id`, `team_idx`, `tyre_life`, `stint_number`, `lap_fraction`, `track_temp`, `driver_pace_offset`, `circuit_deg_multiplier`, `gap_ahead_s`, `traffic_flag`, and `fuel_correction_s` at `γ = 0.033 s/lap`).

- **Physics-Informed Constraints:** Native C++ `monotone_constraints` enforce non-decreasing lap times with tyre wear (`tyre_life: +1`), driver pace offset (`+1`), and dirty-air traffic (`traffic_flag: +1`).
- **Non-Crossing Quantiles:** `p50` uses a Huber objective while `p10` / `p90` quantile boosters (`α = 0.10, 0.90`) are anchored to `p50` to guarantee a monotonic, non-crossing uncertainty envelope.
- **Validation Protocol:** Strict **By-Race Group Holdout** (`session_key` excluded from training) sourced directly from [`apps/api/models/backtest_metrics.json`](apps/api/models/backtest_metrics.json):

| Held-Out Evaluation Set | Laps | ApexPulse LightGBM MAE | OLS Linear Baseline MAE | Naive Median MAE | MAE Reduction vs. OLS | P10–P90 Coverage |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Aggregate Held-Out (3 Unseen Races)** | **2,755** | **0.4765 s** | 0.7857 s | 0.5235 s | **-39.35%** | **84.71%** |
| 2024 Bahrain GP (`2024_Bahrain_R`) | 1,024 | **0.3824 s** | 0.7608 s | 0.6775 s | **-49.74%** | 93.07% |
| 2023 Silverstone GP (`2023_Silverstone_R`) | 805 | **0.3831 s** | 0.6123 s | 0.4044 s | **-37.44%** | 91.18% |
| 2024 Monza GP (`2024_Monza_R`) | 926 | **0.6642 s** | 0.9839 s | 0.4884 s | **-32.50%** | 69.87% |

> **Quality Gates Verified:** Held-out MAE `< 0.50 s` (`0.4765 s` ✅) · Beats OLS baseline (`-39.35%` ✅) · Empirical P10–P90 coverage within `70%–90%` (`84.71%` ✅).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 14.2 (App Router), React 18, TypeScript 5.5, Tailwind CSS 3.4, Lucide Icons, HTML5 Canvas |
| **Backend API** | FastAPI, Uvicorn, Pydantic v2, Pydantic Settings, GZip Middleware, Custom Sliding-Window Rate Limiter |
| **ML & Scientific Stack** | LightGBM 4.5+, scikit-learn, NumPy, SciPy, Pandas, PyArrow (Parquet) |
| **Persistence & AI** | SQLModel / SQLAlchemy (SQLite WAL / PostgreSQL via `psycopg`), Google GenAI SDK (`google-genai`) |
| **Data & CI/CD** | FastF1, OpenF1, Jolpica/Ergast Snapshots, GitHub Actions (`sync-race-data.yml`), Pytest |
| **Deployment** | Vercel (`apps/web`), Render (`render.yaml`) & Non-Root Docker (`apps/api/Dockerfile`, `python:3.11-slim`) |

---

## API Overview

Interactive OpenAPI documentation is served at `/docs` when running the backend locally.

| Group | Key Endpoints | Purpose |
| :--- | :--- | :--- |
| **Health** | `GET /health`, `GET /api/v1/health` | Service liveness & version metadata |
| **Strategy Engine** | `POST /api/v1/strategy/simulate`, `POST /api/v1/strategy/optimize`, `GET /api/v1/strategy/backtest` | Counterfactual rollouts, heuristic/ML optimization (20 req/min), backtest metrics |
| **Spatial Telemetry** | `GET /api/v1/telemetry/compare`, `GET /api/v1/telemetry/laps` | `1.0 m` multi-driver channel traces & lap telemetry |
| **Analytics** | `GET /api/v1/analytics/{catalog,standings,stints,race-trace,sector-matrix}` | Session catalog, championship tables, stint degradation, race traces, sector splits |
| **ApexAI** | `POST /api/v1/ai/diagnose/stream`, `POST /api/v1/ai/diagnose` | Streaming & unary Gemini race-engineer diagnostics with offline fallback (15 req/min) |
| **Persistence** | `GET/POST/PUT/DELETE /api/v1/strategies/`, `GET/POST/PUT/DELETE /api/v1/bookmarks/` | Full CRUD for saved race strategies and telemetry bookmarks |

---

## Quick Start

### 1. Backend API (`apps/api`)
```bash
cd apps/api
python -m pip install -r requirements.txt
cp .env.example .env
python -m uvicorn app.main:app --reload --port 8000
```
- **Health Check:** `http://127.0.0.1:8000/health`
- **Interactive OpenAPI Docs:** `http://127.0.0.1:8000/docs`

### 2. Frontend Web App (`apps/web`)
```bash
cd apps/web
npm install
cp .env.example .env.local
npm run dev
```
- **Web App URL:** `http://localhost:3000`

### 3. Docker (Backend)
```bash
cd apps/api
docker build -t apexpulse-api .
docker run -p 8000:8000 --env-file .env apexpulse-api
```

---

## Environment Variables

| Scope | Variable | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| **Backend (`apps/api/.env`)** | `DATABASE_URL` | `sqlite:///./apexpulse.db` | SQLite (dev) or PostgreSQL (`postgresql+psycopg://...`) connection string |
| **Backend (`apps/api/.env`)** | `BACKEND_CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed frontend origins |
| **Backend (`apps/api/.env`)** | `SECRET_KEY` | Auto-generated on Render | Signing secret for backend security utilities |
| **Backend (`apps/api/.env`)** | `GEMINI_API_KEY` | *(Optional)* | Enables live Google Gemini `ApexAI` responses; omits cleanly to deterministic fallback |
| **Backend (`apps/api/.env`)** | `FASTF1_CACHE_DIR` | `./.fastf1_cache` | Local cache path for FastF1 ingestion scripts |
| **Frontend (`apps/web/.env.local`)** | `NEXT_PUBLIC_API_BASE_URL` | `http://127.0.0.1:8000` | Base URL for the FastAPI backend (e.g., Render deployment URL in production) |

---

## Verification & Testing

```bash
# Backend integration, AI streaming, ML integrity & security tests
cd apps/api
python -m pytest tests/ -v

# Frontend type-checking, linting & production build
cd apps/web
npm run typecheck
npm run lint
npm run build
```
