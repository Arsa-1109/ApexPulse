# ApexPulse: Awwwards-Tier Landing Page & Interactive Workbench Implementation Plan

**Target Executor:** Gemini 3.8 Flash (or any fast execution agent)  
**Target Directory:** [`C:\Users\arsal\Desktop\Codes\ApexPulse\apps\web`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/apps/web)  
**Framework Stack:** Next.js 14.2.5 (App Router), React 18, TypeScript 5, Tailwind CSS 3.4  
**Governing Skills Embedded in This Blueprint:** `awwwards-hero-section`, `awwwards-motion-design`, `awwwards-sections`, `high-end-visual-design`, `baseline-ui`  
**Parent Specification:** [`SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/SPEC.md) · [`GUIDELINES.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/GUIDELINES.md)

---

## 1. Design Direction & Extraction Lock (Read First)

Before writing any code, the executing model MUST adhere strictly to these locked decisions from the skill pipelines:

### 1.1 Hero Extraction (`awwwards-hero-section` Phase 1 & 2)
- **Selected Architecture:** **Architecture B — The Asymmetric Split** (`min-h-[100dvh]`, `grid-cols-1 lg:grid-cols-[1.15fr_1fr]`, deliberate vertical tension between left typographic anchor and right interactive telemetry console). Do NOT blend with centered or 3D-card-explosion layouts.
- **Mode & Palette (Strict 3-Hue Cap):**
  1. **Base Surface:** Obsidian Carbon (`#060608` primary background, `#0B0B0F` inner hardware core, `#101016` alternate section tone). Never use flat `#000000`.
  2. **Primary Text & Hairlines:** Chalk White (`#F4F4F6`), Muted Zinc (`#A1A1AA` / `#71717A`), and subtle border hairlines (`rgba(255,255,255,0.08)`).
  3. **Single Primary Accent:** Formula 1 (F1) Timing Crimson/Papaya Flare (`#FF1E00`), supported *only* inside semantic telemetry readouts by diagnostic emerald (`#10B981` for time gained / green flag) and amber (`#F59E0B` for Out-of-Distribution (OOD) / dirty-air traffic warnings).
- **Typography System (`next/font/google` — Banned: `Inter`, `Roboto`, `Arial`, `Poppins`, `Open Sans`):**
  - **Display Headings (`--font-display`):** `Syne` (weights `600`, `700`, `800`). Hero `h1` uses `font-size: clamp(2.65rem, 5.4vw, 5.65rem)`, `letter-spacing: -0.035em`, `line-height: 0.94`, `text-wrap: balance`.
  - **UI & Editorial Body (`--font-sans`):** `Plus Jakarta Sans` (weights `400`, `500`, `600`, `700`), `text-pretty`.
  - **Telemetry, Equations & KPIs (`--font-mono`):** `JetBrains Mono` (weights `400`, `500`, `600`) with mandatory `tabular-nums` on every numeric readout so numbers never jitter when scrubbing.
- **Hero CTA Rule:** Maximum **ONE** Call to Action (CTA) button in the hero left column (`Launch Strategy Workbench`), built using the **Button-in-Button Island Architecture** (`rounded-full pl-7 pr-2 py-2 bg-[#FF1E00] text-white` containing a nested `size-9 rounded-full bg-black/25 flex items-center justify-center` with a `1.25px` stroke diagonal arrow `↗` that translates `group-hover:translate-x-0.5 group-hover:-translate-y-0.5`).

