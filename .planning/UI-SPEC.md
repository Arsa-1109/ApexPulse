# ApexPulse: Visual-First Multi-Page UI & UX Specification (`UI-SPEC.md`)

**Created:** 2026-10-25  
**Governing Skills:** `gsd-ui-phase`, `impeccable`, `uxui-principles`, `gsd-spec-phase`  
**Parent Specification:** [`SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/SPEC.md) · [`GUIDELINES.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/GUIDELINES.md)  
**Target Stack:** Next.js 14 App Router (`apps/web`), React 18, TypeScript 5, Tailwind CSS 3.4  

---

## 1. UX Philosophy & Anti-Complexity Mandate (`impeccable` + `uxui-principles`)

To prevent the application from feeling like "rocket science" to first-time visitors while preserving full academic and engineering depth for evaluators, ApexPulse enforces **four core UX laws**:

1. **Multi-Page Isolation (`Hick's Law` & `Operate Mode`):**
   - Never dump multiple complex workbenches onto a single scrolling landing page. Each core capability lives on its own dedicated App Router route (`/simulator`, `/telemetry`, `/analytics`) with a focused viewport budget.
2. **Visual-Over-Text Primacy (`Cognitive Load Reduction`):**
   - Default views ban multi-line technical paragraphs, raw mathematical notation, and uncontextualized acronyms. Every insight must be communicated first through **visual affordances** (tyre compound icons, car-gap track diagrams, colour-coded circuit maps, and 1-sentence plain-English verdicts).
3. **Progressive Disclosure via the `"Under the Hood"` Evaluator Toggle:**
   - Academic grading metrics (`LightGBM` quantile loss $\alpha \in \{0.10, 0.50, 0.90\}$, Newtonian fuel residual $\tilde{T}_{i,l}$, `GroupKFold(session_key)` zero-leakage split, and held-out `MAE` benchmark tables) are hidden by default and revealed smoothly when the user switches **`Under the Hood: ON`** in the top navigation bar.
4. **Zero-Jargon Beginner Onboarding (`Dual-Layer Tutorial System`):**
   - Every feature page includes both a **3-Step Visual Welcome Card** (with a 1-click **"Load Demo Scenario"** button) and an **Interactive Spotlight Tour** that highlights controls step-by-step in everyday English.

---

## 2. Multi-Page Next.js App Router Architecture & Contextual Drawers

```text
apps/web/src/app/
├── layout.tsx                 # Global ThemeProvider (System/Dark/Light), UnderTheHoodProvider, TopNav, Slide-Over Drawers
├── page.tsx                   # [/]           Visual Landing Page (Collaborative Design Phase with Arya)
├── simulator/
│   └── page.tsx               # [/simulator]  Pit-Stop Strategy Simulator (Arya Lead)
├── telemetry/
│   └── page.tsx               # [/telemetry]  1.0m Spatial Telemetry & 2D Circuit Map (Arya Lead)
└── analytics/
    └── page.tsx               # [/analytics]  Season Standings & Multi-Filter Stint Explorer (Aditya Lead)
```

### 2.1 Route-by-Route Surface Specifications

| Route | Surface Mode (`impeccable`) | Primary Visual Focal Point | Plain-English Purpose |
| :--- | :---: | :--- | :--- |
| **`/` (Landing Page)** | **Persuade** | High-impact visual hero & interactive route launcher cards *(Detailed visual design deferred to collaborative session with Arya)*. | Understand what ApexPulse does in 3 seconds and jump into a tool. |
| **`/simulator`** | **Operate** | **Visual Stint Timeline Bar** + **Interactive Car Track-Position & Traffic Gap Graphic** + **Time Gained/Lost Fan Chart**. | *"What happens if a driver pits earlier or later with softer or harder tyres?"* |
| **`/telemetry`** | **Operate** | **Interactive 2D GPS Circuit Map** (colour-coded by which driver is faster in each corner) + **Synchronized 5-Track `1.0m` Canvas**. | *"Compare two drivers metre-by-metre around the track to see where time is won or lost."* |
| **`/analytics`** | **Operate** | **Visual Championship Standings Strip** + **Visual Tyre Wear Comparison Bars** + **Multi-Filter Session Cards**. | *"Explore real race results, tyre life trends, and driver pace across the season."* |

### 2.2 Global Slide-Over Drawers (Accessible from Every Feature Page)

To eliminate page clutter and preserve active filter/simulation state across views, two capabilities live as sleek **Slide-Over Drawers** triggered from the global top navigation bar:

