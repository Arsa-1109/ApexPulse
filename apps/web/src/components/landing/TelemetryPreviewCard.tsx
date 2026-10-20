"use client";

import React, { useState, useMemo } from "react";
import {
  GitCommit,
  Gauge,
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  ChevronRight,
  Sparkles,
  Zap,
} from "lucide-react";

type StrategyScenario = "undercut" | "actual" | "overcut";
type CompoundType = "SOFT" | "MEDIUM" | "HARD";

interface CornerData {
  name: string;
  dist_m: number;
  ver_speed: number;
  nor_speed: number;
  delta_t: string;
  gear_ver: number;
  gear_nor: number;
  throttle_ver: number;
  throttle_nor: number;
  brake_ver: number;
  brake_nor: number;
  track_coords: [number, number];
}

const MELBOURNE_CORNERS: CornerData[] = [
  {
    name: "T1 Jones Corner",
    dist_m: 850,
    ver_speed: 318,
    nor_speed: 312,
    delta_t: "-0.048s",
    gear_ver: 7,
    gear_nor: 7,
    throttle_ver: 100,
    throttle_nor: 96,
    brake_ver: 0,
    brake_nor: 0,
    track_coords: [195, 45],
  },
  {
    name: "T3 Sports Center",
    dist_m: 1680,
    ver_speed: 132,
    nor_speed: 136,
    delta_t: "-0.012s",
    gear_ver: 3,
    gear_nor: 3,
    throttle_ver: 42,
    throttle_nor: 48,
    brake_ver: 85,
    brake_nor: 80,
    track_coords: [240, 110],
  },
  {
    name: "T6 Lakeside",
    dist_m: 2750,
    ver_speed: 242,
    nor_speed: 235,
    delta_t: "-0.125s",
    gear_ver: 6,
    gear_nor: 5,
    throttle_ver: 94,
    throttle_nor: 88,
    brake_ver: 0,
    brake_nor: 0,
    track_coords: [160, 190],
  },
  {
    name: "T9–10 Clark Chicane",
    dist_m: 3950,
    ver_speed: 268,
    nor_speed: 259,
    delta_t: "-0.218s",
    gear_ver: 6,
    gear_nor: 6,
    throttle_ver: 89,
    throttle_nor: 82,
    brake_ver: 15,
    brake_nor: 28,
    track_coords: [75, 120],
  },
  {
    name: "T14 Ascari Sweep",
    dist_m: 5120,
    ver_speed: 234,
    nor_speed: 226,
    delta_t: "-0.284s",
    gear_ver: 5,
    gear_nor: 5,
    throttle_ver: 92,
    throttle_nor: 84,
    brake_ver: 0,
    brake_nor: 0,
    track_coords: [110, 48],
  },
];