### 1.2 Motion Brief (`awwwards-motion-design` Phase 1 & 2)
- **Locked Motion Personality:** **PHYSICAL** (Apple-grade spring physics + razor-sharp hover snap).
- **The Three-Curve Maximum (CSS Keyword Easings `ease`, `ease-in`, `ease-out`, `ease-in-out` are BANNED):**
  1. `--spring-snappy` (CSS `linear()` spring: mass=1, stiffness=400, damping=30, duration `550ms–620ms`) — used for hero staggered entrance (`60ms`, `150ms`, `250ms`, `350ms`) and scroll-triggered section reveals.
  2. `--spring-smooth` (CSS `linear()` spring: mass=1, stiffness=200, damping=24, duration `500ms`) — used for switching counterfactual stint scenarios and morphing SVG $\text{P10}/\text{P50}/\text{P90}$ paths.
  3. `--ease-snap` (`cubic-bezier(0.22, 1, 0.36, 1)`, duration `160ms–180ms`) — used for all hover lifts (`translateY(-2px)`), card lifts (`translateY(-4px)`), and active press compression (`active:scale-[0.97]`).
- **60fps Compositor & Anti-TARS Invariant:**
  - Animate **ONLY** `transform` and `opacity` (plus SVG `d` / `cx` / `cy` attributes). Never animate `width`, `height`, `top`, `left`, `margin`, or `padding`.
  - **NO Three.js / WebGL shaders, NO blocking preloaders, NO `window.addEventListener('scroll')`.**
  - Apply `backdrop-blur` **ONLY** to the fixed `FluidIslandNav` and mobile menu modal—never on scrolling cards.
  - Gate all motion behind `@media (prefers-reduced-motion: reduce)`.

### 1.3 Haptic Hardware Enclosures (`high-end-visual-design` §4A)
- Every major interactive console and bento card MUST use the **Double-Bezel (Doppelrand)** nested architecture:
  - **Outer Shell (`.double-bezel-shell`):** `bg-white/[0.025] border border-white/[0.08] p-1.5 rounded-[2rem]`
  - **Inner Core (`.double-bezel-core`):** `bg-[#0B0B0F] rounded-[calc(2rem-0.375rem)] border border-white/[0.05] shadow-[inset_0_1px_1px_rgba(255,255,255,0.11)]`

---

## 2. Exact File Tree & Sequential Build Order

Create the following **9 files** in [`C:\Users\arsal\Desktop\Codes\ApexPulse\apps\web`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/apps/web) in this exact order:

```text
apps/web/
├── package.json                          (Already exists — do not bloat dependencies)
├── tsconfig.json                         [Step 1] TypeScript & @/* path alias config
├── next.config.mjs                       [Step 2] Next.js 14 configuration
├── postcss.config.mjs                    [Step 3] PostCSS & Tailwind plugin config
├── tailwind.config.ts                    [Step 4] Font variables & obsidian/telemetry tokens
└── src/
    ├── lib/
    │   ├── utils.ts                      [Step 5] cn() utility (clsx + tailwind-merge)
    │   └── api.ts                        [Step 6] Single Canonical FastAPI Gateway (REQ-07)
    ├── components/
    │   ├── FluidIslandNav.tsx            [Step 7] Floating glass pill nav + live /health probe
    │   ├── HeroTelemetryConsole.tsx      [Step 8] Right-hand Double-Bezel interactive console
    │   └── BentoWorkbenchSection.tsx     [Step 9] Below-the-fold sections (Proof, Bento, Marquee, Backtest, CRUD)
    └── app/
        ├── globals.css                   [Step 10] Spring easings, atmosphere, grain, reduced-motion
        ├── layout.tsx                    [Step 11] Syne + Plus Jakarta Sans + JetBrains Mono setup
        └── page.tsx                      [Step 12] Full Landing Page & Workbench composition
```

---

## 3. Step-by-Step File Specifications

### Step 1–5: Base Configuration & `cn()` Utility
1. **`tsconfig.json`**: Standard Next.js 14 strict TypeScript config with `"@/*": ["./src/*"]`.
2. **`next.config.mjs`**: `{ reactStrictMode: true }`.
3. **`postcss.config.mjs`**: `{ plugins: { tailwindcss: {}, autoprefixer: {} } }`.
4. **`tailwind.config.ts`**:
   - Map `fontFamily`: `display: ["var(--font-display)", "sans-serif"]`, `sans: ["var(--font-sans)", "sans-serif"]`, `mono: ["var(--font-mono)", "monospace"]`.
   - Map `colors`: `obsidian: { 950: "#060608", 900: "#0A0A0D", 800: "#101015", 700: "#181820" }` and `telemetry: { red: "#FF1E00", amber: "#F59E0B", emerald: "#10B981" }`.
