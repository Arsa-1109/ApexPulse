# ApexPulse Execution Roadmap & Milestones

> **Project:** ApexPulse (Formula 1 Telemetry Intelligence Platform)  
> **Target Course:** 24CIE554 Full Stack Development  
> **Course Milestones:** Milestone 2 Due: 09-Oct-2026 (5 Marks) | Milestone 3: 10-Nov-2026 | Final: 30-Nov-2026  

---

## Phase Breakdown

### Phase 1: Repository Scaffolding & Environment Initialization [DONE / ACTIVE]
- **Goal:** Monorepo scaffolding, Python virtual environment, package dependencies, and linting baseline.
- **Deliverables:**
  - Initialize `c:\Users\arsal\Desktop\Codes\ApexPulse`
  - Scaffolding `apps/api` with Python 3.13 venv and `requirements.txt` (`fastapi`, `uvicorn`, `sqlmodel`, `fastf1`, `pydantic`, `pytest`).
  - Scaffolding `apps/web` with Next.js 14 App Router and TypeScript.
  - Root configuration and `.planning/` directory structure.

### Phase 2: Backend RESTful Core & CRUD Strategy Engine [DUE: 09-OCT-2026] ⭐
- **Goal:** Full RESTful API with database persistence and FastF1 telemetry ingestion to fulfill Milestone 2 (5 Marks).
- **Deliverables:**
  - SQLModel schemas for `User`, `RaceStrategy`, and `TelemetryBookmark`.
  - SQLite (dev) / PostgreSQL (prod) connection pool with session dependency injection.
  - CRUD endpoints for Race Strategy with JSON stint plans.
  - FastF1 telemetry ingestion service with local disk cache and spatial resampling ($\Delta d = 1.0\text{ m}$).
  - Pytest suite covering authentication, strategy CRUD, and telemetry endpoints.
  - Interactive Swagger documentation (`/docs`) ready for faculty evaluation.

### Phase 3: Next.js Frontend Telemetry Canvas & Dashboard [DUE: 10-NOV-2026]
- **Goal:** Next.js 14 frontend interactive telemetry comparison viewer.
- **Deliverables:**
  - Driver & circuit selection dropdowns (Grand Prix calendar).
  - Multi-series telemetry graph (Speed, Throttle, Brake, Gear) using Recharts/Canvas.
  - Strategy builder UI with live stint degradation visualizer.
  - Tactile demo verification testing via browser.

### Phase 4: ApexAI RAG Strategist & Academic Submission [DUE: 30-NOV-2026]
- **Goal:** AI Pit-Wall Strategist integration, final end-to-end testing, and IEEE 10-section project report.
- **Deliverables:**
  - ChromaDB index over 2026 FIA regulations and session summaries.
  - Gemini API integration for natural language pit strategy suggestions.
  - End-to-end integration tests & final Viva presentation deck.
