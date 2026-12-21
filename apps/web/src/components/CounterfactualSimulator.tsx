"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bookmark, Bot, Check, CloudRain, Layers, RefreshCw, RotateCcw, Share2, Sun, X, Zap } from "lucide-react";
import {
  apexApi,
  BacktestMetricsResponse,
  CounterfactualSimPayload,
  CounterfactualSimResult,
  OptimizedCandidate,
  SessionCatalogResponse,
  StintConfig,
  StrategyOptimizeResponse,
  TrackCondition,
} from "@/lib/api";
import {
  ALL_COMPOUNDS,
  CIRCUIT_DEFAULTS,
  COMPOUNDS,
  CompoundType,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  LATEST_RACE,
  SEASON_2026_STATUS,
  SEASON_YEARS,
  SeasonYear,
  UPCOMING_2026_RACES,
  getTeamColor,
  normalizeCompound,
} from "@/lib/racing";
import { useAppUi, useRegisterPageContext } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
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
  compounds: [CompoundType, CompoundType, CompoundType, CompoundType],
  totalLaps: number,
  initialAges: [number, number, number, number] = [0, 0, 0, 0]
): StintConfig[] {
  const p1 = Math.max(1, Math.min(pit1, totalLaps - stopCount));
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
  const p2 = Math.max(p1 + 1, Math.min(pit2, totalLaps - (stopCount === 3 ? 2 : 1)));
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
  const p3 = Math.max(p2 + 1, Math.min(pit3, totalLaps - 1));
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
  const [compounds, setCompounds] = useState<
    [CompoundType, CompoundType, CompoundType, CompoundType]
  >(["MEDIUM", "HARD", "SOFT", "SOFT"]);

  // Initial tyre age per stint (0 = fresh set, >0 = used/scrubbed set e.g. +3L)
  const [stintInitialAges, setStintInitialAges] = useState<[number, number, number, number]>([
    0, 0, 0, 0,
  ]);

  // Safety Car / VSC Caution Window Injector & Track Weather Condition
  const [cautionMode, setCautionMode] = useState<"NONE" | "VSC" | "SC">("NONE");
  const [cautionStartLap, setCautionStartLap] = useState<number>(18);
  const [trackCondition, setTrackCondition] = useState<TrackCondition>("DRY");

  // Pit-Wall Strategy Auto-Optimizer & Share Link state
  const [optimizeLoading, setOptimizeLoading] = useState(false);
  const [optimizeResult, setOptimizeResult] = useState<StrategyOptimizeResponse | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  // Dual-mode chart toggle & hover lap
  const [chartMode, setChartMode] = useState<ChartMode>("delta");
  const [hoverLap, setHoverLap] = useState<number | null>(null);

  // Session catalog for strict driver/race participation enforcement
  const [catalog, setCatalog] = useState<SessionCatalogResponse | null>(null);

  const [sim, setSim] = useState<CounterfactualSimResult | null>(null);
  const [simResultKey, setSimResultKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [roundtripMs, setRoundtripMs] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [backtest, setBacktest] = useState<BacktestMetricsResponse | null>(null);
  const [backtestOpen, setBacktestOpen] = useState(false);
  const backtestDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = backtestDialogRef.current;
    if (!dialog) return;
    if (backtestOpen && !dialog.open) dialog.showModal();
    if (!backtestOpen && dialog.open) dialog.close();
  }, [backtestOpen]);

  const requestId = useRef(0);
  const optimizeRequestId = useRef(0);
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
    const weatherParam = params.get("weather");

    if (yr && [2023, 2024, 2025, 2026].includes(yr)) {
      setSeasonYear(yr as SeasonYear);
    }
    const targetGp = gp && CIRCUIT_DEFAULTS[gp] ? gp : LATEST_RACE.grandPrix;
    const total = CIRCUIT_DEFAULTS[targetGp]?.totalLaps ?? CIRCUIT_DEFAULTS[LATEST_RACE.grandPrix].totalLaps;
    const defaultPit1 = CIRCUIT_DEFAULTS[targetGp]?.defaultCfPitLap ?? 24;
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
    if (weatherParam && ["DRY", "DAMP", "WET"].includes(weatherParam.toUpperCase())) {
      setTrackCondition(weatherParam.toUpperCase() as TrackCondition);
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

  const simInputKey = useMemo(
    () =>
      JSON.stringify({
        year: seasonYear,
        gp: grandPrix,
        driver,
        stints: counterfactualStints,
        cautionMode,
        cautionStartLap,
        trackCondition,
      }),
    [seasonYear, grandPrix, driver, counterfactualStints, cautionMode, cautionStartLap, trackCondition]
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
        track_condition: trackCondition,
      };
      setLoading(true);
      const res = await apexApi.simulateStrategy(payload);
      if (id !== requestId.current) return;
      setLoading(false);
      setRoundtripMs(res.measured_roundtrip_ms);
      if (res.ok && res.data) {
        setSim(res.data);
        setSimResultKey(simInputKey);
        setApiError(null);
      } else {
        setApiError(res.error || "Strategy engine temporarily unavailable");
        setSim(null);
        setSimResultKey(null);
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
    trackCondition,
    totalLaps,
    retryTick,
    simInputKey,
  ]);

  // Clear stale optimizer suggestions when key race/weather parameters change
  useEffect(() => {
    setOptimizeResult(null);
  }, [seasonYear, grandPrix, driver, trackCondition, cautionMode]);

  // Build CustomSelect options for Season, Grand Prix, and Driver
  const seasonOptions: SelectOption[] = useMemo(() => {
    const races2026 = catalog?.seasons?.["2026"]?.races;
    const completed2026 = races2026 ? races2026.filter((r) => r.completed).length : SEASON_2026_STATUS.completed;
    const total2026 = races2026?.length ?? SEASON_2026_STATUS.total;
    return SEASON_YEARS.map((yr) => {
      const histCount =
        catalog?.seasons?.[String(yr)]?.races?.filter((r) => r.completed).length ??
        (yr === 2023 ? 22 : 24);
      return {
        value: String(yr),
        label: `${yr} Season`,
        sublabel: yr === 2026 ? `Current · ${completed2026}/${total2026} Races Run` : `${histCount} Completed Races`,
        badge: yr === 2026 ? "LIVE" : undefined,
      };
    });
  }, [catalog]);

  const raceOptions: SelectOption[] = useMemo(() => {
    const hasSeasonCatalog = Boolean(catalog?.seasons?.[String(seasonYear)]);
    return GRAND_PRIX_LIST.map((gp) => {
      const cSpec = CIRCUIT_DEFAULTS[gp];
      const raceMeta = seasonRaces?.[gp];
      const notOnCalendar = hasSeasonCatalog && raceMeta === undefined;
      const isUpcoming =
        raceMeta !== undefined
          ? !raceMeta.completed
          : seasonYear === 2026 && UPCOMING_2026_RACES.has(gp);
      const driverParticipated =
        raceMeta !== undefined
          ? raceMeta.drivers.some((d) => d.code === driver)
          : !isUpcoming;

      const disabled = notOnCalendar || isUpcoming || !driverParticipated;
      const disabledReason = notOnCalendar
        ? `Not on ${seasonYear} calendar`
        : isUpcoming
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
  }, [seasonYear, seasonRaces, driver, catalog]);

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
    optimizeRequestId.current++;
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
    optimizeRequestId.current++;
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

  const setCompoundAt = (idx: 0 | 1 | 2 | 3, c: CompoundType) => {
    optimizeRequestId.current++;
    setCompounds((prev) => {
      const next: [CompoundType, CompoundType, CompoundType, CompoundType] = [...prev];
      next[idx] = c;
      return next;
    });
  };

  const isMatchingActual = useMemo(() => {
    if (cautionMode !== "NONE") return false;
    if (stintInitialAges.some((a) => a !== 0)) return false;
    if (counterfactualStints.length !== actualStints.length) return false;
    return counterfactualStints.every((cf, i) => {
      const act = actualStints[i];
      return (
        act &&
        cf.compound === normalizeCompound(act.compound) &&
        cf.start_lap === act.start_lap &&
        cf.end_lap === act.end_lap
      );
    });
  }, [cautionMode, stintInitialAges, counterfactualStints, actualStints]);

  const handleMatchActualRace = () => {
    const targetStops = Math.min(3, Math.max(1, actualStints.length - 1)) as StopCount;
    setStopCount(targetStops);
    setCompounds([
      normalizeCompound(actualStints[0]?.compound),
      normalizeCompound(actualStints[1]?.compound),
      normalizeCompound(actualStints[2]?.compound ?? "SOFT"),
      normalizeCompound(actualStints[3]?.compound ?? "SOFT"),
    ]);
    if (actualStints[0]?.end_lap) {
      setPitLap1(actualStints[0].end_lap);
    }
    if (targetStops >= 2 && actualStints[1]?.end_lap) {
      setPitLap2(actualStints[1].end_lap);
    }
    if (targetStops === 3 && actualStints[2]?.end_lap) {
      setPitLap3(actualStints[2].end_lap);
    }
    setStintInitialAges([0, 0, 0, 0]);
    setCautionMode("NONE");
  };

  const applyOptimizedCandidate = (cand: OptimizedCandidate) => {
    const targetStops = Math.min(3, Math.max(1, cand.stops)) as StopCount;
    setStopCount(targetStops);
    setCompounds([
      normalizeCompound(cand.stints[0]?.compound),
      normalizeCompound(cand.stints[1]?.compound),
      normalizeCompound(cand.stints[2]?.compound ?? "SOFT"),
      normalizeCompound(cand.stints[3]?.compound ?? "SOFT"),
    ]);
    if (cand.stints[0]?.end_lap) setPitLap1(cand.stints[0].end_lap);
    if (targetStops >= 2 && cand.stints[1]?.end_lap) setPitLap2(cand.stints[1].end_lap);
    if (targetStops === 3 && cand.stints[2]?.end_lap) setPitLap3(cand.stints[2].end_lap);
    setStintInitialAges([0, 0, 0, 0]);
  };

  const handleOptimizeStrategy = async () => {
    const optId = ++optimizeRequestId.current;
    setOptimizeLoading(true);
    const cautionEnd = Math.min(
      totalLaps - 2,
      cautionStartLap + (cautionMode === "SC" ? 3 : 2)
    );
    const res = await apexApi.optimizeStrategy({
      year: seasonYear,
      grand_prix: grandPrix,
      driver,
      actual_stints: actualStints,
      caution_windows:
        cautionMode !== "NONE"
          ? [{ caution_type: cautionMode, start_lap: cautionStartLap, end_lap: cautionEnd }]
          : [],
      track_condition: trackCondition,
      max_stops: 3,
    });
    if (optId !== optimizeRequestId.current) return;
    setOptimizeLoading(false);
    if (res.ok && res.data) {
      setOptimizeResult(res.data);
      setApiError(null);
      if (res.data.best_strategy) {
        applyOptimizedCandidate(res.data.best_strategy);
      }
    } else {
      setApiError(res.error || "Strategy optimizer failed — please retry.");
    }
  };

  const handleCopyShareLink = async () => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("year", String(seasonYear));
    url.searchParams.set("gp", grandPrix);
    url.searchParams.set("driver", driver);
    url.searchParams.set("stops", String(stopCount));
    url.searchParams.set("pit1", String(pitLap1));
    url.searchParams.set("weather", trackCondition);
    if (cautionMode !== "NONE") {
      url.searchParams.set("caution", cautionMode);
    } else {
      url.searchParams.delete("caution");
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2200);
    } catch {
      // Clipboard fallback in non-HTTPS environments
      window.history.replaceState(null, "", url.toString());
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2200);
    }
  };

  const traces = useMemo(() => sim?.laps_trace ?? [], [sim]);
  const net = sim?.net_delta_s ?? 0;
  const dirtyLaps = sim?.dirty_air_laps ?? 0;
  const trafficLaps = useMemo(() => sim?.traffic_laps ?? [], [sim]);
  const pitSummaryLabel = activePitLaps.map((l) => `L${l}`).join(", ");
  const stintCompoundSequence = counterfactualStints
    .map((s) => COMPOUNDS[normalizeCompound(s.compound)].letter)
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
    const plotLeft = 46;
    const plotWidth = 578;
    const plotTop = 20;
    const plotBottom = 184;
    const plotHeight = plotBottom - plotTop;
    const toX = (lap: number) =>
      plotLeft + ((lap - 1) / Math.max(1, totalLaps - 1)) * plotWidth;
    const midLap = Math.max(2, Math.round((1 + totalLaps) / 2));
    const xTicks = [
      { lap: 1, label: "Lap 1", x: toX(1), anchor: "start" as const },
      { lap: midLap, label: `Lap ${midLap}`, x: toX(midLap), anchor: "middle" as const },
      { lap: totalLaps, label: `Lap ${totalLaps}`, x: toX(totalLaps), anchor: "end" as const },
    ];

    if (chartMode === "delta") {
      // Scale Y-axis tightly around cumulative_delta_p50_s (plus 0.00s baseline)
      // so 1s-4s strategic gains/losses stand out vividly while P10-P90 fan clips cleanly.
      const p50Vals = traces.map((t) => t.cumulative_delta_p50_s ?? 0);
      const rawMin = Math.min(0, ...p50Vals);
      const rawMax = Math.max(0, ...p50Vals);
      const rawSpan = Math.max(1.2, rawMax - rawMin);
      const pad = Math.max(0.35, rawSpan * 0.2);
      const minVal = rawMin - pad;
      const maxVal = rawMax + pad;
      const span = Math.max(1, maxVal - minVal);
      const toY = (v: number) => plotBottom - ((v - minVal) / span) * plotHeight;
      const toYBounded = (v: number) => Math.max(-140, Math.min(340, toY(v)));
      const pts = (
        k: "cumulative_delta_p10_s" | "cumulative_delta_p50_s" | "cumulative_delta_p90_s",
        bounded = false
      ) =>
        traces.map(
          (t) =>
            `${toX(t.lap).toFixed(1)},${(bounded ? toYBounded(t[k] ?? 0) : toY(t[k] ?? 0)).toFixed(1)}`
        );
      const p10 = pts("cumulative_delta_p10_s", true);
      const p50 = pts("cumulative_delta_p50_s");
      const p90 = pts("cumulative_delta_p90_s", true).reverse();

      const rawTicks = [minVal, (minVal + 0) / 2, 0, maxVal / 2, maxVal];
      const ticks = rawTicks
        .filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]) > span * 0.08)
        .map((v) => ({
          val: v,
          y: toY(v),
        }));

      return {
        mode: "delta" as const,
        primaryPath: `M ${p50.join(" L ")}`,
        secondaryPath: null,
        fan: `M ${p10.join(" L ")} L ${p90.join(" L ")} Z`,
        zeroY: toY(0),
        span,
        pitMarkers: activePitLaps.map((l, idx) => ({ lap: l, x: toX(l), idx: idx + 1 })),
        crossoverX: sim?.crossover_lap ? toX(sim.crossover_lap) : null,
        trafficX: trafficLaps.map(toX),
        ticks,
        xTicks,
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
        return plotBottom - ((clamped - minVal) / span) * plotHeight;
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
        span,
        pitMarkers: activePitLaps.map((l, idx) => ({ lap: l, x: toX(l), idx: idx + 1 })),
        crossoverX: sim?.crossover_lap ? toX(sim.crossover_lap) : null,
        trafficX: trafficLaps.map(toX),
        ticks,
        xTicks,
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
      track_condition: trackCondition,
      net_delta_s: sim?.net_delta_s ?? net,
      p10_delta_s: sim?.p10_delta_s ?? null,
      p50_delta_s: sim?.p50_delta_s ?? net,
      p90_delta_s: sim?.p90_delta_s ?? null,
      pit_loss_s: sim?.pit_loss_s ?? null,
      traffic_penalty_s: sim?.traffic_penalty_s ?? 0,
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

  const saveDraft = () => {
    const liveStints = buildMultiStopStints(
      stopCount,
      pitLap1,
      pitLap2,
      pitLap3,
      compounds,
      totalLaps,
      stintInitialAges
    );
    const livePitLaps = liveStints.slice(0, -1).map((s) => s.end_lap);
    const livePitSummary = livePitLaps.map((l) => `L${l}`).join(", ");
    const liveSeq = liveStints
      .map((s) => COMPOUNDS[normalizeCompound(s.compound)].letter)
      .join(" → ");
    const simIsCurrent = Boolean(sim && simResultKey === simInputKey);
    openCrud({
      name: `${seasonYear} ${grandPrix} ${driver}: ${stopCount}-Stop (${liveSeq} @ ${livePitSummary})`,
      driver,
      grand_prix: grandPrix,
      year: seasonYear,
      stints: liveStints,
      projected_delta_s: simIsCurrent ? sim?.net_delta_s : undefined,
      notes: simIsCurrent ? verdict : `${stopCount}-Stop Plan (${liveSeq} @ ${livePitSummary})`,
    });
  };

  const agg = backtest?.aggregate_held_out_metrics;
  const mae = agg?.single_lap_mae_s ?? null;
  const olsMae = agg?.baseline_ols_mae_s ?? null;
  const reduction = agg?.mae_reduction_vs_ols_pct ?? null;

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
              setPitLap1(CIRCUIT_DEFAULTS[LATEST_RACE.grandPrix]?.defaultCfPitLap ?? 21);
              setCompounds(["MEDIUM", "HARD", "SOFT", "SOFT"]);
              setStintInitialAges([0, 0, 0, 0]);
              setCautionMode("NONE");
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
                text: "Switch stop count, slide each pit-stop lap, and assign Soft, Medium, Hard, Inter, or Wet tyres to every stint.",
                visual: (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ALL_COMPOUNDS.map((c) => (
                      <TyreRing key={c} compound={c} size={26} />
                    ))}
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
              Live engine temporarily unavailable. Showing a local calibrated rollout.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setRetryTick((n) => n + 1)}
            className="flex items-center gap-1.5 rounded-full border border-warn/50 px-3 py-1 text-xs font-semibold"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry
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
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="size-4 text-accent" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">Strategy Architecture</h2>
              <span className="rounded-full border border-hairline bg-well px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-ink-2 whitespace-nowrap">
                {stopCount + 1} Stints · {totalLaps} Laps
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleOptimizeStrategy}
                disabled={optimizeLoading}
                aria-label="Find fastest pit-stop strategy"
                className="inline-flex items-center gap-1.5 rounded-xl border border-accent/50 bg-accent/15 px-3 py-1.5 font-mono text-xs font-bold text-accent transition-colors hover:bg-accent hover:text-white disabled:opacity-60 whitespace-nowrap"
              >
                <Zap className="size-3.5" aria-hidden="true" />
                {optimizeLoading ? "Searching Windows…" : "Find Fastest Plan"}
              </button>
              <button
                type="button"
                onClick={handleMatchActualRace}
                aria-pressed={isMatchingActual}
                title="Sync counterfactual stops, compounds, and pit laps to the real race strategy (0.00s baseline parity)"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold transition-colors whitespace-nowrap ${
                  isMatchingActual
                    ? "border-gain/50 bg-gain/15 text-gain"
                    : "border-hairline-strong bg-well text-ink hover:border-accent/60 hover:text-accent"
                }`}
              >
                {isMatchingActual ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                )}
                Match Actual Race
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                aria-label="Copy shareable link to this strategy"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold transition-colors whitespace-nowrap ${
                  shareCopied
                    ? "border-gain/50 bg-gain/15 text-gain"
                    : "border-hairline-strong bg-well text-ink-2 hover:text-ink"
                }`}
              >
                {shareCopied ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Share2 className="size-3.5" aria-hidden="true" />
                )}
                {shareCopied ? "Link Copied" : "Share Plan"}
              </button>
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
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition-colors whitespace-nowrap ${
                      stopCount === cnt
                        ? "bg-accent text-white shadow-sm"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <TyreTimeline
            label={`What actually happened (${driver} · ${Math.max(0, actualStints.length - 1)}-Stop)`}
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
            className={`grid select-none grid-cols-1 gap-4 border-t border-hairline pt-5 ${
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
                aria-label="Pit Stop 1 lap"
                aria-valuetext={`Lap ${counterfactualStints[0].end_lap} of ${totalLaps}`}
                min={Math.min(5, pitLap1)}
                max={
                  stopCount === 1
                    ? totalLaps - 1
                    : Math.max(8, counterfactualStints[1].end_lap - 2)
                }
                value={counterfactualStints[0].end_lap}
                onChange={(e) => {
                  optimizeRequestId.current++;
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
                  aria-label="Pit Stop 2 lap"
                  aria-valuetext={`Lap ${counterfactualStints[1].end_lap} of ${totalLaps}`}
                  min={counterfactualStints[0].end_lap + 1}
                  max={
                    stopCount === 2
                      ? totalLaps - 1
                      : Math.max(counterfactualStints[0].end_lap + 2, (counterfactualStints[2]?.end_lap ?? totalLaps) - 1)
                  }
                  value={counterfactualStints[1].end_lap}
                  onChange={(e) => {
                    optimizeRequestId.current++;
                    const nextP2 = Number(e.target.value);
                    setPitLap2(nextP2);
                    if (stopCount === 3 && pitLap3 <= nextP2 + 1) {
                      setPitLap3(Math.min(totalLaps - 1, nextP2 + 4));
                    }
                  }}
                  className="h-2 w-full cursor-pointer accent-accent"
                />
                <div className="flex justify-between font-mono text-[10px] text-muted">
                  <span>Min L{counterfactualStints[0].end_lap + 1}</span>
                  <span>
                    Stint 2: {counterfactualStints[1].end_lap - counterfactualStints[1].start_lap + 1} laps
                  </span>
                  <span>Max L{totalLaps - 1}</span>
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
                  aria-label="Pit Stop 3 lap"
                  aria-valuetext={`Lap ${counterfactualStints[2].end_lap} of ${totalLaps}`}
                  min={counterfactualStints[1].end_lap + 1}
                  max={totalLaps - 1}
                  value={counterfactualStints[2].end_lap}
                  onChange={(e) => {
                    optimizeRequestId.current++;
                    setPitLap3(Number(e.target.value));
                  }}
                  className="h-2 w-full cursor-pointer accent-accent"
                />
                <div className="flex justify-between font-mono text-[10px] text-muted">
                  <span>Min L{counterfactualStints[1].end_lap + 1}</span>
                  <span>
                    Stint 3: {counterfactualStints[2].end_lap - counterfactualStints[2].start_lap + 1} laps
                  </span>
                  <span>Max L{totalLaps - 1}</span>
                </div>
              </div>
            )}
          </div>

          {/* Optimizer Top-3 Candidates Bar (when generated) */}
          {optimizeResult && optimizeResult.top_candidates.length > 0 && (
            <div className="flex flex-col gap-2 rounded-2xl border border-accent/35 bg-accent/5 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-accent">
                  Top Pit-Wall Plans ({optimizeResult.evaluated_candidates} candidates · {optimizeResult.inference_latency_ms}ms)
                </span>
                <span className="font-mono text-[11px] tabular-nums text-muted">
                  Surface: {optimizeResult.track_condition}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {optimizeResult.top_candidates.map((cand, i) => (
                  <button
                    key={`${cand.label}-${cand.pit_laps.join("-")}`}
                    type="button"
                    onClick={() => applyOptimizedCandidate(cand)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-hairline-strong bg-well px-3 py-2 text-left transition-colors hover:border-accent/60"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-ink truncate">
                        #{i + 1} · {cand.stops}-Stop ({cand.label})
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-muted">
                        Pit L{cand.pit_laps.join(", L")} · P{cand.projected_finish_position}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                        cand.net_delta_s <= 0 ? "bg-gain/15 text-gain" : "bg-warn/15 text-warn"
                      }`}
                    >
                      {cand.net_delta_s >= 0 ? "+" : ""}
                      {cand.net_delta_s.toFixed(2)}s
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Track Weather / Crossover Condition + Caution Window (SC / VSC) Injector */}
          <div className="flex flex-col gap-3 rounded-2xl border border-hairline bg-well/40 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
              <div className="flex items-center gap-2">
                {trackCondition === "DRY" ? (
                  <Sun className="size-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <CloudRain className="size-4 text-sky-400" aria-hidden="true" />
                )}
                <div>
                  <h3 className="text-xs font-bold text-ink">Track Surface &amp; Crossover Physics</h3>
                  <p className="text-[11px] text-muted">
                    Adjust standing water &amp; surface grip to test Dry Slick vs Intermediate / Full Wet crossover windows.
                  </p>
                </div>
              </div>
              <div
                role="radiogroup"
                aria-label="Track surface condition"
                className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-1"
              >
                {([
                  ["DRY", "Dry Track"],
                  ["DAMP", "Damp Crossover"],
                  ["WET", "Heavy Wet"],
                ] as const).map(([cond, label]) => (
                  <button
                    key={cond}
                    type="button"
                    role="radio"
                    aria-checked={trackCondition === cond}
                    onClick={() => setTrackCondition(cond)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                      trackCondition === cond
                        ? cond === "WET"
                          ? "bg-sky-500 text-white"
                          : cond === "DAMP"
                            ? "bg-emerald-500 text-black"
                            : "bg-accent text-white"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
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
                  <label htmlFor="caution-start-lap" className="font-semibold text-warn">
                    {cautionMode} Window: Lap {cautionStartLap} – Lap {Math.min(totalLaps - 2, cautionStartLap + (cautionMode === "SC" ? 3 : 2))}
                  </label>
                  <span className="text-muted tabular-nums">
                    Deployment Lap: {cautionStartLap} / {totalLaps}
                  </span>
                </div>
                <input
                  id="caution-start-lap"
                  type="range"
                  aria-label={`${cautionMode} deployment lap`}
                  aria-valuetext={`Lap ${cautionStartLap} of ${totalLaps}`}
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
                    className="grid grid-cols-5 gap-1"
                    role="radiogroup"
                    aria-label={stintLabels[stintIdx]}
                  >
                    {ALL_COMPOUNDS.map((c) => {
                      const active = compounds[stintIdx] === c;
                      const shortLabel = c === "MEDIUM" ? "Med" : COMPOUNDS[c].label;
                      return (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={COMPOUNDS[c].label}
                          title={`${COMPOUNDS[c].label} — ${COMPOUNDS[c].note}`}
                          onClick={() => setCompoundAt(stintIdx, c)}
                          className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? "border-ink bg-well text-ink shadow-sm"
                              : "border-hairline text-ink-2 hover:border-hairline-strong"
                          }`}
                        >
                          <TyreRing compound={c} size={20} />
                          <span className="max-w-full truncate text-[10px] leading-none">
                            {shortLabel}
                          </span>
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
                          ? "bg-ink text-canvas shadow-sm"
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
                          ? "bg-amber-500 text-black shadow-sm"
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
              <button
                type="button"
                onClick={() => setBacktestOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-gain/40 bg-gain/10 px-3.5 py-1.5 font-mono font-semibold text-gain transition-colors hover:bg-gain/20"
              >
                <span>
                  Held-Out Backtest Proof: MAE {mae !== null ? `${mae.toFixed(3)}s` : "—"} vs OLS{" "}
                  {olsMae !== null ? `${olsMae.toFixed(3)}s` : "—"}{" "}
                  {reduction !== null ? `(−${reduction.toFixed(1)}%)` : ""}
                </span>
                <span className="underline decoration-dotted">Diagnostics →</span>
              </button>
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
                ? `Offline fallback · ${roundtripMs}ms`
                : `Live Model · ${roundtripMs}ms`}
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
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl border border-hairline bg-well px-3 py-2 font-mono text-[11px]">
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="text-muted">LAP</span>
                    <span className="font-bold tabular-nums text-ink">
                      {hoveredTrace.lap}/{totalLaps}
                    </span>
                    <span className="rounded-md border border-hairline bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-2 whitespace-nowrap">
                      {hoveredTrace.compound} · {hoveredTrace.tyre_life ?? 0}L
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="text-muted">ACTUAL</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {hoveredTrace.actual_lap_time.toFixed(3)}s
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="text-muted">PLAN P50</span>
                    <span className="font-semibold tabular-nums text-accent">
                      {hoveredTrace.p50_lap_time.toFixed(3)}s
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="text-muted">CUM. Δt</span>
                    <span
                      className={`font-bold tabular-nums ${
                        (hoveredTrace.cumulative_delta_p50_s ?? 0) < -0.005
                          ? "text-gain"
                          : (hoveredTrace.cumulative_delta_p50_s ?? 0) > 0.005
                            ? "text-warn"
                            : "text-ink"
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
                  viewBox="0 0 640 226"
                  className="h-auto w-full cursor-crosshair select-none"
                  role="img"
                  aria-label={`Interactive strategy chart. Final net delta ${net.toFixed(2)} seconds.`}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * 640;
                    const lap = Math.round(1 + ((relX - 46) / 578) * (totalLaps - 1));
                    setHoverLap(Math.max(1, Math.min(totalLaps, lap)));
                  }}
                  onMouseLeave={() => setHoverLap(null)}
                >
                  <defs>
                    <clipPath id="sim-chart-clip">
                      <rect x="46" y="16" width="578" height="172" rx="4" />
                    </clipPath>
                  </defs>

                  {/* Y-axis gridlines & labels */}
                  {chart.ticks.map((t, idx) => (
                    <g key={idx}>
                      <line
                        x1="46"
                        x2="624"
                        y1={t.y}
                        y2={t.y}
                        className="stroke-hairline"
                        strokeDasharray="2 3"
                      />
                      <text
                        x="40"
                        y={t.y + 3}
                        textAnchor="end"
                        className="fill-muted font-mono"
                        fontSize="9"
                      >
                        {chart.mode === "delta"
                          ? `${t.val > 0 ? "+" : ""}${chart.span < 4 ? t.val.toFixed(2) : t.val.toFixed(1)}s`
                          : `${t.val.toFixed(1)}s`}
                      </text>
                    </g>
                  ))}

                  {/* Caution Window Amber Shading */}
                  {cautionMode !== "NONE" && (
                    <g clipPath="url(#sim-chart-clip)">
                      <rect
                        x={chart.toX(cautionStartLap)}
                        y="16"
                        width={Math.max(
                          8,
                          chart.toX(Math.min(totalLaps - 2, cautionStartLap + (cautionMode === "SC" ? 3 : 2))) -
                            chart.toX(cautionStartLap)
                        )}
                        height="172"
                        fill="rgba(245, 158, 11, 0.16)"
                        stroke="rgba(245, 158, 11, 0.6)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={chart.toX(cautionStartLap) + 4}
                        y="28"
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
                        x1="46"
                        x2="624"
                        y1={chart.zeroY}
                        y2={chart.zeroY}
                        className="stroke-ink-2"
                        strokeDasharray="4 4"
                        strokeOpacity="0.7"
                      />
                      <text
                        x="50"
                        y={Math.max(26, chart.zeroY - 5)}
                        className="fill-muted font-mono"
                        fontSize="9"
                      >
                        Real race baseline (0.00s) · below line = time gained
                      </text>
                    </>
                  )}

                  {/* Clipped Uncertainty Fan & Strategy Traces */}
                  <g clipPath="url(#sim-chart-clip)">
                    <path d={chart.fan} className="fill-accent" fillOpacity={0.2} />

                    {chart.secondaryPath && (
                      <path
                        d={chart.secondaryPath}
                        fill="none"
                        className="stroke-ink-2"
                        strokeOpacity={0.75}
                        strokeWidth="1.6"
                        strokeDasharray="3 3"
                      />
                    )}

                    <path
                      d={chart.primaryPath}
                      fill="none"
                      className="stroke-accent"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                  </g>

                  {/* Pit Stop Vertical Lines */}
                  {chart.pitMarkers.map((pm) => (
                    <g key={`pit-${pm.idx}-${pm.lap}`}>
                      <line
                        x1={pm.x}
                        x2={pm.x}
                        y1="16"
                        y2="188"
                        className="stroke-gain"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                      />
                      <rect
                        x={Math.min(568, pm.x + 4)}
                        y="16"
                        width="54"
                        height="15"
                        rx="4"
                        className="fill-surface stroke-gain"
                        strokeWidth="1"
                      />
                      <text
                        x={Math.min(568, pm.x + 4) + 27}
                        y="26.5"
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
                        y1="16"
                        y2="188"
                        className="stroke-contender"
                        strokeWidth="1.4"
                        strokeDasharray="2 2"
                      />
                      <rect
                        x={Math.max(46, Math.min(535, chart.crossoverX - 42))}
                        y="34"
                        width="86"
                        height="15"
                        rx="4"
                        className="fill-surface stroke-contender"
                        strokeWidth="1"
                      />
                      <text
                        x={Math.max(46, Math.min(535, chart.crossoverX - 42)) + 43}
                        y="44.5"
                        textAnchor="middle"
                        className="fill-contender font-mono"
                        fontSize="8.5"
                        fontWeight="bold"
                      >
                        CROSSOVER L{sim.crossover_lap}
                      </text>
                    </g>
                  )}

                  {/* X-axis baseline & Lap Ticks */}
                  <line x1="46" x2="624" y1="188" y2="188" className="stroke-hairline-strong" />
                  {chart.xTicks.map((xt) => (
                    <g key={`xt-${xt.lap}`}>
                      <line
                        x1={xt.x}
                        x2={xt.x}
                        y1="188"
                        y2="193"
                        className="stroke-hairline-strong"
                      />
                      <text
                        x={xt.x}
                        y="214"
                        textAnchor={xt.anchor}
                        className="fill-muted font-mono"
                        fontSize="9.5"
                      >
                        {xt.label}
                      </text>
                    </g>
                  ))}

                  {/* Dirty Air Dots on Bottom Axis */}
                  {chart.trafficX.map((x, i) => (
                    <circle key={`tr-${i}`} cx={x} cy="196" r="3" className="fill-warn" />
                  ))}

                  {/* Hover Cursor Line */}
                  {hoveredTrace && (
                    <line
                      x1={chart.toX(hoveredTrace.lap)}
                      x2={chart.toX(hoveredTrace.lap)}
                      y1="16"
                      y2="188"
                      className="stroke-ink"
                      strokeWidth="1"
                      strokeOpacity="0.5"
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
                      <span className="h-0.5 w-4 border-t border-dashed border-ink-2" /> Actual
                      Lap Pace
                    </li>
                  )}
                  <li className="flex items-center gap-1.5">
                    <span className="size-3 rounded-sm bg-accent/25" /> P10–P90 Band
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
                  <h2 className="text-sm font-semibold text-ink">
                    Stint-by-Stint Pace &amp; Degradation Breakdown
                  </h2>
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

      {/* Model Backtest & Diagnostics Modal */}
      <dialog
        ref={backtestDialogRef}
        className="tutorial-dialog"
        aria-labelledby="backtest-modal-title"
        onClose={() => setBacktestOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setBacktestOpen(false);
        }}
      >
        {backtestOpen ? (
          <div className="double-bezel-shell">
            <div className="double-bezel-core flex flex-col gap-5 p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
                <div>
                  <p className="font-mono text-[11px] font-semibold uppercase text-gain">
                    Out-of-Sample Model Validation
                  </p>
                  <h2 id="backtest-modal-title" className="font-display text-xl font-bold text-ink sm:text-2xl">
                    Model Backtest &amp; Diagnostics
                  </h2>
                  <p className="mt-1 text-xs text-ink-2">
                    {backtest?.validation_scheme ?? "Strict By-Race Group Holdout"} ·{" "}
                    {backtest?.p50_objective ?? "Quantile (alpha=0.50)"} · Monotonic constraints on{" "}
                    {(backtest?.monotone_constraints_models ?? ["p10", "p50", "p90"]).join("/")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBacktestOpen(false)}
                  aria-label="Close backtest diagnostics"
                  className="flex size-11 shrink-0 items-center justify-center rounded-full border border-hairline text-ink-2 hover:text-ink"
                >
                  <X className="size-4" />
                </button>
              </div>

              {backtest ? (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-2xl border border-hairline bg-well p-3">
                      <span className="block font-mono text-[10px] uppercase text-muted">
                        Real Corpus Laps
                      </span>
                      <span className="font-mono text-xl font-bold tabular-nums text-ink">
                        {backtest.total_corpus_laps.toLocaleString("en-US")}
                      </span>
                      <span className="block text-[11px] text-ink-2">
                        {backtest.real_races_count ?? "—"} dry races ({backtest.data_source ?? "openf1_real"})
                      </span>
                    </div>
                    <div className="rounded-2xl border border-hairline bg-well p-3">
                      <span className="block font-mono text-[10px] uppercase text-muted">
                        Held-Out MAE (P50)
                      </span>
                      <span className="font-mono text-xl font-bold tabular-nums text-gain">
                        {backtest.aggregate_held_out_metrics.single_lap_mae_s.toFixed(3)}s
                      </span>
                      <span className="block text-[11px] text-ink-2">
                        vs {backtest.aggregate_held_out_metrics.baseline_ols_mae_s.toFixed(3)}s OLS (−
                        {backtest.aggregate_held_out_metrics.mae_reduction_vs_ols_pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="rounded-2xl border border-hairline bg-well p-3">
                      <span className="block font-mono text-[10px] uppercase text-muted">
                        Naive Median MAE
                      </span>
                      <span className="font-mono text-xl font-bold tabular-nums text-ink">
                        {backtest.aggregate_held_out_metrics.baseline_naive_mae_s.toFixed(3)}s
                      </span>
                      <span className="block text-[11px] text-ink-2">
                        Fuel prior: {backtest.gamma_fuel_sec_per_lap.toFixed(3)}s/lap
                      </span>
                    </div>
                    <div className="rounded-2xl border border-hairline bg-well p-3">
                      <span className="block font-mono text-[10px] uppercase text-muted">
                        P10–P90 Coverage
                      </span>
                      <span className="font-mono text-xl font-bold tabular-nums text-accent">
                        {backtest.aggregate_held_out_metrics.p10_p90_empirical_coverage_pct.toFixed(1)}%
                      </span>
                      <span className="block text-[11px] text-ink-2">
                        Target 80% interval (70–90%)
                      </span>
                    </div>
                  </div>

                  <div className="thin-scroll overflow-x-auto rounded-2xl border border-hairline">
                    <table className="w-full min-w-[38rem] text-left text-xs">
                      <thead className="bg-well font-mono text-[10px] uppercase text-muted">
                        <tr>
                          <th className="px-3 py-2">Held-Out Race</th>
                          <th className="px-3 py-2 text-right">Laps</th>
                          <th className="px-3 py-2 text-right">LGBM MAE</th>
                          <th className="px-3 py-2 text-right">OLS MAE</th>
                          <th className="px-3 py-2 text-right">Naive MAE</th>
                          <th className="px-3 py-2 text-right">Stint Err (LGBM / OLS)</th>
                          <th className="px-3 py-2 text-right">P10–P90</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline font-mono tabular-nums text-ink">
                        {Object.values(backtest.held_out_races).map((r) => (
                          <tr key={r.session_key}>
                            <td className="px-3 py-2 font-semibold">
                              {r.year} {r.grand_prix}
                            </td>
                            <td className="px-3 py-2 text-right text-ink-2">{r.evaluated_laps}</td>
                            <td className="px-3 py-2 text-right font-bold text-gain">
                              {r.apexpulse_lightgbm_quantile.single_lap_mae_s.toFixed(3)}s
                            </td>
                            <td className="px-3 py-2 text-right text-ink-2">
                              {r.baseline_1_ols_linear_slope.single_lap_mae_s.toFixed(3)}s
                            </td>
                            <td className="px-3 py-2 text-right text-muted">
                              {r.baseline_0_naive_median.single_lap_mae_s.toFixed(3)}s
                            </td>
                            <td className="px-3 py-2 text-right">
                              {r.apexpulse_lightgbm_quantile.cumulative_stint_error_s.toFixed(2)}s /{" "}
                              {r.baseline_1_ols_linear_slope.cumulative_stint_error_s.toFixed(2)}s
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-accent">
                              {r.apexpulse_lightgbm_quantile.p10_p90_coverage_pct.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p className="text-sm text-ink-2">Backtest diagnostics are unavailable while offline.</p>
              )}
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