5. **`src/lib/utils.ts`**: Export `cn(...inputs: ClassValue[])` using `twMerge(clsx(inputs))`.

---

### Step 6: Single Canonical API Gateway (`src/lib/api.ts`)
Must strictly enforce **Rule 1 of [`GUIDELINES.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/GUIDELINES.md)** and **REQ-07 of [`SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/SPEC.md)**:
- Base URL: `process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000"`.
- Generic wrapper `requestJson<T>(path, options)` returning:
  ```ts
  export interface ApiResult<T> {
    ok: boolean;
    status: number;
    data: T | null;
    error: string | null;
    measured_roundtrip_ms: number; // Measured honestly via performance.now()
  }
  ```
- Expose methods on `apexApi`:
  - `checkHealth(): Promise<ApiResult<HealthResponse>>` (`GET /health`)
  - `listStrategies(): Promise<ApiResult<RaceStrategyRead[]>>` (`GET /api/v1/strategies/`)
  - `createStrategy(userId: string, payload: RaceStrategyCreatePayload): Promise<ApiResult<RaceStrategyRead>>` (`POST /api/v1/strategies/?user_id=...`)
  - `deleteStrategy(strategyId: string): Promise<ApiResult<null>>` (`DELETE /api/v1/strategies/{id}`)
- **Anti-TARS Ban:** Never swallow errors with `.catch(() => [])`. Always populate `error` with the exact HTTP status or network error string so the UI renders an honest diagnostic card.

---

### Step 7: Floating Pill Navigation (`src/components/FluidIslandNav.tsx`)
- **Desktop Layout:** Detached floating pill (`fixed top-5 inset-x-0 z-40 flex justify-center px-4 pointer-events-none` $\to$ inner `<nav>` with `pointer-events-auto rounded-full backdrop-blur-2xl bg-[#0A0A0E]/85 border border-white/10 pl-4 pr-2.5 py-2`).
- **Elements:**
  1. **Brand Mark:** Live pulsing `#FF1E00` indicator dot + `APEXPULSE` (`font-display font-bold`) + `24CIE554` monospace pill.
  2. **Section Links:** `01 Counterfactual Lab` (`#workbench`), `02 Spatial Telemetry` (`#telemetry-bento`), `03 ML Backtest Proof` (`#ml-validation`), `04 Strategy CRUD` (`#strategy-crud`).
  3. **Live FastAPI `/health` Probe Button:** Calls `apexApi.checkHealth()` on mount and on click.
     - If `res.ok === true`: renders emerald pill `API LIVE · {res.measured_roundtrip_ms}ms`.
     - If `res.ok === false`: renders honest amber/zinc status pill `API: CACHE MODE` with tooltip explaining that `http://127.0.0.1:8000` is offline and pre-computed Parquet backtest data is active.
  4. **Mobile Hamburger (`< 768px`):** 2 ultra-thin horizontal `1.25px` lines that morph into a clean `X` (`rotate-45` / `-rotate-45`) and open a full-viewport glassmorphic navigation dialog (`role="dialog"`, `aria-modal="true"`).

---

### Step 8: Hero Interactive Console (`src/components/HeroTelemetryConsole.tsx`)
Encased in a **Double-Bezel (`.double-bezel-shell` > `.double-bezel-core`)** container on the right side of the Asymmetric Split Hero. Contains two live interactive tabs (`role="tablist"`):

