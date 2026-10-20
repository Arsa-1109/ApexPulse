# ApexPulse: Project Charter & Technical Specification

> **Course:** 24CIE554 — Full Stack Development (5th Sem B.Tech CSE AI & ML)  
> **Institution:** Ramaiah Institute of Technology  
> **Student Authors:** Arya Salimatt (`1MS24CI024`), Aditya Jibrael (`1MS24CI008`)  
> **Faculty Guide:** Ms. Shrilaxmi Gidd (Assistant Professor, Dept. of CSE)  
> **Validation Report:** [`CRITICAL-VALIDATION.md`](file:///c:/Users/arsal/Documents/Second%20brain/Projects/ApexPulse/.planning/CRITICAL-VALIDATION.md)  
> **Academic Synopsis:** [`24cie554-project-synopsis-apexpulse.md`](file:///c:/Users/arsal/Documents/Second%20brain/Areas/Academics/24cie554-project-synopsis-apexpulse.md)

---

## 1. Executive Summary & Problem Statement
Formula 1 cars generate over 1.1 million data channels per second. Most fan tools provide static broadcast leaderboards without telemetry inspection, while open-source tools require writing manual Python scripts. 

**ApexPulse** is a decoupled full-stack motorsport intelligence platform that ingests raw timing and telemetry data via FastF1, resamples metrics along normalized circuit distance coordinates ($\Delta d = 1.0\text{ m}$), and serves interactive speed, throttle, brake, and gear traces alongside a CRUD race strategy workbench and RAG racecraft assistant.

---

## 2. Technical Stack & Repository Architecture

### Repository Layout: Monorepo (`c:\Users\arsal\Desktop\Codes\ApexPulse`)
```
ApexPulse/
├── apps/
│   ├── api/                 # FastAPI REST Backend (Python 3.11+)
│   │   ├── app/
│   │   │   ├── api/v1/      # REST Endpoints (auth, telemetry, strategies, bookmarks)
│   │   │   ├── core/        # Config, security, database session
│   │   │   ├── models/      # SQLModel / Pydantic schemas (User, Strategy, Bookmark)
│   │   │   ├── services/    # FastF1 ingestion, distance resampling, caching
│   │   │   └── main.py      # FastAPI entrypoint & router mounts
│   │   ├── tests/           # Pytest unit & integration test suite
│   │   ├── requirements.txt # FastF1, FastAPI, Uvicorn, SQLModel, Pydantic v2
│   │   └── .cache/          # FastF1 disk cache directory
│   └── web/                 # Next.js 14 Web Frontend
│       ├── src/
│       │   ├── app/         # App Router pages (telemetry, strategies, calendar)
│       │   ├── components/  # Recharts canvas, telemetry compare, strategy builder
│       │   └── lib/         # API client, types
│       ├── package.json
│       └── tsconfig.json
├── .planning/               # GSD project plans, roadmaps, and validation docs
└── README.md
```

---

## 3. Core Database Entities & CRUD Schemas (Milestone 2 Requirement)

ApexPulse implements relational schemas with full CRUD endpoints:

1. **User / Auth Entity (`User`):**
   - `id`: UUID (Primary Key)
   - `email`: String (Unique, Indexed)
   - `hashed_password`: String
   - `role`: Enum (`FAN`, `STRATEGIST`, `ADMIN`)
   - `created_at`: DateTime

2. **Race Strategy Entity (`RaceStrategy`):**
   - `id`: UUID (Primary Key)
   - `user_id`: UUID (Foreign Key -> User)
   - `grand_prix`: String (e.g., "Monza")
   - `year`: Integer (e.g., 2024)
   - `planned_stops`: Integer
   - `stints_config`: JSON (Stint details: tyre compound, lap start, lap end, estimated degradation)
   - `notes`: Text
   - `created_at` / `updated_at`: DateTime

3. **Telemetry Bookmark Entity (`TelemetryBookmark`):**
   - `id`: UUID (Primary Key)
   - `user_id`: UUID (Foreign Key -> User)
   - `session_id`: String (e.g., "2024-Monza-Q")
   - `driver1`: String (e.g., "VER")
   - `driver2`: String (e.g., "LEC")
   - `corner_or_sector`: String (e.g., "Variante del Rettifilo - Turn 1")
   - `notes`: Text
   - `created_at`: DateTime

---

## 4. Key RESTful API Contract (`apps/api`)

- `GET /health` -> Liveness check (`{ "status": "ok", "service": "ApexPulse API" }`)
- `POST /api/v1/auth/register` & `POST /api/v1/auth/login` -> JWT authentication
- `GET /api/v1/telemetry/compare` -> FastF1 resampled telemetry stream between two drivers
- `GET /api/v1/strategies/` -> List user's custom saved stint strategies
- `POST /api/v1/strategies/` -> Create new stint strategy
- `GET /api/v1/strategies/{id}` -> Get strategy details
- `PUT /api/v1/strategies/{id}` -> Update strategy parameters
- `DELETE /api/v1/strategies/{id}` -> Delete strategy
- `GET /api/v1/bookmarks/` & `POST /api/v1/bookmarks/` -> CRUD for telemetry bookmarks
