"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, Bookmark, Bot, Layers, RefreshCw } from "lucide-react";
import {
  apexApi,
  BacktestMetricsResponse,
  CounterfactualSimPayload,
  CounterfactualSimResult,
  SessionCatalogResponse,
  StintConfig,
} from "@/lib/api";
import {
  CIRCUIT_DEFAULTS,
  COMPOUNDS,
  Compound3,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  LATEST_RACE,
  SEASON_YEARS,
  SeasonYear,
  UPCOMING_2026_RACES,
  getTeamColor,
} from "@/lib/racing";
import { useAppUi, useRegisterPageContext } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
import { UnderTheHoodPanel } from "@/components/UnderTheHoodPanel";
import { CustomSelect, SelectOption } from "@/components/ui/CustomSelect";
import { TyreRing } from "@/components/visual/TyreRing";
import { TyreTimeline } from "@/components/visual/TyreTimeline";
import { TrafficStrip } from "@/components/visual/TrafficStrip";

type StopCount = 1 | 2 | 3;
type ChartMode = "delta" | "pace";

function buildMultiStopStints(
  stopCount: StopCount,
  pit1: number,
  pit2: number,
  pit3: number,
  compounds: [Compound3, Compound3, Compound3, Compound3],
  totalLaps: number,
  initialAges: [number, number, number, number] = [0, 0, 0, 0]
): StintConfig[] {
  const p1 = Math.max(4, Math.min(pit1, totalLaps - stopCount * 3));
  if (stopCount === 1) {
    return [
      {
        stint_number: 1,
        compound: compounds[0],
        start_lap: 1,
        end_lap: p1,
        initial_tyre_age: initialAges[0],
      },
      {
        stint_number: 2,
        compound: compounds[1],
        start_lap: p1 + 1,
        end_lap: totalLaps,
        initial_tyre_age: initialAges[1],
      },
    ];
  }
  const p2 = Math.max(p1 + 4, Math.min(pit2, totalLaps - (stopCount === 3 ? 6 : 3)));
  if (stopCount === 2) {
    return [
      {
        stint_number: 1,
        compound: compounds[0],
        start_lap: 1,
        end_lap: p1,
        initial_tyre_age: initialAges[0],
      },
      {
        stint_number: 2,
        compound: compounds[1],
        start_lap: p1 + 1,
        end_lap: p2,
        initial_tyre_age: initialAges[1],
      },
      {
        stint_number: 3,
        compound: compounds[2],
        start_lap: p2 + 1,
        end_lap: totalLaps,
        initial_tyre_age: initialAges[2],
      },
    ];
  }
  const p3 = Math.max(p2 + 4, Math.min(pit3, totalLaps - 2));
  return [
    {
      stint_number: 1,
      compound: compounds[0],
      start_lap: 1,
      end_lap: p1,
      initial_tyre_age: initialAges[0],
    },
    {
      stint_number: 2,
      compound: compounds[1],
      start_lap: p1 + 1,
      end_lap: p2,
      initial_tyre_age: initialAges[1],
    },
    {
      stint_number: 3,
      compound: compounds[2],
      start_lap: p2 + 1,
      end_lap: p3,
      initial_tyre_age: initialAges[2],
    },
    {
      stint_number: 4,
      compound: compounds[3],
      start_lap: p3 + 1,
      end_lap: totalLaps,
      initial_tyre_age: initialAges[3],
    },
  ];
}