1. **Tab 1 — `Counterfactual ML` (`2024 Monza GP · 53 Laps`):**
   - **3 Interactive Scenario Selector Buttons:**
     - **Scenario A (`1-Stop L16 Hard`):** `L1–16 MEDIUM → L17–53 HARD (37L)`. Net Delta: `-2.64 s` (`P10: -4.12 s`, `P90: -1.08 s`), `1` traffic lap, `37L / 40L` support (In-Distribution).
     - **Scenario B (`Actual 2-Stop Baseline`):** `L1–16 MED → L17–38 HARD → L39–53 HARD`. Net Delta: `0.00 s` (`P10: -1.15 s`, `P90: +1.22 s`), `0` traffic laps, `22L / 40L` support.
     - **Scenario C (`L29 Soft Gamble`):** `L1–29 MED → L30–53 SOFT (24L)`. Net Delta: `+4.85 s` (`P10: +2.40 s`, `P90: +7.90 s`), `5` traffic laps (`< 1.5s`), `24L / 18L max` support $\to$ triggers **Amber OOD Extrapolation & Traffic Hazard Banner**!
   - **Interactive SVG Fan Chart (`viewBox="0 0 500 190"`):**
     - Plots the 2-stop baseline reference line (`y=110`), the shaded $\text{P10–P90}$ calibrated quantile uncertainty band (`<path>`), the bold $\text{P50}$ trajectory curve, and a dynamic vertical pit-stop marker line (`PIT L{pitLap}`).
2. **Tab 2 — `1.0m Spatial Trace` (`LEC #16 vs PIA #81 · Lap 37`):**
   - **5 Selectable Monza Corner Pills (`tabular-nums`):**
     - `920m · T1 Variante del Rettifilo` (`LEC 346 km/h` vs `PIA 342 km/h`, Brake `98` vs `95 bar`, $\Delta t = -0.06\text{ s}$)
     - `1940m · T4 Variante della Roggia` (`138` vs `141 km/h`, $\Delta t = -0.02\text{ s}$)
     - `2880m · T7 Curva di Lesmo 2` (`189` vs `184 km/h`, Gear `5` vs `4`, $\Delta t = -0.14\text{ s}$)
     - `4120m · T8–10 Variante Ascari` (`244` vs `238 km/h`, Throttle `91%` vs `82%`, $\Delta t = -0.27\text{ s}$)
     - `5280m · T11 Curva Parabolica` (`228` vs `221 km/h`, Throttle `88%` vs `79%`, $\Delta t = -0.39\text{ s}$)
   - **2D SVG Monza Circuit Loop + Live Corner Beacon:** Highlights the active `(trackX, trackY)` coordinate on the Autodromo Nazionale Monza loop alongside a `tabular-nums` comparison matrix and an `ApexAI Micro-Diagnosis` footer.

---

### Step 9: Below-the-Fold Persuasion Sequence (`src/components/BentoWorkbenchSection.tsx`)
Must follow the exact **Section Sequence & Visual Rhythm** rules from `awwwards-sections` (no two adjacent sections share the same layout direction or background tone; zero generic 3-equal-card icon grids):

1. **Section 1 — Engineering Proof Metric Bar (`Proof Architecture C`, `bg-[#09090D] border-y border-white/[0.06] py-16`):**
   - 4 `tabular-nums` metrics in a 2×2 / 4-column strip:
     - `45,820` — *Clean Green-Flag Laps Indexed (`2023–2025` FastF1 Parquet Corpus)*
     - `1.0 m` — *Uniform Spatial Distance Interpolation Step ($\Delta d$ via NumPy)*
     - `0.38 s` — *Held-Out Race Single-Lap MAE (`LightGBM` Quantile Regressor)*
     - `< 15 ms` — *HTML5 Canvas (`uPlot`) 60fps Frame Budget for 58,000 Points*

