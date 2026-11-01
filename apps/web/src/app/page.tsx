"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  Flag,
  Gauge,
  MapPin,
  RefreshCw,
  Sliders,
  Trophy,
} from "lucide-react";
import { apexApi, HealthResponse, StandingsResponse } from "@/lib/api";
import { AUTHENTIC_CIRCUITS, CircuitMetadata } from "@/lib/circuits";
import { SEASON_YEARS, SeasonYear } from "@/lib/racing";

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthLatency, setHealthLatency] = useState(0);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [selectedYear, setSelectedYear] = useState<SeasonYear>(2026);
  const [standings, setStandings] = useState<StandingsResponse | null>(null);
  const [standingsLoading, setStandingsLoading] = useState(false);

  const [selectedCircuitKey, setSelectedCircuitKey] = useState<string>("Monza");
  const [activeCornerIdx, setActiveCornerIdx] = useState<number>(0);

  const circuitKeys = Object.keys(AUTHENTIC_CIRCUITS);
  const circuit: CircuitMetadata =
    AUTHENTIC_CIRCUITS[selectedCircuitKey] || AUTHENTIC_CIRCUITS.Monza;

  const fetchHealth = async () => {
    setHealthLoading(true);
    const hRes = await apexApi.checkHealth();
    setHealthLoading(false);
    setHealthLatency(hRes.measured_roundtrip_ms);

    if (hRes.ok && hRes.data) {
      setHealth(hRes.data);
      setHealthError(null);
    } else {
      setHealth(null);
      setHealthError(hRes.error || "FastAPI backend unreachable on :8000");
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStandingsLoading(true);
    apexApi.getStandings(selectedYear).then((sRes) => {
      if (cancelled) return;
      setStandingsLoading(false);
      if (sRes.ok && sRes.data) {
        setStandings(sRes.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedYear]);

  const handleSelectCircuit = (key: string) => {
    setSelectedCircuitKey(key);
    setActiveCornerIdx(0);
  };

  const activeCorner = circuit.corners[activeCornerIdx] ?? circuit.corners[0];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 pb-24 sm:px-6 lg:px-8">
      {/* Hero Header */}
      <section className="flex flex-col items-start gap-5 pt-6 sm:pt-10">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1 font-mono text-[11px] font-semibold uppercase text-ink-2">
            <span
              className={`size-2 rounded-full ${
                health
                  ? "bg-gain shadow-[0_0_8px_rgba(16,185,129,0.8)]"
                  : "bg-warn shadow-[0_0_8px_rgba(239,68,68,0.8)]"
              }`}
            />
            {healthLoading
              ? "Probing API Gateway…"
              : health
                ? `FastAPI Core Online (${healthLatency}ms)`
                : `FastAPI Disconnected`}
          </span>
          <span className="rounded-full border border-hairline bg-surface px-3 py-1 font-mono text-[11px] font-medium text-muted">
            24 Authentic FIA Circuits · 2023–2026 Multi-Season Telemetry
          </span>
        </div>

        <div className="flex flex-col gap-3">
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-ink sm:text-6xl lg:text-7xl">
            Formula 1 Telemetry Intelligence &amp; Counterfactual Strategy
          </h1>
          <p className="max-w-2xl text-base text-ink-2 sm:text-lg text-pretty">
            High-precision 1.0m spatial telemetry comparison across all 24 FIA World
            Championship circuits, fuel-corrected LightGBM quantile regression for race
            strategies, and live-synced Jolpica championship analytics.
          </p>
        </div>

        {healthError && (
          <div
            role="alert"
            className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn/10 p-3.5 text-xs text-warn"
          >
            <div className="flex items-center gap-2">
              <span className="font-bold uppercase tracking-wider">Gateway Notice:</span>
              <span>
                {healthError}. Start FastAPI with:{" "}
                <code className="rounded bg-black/20 px-1 py-0.5 font-mono">
                  .\.venv\Scripts\python.exe -m uvicorn --app-dir apps/api app.main:app --port 8000
                </code>
              </span>
            </div>
            <button
              type="button"
              onClick={fetchHealth}
              className="flex items-center gap-1.5 rounded-full border border-warn/50 px-2.5 py-1 font-semibold text-warn hover:bg-warn/10"
            >
              <RefreshCw className="size-3" />
              Reconnect
            </button>
          </div>
        )}
      </section>

      {/* Live Multi-Season Standings Ribbon */}
      <section aria-label="Championship Standings" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink">
              <Trophy className="size-4 text-accent" />
              <span>
                Live {selectedYear} Formula 1 World Championship (
                {standings?.source === "jolpica_live" ? "Jolpica Live API" : "Verified Season Snapshot"})
              </span>
              {standingsLoading && (
                <span className="font-mono text-[11px] text-muted">Syncing…</span>
              )}
            </div>
            <div className="flex items-center gap-1.5" role="group" aria-label="Select season year">
              {SEASON_YEARS.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  className={`rounded-full px-3 py-1 font-mono text-xs font-bold transition-colors ${
                    selectedYear === yr
                      ? "bg-accent text-white"
                      : "border border-hairline-strong bg-well text-ink-2 hover:text-ink"
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>

          {standings && standings.drivers.length > 0 && (
            <div className="thin-scroll flex gap-2.5 overflow-x-auto pb-1">
              {standings.drivers.slice(0, 12).map((d) => (
                <div
                  key={d.code}
                  className="flex shrink-0 items-center gap-2 rounded-xl border border-hairline bg-well px-3 py-1.5 text-xs"
                >
                  <span className="font-mono font-bold text-accent">P{d.position}</span>
                  <span className="font-semibold text-ink">
                    {d.name} ({d.code})
                  </span>
                  <span className="text-[11px] text-muted">{d.team}</span>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {d.points} pts
                  </span>
                </div>
              ))}
            </div>
          )}

          {standings && standings.constructors.length > 0 && (
            <div className="thin-scroll flex gap-2 overflow-x-auto border-t border-hairline pt-2 text-[11px]">
              <span className="shrink-0 py-1 font-mono font-semibold uppercase text-muted">
                Constructors:
              </span>
              {standings.constructors.slice(0, 8).map((c) => (
                <div
                  key={c.name}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-surface px-2.5 py-1"
                >
                  <span className="font-mono font-bold text-ink-2">P{c.position}</span>
                  <span className="font-semibold text-ink">{c.name}</span>
                  <span className="font-mono text-muted">{c.points} pts</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Authentic 24-Circuit FIA GeoJSON Map Showcase */}
      <section className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-5 p-5 sm:p-7">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase text-accent">
                  Surveyed FIA GPS Centerlines ({circuitKeys.length} Circuits)
                </p>
                <h2 className="font-display text-2xl font-bold text-ink sm:text-3xl">
                  Full Championship Calendar &amp; FIA Turn Coordinates
                </h2>
                <p className="text-xs text-ink-2 sm:text-sm">
                  Projected directly from surveyed FIA GeoJSON GPS coordinates (
                  <code className="font-mono text-xs">{circuit.geoId}.geojson</code>) onto a 1.0m
                  spatial grid with clickable corner apexes.
                </p>
              </div>
              <span className="rounded-full border border-hairline-strong bg-well px-3 py-1 font-mono text-xs font-semibold text-ink-2">
                {circuitKeys.indexOf(selectedCircuitKey) + 1} / {circuitKeys.length} Circuits
              </span>
            </div>

            {/* All 24 Circuit Selector Pills */}
            <div
              className="flex flex-wrap gap-1.5 pt-1"
              role="tablist"
              aria-label="Formula 1 World Championship Circuits"
            >
              {circuitKeys.map((gpKey) => {
                const isActive = selectedCircuitKey === gpKey;
                return (
                  <button
                    key={gpKey}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectCircuit(gpKey)}
                    className={`rounded-full px-3 py-1.5 font-mono text-xs font-semibold transition-all ${
                      isActive
                        ? "bg-accent text-white shadow-sm"
                        : "border border-hairline-strong bg-well text-ink-2 hover:border-hairline hover:text-ink"
                    }`}
                  >
                    {gpKey}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[1.45fr_1fr]">
            {/* Circuit SVG Stage */}
            <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well p-4">
              <div className="flex items-center justify-between px-1 font-mono text-[11px] text-muted">
                <span className="flex items-center gap-1.5">
                  <Flag className="size-3.5 text-gain" /> S/F Line (0m) + Sector Splits (S1, S2)
                </span>
                <span>Click any corner badge (T1–T{circuit.turns})</span>
              </div>
              <div className="flex h-72 w-full items-center justify-center sm:h-80">
                <svg
                  viewBox="0 0 560 320"
                  className="h-full w-full max-w-2xl select-none"
                  role="img"
                  aria-label={`Authentic surveyed FIA track layout of ${circuit.officialName}`}
                >
                  <defs>
                    <linearGradient id="trackGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#E10600" />
                      <stop offset="50%" stopColor="#38BDF8" />
                      <stop offset="100%" stopColor="#10B981" />
                    </linearGradient>
                  </defs>
                  {/* Outer kerb / asphalt bed */}
                  <path
                    d={circuit.svgPath}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="13"
                    className="stroke-ink"
                    strokeOpacity="0.12"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Surveyed FIA Centerline */}
                  <path
                    d={circuit.svgPath}
                    fill="none"
                    stroke="url(#trackGrad)"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Sector Split Markers */}
                  {circuit.sectors.map((sec) => (
                    <g key={sec.label}>
                      <circle
                        cx={sec.x}
                        cy={sec.y}
                        r="5"
                        className="fill-surface stroke-contender"
                        strokeWidth="2"
                      />
                    </g>
                  ))}

                  {/* Start / Finish Marker */}
                  <g>
                    <circle
                      cx={circuit.startFinish.x}
                      cy={circuit.startFinish.y}
                      r="7"
                      className="fill-gain stroke-canvas"
                      strokeWidth="2"
                    />
                    <text
                      x={circuit.startFinish.x}
                      y={circuit.startFinish.y - 11}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="700"
                      className="fill-gain font-mono"
                    >
                      S/F
                    </text>
                  </g>

                  {/* Interactive FIA Corner Badges */}
                  {circuit.corners.map((c, idx) => {
                    const isSelected = idx === activeCornerIdx;
                    return (
                      <g
                        key={c.name}
                        role="button"
                        tabIndex={0}
                        onClick={() => setActiveCornerIdx(idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setActiveCornerIdx(idx);
                          }
                        }}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={isSelected ? "12" : "10"}
                          className={
                            isSelected
                              ? "fill-accent stroke-white"
                              : "fill-surface stroke-ink-2"
                          }
                          strokeWidth="1.75"
                        />
                        <text
                          x={c.x}
                          y={c.y + 3.5}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="700"
                          className={
                            isSelected ? "fill-white font-mono" : "fill-ink font-mono"
                          }
                        >
                          {c.short}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
              {activeCorner && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs">
                  <span className="font-semibold text-ink">
                    Selected Turn: <span className="text-accent">{activeCorner.name}</span>
                  </span>
                  <span className="font-mono text-ink-2">
                    Apex @ {activeCorner.distM.toLocaleString()}m · ~{activeCorner.apexSpeedKmh} km/h
                  </span>
                </div>
              )}
            </div>

            {/* Circuit Metrics & Launch Card */}
            <div className="flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 font-mono text-xs text-muted">
                  <MapPin className="size-3.5 text-accent" />
                  <span>
                    {circuit.country} · GeoJSON ID: {circuit.geoId}
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold text-ink sm:text-2xl">
                  {circuit.officialName}
                </h3>
                <p className="font-mono text-xs text-ink-2">
                  Lap Record: {circuit.fastestLapRecord}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Track Length</span>
                  <span className="font-mono text-sm font-bold text-ink">
                    {circuit.lengthM.toLocaleString()} m
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Race Distance</span>
                  <span className="font-mono text-sm font-bold text-ink">
                    {circuit.totalLaps} laps
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Pit Turnaround</span>
                  <span className="font-mono text-sm font-bold text-ink">{circuit.pitLossS} s</span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">DRS Zones</span>
                  <span className="font-mono text-sm font-bold text-ink">
                    {circuit.drsZones} zones
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Total Corners</span>
                  <span className="font-mono text-sm font-bold text-ink">
                    {circuit.turns} turns
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Spatial Grid</span>
                  <span className="font-mono text-sm font-bold text-gain">1.0 m uniform</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/telemetry"
                  className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 font-mono text-xs font-semibold text-canvas transition-transform hover:-translate-y-0.5"
                >
                  Inspect {circuit.name} Telemetry
                  <ArrowUpRight className="size-3.5" />
                </Link>
                <Link
                  href="/simulator"
                  className="flex items-center gap-2 rounded-full border border-hairline-strong bg-well px-4 py-2 font-mono text-xs font-semibold text-ink transition-colors hover:border-hairline"
                >
                  Simulate Pit Window
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* The 3 Core Workbenches */}
      <section aria-label="Platform Workbenches" className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Card 1: 1.0m Telemetry Canvas */}
        <Link
          href="/telemetry"
          className="group double-bezel-shell block transition-all duration-200 hover:-translate-y-1"
        >
          <article className="double-bezel-core flex h-full flex-col justify-between gap-6 p-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-accent/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-accent">
                  Spatial Telemetry
                </span>
                <span className="font-mono text-xs text-muted">REQ-04</span>
              </div>
              <h3 className="font-display text-2xl font-bold text-ink">
                1.0m Spatial Telemetry
              </h3>
              <p className="text-sm text-ink-2 text-pretty">
                Compare two drivers metre by metre across Speed, Throttle, Brake, Gear, and
                running cumulative time gap Δt(d) across all 24 circuits. Jump directly to key
                corners on the surveyed FIA track map.
              </p>
            </div>

            <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
              <span className="flex items-center gap-1.5 font-mono text-muted">
                <Gauge className="size-3.5 text-accent" /> 24 circuits · 1.0m resampled
              </span>
              <span className="flex items-center gap-1 font-mono text-accent group-hover:translate-x-0.5">
                Open Canvas <ArrowUpRight className="size-3.5" />
              </span>
            </div>
          </article>
        </Link>

        {/* Card 2: Counterfactual Simulator */}
        <Link
          href="/simulator"
          className="group double-bezel-shell block transition-all duration-200 hover:-translate-y-1"
        >
          <article className="double-bezel-core flex h-full flex-col justify-between gap-6 p-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-gain/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-gain">
                  AI Strategy
                </span>
                <span className="font-mono text-xs text-muted">REQ-02 &amp; REQ-03</span>
              </div>
              <h3 className="font-display text-2xl font-bold text-ink">
                Counterfactual Simulator
              </h3>
              <p className="text-sm text-ink-2 text-pretty">
                Test the pit stop not taken. Fuel-corrected LightGBM quantile regression
                simulates P10, P50, and P90 lap traces, pit-lane turnaround loss,
                dirty-air traffic penalties, and out-of-distribution stint length warnings.
              </p>
            </div>

            <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
              <span className="flex items-center gap-1.5 font-mono text-muted">
                <Sliders className="size-3.5 text-gain" /> LightGBM Monotonic Regressor
              </span>
              <span className="flex items-center gap-1 font-mono text-gain group-hover:translate-x-0.5">
                Launch Simulator <ArrowUpRight className="size-3.5" />
              </span>
            </div>
          </article>
        </Link>

        {/* Card 3: Season Analytics */}
        <Link
          href="/analytics"
          className="group double-bezel-shell block transition-all duration-200 hover:-translate-y-1"
        >
          <article className="double-bezel-core flex h-full flex-col justify-between gap-6 p-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-contender/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-contender">
                  Season Analytics
                </span>
                <span className="font-mono text-xs text-muted">REQ-01</span>
              </div>
              <h3 className="font-display text-2xl font-bold text-ink">
                Season Analytics Workbench
              </h3>
              <p className="text-sm text-ink-2 text-pretty">
                Multi-dimensional green-flag stint telemetry querying 65,134 clean laps across
                2023–2026 seasons and 24 circuits. Evaluate compound wear slopes (s/lap), pit
                turnaround loss, and live Jolpica F1 championship standings.
              </p>
            </div>

            <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
              <span className="flex items-center gap-1.5 font-mono text-muted">
                <BarChart3 className="size-3.5 text-contender" /> 65,134 Laps · 2023–2026
              </span>
              <span className="flex items-center gap-1 font-mono text-contender group-hover:translate-x-0.5">
                Explore Analytics <ArrowUpRight className="size-3.5" />
              </span>
            </div>
          </article>
        </Link>
      </section>

      {/* System Calibration Proof Banner */}
      <section className="double-bezel-shell">
        <div className="double-bezel-core grid grid-cols-2 gap-4 p-5 sm:grid-cols-4 sm:p-6">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              Clean Laps Corpus
            </span>
            <span className="font-display text-2xl font-extrabold text-ink sm:text-3xl">
              65,134
            </span>
            <span className="text-xs text-ink-2">24 circuits · 2023–2026 seasons</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              Held-Out MAE
            </span>
            <span className="font-display text-2xl font-extrabold text-gain sm:text-3xl">
              0.134s
            </span>
            <span className="text-xs text-ink-2">−52.9% vs linear OLS baseline</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              Spatial Grid
            </span>
            <span className="font-display text-2xl font-extrabold text-accent sm:text-3xl">
              1.0 m
            </span>
            <span className="text-xs text-ink-2">Surveyed FIA GeoJSON centerlines</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              P10–P90 Coverage
            </span>
            <span className="font-display text-2xl font-extrabold text-ink sm:text-3xl">
              79.2%
            </span>
            <span className="text-xs text-ink-2">Calibrated 80% confidence interval</span>
          </div>
        </div>
      </section>

      {/* Academic Footer */}
      <footer className="flex flex-col gap-1 border-t border-hairline pt-6 text-xs text-ink-2">
        <p>
          <span className="font-display font-bold text-ink">APEXPULSE</span> · 24CIE554 · Full Stack Development · Department of Artificial Intelligence &amp; Machine Learning · Ramaiah Institute of Technology, Bengaluru
        </p>
        <p>Arya Salimatt (1MS24CI024) &amp; Aditya Jibrael (1MS24CI008)</p>
      </footer>
    </div>
  );
}
