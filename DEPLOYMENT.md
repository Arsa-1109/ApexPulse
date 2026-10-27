# ApexPulse Production Deployment & Evaluator Presentation Guide

This guide provides the deployment strategy for **ApexPulse** (Course: **24CIE554 Full Stack Development**, Ramaiah Institute of Technology), built by **Arya Salimatt (`1MS24CI024`)** and **Aditya Jibrael (`1MS24CI008`)**.

---

## 1. Architecture & Deployment Strategy

ApexPulse consists of two independent tiers:
1. **Frontend:** Next.js 14 Web App in [`apps/web`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/web) &rarr; Deployed to **Vercel**.
2. **Backend:** FastAPI API in [`apps/api`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/apps/api) &rarr; Deployed to **Render** (or Docker).
3. **Emergency Classroom Fallback:** Instant HTTPS Local Tunnel (**Cloudflare Tunnel** or **Localtunnel**) directly from your laptop to protect against free-tier sleeping or slow campus Wi-Fi.

```
                      +-----------------------------+
                      |   Teacher / Evaluator's     |
                      |   Browser or Smartphone     |
                      +--------------+--------------+
                                     |
               HTTPS (Public URL)    |    HTTPS (Public URL)
                     +---------------+---------------+
                     |                               |
                     v                               v
         +-----------------------+       +-----------------------+
         |     Next.js (Web)     |       |    FastAPI (Backend)  |
         |        Vercel         | ----> |        Render         |
         |  (apps/web on :3000)  |       |  (apps/api on :8000)  |
         +-----------------------+       +-----------+-----------+
                                                     |
                                         +-----------+-----------+
                                         |  Pre-Materialized     |
                                         |  laps.parquet (3 MB)  |
                                         |  lgbm_pace_v1.joblib  |
                                         |  SQLite DB            |
                                         +-----------------------+
```

---

## 2. Step 1: Deploy Backend (`apps/api`) to Render