2. **Section 2 — Asymmetric Bento Feature Showcase (`Feature Architecture A`, `id="telemetry-bento"`, `bg-[#060608] py-28`):**
   - **12-column asymmetric CSS Grid (`grid-cols-1 lg:grid-cols-12 gap-6`):**
     - **Primary Dominant Cell (`lg:col-span-7`, Double-Bezel):** **Physics-Normalized Fuel & Tyre Decomposition Visualizer**. Interactive toggle showing how subtracting Newtonian fuel burn ($\gamma_{\text{fuel}} \approx 0.033\text{ s/lap} \times (L_{\text{total}} - l)$) reveals true non-linear compound degradation ($\tilde{T}_{i,l}$) with positive monotonicity (`monotone_constraints = +1` on `tyre_life`). Includes an interactive Pit-Lap Slider (`Lap 12` to `Lap 42`) and Compound selector (`SOFT`, `MEDIUM`, `HARD`) that dynamically calculates predicted stint time, pit-lane loss (`24.2 s` at Monza), and dirty-air re-entry risk.
     - **Secondary Cell A (`lg:col-span-5`, Double-Bezel):** **Multi-Channel $\Delta d = 1.0\text{ m}$ Spatial Telemetry Overlay Preview**. Interactive channel switcher (`Speed km/h`, `Throttle %`, `Brake Pressure`, `Cumulative Δt(d)`) rendering a razor-sharp dual-driver SVG waveform (`LEC` in `#FF1E00` vs `PIA` in `#E4E4E7`) across $0\text{ m} \to 5,793\text{ m}$.
     - **Secondary Cell B (`lg:col-span-5`, Double-Bezel):** **Tool-Grounded `ApexAI` Race Engineer (`REQ-06`)**. Interactive diagnostic prompt selector with 3 live queries (*"Why did the 1-stop beat Piastri's 2-stop at Monza?"*, *"Where did Leclerc gain 0.25s on Lap 37?"*, *"What happens if Verstappen pits on Lap 22 into traffic?"*), displaying the exact structured JSON context passed to `POST /api/v1/ai/diagnose` alongside the cited engineering output.
     - **Secondary Cell C (`lg:col-span-7`, Double-Bezel):** **Two-Tier OLTP (`SQLModel`) + OLAP (`Parquet`/`DuckDB`) Architecture Blueprint**. Visualizes how ApexPulse avoids cold `FastF1` 40-second hangs by serving pre-materialized columnar `.parquet` scans in `< 80 ms` alongside transactional SQLite/PostgreSQL CRUD.

3. **Section 3 — Visual Break: Horizontal Telemetry & Physics Marquee (`Break Architecture C`, `bg-[#0B0B10] border-y border-white/[0.06] py-5`):**
   - Continuous CSS hardware-accelerated ticker (`.marquee-track`) displaying real engineering invariants:
     `FUEL RESIDUAL: T_tilde = T_lap - T_base - 0.033*(L_total - l)  ///  SPATIAL GRID: Δd = 1.0m LINEAR INTERPOLATION  ///  QUANTILE LOSS: α ∈ {0.10, 0.50, 0.90}  ///  MONZA PIT LOSS: 24.2s  ///  SILVERSTONE PIT LOSS: 20.8s  ///  BAHRAIN PIT LOSS: 22.9s  ///  ZERO SILENT CATCHES (REQ-07)`

4. **Section 4 — How It Works & Held-Out Race Backtest Proof (`Process Architecture A`, `id="ml-validation"`, `bg-[#060608] py-28`):**
   - **Left Column (5 cols):** 4 numbered vertical pipeline steps connected by a `w-px bg-white/10` line (`01 Green-Flag Filtering & Fuel Normalization`, `02 By-Race Group Holdout Split`, `03 Monotonic Quantile LightGBM Training`, `04 Traffic & Support Horizon Guardrails`).
   - **Right Column (7 cols, Double-Bezel):** **Interactive Held-Out Race Backtest Benchmark Table (`REQ-02`)**.
     - Buttons to switch held-out test races: `2024 Monza GP`, `2024 Bahrain GP`, `2024 Silverstone GP`.
     - Compares **3 Models** side-by-side in `tabular-nums`:
       1. `Baseline 0: Naive Stint Median` (e.g., Monza Lap MAE: `0.84 s`, Cumulative Stint Error: `14.6 s`)
       2. `Baseline 1: OLS Linear Compound Slope` (e.g., Monza Lap MAE: `0.56 s`, Cumulative Stint Error: `7.9 s`)
       3. `ApexPulse LightGBM Quantile (P10/P50/P90)` (e.g., Monza Lap MAE: `0.37 s` **[-33.9% error reduction]**, Cumulative Stint Error: `3.1 s`, Empirical P10–P90 Coverage: `81.4%`).