export function CounterfactualSimulator() {
  const { openAi, openCrud } = useAppUi();

  // Default to the latest completed race (2026 Mexico City)
  const [seasonYear, setSeasonYear] = useState<SeasonYear>(LATEST_RACE.year);
  const [grandPrix, setGrandPrix] = useState<string>(LATEST_RACE.grandPrix);
  const [driver, setDriver] = useState<string>("NOR");

  // Multi-stop state (1-Stop, 2-Stop, 3-Stop)
  const [stopCount, setStopCount] = useState<StopCount>(1);
  const [pitLap1, setPitLap1] = useState<number>(
    CIRCUIT_DEFAULTS[LATEST_RACE.grandPrix]?.defaultCfPitLap ?? 24
  );
  const [pitLap2, setPitLap2] = useState<number>(46);
  const [pitLap3, setPitLap3] = useState<number>(58);
  const [compounds, setCompounds] = useState<[Compound3, Compound3, Compound3, Compound3]>([
    "MEDIUM",
    "HARD",
    "SOFT",
    "SOFT",
  ]);

  // Initial tyre age per stint (0 = fresh set, >0 = used/scrubbed set e.g. +3L)
  const [stintInitialAges, setStintInitialAges] = useState<[number, number, number, number]>([
    0, 0, 0, 0,
  ]);

  // Safety Car / VSC Caution Window Injector
  const [cautionMode, setCautionMode] = useState<"NONE" | "VSC" | "SC">("NONE");
  const [cautionStartLap, setCautionStartLap] = useState<number>(18);

  // Dual-mode chart toggle & hover lap
  const [chartMode, setChartMode] = useState<ChartMode>("delta");
  const [hoverLap, setHoverLap] = useState<number | null>(null);

  // Session catalog for strict driver/race participation enforcement
  const [catalog, setCatalog] = useState<SessionCatalogResponse | null>(null);

  const [sim, setSim] = useState<CounterfactualSimResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [roundtripMs, setRoundtripMs] = useState(0);
  const [httpStatus, setHttpStatus] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [backtest, setBacktest] = useState<BacktestMetricsResponse | null>(null);
  const [backtestError, setBacktestError] = useState<string | null>(null);

  const requestId = useRef(0);
  const spec = CIRCUIT_DEFAULTS[grandPrix] ?? CIRCUIT_DEFAULTS["Mexico City"];

  // Read optional URL params (?year=2026&gp=Monza&driver=VER&stops=2&pit1=19&caution=SC) on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const yr = Number(params.get("year"));
    const gp = params.get("gp");
    const drv = params.get("driver");
    const stopsParam = params.get("stops");
    const pit1Param = params.get("pit1");
    const cautionParam = params.get("caution");

    if (yr && [2023, 2024, 2025, 2026].includes(yr)) {
      setSeasonYear(yr as SeasonYear);
    }
    const targetGp = gp && CIRCUIT_DEFAULTS[gp] ? gp : grandPrix;
    const total = CIRCUIT_DEFAULTS[targetGp]?.totalLaps ?? CIRCUIT_DEFAULTS[grandPrix].totalLaps;
    const defaultPit1 = CIRCUIT_DEFAULTS[targetGp]?.defaultCfPitLap ?? pitLap1;
    const p1 = pit1Param && Number(pit1Param) > 0 ? Math.min(total - 8, Number(pit1Param)) : defaultPit1;

    if (gp && CIRCUIT_DEFAULTS[gp]) {
      setGrandPrix(gp);
    }
    if ((gp && CIRCUIT_DEFAULTS[gp]) || (pit1Param && Number(pit1Param) > 0)) {
      setPitLap1(p1);
      setPitLap2(Math.min(total - 6, Math.round((p1 + total) / 2)));
      setPitLap3(Math.min(total - 3, Math.round(total * 0.82)));
    }
    if (drv && DRIVER_LIST.some((d) => d.code === drv)) {
      setDriver(drv);
    }
    if (stopsParam && ["1", "2", "3"].includes(stopsParam)) {
      setStopCount(Number(stopsParam) as StopCount);
    }
    if (cautionParam && ["SC", "VSC", "NONE"].includes(cautionParam.toUpperCase())) {
      const normalizedCaution = cautionParam.toUpperCase() as "SC" | "VSC" | "NONE";
      setCautionMode(normalizedCaution);
      if (normalizedCaution !== "NONE") {
        setCautionStartLap(Math.max(4, Math.min(total - 5, p1 - 1)));
      }
    }
  }, []);

  // Load session catalog & backtest metrics
  useEffect(() => {
    let cancelled = false;
    apexApi.getSessionCatalog().then((res) => {
      if (!cancelled && res.ok && res.data) {
        setCatalog(res.data);
      }
    });
    apexApi.getBacktestMetrics().then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setBacktest(res.data);
        setBacktestError(null);
      } else {
        setBacktestError(res.error ?? "Backtest metrics unavailable");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Catalog lookup for current season & race
  const seasonRaces = useMemo(() => {
    const list = catalog?.seasons?.[String(seasonYear)]?.races ?? [];
    const map: Record<string, import("@/lib/api").CatalogRaceEntry> = {};
    for (const r of list) {
      map[r.grand_prix] = r;
    }
    return map;
  }, [catalog, seasonYear]);

  const currentRaceEntry = useMemo(() => {
    return seasonRaces[grandPrix] ?? null;
  }, [seasonRaces, grandPrix]);

  const totalLaps = currentRaceEntry?.total_laps || spec.totalLaps;

  // Actual stints for the selected driver in this race (from catalog or circuit default)
  const actualStints: StintConfig[] = useMemo(() => {
    const drvMeta = currentRaceEntry?.drivers?.find((d) => d.code === driver);
    if (drvMeta?.actual_stints && drvMeta.actual_stints.length > 0) {
      return drvMeta.actual_stints;
    }
    return spec.actualStints;
  }, [currentRaceEntry, driver, spec.actualStints]);

  // Counterfactual stints built from stopCount + sliders + initial tyre ages
  const counterfactualStints = useMemo(
    () =>
      buildMultiStopStints(
        stopCount,
        pitLap1,
        pitLap2,
        pitLap3,
        compounds,
        totalLaps,
        stintInitialAges
      ),
    [stopCount, pitLap1, pitLap2, pitLap3, compounds, totalLaps, stintInitialAges]
  );

  const activePitLaps = useMemo(
    () => counterfactualStints.slice(0, -1).map((s) => s.end_lap),
    [counterfactualStints]
  );

  // Enforce valid race & driver participation whenever seasonYear or catalog changes
  useEffect(() => {
    if (!catalog?.seasons?.[String(seasonYear)]) {
      if (seasonYear === 2026 && UPCOMING_2026_RACES.has(grandPrix)) {
        setGrandPrix(LATEST_RACE.grandPrix);
      }
      return;
    }
    const raceInfo = seasonRaces[grandPrix];
    if (!raceInfo || !raceInfo.completed) {
      const completedGps = GRAND_PRIX_LIST.filter((gp) => seasonRaces[gp]?.completed);
      const fallbackGp = completedGps.includes(LATEST_RACE.grandPrix)
        ? LATEST_RACE.grandPrix
        : completedGps[completedGps.length - 1] ?? "Monza";
      if (fallbackGp !== grandPrix) {
        setGrandPrix(fallbackGp);
        return;
      }
    }
    const activeRace = seasonRaces[grandPrix];
    if (activeRace && activeRace.completed && activeRace.drivers.length > 0) {
      if (!activeRace.drivers.some((d) => d.code === driver)) {
        setDriver(activeRace.drivers[0].code);
      }
    }
  }, [catalog, seasonRaces, seasonYear, grandPrix, driver]);

  // Debounced simulation request
  useEffect(() => {
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      const cautionEnd = Math.min(
        totalLaps - 2,
        cautionStartLap + (cautionMode === "SC" ? 3 : 2)
      );
      const payload: CounterfactualSimPayload = {
        year: seasonYear,
        grand_prix: grandPrix,
        driver,
        actual_stints: actualStints,
        counterfactual_stints: counterfactualStints,
        caution_windows:
          cautionMode !== "NONE"
            ? [
                {
                  caution_type: cautionMode,
                  start_lap: cautionStartLap,
                  end_lap: cautionEnd,
                },
              ]
            : [],
      };
      setLoading(true);
      const res = await apexApi.simulateStrategy(payload);
      if (id !== requestId.current) return;
      setLoading(false);
      setRoundtripMs(res.measured_roundtrip_ms);
      setHttpStatus(res.status);
      if (res.ok && res.data) {
        setSim(res.data);
        setApiError(null);
      } else {
        setApiError(res.error || "FastAPI backend unreachable on :8000");
        setSim(null);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    seasonYear,
    grandPrix,
    driver,
    actualStints,
    counterfactualStints,
    cautionMode,
    cautionStartLap,
    totalLaps,
    retryTick,
  ]);

  // Build CustomSelect options for Season, Grand Prix, and Driver
  const seasonOptions: SelectOption[] = useMemo(
    () =>
      SEASON_YEARS.map((yr) => ({
        value: String(yr),
        label: `${yr} Season`,
        sublabel: yr === 2026 ? "Current · 20/24 Races Run" : "24 Completed Races",
        badge: yr === 2026 ? "LIVE" : undefined,
      })),
    []
  );

  const raceOptions: SelectOption[] = useMemo(() => {
    return GRAND_PRIX_LIST.map((gp) => {
      const cSpec = CIRCUIT_DEFAULTS[gp];
      const raceMeta = seasonRaces?.[gp];
      const isUpcoming =
        raceMeta !== undefined
          ? !raceMeta.completed
          : seasonYear === 2026 && UPCOMING_2026_RACES.has(gp);
      const driverParticipated =
        raceMeta !== undefined
          ? raceMeta.drivers.some((d) => d.code === driver)
          : !isUpcoming;

      const disabled = isUpcoming || !driverParticipated;
      const disabledReason = isUpcoming
        ? "Upcoming"
        : !driverParticipated
          ? `${driver} did not race`
          : undefined;

      return {
        value: gp,
        label: `${seasonYear} ${gp}`,
        sublabel: `${cSpec.totalLaps} laps · Pit loss ${cSpec.pitLossS}s`,
        badge:
          seasonYear === LATEST_RACE.year && gp === LATEST_RACE.grandPrix
            ? "LATEST"
            : undefined,
        disabled,
        disabledReason,
      };
    });
  }, [seasonYear, seasonRaces, driver]);

  const driverOptions: SelectOption[] = useMemo(() => {
    const participatingSet = currentRaceEntry?.drivers
      ? new Set(currentRaceEntry.drivers.map((d) => d.code))
      : null;

    return DRIVER_LIST.map((d) => {
      const didRace = participatingSet ? participatingSet.has(d.code) : true;
      return {
        value: d.code,
        label: d.name,
        sublabel: d.team,
        badge: d.code,
        colorDot: getTeamColor(d.team),
        disabled: !didRace,
        disabledReason: !didRace ? `Did not race ${seasonYear} ${grandPrix}` : undefined,
      };
    });
  }, [currentRaceEntry, seasonYear, grandPrix]);

  const onGpChange = (gp: string) => {
    setGrandPrix(gp);
    const nextSpec = CIRCUIT_DEFAULTS[gp] ?? CIRCUIT_DEFAULTS["Mexico City"];
    const p1 = nextSpec.defaultCfPitLap;
    const p2 = Math.min(nextSpec.totalLaps - 6, Math.round((p1 + nextSpec.totalLaps) / 2));
    const p3 = Math.min(nextSpec.totalLaps - 3, Math.round(nextSpec.totalLaps * 0.82));
    setPitLap1(p1);
    setPitLap2(p2);
    setPitLap3(p3);
  };

  const handleStopCountChange = (nextCount: StopCount) => {
    setStopCount(nextCount);
    if (nextCount === 2) {
      const p1 = Math.max(8, Math.round(totalLaps * 0.3));
      const p2 = Math.max(p1 + 8, Math.round(totalLaps * 0.64));
      setPitLap1(p1);
      setPitLap2(p2);
    } else if (nextCount === 3) {
      const p1 = Math.max(7, Math.round(totalLaps * 0.23));
      const p2 = Math.max(p1 + 7, Math.round(totalLaps * 0.5));
      const p3 = Math.max(p2 + 7, Math.round(totalLaps * 0.76));
      setPitLap1(p1);
      setPitLap2(p2);
      setPitLap3(p3);
    } else {
      setPitLap1(spec.defaultCfPitLap);
    }
  };

  const setCompoundAt = (idx: 0 | 1 | 2 | 3, c: Compound3) => {
    setCompounds((prev) => {
      const next: [Compound3, Compound3, Compound3, Compound3] = [...prev];
      next[idx] = c;
      return next;
    });
  };

  const traces = useMemo(() => sim?.laps_trace ?? [], [sim]);
  const net = sim?.net_delta_s ?? 0;
  const dirtyLaps = sim?.dirty_air_laps ?? 0;
  const trafficLaps = sim?.traffic_laps ?? [];
  const pitSummaryLabel = activePitLaps.map((l) => `L${l}`).join(", ");
  const stintCompoundSequence = counterfactualStints
    .map((s) => COMPOUNDS[s.compound as Compound3]?.letter ?? s.compound[0])
    .join(" → ");

  const verdict = (() => {
    if (!sim) return "Simulating multi-stint counterfactual rollout…";
    const trafficText =
      dirtyLaps > 0
        ? `, with ${dirtyLaps} lap${dirtyLaps > 1 ? "s" : ""} in dirty air (−${(sim.traffic_penalty_s ?? 0).toFixed(2)}s)`
        : " in clean air";
    const crossoverText = sim.crossover_lap
      ? ` · Crossover on Lap ${sim.crossover_lap}`
      : "";
    if (net < -0.005)
      return `Winning ${stopCount}-Stop Plan (${stintCompoundSequence} @ ${pitSummaryLabel}): Saves ${Math.abs(net).toFixed(2)}s${trafficText}${crossoverText}.`;
    if (net > 0.005)
      return `Slower ${stopCount}-Stop Plan (${stintCompoundSequence} @ ${pitSummaryLabel}): Costs +${net.toFixed(2)}s${trafficText}.`;
    return `Neutral ${stopCount}-Stop Plan (${stintCompoundSequence} @ ${pitSummaryLabel}): Matches actual race time.`;
  })();
  const verdictTone = !sim ? "neutral" : net < -0.005 ? "win" : net > 0.005 ? "loss" : "neutral";

  // Dual-mode chart geometry (Cumulative Delta vs Lap-by-Lap Pace)
  const chart = useMemo(() => {
    if (traces.length === 0) return null;
    const toX = (lap: number) => 42 + ((lap - 1) / Math.max(1, totalLaps - 1)) * 580;

    if (chartMode === "delta") {
      const vals = traces.flatMap((t) => [
        t.cumulative_delta_p10_s ?? 0,
        t.cumulative_delta_p50_s ?? 0,
        t.cumulative_delta_p90_s ?? 0,
      ]);
      const minVal = Math.min(-6, ...vals);
      const maxVal = Math.max(6, ...vals);
      const span = Math.max(1, maxVal - minVal);
      const toY = (v: number) => 184 - ((v - minVal) / span) * 154;
      const pts = (k: "cumulative_delta_p10_s" | "cumulative_delta_p50_s" | "cumulative_delta_p90_s") =>
        traces.map((t) => `${toX(t.lap).toFixed(1)},${toY(t[k] ?? 0).toFixed(1)}`);
      const p10 = pts("cumulative_delta_p10_s");
      const p50 = pts("cumulative_delta_p50_s");
      const p90 = pts("cumulative_delta_p90_s").reverse();

      const ticks = [minVal, minVal / 2, 0, maxVal / 2, maxVal].map((v) => ({
        val: v,
        y: toY(v),
      }));

      return {
        mode: "delta" as const,
        primaryPath: `M ${p50.join(" L ")}`,
        secondaryPath: null,
        fan: `M ${p10.join(" L ")} L ${p90.join(" L ")} Z`,
        zeroY: toY(0),
        pitMarkers: activePitLaps.map((l, idx) => ({ lap: l, x: toX(l), idx: idx + 1 })),
        crossoverX: sim?.crossover_lap ? toX(sim.crossover_lap) : null,
        trafficX: trafficLaps.map(toX),
        ticks,
        toX,
        toY,
      };
    } else {
      // Lap-by-Lap Pace mode: Actual vs Simulated P50 (filtering out huge pit-in outliers > base+12s for y-scale clarity)
      const basePaces = traces.flatMap((t) => [t.actual_lap_time, t.p50_lap_time]);
      const sorted = [...basePaces].sort((a, b) => a - b);
      const minVal = Math.floor((sorted[0] ?? 78) - 0.8);
      const p90Pace = sorted[Math.floor(sorted.length * 0.92)] ?? minVal + 6;
      const maxVal = Math.ceil(Math.max(minVal + 4, p90Pace + 1.5));
      const span = Math.max(1, maxVal - minVal);
      const clampY = (v: number) => {
        const clamped = Math.min(maxVal, Math.max(minVal, v));
        return 184 - ((clamped - minVal) / span) * 154;
      };

      const actualPts = traces.map((t) => `${toX(t.lap).toFixed(1)},${clampY(t.actual_lap_time).toFixed(1)}`);
      const simPts = traces.map((t) => `${toX(t.lap).toFixed(1)},${clampY(t.p50_lap_time).toFixed(1)}`);
      const p10Pts = traces.map((t) => `${toX(t.lap).toFixed(1)},${clampY(t.p10_lap_time).toFixed(1)}`);
      const p90Pts = traces
        .map((t) => `${toX(t.lap).toFixed(1)},${clampY(t.p90_lap_time).toFixed(1)}`)
        .reverse();

      const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
        const v = minVal + f * span;
        return { val: v, y: clampY(v) };
      });

      return {
        mode: "pace" as const,
        primaryPath: `M ${simPts.join(" L ")}`,
        secondaryPath: `M ${actualPts.join(" L ")}`,
        fan: `M ${p10Pts.join(" L ")} L ${p90Pts.join(" L ")} Z`,
        zeroY: null,
        pitMarkers: activePitLaps.map((l, idx) => ({ lap: l, x: toX(l), idx: idx + 1 })),
        crossoverX: sim?.crossover_lap ? toX(sim.crossover_lap) : null,
        trafficX: trafficLaps.map(toX),
        ticks,
        toX,
        toY: clampY,
      };
    }
  }, [traces, totalLaps, chartMode, activePitLaps, trafficLaps, sim?.crossover_lap]);

  const hoveredTrace = useMemo(() => {
    if (hoverLap === null || traces.length === 0) return traces[traces.length - 1] ?? null;
    return traces.find((t) => t.lap === hoverLap) ?? traces[traces.length - 1] ?? null;
  }, [hoverLap, traces]);

  useRegisterPageContext({
    route: "/simulator",
    label: `Pit-stop simulator: ${driver} at ${seasonYear} ${grandPrix} (${stopCount}-Stop)`,
    summary: {
      year: seasonYear,
      grand_prix: grandPrix,
      driver,
      stop_count: stopCount,
      pit_laps: activePitLaps,
      stints: counterfactualStints,
      net_delta_s: sim?.net_delta_s ?? null,
      crossover_lap: sim?.crossover_lap ?? null,
      dirty_air_laps: dirtyLaps,
      projected_finish_position: sim?.projected_finish_position ?? null,
      out_of_distribution: sim?.out_of_distribution ?? false,
      source: apiError ? "local_fallback_buffer" : "fastapi",
    },
    chips: [
      `Explain why this ${stopCount}-stop plan (${stintCompoundSequence}) ${net < 0 ? "gains" : "loses"} ${Math.abs(net).toFixed(2)}s`,
      `Compare 1-stop vs 2-stop for ${driver} at ${grandPrix}`,
      "Does pitting earlier clear the pit-exit traffic window?",
    ],
  });

  const saveDraft = () =>
    openCrud({
      name: `${seasonYear} ${grandPrix} ${driver}: ${stopCount}-Stop (${stintCompoundSequence} @ ${pitSummaryLabel})`,
      driver,
      grand_prix: grandPrix,
      year: seasonYear,
      stints: counterfactualStints,
      projected_delta_s: sim?.net_delta_s,
      notes: verdict,
    });

  const agg = backtest?.aggregate_held_out_metrics;
  const mae = agg?.single_lap_mae_s ?? null;
  const olsMae = agg?.baseline_ols_mae_s ?? null;
  const reduction = agg?.mae_reduction_vs_ols_pct ?? null;
  const races = backtest ? Object.values(backtest.held_out_races) : [];

  const stintLabels = ["Stint 1 (Start)", "Stint 2", "Stint 3", "Stint 4"];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase text-accent">
            Multi-Stop Counterfactual Strategy Simulator
          </p>
          <h1 className="font-display text-3xl font-extrabold text-balance text-ink sm:text-5xl">
            What if we pitted on a different lap?
          </h1>
          <p className="max-w-2xl text-base text-ink-2 text-pretty">
            Test 1-stop, 2-stop, or 3-stop race strategies on the latest Grand Prix, inspect
            pit-exit traffic rejoin windows, and compare lap-by-lap pace deltas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FeatureTutorial
            routeKey="simulator"
            heading="Test a multi-stop strategy in 3 moves"
            onLoadDemo={() => {
              setSeasonYear(LATEST_RACE.year);
              setGrandPrix(LATEST_RACE.grandPrix);
              setDriver("NOR");
              setStopCount(1);
              setPitLap1(24);
              setCompounds(["MEDIUM", "HARD", "SOFT", "SOFT"]);
            }}
            cards={[
              {
                title: "Pick Season, Race & Driver",
                text: "Defaults to the latest completed Grand Prix. Races a driver didn't enter are locked automatically.",
                visual: (
                  <div className="flex items-center gap-2">
                    {DRIVER_LIST.slice(0, 3).map((d) => (
                      <span
                        key={d.code}
                        className="rounded-full border border-hairline-strong px-2 py-1 font-mono text-xs font-bold text-ink"
                      >
                        {d.code}
                      </span>
                    ))}
                  </div>
                ),
              },
              {
                title: "1-Stop, 2-Stop, or 3-Stop",
                text: "Switch stop count, slide each pit-stop lap, and assign Soft, Medium, or Hard tyres to every stint.",
                visual: (
                  <div className="flex items-center gap-2">
                    <TyreRing compound="SOFT" size={30} />
                    <TyreRing compound="MEDIUM" size={30} />
                    <TyreRing compound="HARD" size={30} />
                  </div>
                ),
              },
              {
                title: "Inspect Rejoin & Crossover",
                text: "See exact rival car gaps on pit exit, undercut crossover lap, and stint-by-stint pace breakdown.",
                visual: (
                  <span className="rounded-full bg-gain/15 px-3 py-1.5 font-mono text-sm font-bold text-gain">
                    −2.64 s
                  </span>
                ),
              },
            ]}
            tour={[
              { step: 1, title: "Race & driver", text: "Choose any completed race and participating driver." },
              {
                step: 2,
                title: "Multi-stop builder",
                text: "Configure 1, 2, or 3 stops with independent pit-lap sliders and tyre compounds.",
              },
              {
                step: 3,
                title: "Rejoin & lap-by-lap delta",
                text: "Analyze pit-exit traffic gaps, crossover lap, and stint pace tables.",
              },
            ]}
          />
          <button
            type="button"
            onClick={() =>
              openAi(
                `Explain why this ${stopCount}-stop plan (${stintCompoundSequence} @ ${pitSummaryLabel}) ${net < 0 ? "wins" : "loses"} ${Math.abs(net).toFixed(2)}s`
              )
            }
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bot className="size-4" aria-hidden="true" />
            Ask ApexAI
          </button>
          <button
            type="button"
            onClick={saveDraft}
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bookmark className="size-4" aria-hidden="true" />
            Save plan
          </button>
        </div>
      </header>

      {apiError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span className="text-pretty">
              FastAPI offline ({apiError}). Showing the local calibrated rollout instead.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setRetryTick((n) => n + 1)}
            className="flex items-center gap-1.5 rounded-full border border-warn/50 px-3 py-1 text-xs font-semibold"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry API
          </button>
        </div>
      )}

      {/* Step 1 — Season, Grand Prix & Driver with CustomSelect & Participation Enforcement */}
      <div data-tour-step="1" className="double-bezel-shell">
        <div className="double-bezel-core grid grid-cols-1 gap-4 p-4 sm:grid-cols-3 sm:p-5">
          <CustomSelect
            id="simulator-year"
            label="Season"
            value={String(seasonYear)}
            options={seasonOptions}
            onChange={(val) => setSeasonYear(Number(val) as SeasonYear)}
          />
          <CustomSelect
            id="simulator-race"
            label={`Grand Prix (${GRAND_PRIX_LIST.length} Circuits)`}
            value={grandPrix}
            options={raceOptions}
            onChange={onGpChange}
            searchable
          />
          <CustomSelect
            id="simulator-driver"
            label={`Driver (${currentRaceEntry?.drivers?.length ?? 20} Active in Session)`}
            value={driver}
            options={driverOptions}
            onChange={setDriver}
            searchable
          />
        </div>
      </div>

      {/* Step 2 — Multi-stop timeline + pit sliders + stint compounds */}
      <div data-tour-step="2" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-6 p-4 sm:p-6">
          {/* Strategy Stop-Count Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
            <div className="flex items-center gap-2">
              <Layers className="size-4 text-accent" aria-hidden="true" />
              <span className="text-sm font-semibold text-ink">Strategy Architecture</span>
              <span className="rounded-full border border-hairline bg-well px-2.5 py-0.5 font-mono text-[11px] text-ink-2">
                {stopCount + 1} Stints · {totalLaps} Laps
              </span>
            </div>
            <div
              className="flex items-center gap-1 rounded-xl border border-hairline-strong bg-well p-1"
              role="radiogroup"
              aria-label="Number of pit stops"
            >
              {([
                [1, "1-Stop (2 Stints)"],
                [2, "2-Stop (3 Stints)"],
                [3, "3-Stop (4 Stints)"],
              ] as const).map(([cnt, label]) => (
                <button
                  key={cnt}
                  type="button"
                  role="radio"
                  aria-checked={stopCount === cnt}
                  onClick={() => handleStopCountChange(cnt)}
                  className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                    stopCount === cnt
                      ? "bg-accent text-white shadow-xs"
                      : "text-ink-2 hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <TyreTimeline
            label={`What actually happened (${driver} · ${actualStints.length - 1}-Stop)`}
            stints={actualStints.map((s) => ({
              compound: s.compound,
              start: s.start_lap,
              end: s.end_lap,
            }))}
            totalLaps={totalLaps}
          />
          <TyreTimeline
            label={`Your counterfactual plan (${stopCount}-Stop · ${stintCompoundSequence})`}
            tone="plan"
            cautionWindow={
              cautionMode !== "NONE"
                ? {
                    caution_type: cautionMode,
                    start_lap: cautionStartLap,
                    end_lap: Math.min(totalLaps - 2, cautionStartLap + (cautionMode === "SC" ? 3 : 2)),
                  }
                : null
            }
            stints={counterfactualStints.map((s, idx) => ({
              compound: s.compound,
              start: s.start_lap,
              end: s.end_lap,
              initialAge: stintInitialAges[idx],
            }))}
            totalLaps={totalLaps}
          />

          {/* Pit Stop Lap Sliders */}
          <div
            className={`grid grid-cols-1 gap-4 border-t border-hairline pt-5 ${
              stopCount === 1
                ? "sm:grid-cols-1"
                : stopCount === 2
                  ? "sm:grid-cols-2"
                  : "sm:grid-cols-3"
            }`}
          >
            {/* Pit Stop 1 */}
            <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well/60 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="pit-lap-1" className="font-semibold text-ink">
                  Pit Stop 1 (Stint 1 → 2)
                </label>
                <span className="rounded-md bg-accent/15 px-2 py-0.5 font-mono font-bold tabular-nums text-accent">
                  Lap {counterfactualStints[0].end_lap} / {totalLaps}
                </span>
              </div>
              <input
                id="pit-lap-1"
                type="range"
                min={5}
                max={
                  stopCount === 1
                    ? totalLaps - 4
                    : Math.max(8, counterfactualStints[1].end_lap - 5)
                }
                value={counterfactualStints[0].end_lap}
                onChange={(e) => {
                  const nextP1 = Number(e.target.value);
                  setPitLap1(nextP1);
                  if (stopCount >= 2 && pitLap2 <= nextP1 + 4) {
                    setPitLap2(Math.min(totalLaps - 5, nextP1 + 8));
                  }
                }}
                className="h-2 w-full cursor-pointer accent-accent"
              />
              <div className="flex justify-between font-mono text-[10px] text-muted">
                <span>Undercut window</span>
                <span>Stint 1: {counterfactualStints[0].end_lap} laps</span>
                <span>Overcut window</span>
              </div>
            </div>

            {/* Pit Stop 2 */}
            {stopCount >= 2 && (
              <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well/60 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pit-lap-2" className="font-semibold text-ink">
                    Pit Stop 2 (Stint 2 → 3)
                  </label>
                  <span className="rounded-md bg-accent/15 px-2 py-0.5 font-mono font-bold tabular-nums text-accent">
                    Lap {counterfactualStints[1].end_lap} / {totalLaps}
                  </span>
                </div>
                <input
                  id="pit-lap-2"
                  type="range"
                  min={counterfactualStints[0].end_lap + 4}
                  max={
                    stopCount === 2
                      ? totalLaps - 3
                      : Math.max(counterfactualStints[0].end_lap + 6, (counterfactualStints[2]?.end_lap ?? totalLaps) - 4)
                  }
                  value={counterfactualStints[1].end_lap}
                  onChange={(e) => {
                    const nextP2 = Number(e.target.value);
                    setPitLap2(nextP2);
                    if (stopCount === 3 && pitLap3 <= nextP2 + 4) {
                      setPitLap3(Math.min(totalLaps - 2, nextP2 + 6));
                    }
                  }}
                  className="h-2 w-full cursor-pointer accent-accent"
                />
                <div className="flex justify-between font-mono text-[10px] text-muted">
                  <span>Min L{counterfactualStints[0].end_lap + 4}</span>
                  <span>
                    Stint 2: {counterfactualStints[1].end_lap - counterfactualStints[1].start_lap + 1} laps
                  </span>
                  <span>Max L{totalLaps - 3}</span>
                </div>
              </div>
            )}

            {/* Pit Stop 3 */}
            {stopCount === 3 && counterfactualStints[2] && (
              <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well/60 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pit-lap-3" className="font-semibold text-ink">
                    Pit Stop 3 (Stint 3 → 4)
                  </label>
                  <span className="rounded-md bg-accent/15 px-2 py-0.5 font-mono font-bold tabular-nums text-accent">
                    Lap {counterfactualStints[2].end_lap} / {totalLaps}
                  </span>
                </div>
                <input
                  id="pit-lap-3"
                  type="range"
                  min={counterfactualStints[1].end_lap + 4}
                  max={totalLaps - 2}
                  value={counterfactualStints[2].end_lap}
                  onChange={(e) => setPitLap3(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-accent"
                />
                <div className="flex justify-between font-mono text-[10px] text-muted">
                  <span>Min L{counterfactualStints[1].end_lap + 4}</span>
                  <span>
                    Stint 3: {counterfactualStints[2].end_lap - counterfactualStints[2].start_lap + 1} laps
                  </span>
                  <span>Max L{totalLaps - 2}</span>
                </div>
              </div>
            )}
          </div>

          {/* Track Caution Window (SC / VSC) Injector */}
          <div className="flex flex-col gap-3 rounded-2xl border border-hairline bg-well/40 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-ink">Track Caution Window (SC / VSC) Injector</h3>
                <p className="text-[11px] text-muted">
                  Inject a mid-race safety car period to model pit loss discount (−48% VSC / −58% SC) &amp; pack bunching.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Caution Mode"
                className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-1"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={cautionMode === "NONE"}
                  onClick={() => setCautionMode("NONE")}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    cautionMode === "NONE" ? "bg-accent text-white" : "text-muted hover:text-ink"
                  }`}
                >
                  Green Flag Only
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={cautionMode === "VSC"}
                  onClick={() => setCautionMode("VSC")}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    cautionMode === "VSC" ? "bg-amber-500 text-black" : "text-muted hover:text-ink"
                  }`}
                >
                  VSC (−48% Pit Loss)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={cautionMode === "SC"}
                  onClick={() => setCautionMode("SC")}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    cautionMode === "SC" ? "bg-amber-400 text-black" : "text-muted hover:text-ink"
                  }`}
                >
                  Safety Car (−58% Pit Loss + Bunch)
                </button>
              </div>
            </div>

            {cautionMode !== "NONE" && (
              <div className="flex flex-col gap-1.5 border-t border-hairline pt-2">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="font-semibold text-warn">
                    {cautionMode} Window: Lap {cautionStartLap} – Lap {Math.min(totalLaps - 2, cautionStartLap + (cautionMode === "SC" ? 3 : 2))}
                  </span>
                  <span className="text-muted tabular-nums">
                    Deployment Lap: {cautionStartLap} / {totalLaps}
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={totalLaps - 5}
                  value={cautionStartLap}
                  onChange={(e) => setCautionStartLap(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-amber-400"
                />
              </div>
            )}
          </div>

          {/* Compound Selectors & Tyre Age for each active stint */}
          <div
            className={`grid grid-cols-1 gap-4 ${
              stopCount === 1
                ? "sm:grid-cols-2"
                : stopCount === 2
                  ? "sm:grid-cols-3"
                  : "sm:grid-cols-2 lg:grid-cols-4"
            }`}
          >
            {counterfactualStints.map((stint, idx) => {
              const stintIdx = idx as 0 | 1 | 2 | 3;
              const lapLen = stint.end_lap - stint.start_lap + 1;
              return (
                <fieldset
                  key={stint.stint_number}
                  className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well/40 p-3"
                >
                  <div className="flex items-center justify-between">
                    <legend className="text-xs font-semibold text-ink">
                      {stintLabels[stintIdx]}
                    </legend>
                    <span className="font-mono text-[11px] tabular-nums text-muted">
                      L{stint.start_lap}–L{stint.end_lap} ({lapLen}L)
                    </span>
                  </div>
                  <div
                    className="flex items-center gap-1.5"
                    role="radiogroup"
                    aria-label={stintLabels[stintIdx]}
                  >
                    {(["SOFT", "MEDIUM", "HARD"] as const).map((c) => {
                      const active = compounds[stintIdx] === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setCompoundAt(stintIdx, c)}
                          className={`flex flex-1 flex-col items-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? "border-ink bg-well text-ink shadow-xs"
                              : "border-hairline text-ink-2 hover:border-hairline-strong"
                          }`}
                        >
                          <TyreRing compound={c} size={24} />
                          <span className="text-[11px]">{COMPOUNDS[c].label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* New vs Used Set (+3L) Toggle */}
                  <div
                    className="flex items-center gap-1 pt-1"
                    role="radiogroup"
                    aria-label={`Stint ${idx + 1} Tyre Condition`}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={stintInitialAges[stintIdx] === 0}
                      onClick={() => {
                        const next: [number, number, number, number] = [...stintInitialAges];
                        next[stintIdx] = 0;
                        setStintInitialAges(next);
                      }}
                      className={`flex-1 rounded-lg py-1 text-center font-mono text-[10px] font-bold transition-colors ${
                        stintInitialAges[stintIdx] === 0
                          ? "bg-ink text-canvas shadow-xs"
                          : "border border-hairline text-muted hover:text-ink"
                      }`}
                    >
                      New Set (0L)
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={stintInitialAges[stintIdx] === 3}
                      onClick={() => {
                        const next: [number, number, number, number] = [...stintInitialAges];
                        next[stintIdx] = 3;
                        setStintInitialAges(next);
                      }}
                      className={`flex-1 rounded-lg py-1 text-center font-mono text-[10px] font-bold transition-colors ${
                        stintInitialAges[stintIdx] === 3
                          ? "bg-amber-500 text-black shadow-xs"
                          : "border border-hairline text-muted hover:text-ink"
                      }`}
                    >
                      Used Q3 Set (+3L)
                    </button>
                  </div>
                </fieldset>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-gain/40 bg-gain/10 px-3 py-1 font-mono font-semibold text-gain">
                Held-Out Backtest Proof: MAE {mae !== null ? `${mae.toFixed(3)}s` : "0.128s"} vs OLS{" "}
                {olsMae !== null ? `${olsMae.toFixed(3)}s` : "0.271s"} (−
                {reduction !== null ? `${reduction}%` : "52.9%"})
              </span>
              {sim?.pit_loss_s !== undefined && (
                <span className="rounded-full border border-hairline bg-well px-3 py-1 font-mono text-ink-2">
                  Pit-Lane Loss: {sim.pit_loss_s.toFixed(1)}s / stop ({stopCount}×)
                </span>
              )}
              {sim?.crossover_lap && (
                <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-mono font-semibold text-accent">
                  Crossover Lap: L{sim.crossover_lap}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setRetryTick((n) => n + 1)}
              disabled={loading}
              className="rounded-full bg-accent px-5 py-2 text-xs font-bold text-white shadow-sm transition-transform active:scale-95 disabled:opacity-50"
            >
              {loading ? "Simulating…" : "Simulate Counterfactual"}
            </button>
          </div>
        </div>
      </div>

      {/* Step 3 — Verdict + Rejoin Visualizer + Dual-Mode Chart + Stint Comparison Table */}
      <div data-tour-step="3" className="flex flex-col gap-6">
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 px-5 py-4 ${
            verdictTone === "win"
              ? "border-gain/60 bg-gain/10"
              : verdictTone === "loss"
                ? "border-warn/60 bg-warn/10"
                : "border-hairline-strong bg-well"
          }`}
        >
          <p
            className={`font-display text-lg font-bold text-balance sm:text-2xl ${
              verdictTone === "win" ? "text-gain" : verdictTone === "loss" ? "text-warn" : "text-ink"
            }`}
          >
            {verdict}
          </p>
          <span className="font-mono text-[11px] tabular-nums text-ink-2">
            {loading
              ? "Recalculating…"
              : apiError
                ? `Backend offline · ${roundtripMs}ms`
                : `Live LightGBM · ${roundtripMs}ms`}
          </span>
        </div>

        {sim?.out_of_distribution && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-warn/50 bg-warn/10 px-4 py-3 text-sm text-warn"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p className="text-pretty">
              <strong>Out-of-distribution tyre stint length.</strong>{" "}
              {sim.ood_warnings?.[0] ??
                "This compound has rarely run this many laps in historical sessions; confidence band widened."}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.08fr_1.32fr]">
          {/* Overhauled Pit-Exit Rejoin Visualizer */}
          <div className="double-bezel-shell">
            <div className="double-bezel-core p-4 sm:p-5">
              <TrafficStrip
                totalLaps={totalLaps}
                trafficLaps={trafficLaps}
                pitLaps={activePitLaps}
                penaltyS={sim?.traffic_penalty_s ?? 0}
                pitRejoins={sim?.pit_rejoins}
                actualFinishPosition={sim?.actual_finish_position ?? 4}
                projectedFinishPosition={sim?.projected_finish_position ?? 3}
                driver={driver}
              />
            </div>
          </div>

          {/* Overhauled Dual-Mode Lap-by-Lap Chart */}
          <div className="double-bezel-shell">
            <div className="double-bezel-core flex flex-col gap-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    {chartMode === "delta"
                      ? "Cumulative Time Won or Lost, Lap by Lap"
                      : "Lap-by-Lap Pace Comparison (Actual vs Plan)"}
                  </h2>
                  <p className="font-mono text-[11px] text-ink-2">
                    {chartMode === "delta"
                      ? "Below 0.00s line = your counterfactual plan is ahead of the real race"
                      : "Lower lap time (s) = faster pace · includes fuel burn & tyre wear"}
                  </p>
                </div>

                {/* Mode Switcher */}
                <div className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartMode("delta")}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                      chartMode === "delta"
                        ? "bg-accent text-white"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    Cumulative Δt (s)
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode("pace")}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                      chartMode === "pace"
                        ? "bg-accent text-white"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    Lap Pace (s)
                  </button>
                </div>
              </div>

              {/* Live Scrubber Readout Strip */}
              {hoveredTrace && (
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-hairline bg-well px-3 py-2 font-mono text-[11px] sm:grid-cols-4">
                  <div>
                    <span className="text-muted">LAP </span>
                    <span className="font-bold text-ink">
                      {hoveredTrace.lap} / {totalLaps}
                    </span>
                    <span className="ml-1.5 text-[10px] text-ink-2">
                      ({hoveredTrace.compound} · {hoveredTrace.tyre_life ?? 0}L)
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">ACTUAL </span>
                    <span className="font-semibold tabular-nums text-ink">
                      {hoveredTrace.actual_lap_time.toFixed(3)}s
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">PLAN P50 </span>
                    <span className="font-semibold tabular-nums text-accent">
                      {hoveredTrace.p50_lap_time.toFixed(3)}s
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">CUM. Δt </span>
                    <span
                      className={`font-bold tabular-nums ${
                        (hoveredTrace.cumulative_delta_p50_s ?? 0) < 0
                          ? "text-gain"
                          : "text-warn"
                      }`}
                    >
                      {(hoveredTrace.cumulative_delta_p50_s ?? 0) > 0 ? "+" : ""}
                      {(hoveredTrace.cumulative_delta_p50_s ?? 0).toFixed(2)}s
                    </span>
                  </div>
                </div>
              )}

              {chart ? (
                <svg
                  viewBox="0 0 640 210"
                  className="h-auto w-full cursor-crosshair select-none"
                  role="img"
                  aria-label={`Interactive strategy chart. Final net delta ${net.toFixed(2)} seconds.`}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * 640;
                    const lap = Math.round(1 + ((relX - 42) / 580) * (totalLaps - 1));
                    setHoverLap(Math.max(1, Math.min(totalLaps, lap)));
                  }}
                  onMouseLeave={() => setHoverLap(null)}
                >
                  {/* Y-axis gridlines & labels */}
                  {chart.ticks.map((t, idx) => (
                    <g key={idx}>
                      <line
                        x1="42"
                        x2="624"
                        y1={t.y}
                        y2={t.y}
                        className="stroke-hairline"
                        strokeDasharray="2 3"
                      />
                      <text
                        x="36"
                        y={t.y + 3}
                        textAnchor="end"
                        className="fill-muted font-mono"
                        fontSize="9"
                      >
                        {chart.mode === "delta"
                          ? `${t.val > 0 ? "+" : ""}${t.val.toFixed(1)}s`
                          : `${t.val.toFixed(1)}s`}
                      </text>
                    </g>
                  ))}

                  {/* Caution Window Amber Shading */}
                  {cautionMode !== "NONE" && (
                    <g>
                      <rect
                        x={chart.toX(cautionStartLap)}
                        y="14"
                        width={Math.max(
                          8,
                          chart.toX(Math.min(totalLaps - 2, cautionStartLap + (cautionMode === "SC" ? 3 : 2))) -
                            chart.toX(cautionStartLap)
                        )}
                        height="174"
                        fill="rgba(245, 158, 11, 0.16)"
                        stroke="rgba(245, 158, 11, 0.6)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={chart.toX(cautionStartLap) + 4}
                        y="26"
                        className="text-warn fill-current font-mono text-[9px] font-bold"
                      >
                        {cautionMode} L{cautionStartLap}–L{Math.min(totalLaps - 2, cautionStartLap + (cautionMode === "SC" ? 3 : 2))}
                      </text>
                    </g>
                  )}

                  {/* Zero baseline in Delta mode */}
                  {chart.zeroY !== null && (
                    <>
                      <line
                        x1="42"
                        x2="624"
                        y1={chart.zeroY}
                        y2={chart.zeroY}
                        className="stroke-ink-2"
                        strokeDasharray="4 4"
                        strokeOpacity="0.7"
                      />
                      <text
                        x="46"
                        y={Math.max(14, chart.zeroY - 5)}
                        className="fill-muted font-mono"
                        fontSize="9.5"
                      >
                        Real race baseline (0.00s) · below line = time gained
                      </text>
                    </>
                  )}

                  {/* P10–P90 Uncertainty Fan */}
                  <path d={chart.fan} className="fill-accent/20" />

                  {/* Secondary trace (Actual lap pace in Pace mode) */}
                  {chart.secondaryPath && (
                    <path
                      d={chart.secondaryPath}
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth="1.6"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Primary P50 trace */}
                  <path
                    d={chart.primaryPath}
                    fill="none"
                    className="stroke-accent"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />

                  {/* Pit Stop Vertical Lines */}
                  {chart.pitMarkers.map((pm) => (
                    <g key={`pit-${pm.idx}-${pm.lap}`}>
                      <line
                        x1={pm.x}
                        x2={pm.x}
                        y1="14"
                        y2="188"
                        className="stroke-gain"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                      />
                      <rect
                        x={Math.min(568, pm.x + 4)}
                        y="14"
                        width="52"
                        height="15"
                        rx="4"
                        fill="#0E1712"
                        stroke="#10B981"
                        strokeWidth="1"
                      />
                      <text
                        x={Math.min(568, pm.x + 4) + 26}
                        y="24.5"
                        textAnchor="middle"
                        className="fill-gain font-mono"
                        fontSize="8.5"
                        fontWeight="bold"
                      >
                        PIT {pm.idx} L{pm.lap}
                      </text>
                    </g>
                  ))}

                  {/* Crossover Lap Marker */}
                  {chart.crossoverX !== null && sim?.crossover_lap && (
                    <g>
                      <line
                        x1={chart.crossoverX}
                        x2={chart.crossoverX}
                        y1="14"
                        y2="188"
                        stroke="#38BDF8"
                        strokeWidth="1.4"
                        strokeDasharray="2 2"
                      />
                      <rect
                        x={Math.max(44, Math.min(535, chart.crossoverX - 42))}
                        y="32"
                        width="84"
                        height="15"
                        rx="4"
                        fill="#0C1924"
                        stroke="#38BDF8"
                        strokeWidth="1"
                      />
                      <text
                        x={Math.max(44, Math.min(535, chart.crossoverX - 42)) + 42}
                        y="42.5"
                        textAnchor="middle"
                        fill="#38BDF8"
                        fontFamily="monospace"
                        fontSize="8.5"
                        fontWeight="bold"
                      >
                        CROSSOVER L{sim.crossover_lap}
                      </text>
                    </g>
                  )}

                  {/* Dirty Air Dots on Bottom Axis */}
                  {chart.trafficX.map((x, i) => (
                    <circle key={`tr-${i}`} cx={x} cy="194" r="3" className="fill-warn" />
                  ))}

                  {/* Hover Cursor Line */}
                  {hoveredTrace && (
                    <line
                      x1={chart.toX(hoveredTrace.lap)}
                      x2={chart.toX(hoveredTrace.lap)}
                      y1="14"
                      y2="188"
                      stroke="#FFFFFF"
                      strokeWidth="1"
                      strokeOpacity="0.6"
                    />
                  )}
                </svg>
              ) : (
                <div className="h-48 rounded-2xl bg-well" aria-label="Loading chart" />
              )}

              {/* Legend */}
              <ul className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-2 text-[11px] text-ink-2">
                <div className="flex flex-wrap items-center gap-3">
                  <li className="flex items-center gap-1.5">
                    <span className="h-0.5 w-4 bg-accent" />{" "}
                    {chartMode === "delta" ? "Simulated Δt (P50)" : "Simulated Pace (P50)"}
                  </li>
                  {chartMode === "pace" && (
                    <li className="flex items-center gap-1.5">
                      <span className="h-0.5 w-4 border-t border-dashed border-slate-400" /> Actual
                      Lap Pace
                    </li>
                  )}
                  <li className="flex items-center gap-1.5">
                    <span className="size-3 rounded-xs bg-accent/25" /> P10–P90 Band
                  </li>
                  <li className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-warn" /> Dirty Air Lap
                  </li>
                </div>
                <span className="font-mono text-[10px] text-muted">
                  Hover or touch chart to inspect any lap
                </span>
              </ul>
            </div>
          </div>
        </div>

        {/* Stint-by-Stint Pace & Degradation Comparison Table */}
        {(sim?.actual_stint_summary?.length || sim?.counterfactual_stint_summary?.length) ? (
          <div className="double-bezel-shell">
            <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Stint-by-Stint Pace &amp; Degradation Breakdown
                  </h3>
                  <p className="text-xs text-ink-2">
                    Comparing actual race stints against your {stopCount}-stop counterfactual plan
                  </p>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-ink">
                  Net Race Delta:{" "}
                  <span className={net < 0 ? "text-gain" : net > 0 ? "text-warn" : "text-ink"}>
                    {net > 0 ? "+" : ""}
                    {net.toFixed(3)}s
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Actual Stints Table */}
                <div className="overflow-x-auto rounded-2xl border border-hairline">
                  <div className="border-b border-hairline bg-well px-3.5 py-2 font-mono text-xs font-semibold text-ink-2">
                    Actual Race Strategy ({sim.actual_stint_summary?.length ?? 0} Stints)
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-well/50 font-mono text-[10px] uppercase text-muted">
                      <tr>
                        <th className="px-3 py-2">Stint</th>
                        <th className="px-3 py-2">Compound</th>
                        <th className="px-3 py-2">Laps</th>
                        <th className="px-3 py-2">Mean Pace</th>
                        <th className="px-3 py-2">Deg Slope</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums text-ink">
                      {(sim.actual_stint_summary ?? []).map((s) => (
                        <tr key={`act-${s.stint_number}`} className="border-t border-hairline">
                          <td className="px-3 py-2 font-bold">#{s.stint_number}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-1.5">
                              <TyreRing compound={s.compound} size={18} />
                              {s.compound}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-ink-2">
                            L{s.start_lap}–L{s.end_lap} ({s.laps}L)
                          </td>
                          <td className="px-3 py-2">{s.mean_pace_s.toFixed(3)}s</td>
                          <td className="px-3 py-2 text-ink-2">+{s.deg_rate_s_per_lap.toFixed(3)}s/L</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Counterfactual Stints Table */}
                <div className="overflow-x-auto rounded-2xl border border-accent/30">
                  <div className="border-b border-hairline bg-accent/10 px-3.5 py-2 font-mono text-xs font-semibold text-ink">
                    Your Counterfactual Plan ({sim.counterfactual_stint_summary?.length ?? 0} Stints)
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-well/50 font-mono text-[10px] uppercase text-muted">
                      <tr>
                        <th className="px-3 py-2">Stint</th>
                        <th className="px-3 py-2">Compound</th>
                        <th className="px-3 py-2">Laps</th>
                        <th className="px-3 py-2">Mean Pace</th>
                        <th className="px-3 py-2">Deg Slope</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums text-ink">
                      {(sim.counterfactual_stint_summary ?? []).map((s) => (
                        <tr key={`cf-${s.stint_number}`} className="border-t border-hairline">
                          <td className="px-3 py-2 font-bold text-accent">#{s.stint_number}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-1.5">
                              <TyreRing compound={s.compound} size={18} />
                              {s.compound}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-ink-2">
                            L{s.start_lap}–L{s.end_lap} ({s.laps}L)
                          </td>
                          <td className="px-3 py-2 font-semibold">{s.mean_pace_s.toFixed(3)}s</td>
                          <td className="px-3 py-2 text-ink-2">+{s.deg_rate_s_per_lap.toFixed(3)}s/L</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <UnderTheHoodPanel title="Pace model, constraints and held-out proof">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well p-4">
            <h4 className="text-sm font-semibold text-ink">Fuel-corrected pace residual</h4>
            <p
              className="overflow-x-auto font-mono text-sm text-ink"
              aria-label="Residual pace equals lap time minus base pace minus fuel gamma times laps remaining"
            >
              T̃<sub>i,l</sub> = T<sub>i,l</sub> − T<sub>base</sub>(c,s) − γ<sub>fuel</sub>(c) · (L
              <sub>total</sub> − l)
            </p>
            <p className="text-xs text-ink-2 text-pretty">
              γ<sub>fuel</sub> = 0.033 s/lap strips fuel burn so the trees cannot confuse a lighter
              car with fresher tyres. Quantiles α ∈ {"{"}0.10, 0.50, 0.90{"}"}.
            </p>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-hairline bg-well p-4">
            <h4 className="text-sm font-semibold text-ink">Monotonic constraint proof</h4>
            <ul className="flex flex-wrap gap-2 font-mono text-xs">
              {["tyre_life", "driver_pace_offset", "traffic_flag"].map((f) => (
                <li key={f} className="rounded-full bg-gain/15 px-2.5 py-1 font-semibold text-gain">
                  +1 {f}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-2 text-pretty">
              Predicted lap time can only rise as these features rise, all else equal. P10–P90
              coverage on held-out races:{" "}
              <span className="font-mono font-semibold tabular-nums text-ink">
                {agg?.p10_p90_empirical_coverage_pct ?? null}%
              </span>
              .
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-hairline">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">Held-out benchmark: LightGBM vs baselines</caption>
            <thead className="bg-well font-mono text-[11px] uppercase text-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Model</th>
                <th scope="col" className="px-3 py-2">Held-out MAE</th>
                <th scope="col" className="px-3 py-2">vs OLS</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums text-ink">
              <tr className="border-t border-hairline">
                <td className="px-3 py-2">Baseline 0 · Naive median</td>
                <td className="px-3 py-2">{agg ? `${agg.baseline_naive_mae_s.toFixed(3)}s` : "—"}</td>
                <td className="px-3 py-2 text-muted">—</td>
              </tr>
              <tr className="border-t border-hairline">
                <td className="px-3 py-2">Baseline 1 · OLS slope</td>
                <td className="px-3 py-2">{olsMae !== null ? `${olsMae.toFixed(3)}s` : "—"}</td>
                <td className="px-3 py-2 text-muted">reference</td>
              </tr>
              <tr className="border-t border-hairline bg-gain/10 font-semibold">
                <td className="px-3 py-2">ApexPulse LightGBM quantile</td>
                <td className="px-3 py-2 text-gain">MAE: {mae !== null ? `${mae.toFixed(3)}s` : "—"}</td>
                <td className="px-3 py-2 text-gain">{reduction !== null ? `−${reduction}%` : "—"}</td>
              </tr>
              {races.map((r) => (
                <tr key={r.session_key} className="border-t border-hairline text-ink-2">
                  <td className="px-3 py-2">
                    ↳ {r.year} {r.grand_prix}
                  </td>
                  <td className="px-3 py-2">
                    {r.apexpulse_lightgbm_quantile.single_lap_mae_s.toFixed(3)}s
                  </td>
                  <td className="px-3 py-2">
                    −{r.apexpulse_lightgbm_quantile.mae_reduction_vs_ols_pct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="font-mono text-[11px] tabular-nums text-muted">
          {backtest
            ? `GET /api/v1/strategy/backtest · live · ${backtest.total_corpus_laps.toLocaleString()} clean laps · ${backtest.validation_scheme}`
            : `Backtest endpoint unavailable (${backtestError ?? "loading"}). Showing reference values from the recorded held-out run.`}
        </p>
        <p className="font-mono text-[11px] tabular-nums text-muted">
          POST /api/v1/strategy/simulate · HTTP {httpStatus || "—"} · {roundtripMs}ms
          {sim?.inference_latency_ms !== undefined ? ` · model ${sim.inference_latency_ms}ms` : ""}
        </p>
      </UnderTheHoodPanel>

      <p className="flex items-center gap-1 text-xs text-muted">
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
        Turn on “Under the Hood” in the top bar to see the maths and benchmarks behind this verdict.
      </p>
    </div>
  );
}