### Option A: 1-Click Render Blueprint (Recommended)
1. Push your latest code to GitHub (`https://github.com/Arsa-1109/ApexPulse`).
2. Log in to [Render Dashboard](https://dashboard.render.com/).
3. Click **"New +"** &rarr; **"Blueprint"**.
4. Select your `ApexPulse` repository.
5. Render will automatically detect [`render.yaml`](file:///c:/Users/arsal/Desktop/Codes/ApexPulse/render.yaml) and configure the web service with:
   - **Root Directory:** `apps/api`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/health`
6. Click **"Apply"**.

### Option B: Manual Web Service Setup
If not using Blueprints:
1. On Render, click **"New +"** &rarr; **"Web Service"**.
2. Connect your GitHub repository: `Arsa-1109/ApexPulse`.
3. Configure the following fields:
   - **Name:** `apexpulse-api`
   - **Language:** `Python 3`
   - **Branch:** `main`
   - **Root Directory:** `apps/api`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Instance Type:** `Free`
4. Expand **Advanced** &rarr; Add Environment Variables:
   - `PYTHON_VERSION`: `3.11.9`
   - `BACKEND_CORS_ORIGINS`: `http://localhost:3000,http://127.0.0.1:3000,https://*.vercel.app`
   - `DATABASE_URL`: `sqlite:///./apexpulse.db`
5. Set **Health Check Path** to `/health`.
6. Click **"Create Web Service"**.
7. Once deployment finishes, copy your Render API URL (e.g., `https://apexpulse-api.onrender.com`).

---

## 3. Step 2: Deploy Frontend (`apps/web`) to Vercel

1. Log in to [Vercel](https://vercel.com/).
2. Click **"Add New..."** &rarr; **"Project"**.
3. Import your `ApexPulse` GitHub repository.
4. In the **Configure Project** screen:
   - **Framework Preset:** `Next.js`
   - **Root Directory:** Click **"Edit"** and select `apps/web`.
5. Expand **Environment Variables** and add:
   - **Key:** `NEXT_PUBLIC_API_BASE_URL`
   - **Value:** `https://<YOUR-RENDER-BACKEND-NAME>.onrender.com` *(no trailing slash)*
6. Click **"Deploy"**.
7. Once deployed, test your live Vercel URL (e.g., `https://apexpulse.vercel.app`).

---

## 4. Step 3: Pre-Flight Verification Checklist

Before meeting your teacher, run these checks to ensure zero runtime surprises:

### 1. Test Backend Liveness
Run in terminal (replace with your Render URL):
```bash
curl -i https://apexpulse-api.onrender.com/health
```
**Expected response:**
```json
HTTP/2 200
{"status":"healthy","service":"ApexPulse API","version":"1.0.0"}
```

### 2. Test Model & ML Backtest Endpoint
```bash
curl -i https://apexpulse-api.onrender.com/api/v1/strategy/backtest
```
**Expected response:** HTTP 200 with JSON metrics showing `mae_reduction_vs_ols_pct` (~52.2%) and held-out Monza benchmark.

### 3. Test Frontend Feature Routes
Open your deployed Vercel domain in your browser:
1. `/` — Landing page loads with dark/light theme toggle.
2. `/simulator` — Counterfactual pit-stop simulator displays Monza P10/P50/P90 projections.
3. `/telemetry` — Spatial telemetry displays synchronized 5-channel canvas and 2D GPS circuit map.
4. `/analytics` — Session filter cards and stint tables load properly.

---

## 5. Step 4: Emergency Classroom Fallback (Zero Cold-Start Plan)

> [!IMPORTANT]
> **Free Tier Caveat:** Free web services on Render go to "sleep" after 15 minutes of inactivity. When woken up, they can take 45–60 seconds to spin up, which can create delays during a live teacher evaluation.
>
> **The Solution:** Keep your local development servers running on your laptop. If Render is sleeping or the classroom network is slow, share an instant, zero-latency public HTTPS URL generated from your local machine.

### Method A: Cloudflare Tunnel (Zero Account Needed)
1. In Terminal 1, run your backend:
   ```bash
   cd apps/api
   python -m uvicorn app.main:app --reload --port 8000
   ```
2. In Terminal 2, run your frontend:
   ```bash
   cd apps/web
   npm run dev
   ```
3. In Terminal 3, create an instant secure public HTTPS tunnel to your frontend:
   ```bash
   npx cloudflared tunnel --url http://localhost:3000
   ```
   *Cloudflare outputs a public URL like `https://random-words.trycloudflare.com` that anyone (including your teacher) can immediately open on phone or laptop!*

### Method B: Localtunnel
If Cloudflare is blocked by university firewall:
```bash
npx localtunnel --port 3000
```
This gives you a direct `https://*.loca.lt` URL.

---

## 6. Security & Demo-Only Persistence Boundary

> [!NOTE]
> **Unauthenticated Demo-Only CRUD Routes (`/api/v1/strategies` and `/api/v1/bookmarks`):**
> To allow friction-free live evaluation by faculty and examiners without login prompts or token setup during the 60-second viva walkthrough, the `/api/v1/strategies` and `/api/v1/bookmarks` endpoints intentionally have **no authentication** and are **demo-only**. Symbolic strategist identifiers (e.g., `student_1ms24ci024`, `student_1ms24ci008`) are resolved deterministically to demo records in SQLite (`apexpulse.db`). Do not expose these endpoints to untrusted public multi-tenant write workloads without adding authentication middleware and rate limiting.

---

## 7. Git Commit & Push Summary

All deployment configuration files have been prepared:
- `apps/api/app/core/config.py` — Dynamic CORS parser (handles comma-separated domains and `*.vercel.app` regex).
- `apps/api/app/main.py` — Multi-origin CORS middleware with `/health` liveness probe.
- `apps/api/Dockerfile` — Production container with `libgomp1` for LightGBM.
- `apps/api/.dockerignore` — Excludes local caches, `.venv`, and temporary files.
- `apps/api/.env.example` — Environment variable documentation for backend.
- `apps/web/.env.example` — Environment variable documentation for frontend.
- `apps/web/vercel.json` — Vercel Next.js framework specification.
- `render.yaml` — 1-click Render blueprint specification.
- `DEPLOYMENT.md` — This complete operational guide.