5. **Section 5 — Live Multi-Filter Session Analytics & Strategy CRUD Workbench (`id="strategy-crud"`, `bg-[#0A0A0F] border-t border-white/[0.06] py-28`):**
   - Directly satisfies the **24CIE554 Milestone 3 (`10-Nov-2026`) Faculty Rubric** (*Data Analytics & Filtering + CRUD Persistence*):
   - **Multi-Dimensional Filter Bar:** Filter by `Grand Prix` (`All`, `Monza`, `Bahrain`, `Silverstone`), `Tyre Compound` (`ALL`, `SOFT`, `MEDIUM`, `HARD`), and `Driver` (`ALL`, `LEC`, `PIA`, `VER`, `NOR`, `HAM`).
   - **Filtered KPI Summary Strip (`tabular-nums`):** Dynamically computes `Filtered Stints Count`, `Mean Pace Residual`, `Mean Degradation Slope (s/lap)`, and `Circuit Pit Loss (s)` from the filtered dataset.
   - **Interactive SQLModel CRUD Persistence Card:**
     - Allows the user to save the currently configured counterfactual strategy via `apexApi.createStrategy()` (`POST /api/v1/strategies/`) or refresh saved strategies via `apexApi.listStrategies()`.
     - **Honest Error / Offline Handling (`REQ-07`):** If the local FastAPI server at `127.0.0.1:8000` is running, it persists directly to SQLite and displays the returned `UUID` and measured latency in milliseconds. If `127.0.0.1:8000` is not running, it renders an **explicit, styled HTTP diagnostic banner** showing the exact connection status, the command to start the backend (`uvicorn app.main:app --reload --port 8000`), and stage-saves the strategy in local state marked clearly as `[LOCAL SESSION BUFFER — START FASTAPI ON :8000 TO PERSIST TO SQLITE]` (never faking a database write!).

---

### Step 10–12: Global Styles, Root Layout & Page Assembly (`src/app/*`)

#### `src/app/page.tsx` Structure
1. **Skip-to-content accessibility link** (`sr-only focus:not-sr-only`).
2. **`<FluidIslandNav />`** (fixed top-5 floating glass pill).
3. **Hero Section (`id="top"`, `min-h-[100dvh]`, Architecture B Asymmetric Split):**
   - **Left Column (`animate-hero-1` to `animate-hero-4`):**
     - Microscopic eyebrow pill: `FORMULA 1 COUNTERFACTUAL STRATEGY & 1.0M TELEMETRY`
     - Viewport-scale display `h1` (`.hero-display-heading`):
       `Simulate the pit stop not taken.`
     - Muted subtext (**strictly $\le 20$ words** per `awwwards-hero-section` Phase 3):
       `Backtested gradient-boosted stint counterfactuals and 1.0 m spatial telemetry dissection for Formula 1 race engineering.` (16 words)
     - **Single Hero CTA (`.interactive-pill` Button-in-Button Island):**
       Links to `#workbench` with label `LAUNCH STRATEGY WORKBENCH` and nested circular `↗` icon wrapper.
   - **Right Column (`animate-hero-console`):**
     - `<HeroTelemetryConsole />` vertically offset to create deliberate asymmetric tension.
