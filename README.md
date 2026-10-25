# ApexPulse: Formula 1 Strategy & Spatial Telemetry Platform

[![Course](https://img.shields.io/badge/Course-24CIE554%20Full%20Stack-red.svg)](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/SPEC.md)
[![UI Spec](https://img.shields.io/badge/UI%20Spec-Multi--Page%20Visual%20UX-blue.svg)](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md)
[![Status](https://img.shields.io/badge/Status-Milestone%203%20Active-emerald.svg)](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/ROADMAP.md)

**ApexPulse** is a visual-first Formula 1 race-engineering and strategy platform built for **24CIE554 Full Stack Development** (Ramaiah Institute of Technology) by **Arya Salimatt (`1MS24CI024`)** and **Aditya Jibrael (`1MS24CI008`)**.

---

## Multi-Page Architecture & UX Features ([`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md))

- **Dedicated Feature Routes (Zero Single-Page Scroll Clutter):**
  - `/` — **Visual Landing Page & Route Hub** *(Bespoke visual design co-created with Arya)*.
  - `/simulator` — **Pit-Stop Strategy Simulator:** Visual tyre compound timeline, car traffic gap illustration, and calibrated `LightGBM` ($\text{P10}/\text{P50}/\text{P90}$) counterfactual rollout.
  - `/telemetry` — **$\Delta d = 1.0\text{ m}$ Spatial Telemetry Dissector:** Synchronized 5-channel 60fps HTML5 Canvas (`Speed`, `Throttle`, `Brake`, `Gear`, `Time Delta`) + interactive 2D GPS Circuit Map.
  - `/analytics` — **Season Standings & Stint Explorer:** Multi-dimensional session filtering and visual tyre degradation cards.
- **Contextual Slide-Over Drawers:**
  - **`ApexAI` Race Engineer Drawer:** Plain-English strategy and corner telemetry diagnostics grounded on the active page's state.
  - **Saved Strategies & Bookmarks CRUD Drawer:** Full relational `CREATE`, `READ`, `UPDATE`, `DELETE` persistence in SQLite / PostgreSQL via `SQLModel`.
- **Dark, Light & System Theme Support:** Defaults to **Follow System Preference (`prefers-color-scheme`)** with instant switching between **Pit-Wall Dark** and **Daylight Paddock Light**.
- **Dual-Layer Beginner Tutorials:** Every feature page includes a **3-Step Visual Welcome Card** (with a 1-click **"Load Demo Scenario"** button) and an **Interactive Step-by-Step Spotlight Tour**.
- **`"Under the Hood"` Evaluator Toggle:** Keeps primary views 100% visual and layman-friendly while allowing evaluators to toggle `ON` the physics-normalized pace residual equation ($\tilde{T}_{i,l}$), `GroupKFold` validation proof, and held-out race benchmark tables (`MAE: 0.135s`, `-52.2%` vs OLS).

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
