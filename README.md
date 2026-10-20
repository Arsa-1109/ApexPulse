# ApexPulse: Formula 1 Telemetry Intelligence Platform

[![Course](https://img.shields.io/badge/Course-24CIE554%20Full%20Stack-red.svg)](file:///c:/Users/arsal/Documents/Second%20brain/Areas/Academics/24cie554-project-synopsis-apexpulse.md)
[![Status](https://img.shields.io/badge/Status-Milestone%202%20Ready-green.svg)](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/.planning/ROADMAP.md)

An asynchronous full-stack motorsport intelligence platform architected for high-density Formula 1 telemetry dissection, spatial delta comparison ($\Delta d = 1.0\text{ m}$), and strategic racecraft modeling.

## Subsystems
- **`apps/api`**: FastAPI REST backend, SQLModel relational database engine (SQLite / PostgreSQL), FastF1 timing ingestion and spatial telemetry resampler.
- **`apps/web`**: Next.js 14 App Router, Tailwind CSS, Recharts Canvas telemetry visualizer.
- **`.planning`**: GSD specifications, Phase roadmap, and anti-paperware validation audit.

## Quick Start (Backend API)
```bash
cd apps/api
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Visit `http://127.0.0.1:8000/docs` for the interactive OpenAPI documentation.