4. **`<BentoWorkbenchSection />`** (contains Sections 1–5 with an `IntersectionObserver` hook that attaches `.is-visible` to all `.reveal-on-scroll` elements at `threshold: 0.15` and unobserves after first trigger).
5. **Final CTA Banner (`CTA Architecture A`, `py-24 text-center`):**
   - Display heading, single Button-in-Button CTA to jump to `#strategy-crud` / API docs (`http://127.0.0.1:8000/docs`).
6. **Minimal Strip Footer (`Footer Architecture A`, `border-t border-white/10 py-10`):**
   - Brand mark, course metadata (`24CIE554 Full Stack Development · Ramaiah Institute of Technology`), team credits (`Arya Salimatt [1MS24CI024] & Aditya Jibrael [1MS24CI008]`), and quick links.

---

## 4. Pre-Delivery Quality Gates (Executor Must Verify)

Before finishing, the executing model must verify every check below:

| Gate Category | Requirement | Target |
| :--- | :--- | :--- |
| **Typography (`awwwards-hero`)** | Display font is `Syne` (`--font-display`), body is `Plus Jakarta Sans`, mono is `JetBrains Mono` with `tabular-nums`. Zero `Inter` or `Roboto`. | **PASS** |
| **Hero Subtext & CTA (`awwwards-hero`)** | Subtext is $\le 20$ words (16 words). Hero contains **only 1 CTA button** (no secondary "Learn more" button, no scroll-down chevron, no emojis). | **PASS** |
| **Viewport Budget (`baseline-ui`)** | Hero uses `min-h-[100dvh]` (never `h-screen`) and fits inside a single `1440×900` desktop viewport without clipping. | **PASS** |
| **3-Curve Motion (`awwwards-motion`)** | Only `--spring-snappy`, `--spring-smooth`, and `--ease-snap` are used. Zero `transition: all`. Only `transform` and `opacity` animated. `prefers-reduced-motion` respected. | **PASS** |
| **Double-Bezel (`high-end-visual-design`)** | All major cards and consoles use `.double-bezel-shell` wrapping `.double-bezel-core`. Primary buttons use Button-in-Button trailing icon circles. | **PASS** |
| **Anti-TARS Hygiene (`REQ-07`)** | Exactly 1 API client (`src/lib/api.ts`), 0 occurrences of `alert(`, 0 silent `.catch(() => [])`, and honest offline/error banner rendering. | **PASS** |
| **Build & Dev Server Verification** | `npm run build` (or `npx tsc --noEmit`) passes with 0 TypeScript errors, and `chrome-devtools-mcp` verifies `http://localhost:3000` renders with 0 console errors. | **PASS** |

---

## 5. Ready-to-Copy Execution Prompt for Gemini 3.8 Flash

Switch your model selector to **Gemini 3.8 Flash** and paste this exact prompt:

```markdown
Read `C:\Users\arsal\Desktop\Codes\ApexPulse\LANDING-PAGE-PLAN.md` completely and execute Steps 1 through 12 in `C:\Users\arsal\Desktop\Codes\ApexPulse\apps\web` to build the ApexPulse landing page and interactive workbench.

Strict Execution Rules:
1. Follow the exact 9-file structure, design tokens, Double-Bezel hardware classes, 3-curve spring easing palette, and component specifications in `LANDING-PAGE-PLAN.md`.
2. Do not add extra npm dependencies beyond what is already in `apps/web/package.json` (plus `autoprefixer` if needed by PostCSS).
3. Enforce REQ-07 (Anti-TARS Invariant): all network calls go through `src/lib/api.ts`, zero `alert()`, zero silent `.catch(() => [])`.
4. After writing all files, run `npm install` and start the Next.js dev server in `C:\Users\arsal\Desktop\Codes\ApexPulse\apps\web`, then verify the live page at `http://localhost:3000` using `chrome-devtools-mcp` (checking desktop 1440x900, mobile 390x844, interactive tab switches, and console errors).
```
