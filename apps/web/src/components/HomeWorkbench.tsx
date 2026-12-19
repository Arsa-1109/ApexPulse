"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  Gauge,
  MapPin,
  RefreshCw,
  Sliders,
  Trophy,
} from "lucide-react";
import {
  apexApi,
  BacktestMetricsResponse,
  CatalogSummaryResponse,
  HealthResponse,
  SessionCatalogResponse,
} from "@/lib/api";
import { useRegisterPageContext } from "@/components/AppProviders";
import {
  CIRCUIT_META,
  CIRCUIT_NAMES,
  getFallbackCircuit,
  loadCircuitGeometry,
  type CircuitGeometry,
  type CircuitMetadata,
} from "@/lib/circuits";
import { LATEST_RACE, SEASON_2026_STATUS } from "@/lib/racing";
import { F1CircuitMap } from "@/components/visual/F1CircuitMap";

export interface HomeWorkbenchProps {
  initialHealth: HealthResponse | null;
  initialHealthMs: number;
  initialCatalog: SessionCatalogResponse | null;
  initialCatalogSummary?: CatalogSummaryResponse | null;
  initialBacktest: BacktestMetricsResponse | null;
}

export function HomeWorkbench({
  initialHealth,
  initialHealthMs,
  initialCatalog,
  initialCatalogSummary = null,
  initialBacktest,
}: HomeWorkbenchProps) {
  const [health, setHealth] = useState<HealthResponse | null>(initialHealth);
  const [healthLoading, setHealthLoading] = useState(!initialHealth);
  const [healthLatency, setHealthLatency] = useState(initialHealthMs);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<SessionCatalogResponse | null>(initialCatalog);
  const [backtest, setBacktest] = useState<BacktestMetricsResponse | null>(initialBacktest);

  const [selectedCircuitKey, setSelectedCircuitKey] = useState<string>(LATEST_RACE.grandPrix);
  const [activeCornerIdx, setActiveCornerIdx] = useState<number>(0);
  const [circuitGeom, setCircuitGeom] = useState<CircuitGeometry | null>(null);

  const circuitKeys = CIRCUIT_NAMES;
  const activeMeta =
    CIRCUIT_META[selectedCircuitKey] || CIRCUIT_META["Mexico City"] || CIRCUIT_META.Monza;
  useEffect(() => {
    let cancelled = false;
    loadCircuitGeometry(activeMeta.name).then((geom) => {
      if (!cancelled) setCircuitGeom(geom);
    });
    return () => {
      cancelled = true;
    };
  }, [activeMeta.name]);

  const circuit: CircuitMetadata = useMemo(
    () => (circuitGeom ? { ...activeMeta, ...circuitGeom } : getFallbackCircuit(activeMeta.name)),
    [activeMeta, circuitGeom]
  );

  const fetchHealth = async () => {
    setHealthLoading(true);
    const [hRes, cRes, bRes] = await Promise.all([
      apexApi.checkHealth(),
      apexApi.getSessionCatalog(),
      apexApi.getBacktestMetrics(),
    ]);
    setHealthLoading(false);
    setHealthLatency(hRes.measured_roundtrip_ms);

    if (hRes.ok && hRes.data) {
      setHealth(hRes.data);
      setHealthError(null);
    } else {
      setHealth(null);
      setHealthError(hRes.error || "Live data service temporarily unavailable");
    }
    if (cRes.ok && cRes.data) {
      setCatalog(cRes.data);
    }
    if (bRes.ok && bRes.data) {
      setBacktest(bRes.data);
    }
  };

  useEffect(() => {
    if (!initialHealth || !initialCatalog || !initialBacktest) {
      void fetchHealth();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const latestYear =
    catalog?.latest_race?.year ?? initialCatalogSummary?.latest_race?.year ?? LATEST_RACE.year;
  const latestGp =
    catalog?.latest_race?.grand_prix ??
    initialCatalogSummary?.latest_race?.grand_prix ??
    LATEST_RACE.grandPrix;
  const latestRound = catalog?.latest_race?.round ?? LATEST_RACE.round;

  const races2026 = catalog?.seasons?.["2026"]?.races ?? [];
  const completed2026 =
    races2026.length > 0 ? races2026.filter((r) => r.completed).length : SEASON_2026_STATUS.completed;
  const total2026 = races2026.length > 0 ? races2026.length : SEASON_2026_STATUS.total;
  const nextUpcoming2026 = races2026.find((r) => !r.completed);
  const nextUpLabel =
    races2026.length > 0
      ? nextUpcoming2026
        ? `Round ${nextUpcoming2026.round} ${nextUpcoming2026.race_name}`
        : "Season Complete"
      : SEASON_2026_STATUS.nextRound && SEASON_2026_STATUS.nextRaceName
        ? `Round ${SEASON_2026_STATUS.nextRound} ${SEASON_2026_STATUS.nextRaceName}`
        : "Season Complete";

  const totalCorpusLaps = backtest?.total_corpus_laps
    ? backtest.total_corpus_laps.toLocaleString("en-US")
    : "—";
  const heldOutMae =
    backtest?.aggregate_held_out_metrics?.single_lap_mae_s != null
      ? `${backtest.aggregate_held_out_metrics.single_lap_mae_s.toFixed(3)}s`
      : "—";
  const maeReduction =
    backtest?.aggregate_held_out_metrics?.mae_reduction_vs_ols_pct != null
      ? `${backtest.aggregate_held_out_metrics.mae_reduction_vs_ols_pct.toFixed(1)}%`
      : "—";
  const p10p90Coverage =
    backtest?.aggregate_held_out_metrics?.p10_p90_empirical_coverage_pct != null
      ? `${backtest.aggregate_held_out_metrics.p10_p90_empirical_coverage_pct.toFixed(1)}%`
      : "—";

  const handleSelectCircuit = (key: string) => {
    setSelectedCircuitKey(key);
    setActiveCornerIdx(0);
  };

  const activeCorner = circuit.corners[activeCornerIdx] ?? circuit.corners[0];

  useRegisterPageContext({
    route: "/",
    label: `ApexPulse Overview (${circuit.name} · ${latestYear} Season)`,
    summary: {
      year: latestYear,
      grand_prix: latestGp,
      latest_round: latestRound,
      selected_circuit: circuit.name,
      circuit_length_m: circuit.lengthM,
      pit_loss_s: circuit.pitLossS,
      completed_races_2026: completed2026,
      total_races_2026: total2026,
      next_up: nextUpLabel,
    },
    chips: [
      "Who is leading the 2026 championship and who is best of the rest?",
      `What makes ${circuit.name} unique for pit-stop strategy?`,
      "How is Max Verstappen performing this season?",
    ],
  });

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
            <span>
              {healthLoading && !health
                ? "Connecting…"
                : health
                  ? `Live Telemetry Online (${healthLatency}ms)`
                  : "Service Offline"}
            </span>
          </span>
          <span className="rounded-full border border-hairline bg-surface px-3 py-1 font-mono text-[11px] font-medium text-muted">
            Latest Completed GP: {latestYear} {latestGp} (Round {latestRound})
          </span>
        </div>

        <div className="flex flex-col gap-3">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-5xl lg:text-6xl">
            Formula 1 Telemetry Intelligence &amp; Counterfactual Strategy
          </h1>
          <p className="max-w-2xl text-base text-ink-2 sm:text-lg text-pretty">
            High-precision 1.0m spatial telemetry comparison across all {circuitKeys.length} FIA World
            Championship circuits, fuel-corrected multi-stop race strategy simulation,
            and live championship analytics.
          </p>
        </div>

        {healthError && (
          <div
            role="alert"
            className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn/10 p-3.5 text-xs text-warn"
          >
            <div className="flex items-center gap-2">
              <span className="font-bold uppercase tracking-wider">Connection notice:</span>
              <span>
                Unable to reach the race-data service right now. Please retry in a moment.
              </span>
            </div>
            <button
              type="button"
              onClick={fetchHealth}
              className="flex min-h-[44px] items-center gap-1.5 rounded-full border border-warn/50 px-3 py-1 font-semibold text-warn hover:bg-warn/10"
            >
              <RefreshCw className="size-3" />
              Reconnect
            </button>
          </div>
        )}
      </section>

      {/* Featured Pit-Wall Scenarios & 2026 Next-Race Strip */}
      <section aria-labelledby="home-scenarios-heading" className="flex flex-col gap-4">
        <h2 id="home-scenarios-heading" className="sr-only">
          Featured Pit-Wall Scenarios
        </h2>
        {/* Live 2026 Season Progress Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="size-2 rounded-full bg-accent animate-pulse" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-accent">
              Championship Status
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-ink">
              {completed2026} / {total2026} Completed · Next Up: {nextUpLabel}
            </span>
          </div>
          <span className="font-mono text-[11px] text-ink-2">
            2026 FIA Technical Regulations Active
          </span>
        </div>

        {/* 4 One-Click Scenario Launch Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/telemetry?year=2026&gp=Interlagos&d1=NOR&d2=VER&session=R"
            className="group double-bezel-shell transition-transform hover:-translate-y-0.5"
          >
            <div className="double-bezel-core flex h-full flex-col justify-between gap-3 p-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] font-bold text-accent">
                    2026 TELEMETRY
                  </span>
                  <ArrowUpRight className="size-4 text-muted group-hover:text-accent transition-colors" />
                </div>
                <h3 className="font-display text-base font-bold text-ink text-balance">
                  São Paulo 2026 Active Aero
                </h3>
                <p className="text-xs text-ink-2 text-pretty">
                  Norris vs Verstappen at Interlagos with 6th X/Z-Mode &amp; 350kW MGU-K SoC channel.
                </p>
              </div>
              <div className="flex items-center justify-between border-t border-hairline pt-2 font-mono text-[11px] text-muted">
                <span>NOR vs VER · R20</span>
                <span className="text-accent font-semibold">Launch Trace →</span>
              </div>
            </div>
          </Link>

          <Link
            href="/simulator?year=2024&gp=Monza&driver=PIA&stops=1&pit1=18"
            className="group double-bezel-shell transition-transform hover:-translate-y-0.5"
          >
            <div className="double-bezel-core flex h-full flex-col justify-between gap-3 p-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-gain/15 px-2 py-0.5 font-mono text-[10px] font-bold text-gain">
                    STRATEGY SIM
                  </span>
                  <ArrowUpRight className="size-4 text-muted group-hover:text-gain transition-colors" />
                </div>
                <h3 className="font-display text-base font-bold text-ink text-balance">
                  Monza 1-Stop vs 2-Stop
                </h3>
                <p className="text-xs text-ink-2 text-pretty">
                  Piastri&apos;s 2024 Italian GP counterfactual: could a 1-stop strategy on Lap 18 beat Leclerc?
                </p>
              </div>
              <div className="flex items-center justify-between border-t border-hairline pt-2 font-mono text-[11px] text-muted">
                <span>PIA · 1-Stop L18</span>
                <span className="text-gain font-semibold">Simulate →</span>
              </div>
            </div>
          </Link>

          <Link
            href="/simulator?year=2025&gp=Silverstone&driver=HAM&stops=2&pit1=19&caution=SC"
            className="group double-bezel-shell transition-transform hover:-translate-y-0.5"
          >
            <div className="double-bezel-core flex h-full flex-col justify-between gap-3 p-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-warn/15 px-2 py-0.5 font-mono text-[10px] font-bold text-warn">
                    SAFETY CAR INJECTOR
                  </span>
                  <ArrowUpRight className="size-4 text-muted group-hover:text-warn transition-colors" />
                </div>
                <h3 className="font-display text-base font-bold text-ink text-balance">
                  Silverstone SC Undercut
                </h3>
                <p className="text-xs text-ink-2 text-pretty">
                  Hamilton 2-stop strategy with simulated Safety Car window (−58% pit loss discount).
                </p>
              </div>
              <div className="flex items-center justify-between border-t border-hairline pt-2 font-mono text-[11px] text-muted">
                <span>HAM · SC Window</span>
                <span className="text-warn font-semibold">Model SC →</span>
              </div>
            </div>
          </Link>

          <Link
            href="/telemetry?year=2025&gp=Monaco&d1=LEC&d2=NOR&session=Q"
            className="group double-bezel-shell transition-transform hover:-translate-y-0.5"
          >
            <div className="double-bezel-core flex h-full flex-col justify-between gap-3 p-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-contender/15 px-2 py-0.5 font-mono text-[10px] font-bold text-contender">
                    MICRO-SECTORS
                  </span>
                  <ArrowUpRight className="size-4 text-muted group-hover:text-contender transition-colors" />
                </div>
                <h3 className="font-display text-base font-bold text-ink text-balance">
                  Monaco Qualifying Micro-Sectors
                </h3>
                <p className="text-xs text-ink-2 text-pretty">
                  Leclerc pole lap vs Norris across Monaco&apos;s 19 hairpins with 25-segment driver dominance.
                </p>
              </div>
              <div className="flex items-center justify-between border-t border-hairline pt-2 font-mono text-[11px] text-muted">
                <span>LEC vs NOR · Pole</span>
                <span className="text-contender font-semibold">Inspect Map →</span>
              </div>
            </div>
          </Link>
        </div>
      </section>

      {/* Authentic 26-Circuit FIA GeoJSON 3-Sector Broadcast Map Showcase */}
      <section className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-5 p-5 sm:p-7">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase text-accent">
                  Surveyed FIA GPS Centerlines ({circuitKeys.length} Circuits · 3-Sector Broadcast Map)
                </p>
                <h2 className="font-display text-2xl font-bold text-ink sm:text-3xl">
                  Full Championship Calendar &amp; FIA Turn Coordinates
                </h2>
                <p className="text-xs text-ink-2 sm:text-sm">
                  Projected directly from surveyed FIA GeoJSON GPS coordinates (
                  <code className="font-mono text-xs">{circuit.geoId}.geojson</code>) onto a 1.0m
                  spatial grid with Sector 1, Sector 2, Sector 3 splits, DRS detection, and Speed Trap markers.
                </p>
              </div>
              <span className="rounded-full border border-hairline-strong bg-well px-3 py-1 font-mono text-xs font-semibold text-ink-2">
                {circuitKeys.indexOf(selectedCircuitKey) + 1} / {circuitKeys.length} Circuits
              </span>
            </div>

            {/* Circuit Selector Pills */}
            <div
              className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 pt-1 snap-x sm:flex-wrap sm:overflow-visible"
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
                    className={`min-h-[44px] shrink-0 snap-start whitespace-nowrap rounded-full px-3.5 py-2 font-mono text-xs font-semibold transition-all ${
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
            {/* Official F1.com 3-Sector Broadcast Circuit Map */}
            <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well p-4">
              <F1CircuitMap
                circuit={circuit}
                activeCornerIdx={activeCornerIdx}
                onSelectCorner={setActiveCornerIdx}
              />
              {activeCorner && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs">
                  <span className="font-semibold text-ink">
                    Selected Turn: <span className="text-accent">{activeCorner.name}</span>
                  </span>
                  <span className="font-mono text-ink-2">
                    Apex @ {activeCorner.distM.toLocaleString("en-US")}m · ~{activeCorner.apexSpeedKmh} km/h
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
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">
                    {circuit.lengthM.toLocaleString("en-US")} m
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Race Distance</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">
                    {circuit.totalLaps} laps
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Pit Turnaround</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">{circuit.pitLossS} s</span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">DRS Zones</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">
                    {circuit.drsZones} zones
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Total Corners</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">
                    {circuit.turns} turns
                  </span>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-2.5">
                  <span className="block text-[11px] font-semibold text-muted">Spatial Grid</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-gain">1.0 m uniform</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={`/telemetry?year=${latestYear}&gp=${encodeURIComponent(circuit.name)}`}
                  className="flex min-h-[44px] items-center gap-2 rounded-full bg-ink px-4 py-2 font-mono text-xs font-semibold text-canvas transition-transform hover:-translate-y-0.5"
                >
                  Inspect {circuit.name} Telemetry
                  <ArrowUpRight className="size-3.5" />
                </Link>
                <Link
                  href={`/simulator?year=${latestYear}&gp=${encodeURIComponent(circuit.name)}`}
                  className="flex min-h-[44px] items-center gap-2 rounded-full border border-hairline-strong bg-well px-4 py-2 font-mono text-xs font-semibold text-ink transition-colors hover:border-hairline"
                >
                  Simulate Pit Window
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Platform Workbenches */}
      <section aria-labelledby="home-workbenches-heading" className="flex flex-col gap-4">
        <h2 id="home-workbenches-heading" className="sr-only">
          Platform Workbenches
        </h2>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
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
                  <span className="font-mono text-xs text-muted">1.0m Grid</span>
                </div>
                <h3 className="font-display text-2xl font-bold text-ink">
                  1.0m Spatial Telemetry
                </h3>
                <p className="text-sm text-ink-2 text-pretty">
                  Compare two drivers metre by metre across Speed, Throttle, Brake, Gear, and
                  running cumulative time gap Δt(d) across all {circuitKeys.length} circuits. Jump directly to key
                  corners on the 3-sector FIA track map.
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
                <span className="flex items-center gap-1.5 font-mono text-muted">
                  <Gauge className="size-3.5 text-accent" /> {circuitKeys.length} circuits · 1.0m resampled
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
                  <span className="font-mono text-xs text-muted">Multi-Stop</span>
                </div>
                <h3 className="font-display text-2xl font-bold text-ink">
                  Counterfactual Simulator
                </h3>
                <p className="text-sm text-ink-2 text-pretty">
                  Test 1-Stop, 2-Stop, and 3-Stop pit strategies. Fuel-corrected quantile
                  regression simulates P10/P50/P90 lap traces, pit-exit rival traffic rejoin gaps,
                  crossover laps, and out-of-distribution stint warnings.
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
                <span className="flex items-center gap-1.5 font-mono text-muted">
                  <Sliders className="size-3.5 text-gain" /> Multi-Stop Strategy Engine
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
                  <span className="font-mono text-xs text-muted">2023–2026</span>
                </div>
                <h3 className="font-display text-2xl font-bold text-ink">
                  Season Analytics Workbench
                </h3>
                <p className="text-sm text-ink-2 text-pretty">
                  Multi-dimensional green-flag stint telemetry querying {totalCorpusLaps} clean laps across
                  2023–2026 seasons. Inspect compound degradation curves, constructor pace
                  consistency, and pit-window stint breakdowns.
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
                <span className="flex items-center gap-1.5 font-mono text-muted">
                  <BarChart3 className="size-3.5 text-contender" /> {totalCorpusLaps} Laps · 2023–2026
                </span>
                <span className="flex items-center gap-1 font-mono text-contender group-hover:translate-x-0.5">
                  Explore Analytics <ArrowUpRight className="size-3.5" />
                </span>
              </div>
            </article>
          </Link>

          {/* Card 4: Championship Standings */}
          <Link
            href="/standings"
            className="group double-bezel-shell block transition-all duration-200 hover:-translate-y-1"
          >
            <article className="double-bezel-core flex h-full flex-col justify-between gap-6 p-6">
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-accent/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-accent">
                    Championship
                  </span>
                  <span className="font-mono text-xs text-muted">2023–2026</span>
                </div>
                <h3 className="font-display text-2xl font-bold text-ink">
                  Standings Board
                </h3>
                <p className="text-sm text-ink-2 text-pretty">
                  Clean, live-synced Drivers and Constructors classification tables across
                  all classified drivers and constructors with wins, points, and team accent styling.
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-hairline pt-4 text-xs font-semibold text-ink">
                <span className="flex items-center gap-1.5 font-mono text-muted">
                  <Trophy className="size-3.5 text-accent" /> Live Championship Feed
                </span>
                <span className="flex items-center gap-1 font-mono text-accent group-hover:translate-x-0.5">
                  View Standings <ArrowUpRight className="size-3.5" />
                </span>
              </div>
            </article>
          </Link>
        </div>
      </section>

      {/* System Calibration Proof Banner */}
      <section className="double-bezel-shell">
        <div className="double-bezel-core grid grid-cols-2 gap-4 p-5 sm:grid-cols-4 sm:p-6">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              Clean Laps Corpus
            </span>
            <span className="font-mono text-2xl font-bold tabular-nums text-ink sm:text-3xl">
              {totalCorpusLaps}
            </span>
            <span className="text-xs text-ink-2">2023–2025 FastF1 dry races</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              Held-Out MAE
            </span>
            <span className="font-mono text-2xl font-bold tabular-nums text-gain sm:text-3xl">
              {heldOutMae}
            </span>
            <span className="text-xs text-ink-2">
              {maeReduction !== "—" ? `−${maeReduction} vs linear OLS baseline` : "Held-out race benchmark"}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              Spatial Grid
            </span>
            <span className="font-mono text-2xl font-bold tabular-nums text-accent sm:text-3xl">
              1.0 m
            </span>
            <span className="text-xs text-ink-2">Surveyed FIA GeoJSON centerlines</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] font-semibold text-muted uppercase">
              P10–P90 Coverage
            </span>
            <span className="font-mono text-2xl font-bold tabular-nums text-ink sm:text-3xl">
              {p10p90Coverage}
            </span>
            <span className="text-xs text-ink-2">Calibrated 80% confidence interval</span>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="flex flex-col gap-1 border-t border-hairline pt-6 text-xs text-ink-2">
        <p>
          <span className="font-display font-bold text-ink">APEXPULSE</span> · Formula 1 Telemetry &amp; Race Strategy Platform
        </p>
        <p>Unofficial F1 analytics platform. All circuit telemetry and strategy simulations are provided for analytical use.</p>
      </footer>
    </div>
  );
}
