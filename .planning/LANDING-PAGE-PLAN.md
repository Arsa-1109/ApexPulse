# ApexPulse: Multi-Page Visual Architecture & Landing Page Plan

> **Architecture Update (2026-10-25):** Per Arya's direction, ApexPulse has transitioned from a single-page scrolling workbench to a **Multi-Page Visual-First Architecture** specified in [`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md).

---

## 1. Architectural Separation: Landing Page (`/`) vs. Feature Workbenches

To prevent cognitive overload and eliminate text clutter on the entry page, the frontend is divided into dedicated routes:

| Route | Role | Design & Implementation Status |
| :--- | :--- | :--- |
| **`/` (`src/app/page.tsx`)** | **Visual Landing Page & Route Hub** | **⏸️ DEFERRED FOR COLLABORATIVE DESIGN WITH ARYA:** Serves as a clean visual launcher to `/simulator`, `/telemetry`, and `/analytics`. Full bespoke visual landing page design will be crafted collaboratively with Arya in a dedicated session. |
| **`/simulator` (`src/app/simulator/page.tsx`)** | **Pit-Stop Strategy Simulator** | Visual tyre timeline, car track-position & traffic gap graphic, interactive pit-lap slider, plain-English verdict banner, 3-Step Visual Welcome Card + Spotlight Tour, and `"Under the Hood"` ML proof toggle. |
| **`/telemetry` (`src/app/telemetry/page.tsx`)** | **`1.0m` Spatial Telemetry Dissector** | Synchronized 5-channel 60fps HTML5 Canvas (`Speed`, `Throttle`, `Brake`, `Gear`, `Time Delta`) + interactive 2D GPS Circuit Map with corner dominance zones + 3-Step Visual Welcome Card + Spotlight Tour. |
| **`/analytics` (`src/app/analytics/page.tsx`)** | **Season Standings & Stint Explorer** | Visual KPI cards, compound wear comparison bars, multi-dimensional session filter bar + 3-Step Visual Welcome Card + Spotlight Tour. |
| **Global Slide-Over Drawers** | **`ApexAI` Race Engineer & `CRUD` Register** | Accessible from the top navigation bar on any route (`ApexAiDrawer.tsx` & `StrategyCrudDrawer.tsx`). |

---

## 2. Core UX Invariants Locked Across All Pages (See [`.planning/UI-SPEC.md`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/.planning/UI-SPEC.md))

1. **Dual Theme System (`System` Default / `Dark` / `Light`):**
   - Semantic CSS custom properties supporting both **Dark Mode (`Pit-Wall Carbon` `#060608`)** and **Light Mode (`Daylight Paddock Alabaster` `#F8FAFC` / `#FFFFFF`)**, defaulting to `prefers-color-scheme` on first load.
2. **Dual-Layer Beginner Tutorial System:**
   - Every feature route (`/simulator`, `/telemetry`, `/analytics`) includes **(a) a 3-Step Visual Welcome Card** with a 1-click **"Load Demo Scenario"** button and **(b) an Interactive Step-by-Step Spotlight Tour**.
3. **Visual-First Density & `"Under the Hood"` Evaluator Toggle:**
   - Primary views ban dense paragraphs and raw mathematical formulas in favour of visual tyre badges, car gap graphics, and 1-sentence plain-English takeaways.
   - Switching **`Under the Hood: ON`** in the top navigation bar reveals the fuel-corrected residual equation ($\tilde{T}_{i,l}$), `GroupKFold` validation proof, and held-out `LightGBM` benchmark tables (`MAE: 0.135s`, `-52.2%` vs OLS) for faculty grading.
4. **Anti-TARS Single API Gateway (`REQ-07`):**
   - All network calls route exclusively through [`apps/web/src/lib/api.ts`](file:///C:/Users/arsal/Desktop/Codes/ApexPulse/apps/web/src/lib/api.ts) with zero `alert()` calls and zero silent `.catch(() => [])` error swallowing.