1. **`ApexAI` Race Engineer Drawer (`Right Slide-Over`, `w-full max-w-md`):**
   - Reads the active route's live JSON context (current `/simulator` stint plan, `/telemetry` corner comparison, or `/analytics` filter state).
   - Provides 3 one-click plain-English prompt chips (e.g., *"Explain why pitting on Lap 16 wins"*, *"Where is Leclerc faster on this lap?"*) plus custom query input via `POST /api/v1/ai/diagnose`.
   - When **`Under the Hood: ON`** is active, also displays the raw grounded JSON payload sent to the backend.
2. **Saved Strategies & Bookmarks CRUD Drawer (`Right Slide-Over`, `w-full max-w-md`):**
   - Full `CREATE`, `READ`, `UPDATE`, `DELETE` management for saved `RaceStrategy` plans and `TelemetryBookmark` corner pins persisted in SQLite/PostgreSQL via `apps/web/src/lib/api.ts`.
   - Displays honest HTTP status and roundtrip latency (`ms`), with an explicit offline session buffer warning if FastAPI on `:8000` is stopped (`REQ-07`).

---

## 3. Dual Theme System: Dark, Light & System Preference

ApexPulse supports both **Pit-Wall Dark Mode** and **Daylight Paddock Light Mode**, defaulting to **Follow System Preference (`prefers-color-scheme`)** on first load and persisting manual overrides (`"system" | "dark" | "light"`) in `localStorage` under `apexpulse-theme`.

### 3.1 Semantic CSS Variable Token Matrix (`globals.css` & `tailwind.config.ts`)

| Semantic Token | Dark Mode (`Pit-Wall Carbon`) | Light Mode (`Daylight Paddock Alabaster`) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#060608` | `#F8FAFC` | Primary page background |
| `--bg-surface` | `#0B0B0F` | `#FFFFFF` | Inner card / console core surface |
| `--bg-elevated` | `#12121A` | `#F1F5F9` | Secondary controls, pills, hover wells |
| `--bg-glass` | `rgba(10, 10, 14, 0.82)` | `rgba(255, 255, 255, 0.85)` | Top navigation & slide-over drawer glass |
| `--text-primary` | `#F4F4F6` | `#09090B` | Headings, primary numeric readouts |
| `--text-secondary` | `#A1A1AA` | `#475569` | Labels, plain-English explanations |
| `--text-muted` | `#71717A` | `#64748B` | Captions, axis units |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | `rgba(15, 23, 42, 0.09)` | Card and grid hairlines |
| `--accent-crimson` | `#FF1E00` | `#E10600` | Primary CTA, Driver 1 trace, active indicator |
| `--accent-contender` | `#38BDF8` | `#0284C7` | Driver 2 comparison trace (high contrast in both modes) |
| `--semantic-gain` | `#10B981` | `#059669` | Time saved / clean air window / API online |
| `--semantic-warn` | `#F59E0B` | `#D97706` | Traffic hazard / tyre cliff / OOD warning |

### 3.2 HTML5 Canvas Theme Reactivity (`/telemetry`)
- `TelemetryCanvas.tsx` subscribes to the active resolved theme (`dark` vs `light`) and dynamically switches canvas plot background (`#08080C` in Dark vs `#F8FAFC` in Light), grid hairlines, axis labels, and crosshair stroke (`#FFFFFF` in Dark vs `#0F172A` in Light) so 60fps telemetry traces maintain WCAG AAA contrast in both modes.

---

## 4. Dual-Layer Beginner Tutorial System (`REQ-10`)

Every feature page (`/simulator`, `/telemetry`, `/analytics`) implements a two-layer onboarding architecture so a complete layman can master the tool in under 20 seconds:

### 4.1 Layer 1: 3-Step Visual Welcome Card (First Visit per Route)
- Shown automatically on first visit to `/simulator`, `/telemetry`, or `/analytics` (tracked per-route in `localStorage`, e.g., `apexpulse-tutorial-seen-simulator`) and re-openable anytime via the **"How It Works"** header pill.
- **Strict Content Cap:** Maximum **3 visual cards** in a horizontal row, each containing:
  1. A bold visual diagram/icon (e.g., Tyre Compound icon, Pit Stop slider graphic, Verdict trophy badge).
  2. A 3–5 word title (e.g., `1. Pick a Driver`, `2. Slide the Pit Lap`, `3. See Time Saved`).
  3. A single plain-English sentence ($\le 15$ words, zero equations).