export function TelemetryPreviewCard() {
  const [activeTab, setActiveTab] = useState<"strategy" | "spatial">("strategy");

  // Tab 1 Strategy State
  const [scenario, setScenario] = useState<StrategyScenario>("undercut");
  const [compound, setCompound] = useState<CompoundType>("HARD");

  // Tab 2 Spatial Scrubbing State
  const [scrubDistance, setScrubDistance] = useState<number>(2750);
  const [activeCornerIdx, setActiveCornerIdx] = useState<number>(2);

  // Scenario computation models
  const scenarioConfig = useMemo(() => {
    switch (scenario) {
      case "undercut":
        return {
          label: "L14 Undercut",
          pitLap: 14,
          stintPlan: "L1–14 MED → L15–58 HARD (44L)",
          netDelta: "-1.84 s",
          p10: "-3.15 s",
          p90: "-0.72 s",
          trafficRisk: "LOW",
          trafficBadge: "GAP AHEAD: 2.41s [CLEAN AIR]",
          isOOD: false,
          p50Points: [
            [0, 105],
            [70, 102],
            [120, 92],
            [130, 40], // pit dive
            [160, 68], // outlap warmup
            [250, 62],
            [350, 56],
            [450, 52],
            [500, 50],
          ],
          p10Points: [
            [0, 100],
            [70, 96],
            [120, 86],
            [130, 35],
            [160, 60],
            [250, 52],
            [350, 44],
            [450, 38],
            [500, 34],
          ],
          p90Points: [
            [0, 110],
            [70, 108],
            [120, 98],
            [130, 46],
            [160, 76],
            [250, 72],
            [350, 68],
            [450, 66],
            [500, 65],
          ],
        };
      case "actual":
        return {
          label: "L15 Actual",
          pitLap: 15,
          stintPlan: "L1–15 MED → L16–58 HARD (43L)",
          netDelta: "0.00 s",
          p10: "-0.95 s",
          p90: "+1.05 s",
          trafficRisk: "NONE",
          trafficBadge: "BASELINE TELEMETRY [ALREADY DRIVEN]",
          isOOD: false,
          p50Points: [
            [0, 105],
            [80, 104],
            [140, 98],
            [150, 42], // pit dive
            [180, 70],
            [270, 65],
            [370, 60],
            [460, 57],
            [500, 55],
          ],
          p10Points: [
            [0, 100],
            [80, 98],
            [140, 90],
            [150, 36],
            [180, 62],
            [270, 55],
            [370, 50],
            [460, 46],
            [500, 44],
          ],
          p90Points: [
            [0, 110],
            [80, 110],
            [140, 106],
            [150, 48],
            [180, 78],
            [270, 75],
            [370, 70],
            [460, 68],
            [500, 66],
          ],
        };
      case "overcut":
        return {
          label: "L16 Overcut",
          pitLap: 16,
          stintPlan: "L1–16 MED → L17–58 HARD (42L)",
          netDelta: "+2.15 s",
          p10: "+0.85 s",
          p90: "+3.90 s",
          trafficRisk: "HIGH",
          trafficBadge: "WARNING: RE-ENTRY INTO VERSTAPPEN DIRTY AIR (< 1.1s)",
          isOOD: compound === "SOFT",
          p50Points: [
            [0, 105],
            [80, 105],
            [150, 108],
            [160, 44],
            [190, 78], // outlap stuck in traffic
            [280, 75],
            [380, 73],
            [470, 72],
            [500, 71],
          ],
          p10Points: [
            [0, 100],
            [80, 99],
            [150, 100],
            [160, 38],
            [190, 70],
            [280, 66],
            [380, 63],
            [470, 61],
            [500, 59],
          ],
          p90Points: [
            [0, 110],
            [80, 111],
            [150, 116],
            [160, 50],
            [190, 86],
            [280, 84],
            [380, 83],
            [470, 83],
            [500, 83],
          ],
        };
    }
  }, [scenario, compound]);

  // Construct SVG polygon for P10-P90 uncertainty fan
  const uncertaintyPath = useMemo(() => {
    const { p10Points, p90Points } = scenarioConfig;
    const forward = p10Points.map(([x, y]) => `${x},${190 - y}`).join(" L ");
    const backward = p90Points
      .slice()
      .reverse()
      .map(([x, y]) => `${x},${190 - y}`)
      .join(" L ");
    return `M ${forward} L ${backward} Z`;
  }, [scenarioConfig]);

  const p50Path = useMemo(() => {
    return (
      "M " +
      scenarioConfig.p50Points.map(([x, y]) => `${x},${190 - y}`).join(" L ")
    );
  }, [scenarioConfig]);

  // Active corner telemetry for Tab 2
  const activeCorner = MELBOURNE_CORNERS[activeCornerIdx];

  // Scrub interpolation calculation
  const scrubRatio = scrubDistance / 5303;
  const currentSpeedVER = Math.round(
    activeCorner.ver_speed + Math.sin(scrubRatio * Math.PI * 4) * 12
  );
  const currentSpeedNOR = Math.round(
    activeCorner.nor_speed + Math.cos(scrubRatio * Math.PI * 4) * 10
  );

  return (
    <div className="double-bezel-shell w-full max-w-xl mx-auto shadow-2xl transition-all">
      <div className="double-bezel-core p-4 sm:p-5 text-white flex flex-col gap-4">
        {/* Card Header & Tab Switcher */}
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <span className="flex size-2 rounded-full bg-telemetry-crimson animate-pulse" />
            <span className="font-mono text-xs uppercase tracking-wider text-chalk font-semibold">
              PIT-WALL TELEMETRY ENGINE
            </span>
          </div>

          {/* Tab Selector */}
          <div
            role="tablist"
            className="flex items-center bg-black/60 p-0.5 rounded-lg border border-white/10"
          >
            <button
              role="tab"
              aria-selected={activeTab === "strategy"}
              onClick={() => setActiveTab("strategy")}
              className={`px-2.5 py-1 text-xs font-mono rounded-md transition-all ${
                activeTab === "strategy"
                  ? "bg-telemetry-crimson text-white font-medium shadow-sm"
                  : "text-titanium hover:text-white"
              }`}
            >
              Strategy Delta
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "spatial"}
              onClick={() => setActiveTab("spatial")}
              className={`px-2.5 py-1 text-xs font-mono rounded-md transition-all ${
                activeTab === "spatial"
                  ? "bg-telemetry-crimson text-white font-medium shadow-sm"
                  : "text-titanium hover:text-white"
              }`}
            >
              Spatial Trace Δd=1.0m
            </button>
          </div>
        </div>

        {/* ========================================================= */}
        {/* TAB 1: STRATEGY DELTA (LIGHTGBM UNCERTAINTY FAN) */}
        {/* ========================================================= */}
        {activeTab === "strategy" && (
          <div className="flex flex-col gap-3.5">
            {/* Interactive Pit-Lap Toggles + Compound Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-white/[0.03] p-1 rounded-xl border border-white/[0.06]">
                <button
                  onClick={() => setScenario("undercut")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-all ${
                    scenario === "undercut"
                      ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                      : "text-titanium hover:text-white"
                  }`}
                >
                  L14 Undercut
                </button>
                <button
                  onClick={() => setScenario("actual")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-all ${
                    scenario === "actual"
                      ? "bg-white/10 text-white border border-white/20"
                      : "text-titanium hover:text-white"
                  }`}
                >
                  L15 Actual
                </button>
                <button
                  onClick={() => setScenario("overcut")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-all ${
                    scenario === "overcut"
                      ? "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                      : "text-titanium hover:text-white"
                  }`}
                >
                  L16 Overcut
                </button>
              </div>

              {/* Compound Choice */}
              <div className="flex items-center gap-1 bg-white/[0.03] p-1 rounded-xl border border-white/[0.06]">
                {(["SOFT", "MEDIUM", "HARD"] as CompoundType[]).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCompound(c)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-all ${
                      compound === c
                        ? c === "SOFT"
                          ? "bg-red-600 text-white shadow-sm"
                          : c === "MEDIUM"
                          ? "bg-amber-500 text-black shadow-sm"
                          : "bg-white text-black shadow-sm"
                        : "text-titanium hover:text-white"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Main KPI Strip */}
            <div className="grid grid-cols-3 gap-2 bg-black/40 p-2.5 rounded-xl border border-white/[0.06]">
              <div className="flex flex-col">
                <span className="text-[10px] font-mono uppercase text-titanium">
                  Expected ΔT
                </span>
                <span
                  className={`text-lg font-mono font-bold tracking-tight tabular-nums ${
                    scenarioConfig.netDelta.startsWith("-")
                      ? "text-emerald-400"
                      : scenarioConfig.netDelta === "0.00 s"
                      ? "text-chalk"
                      : "text-amber-400"
                  }`}
                >
                  {scenarioConfig.netDelta}
                </span>
                <span className="text-[9px] font-mono text-titanium/80">
                  vs L15 Baseline
                </span>
              </div>

              <div className="flex flex-col border-x border-white/10 px-2.5">
                <span className="text-[10px] font-mono uppercase text-titanium">
                  P10 / P90 Fan
                </span>
                <span className="text-xs font-mono text-chalk font-semibold tabular-nums mt-1">
                  [{scenarioConfig.p10}, {scenarioConfig.p90}]
                </span>
                <span className="text-[9px] font-mono text-titanium/80">
                  80% Confidence
                </span>
              </div>

              <div className="flex flex-col pl-1">
                <span className="text-[10px] font-mono uppercase text-titanium">
                  Support Horizon
                </span>
                <span className="text-xs font-mono text-chalk font-semibold tabular-nums mt-1">
                  44L / 48L Max
                </span>
                <span className="text-[9px] font-mono text-emerald-400">
                  In-Distribution
                </span>
              </div>
            </div>

            {/* Traffic & Dirty-Air Badge */}
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono border ${
                scenarioConfig.trafficRisk === "LOW"
                  ? "bg-emerald-950/30 text-emerald-300 border-emerald-500/20"
                  : scenarioConfig.trafficRisk === "NONE"
                  ? "bg-white/[0.03] text-titanium border-white/10"
                  : "bg-amber-950/40 text-amber-300 border-amber-500/30 animate-pulse"
              }`}
            >
              {scenarioConfig.trafficRisk === "HIGH" ? (
                <AlertTriangle className="size-4 shrink-0 text-amber-400" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
              )}
              <span className="truncate">{scenarioConfig.trafficBadge}</span>
            </div>

            {/* Backtested LightGBM SVG Fan Chart */}
            <div className="relative bg-black/60 rounded-xl border border-white/10 p-2 overflow-hidden">
              <div className="flex items-center justify-between text-[10px] font-mono text-titanium mb-1">
                <span>STINT PACE RESIDUAL T̃(l) — ALBERT PARK 58 LAPS</span>
                <span className="text-chalk/60">LightGBM Monotonic</span>
              </div>

              <svg
                viewBox="0 0 500 190"
                className="w-full h-36 overflow-visible select-none"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="fanGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#E10600" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#E10600" stopOpacity="0.05" />
                  </linearGradient>
                  <pattern
                    id="chartGrid"
                    width="50"
                    height="38"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 50 0 L 0 0 0 38"
                      fill="none"
                      stroke="rgba(255,255,255,0.05)"
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>

                {/* Grid */}
                <rect width="500" height="190" fill="url(#chartGrid)" />

                {/* Zero Reference Baseline */}
                <line
                  x1="0"
                  y1="110"
                  x2="500"
                  y2="110"
                  stroke="rgba(255,255,255,0.2)"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <text
                  x="8"
                  y="105"
                  fill="#8E929F"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  Baseline Lap Time (0.00s)
                </text>

                {/* Shaded P10-P90 Quantile Uncertainty Fan */}
                <path d={uncertaintyPath} fill="url(#fanGrad)" />

                {/* Bold P50 Trajectory */}
                <path
                  d={p50Path}
                  fill="none"
                  stroke="#E10600"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                {/* Vertical Pit Marker */}
                <line
                  x1={scenarioConfig.pitLap * 8.6}
                  y1="20"
                  x2={scenarioConfig.pitLap * 8.6}
                  y2="175"
                  stroke="#00F5D4"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={scenarioConfig.pitLap * 8.6}
                  cy="40"
                  r="3.5"
                  fill="#00F5D4"
                />
                <text
                  x={scenarioConfig.pitLap * 8.6 + 6}
                  y="43"
                  fill="#00F5D4"
                  fontSize="10"
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  BOX L{scenarioConfig.pitLap} ({compound[0]})
                </text>
              </svg>

              {/* Chart Legend */}
              <div className="flex items-center justify-between text-[10px] font-mono text-titanium mt-1 pt-1 border-t border-white/5">
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <span className="size-2 rounded-full bg-telemetry-crimson" />
                    P50 Median
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="size-2 rounded bg-telemetry-crimson/30" />
                    P10–P90 Uncertainty
                  </span>
                </div>
                <span>Pit Loss: 20.1s</span>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: SPATIAL TRACE (Δd = 1.0m CIRCUIT DISSECTION) */}
        {/* ========================================================= */}
        {activeTab === "spatial" && (
          <div className="flex flex-col gap-3.5">
            {/* Selectable Melbourne Corner Buttons */}
            <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none">
              {MELBOURNE_CORNERS.map((corner, i) => (
                <button
                  key={corner.name}
                  onClick={() => {
                    setActiveCornerIdx(i);
                    setScrubDistance(corner.dist_m);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-mono whitespace-nowrap border transition-all ${
                    activeCornerIdx === i
                      ? "bg-white/10 text-white border-telemetry-crimson/60"
                      : "bg-white/[0.02] text-titanium border-white/5 hover:text-white"
                  }`}
                >
                  {corner.name.split(" ")[0]} ({corner.dist_m}m)
                </button>
              ))}
            </div>

            {/* Synchronized Telemetry Dashboard (VER vs NOR) */}
            <div className="grid grid-cols-2 gap-2 bg-black/40 p-2.5 rounded-xl border border-white/[0.06]">
              {/* Driver 1: VER (#1 Red Bull) */}
              <div className="flex flex-col gap-1 p-2 rounded-lg bg-blue-950/20 border border-blue-500/20">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-blue-400">
                    VER #1
                  </span>
                  <span className="font-mono text-[10px] text-titanium">
                    RB20 · SOFT
                  </span>
                </div>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-mono font-bold text-white tabular-nums">
                    {currentSpeedVER}{" "}
                    <span className="text-xs font-normal text-titanium">km/h</span>
                  </span>
                  <span className="text-xs font-mono text-blue-300 tabular-nums">
                    G{activeCorner.gear_ver}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-titanium mt-1">
                  <span>THR: {activeCorner.throttle_ver}%</span>
                  <span>BRK: {activeCorner.brake_ver} bar</span>
                </div>
              </div>

              {/* Driver 2: NOR (#4 McLaren) */}
              <div className="flex flex-col gap-1 p-2 rounded-lg bg-amber-950/20 border border-amber-500/20">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-amber-400">
                    NOR #4
                  </span>
                  <span className="font-mono text-[10px] text-titanium">
                    MCL38 · SOFT
                  </span>
                </div>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-mono font-bold text-white tabular-nums">
                    {currentSpeedNOR}{" "}
                    <span className="text-xs font-normal text-titanium">km/h</span>
                  </span>
                  <span className="text-xs font-mono text-amber-300 tabular-nums">
                    G{activeCorner.gear_nor}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-titanium mt-1">
                  <span>THR: {activeCorner.throttle_nor}%</span>
                  <span>BRK: {activeCorner.brake_nor} bar</span>
                </div>
              </div>
            </div>

            {/* Interactive Speed Trace v(d) Canvas/SVG with Scrubbing */}
            <div className="relative bg-black/60 rounded-xl border border-white/10 p-2.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-titanium mb-1">
                <span>SPEED PROFILE v(d) & THROTTLE TRACE (5,303m)</span>
                <span className="text-emerald-400 font-bold tabular-nums">
                  Δt = {activeCorner.delta_t}
                </span>
              </div>

              {/* Interactive Scrub Range Input */}
              <input
                type="range"
                min="0"
                max="5303"
                value={scrubDistance}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setScrubDistance(val);
                  // Find nearest corner
                  let closest = 0;
                  let minDiff = 99999;
                  MELBOURNE_CORNERS.forEach((c, idx) => {
                    const diff = Math.abs(c.dist_m - val);
                    if (diff < minDiff) {
                      minDiff = diff;
                      closest = idx;
                    }
                  });
                  setActiveCornerIdx(closest);
                }}
                className="w-full accent-telemetry-crimson cursor-pointer h-1 bg-white/10 rounded-lg"
                aria-label="Scrub circuit distance"
              />

              {/* Speed Curves */}
              <svg
                viewBox="0 0 500 120"
                className="w-full h-28 overflow-visible mt-1"
                preserveAspectRatio="none"
              >
                {/* VER Speed Trace (Blue) */}
                <path
                  d="M 0,30 Q 80,10 120,85 T 200,35 T 280,75 T 380,20 T 500,40"
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth="2"
                />
                {/* NOR Speed Trace (Amber) */}
                <path
                  d="M 0,35 Q 80,16 120,80 T 200,42 T 280,82 T 380,26 T 500,48"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="2"
                  strokeDasharray="2 2"
                />

                {/* Active Scrub Crosshair */}
                <line
                  x1={(scrubDistance / 5303) * 500}
                  y1="0"
                  x2={(scrubDistance / 5303) * 500}
                  y2="120"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <circle
                  cx={(scrubDistance / 5303) * 500}
                  cy="45"
                  r="4"
                  fill="#E10600"
                />
              </svg>

              <div className="flex items-center justify-between text-[10px] font-mono text-titanium mt-1">
                <span>0m (Start/Finish)</span>
                <span className="text-chalk font-semibold tabular-nums">
                  Current Distance: {scrubDistance}m / 5,303m
                </span>
                <span>5,303m</span>
              </div>
            </div>

            {/* Mini Circuit Loop Map */}
            <div className="flex items-center justify-between bg-black/40 p-2 rounded-xl border border-white/5 text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-emerald-400" />
                <span className="text-chalk font-medium">
                  {activeCorner.name}
                </span>
              </div>
              <div className="text-[11px] text-titanium">
                Apex Speed Advantage:{" "}
                <span className="text-emerald-400 font-bold">
                  +{activeCorner.ver_speed - activeCorner.nor_speed} km/h (VER)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Card Footer Status */}
        <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-[11px] font-mono text-titanium">
          <div className="flex items-center gap-1.5">
            <Zap className="size-3 text-telemetry-crimson" />
            <span>FastF1 v3.4 + NumPy 1.0m Spatial Interpolation</span>
          </div>
          <span className="text-chalk/60">60 FPS Budget: &lt; 15ms</span>
        </div>
      </div>
    </div>
  );
}
