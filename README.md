# ApexPulse: Formula 1 Strategy & Spatial Telemetry Platform

![Next.js](https://img.shields.io/badge/Frontend-Next.js%2014-black.svg)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688.svg)
![Deploy](https://img.shields.io/badge/Deploy-Vercel%20%2B%20Render-emerald.svg)

**ApexPulse** is a Formula 1 race-engineering, spatial telemetry, and counterfactual pit-stop strategy platform.

---

## Features & Routes

- **Dedicated Workbenches:**
  - `/` — **Platform Overview & Interactive Circuit Explorer** across all 24 FIA World Championship circuits.
  - `/standings` — **Championship Standings:** Live-synced Drivers and Constructors classification tables across 2023–2026 seasons.
  - `/simulator` — **Counterfactual Pit-Stop Simulator:** Multi-stop strategy builder, tyre compound timeline, pit-exit traffic rejoin visualization, Safety Car / VSC injection, and calibrated `LightGBM` ($\text{P10}/\text{P50}/\text{P90}$) pace rollouts.
  - `/telemetry` — **$\Delta d = 1.0\text{ m}$ Spatial Telemetry Dissector:** Synchronized 60fps HTML5 Canvas (`Speed`, `Throttle`, `Brake`, `Gear`, `Time Delta`, 2026 active-aero / SoC channels), ghost-car replay, and interactive 3-sector circuit map.
  - `/analytics` — **Season & Stint Analytics:** Multi-dimensional session filtering, tyre degradation curves, constructor pace consistency, and race-trace charts.
- **Contextual Slide-Over Drawers:**
  - **`ApexAI` Race Engineer Drawer:** Strategy and corner telemetry diagnostics grounded on the active page state (supports optional `GEMINI_API_KEY` with deterministic offline fallback).
  - **Saved Strategies & Bookmarks Drawer:** Full `CREATE`, `READ`, `UPDATE`, `DELETE` persistence in SQLite / PostgreSQL via `SQLModel`.
- **Dark, Light & System Theme Support:** Defaults to system preference (`prefers-color-scheme`) with instant switching between **Pit-Wall Dark** and **Daylight Paddock Light**.
- **Interactive Onboarding:** Feature welcome cards and step-by-step spotlight tours on each workbench.

---

## Quick Start

### 1. Backend API (`apps/api`)
```bash
cd apps/api
python -m pip install -r requirements.txt
python -m pytest tests/ -v
python -m uvicorn app.main:app --reload --port 8000
```
- **Health Check:** `http://127.0.0.1:8000/health`
- **Interactive OpenAPI Docs:** `http://127.0.0.1:8000/docs`

### 2. Frontend Web App (`apps/web`)
```bash
cd apps/web
npm install
npm run dev
```
- **Web App URL:** `http://localhost:3000`