- **Footer Actions:**
  - Primary CTA: **"Load Demo Scenario & Try It"** (loads a pre-configured exciting scenario, e.g., Piastri's Monza 1-stop vs 2-stop, and closes the card).
  - Secondary CTA: **"Start Guided 3-Step Tour"** (launches Layer 2).

### 4.2 Layer 2: Interactive Step-by-Step Spotlight Tour
- Highlights the actual live DOM controls on the page in sequence (`data-tour-step="1"`, `"2"`, `"3"`) with an elevated spotlight ring and a floating popover card (`Next`, `Back`, `Done`):
  - **On `/simulator`:**
    - *Step 1 (Race & Driver Picker):* "Choose the race and driver you want to test."
    - *Step 2 (Visual Pit-Lap & Tyre Timeline):* "Drag the pit-stop lap left (pit earlier) or right (pit later) and pick Soft, Medium, or Hard tyres."
    - *Step 3 (Plain-English Verdict Banner & Chart):* "Instantly see if your new plan wins time (Green) or gets stuck in traffic (Amber)!"
  - **On `/telemetry`:**
    - *Step 1 (Driver Pair Selector):* "Pick two drivers to compare head-to-head on the same track."
    - *Step 2 (Interactive 2D Track Map & Corner Pills):* "Click any corner on the track map to jump straight to that turn."
    - *Step 3 (Synchronized Speed & Pedal Traces):* "Hover across the graphs to see who brakes later, gets on the gas earlier, and gains time."
  - **On `/analytics`:**
    - *Step 1 (Season & Race Filter Bar):* "Filter by circuit, driver, or tyre type."
    - *Step 2 (Visual KPI Cards):* "Compare fastest laps, average tyre wear, and pit-lane time loss at a glance."
    - *Step 3 (Save & Ask ApexAI):* "Open the drawers in the top bar to save your findings or ask the AI Race Engineer."

---

## 5. Visual-First Density Rules & The `"Under the Hood"` Toggle (`REQ-11`)

### 5.1 Default View (`Under the Hood: OFF` — Layman Mode)
- **Visual Stint Timeline (`/simulator`):** Instead of raw stint JSON or equations, render a colour-coded horizontal race bar (`Lap 1 ────── [PIT L16] ────── Lap 53`) with realistic Pirelli-style tyre compound rings (**Red = Soft (Fast, wears quickly)**, **Yellow = Medium (Balanced)**, **White = Hard (Durable, lasts long)**).
- **Visual Track Traffic Indicator (`/simulator`):** Render a mini horizontal track-gap strip showing a race car icon emerging either in **Clean Air (Green open road)** or **Stuck Behind Traffic (`< 1.5s` Amber car ahead)**.
- **Plain-English Verdict Header:** Top of the simulation result displays a bold 1-sentence human summary:
  - *Example:* **"Winning Strategy: Pitting on Lap 16 for Hard tyres saves 2.64 seconds and avoids traffic."**

### 5.2 Evaluator Mode (`Under the Hood: ON` — Viva & Rubric Proof)
- Controlled by a prominent pill switch in the global top bar: **`🔧 Under the Hood: OFF | ON`**.
- When switched **`ON`**, the UI smoothly expands progressive-disclosure drawers/panels on the active page showing:
  1. **Physics-Normalized Pace Residual Formulation:**
     $$\tilde{T}_{i, l} = T_{i, l} - T_{\text{base}}(c, s) - \gamma_{\text{fuel}}(c) \cdot (L_{\text{total}} - l) \quad (\gamma_{\text{fuel}} = 0.033\text{ s/lap})$$
  2. **Model Architecture & Monotonicity Proof:**
     - Feature vector $\mathbf{X}$, monotonic constraint badges (`+1` on `tyre_life`, `driver_pace_offset`, `traffic_flag`), and calibrated $\text{P10}/\text{P50}/\text{P90}$ quantile interval coverage (`79.6%`).
  3. **Held-Out By-Race Group Holdout Benchmark Table (`REQ-02`):**
     - Interactive comparison of `Baseline 0 (Naive Median)` vs `Baseline 1 (OLS Linear Slope)` vs `ApexPulse LightGBM Quantile` across `2024 Monza`, `2024 Bahrain`, and `2024 Silverstone` (`Single-Lap MAE: 0.135s`, `-52.2%` error reduction).
  4. **Live API Telemetry Metadata:**
     - Exact FastAPI endpoint path, HTTP status code, measured roundtrip latency (`ms`), and Parquet/SQLite storage source.

---

## 6. Landing Page (`/`) Status Lock

> [!IMPORTANT]
> **Collaborative Visual Design Lock for `/`:**
> Per Arya's direction, the root Landing Page (`apps/web/src/app/page.tsx`) must be completely decoupled from the feature workbenches (`/simulator`, `/telemetry`, `/analytics`). During the multi-page refactor, `/` will serve as a clean visual navigation hub while its final bespoke visual storytelling layout is designed collaboratively with Arya in a dedicated session.
