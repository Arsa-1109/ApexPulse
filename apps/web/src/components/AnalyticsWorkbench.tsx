"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpDown,
  Bookmark,
  Bot,
  FilterX,
  Play,
} from "lucide-react";
import {
  apexApi,
  BacktestMetricsResponse,
  RaceStrategyRead,
  RaceTraceResponse,
  SectorMatrixResponse,
  SectorMatrixRow,
  SessionCatalogResponse,
  StintsResponse,
} from "@/lib/api";
import {
  ALL_COMPOUNDS,
  CIRCUIT_DEFAULTS,
  COMPOUNDS,
  CONSTRUCTOR_LIST,
  CompoundType,
  DEG_SLOPE,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  LATEST_RACE,
  SEASON_2026_STATUS,
  SEASON_YEARS,
  SeasonYear,
  UPCOMING_2026_RACES,
  getTeamColor,
} from "@/lib/racing";
import { useAppUi, useRegisterPageContext } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
import { CustomSelect, SelectOption } from "@/components/ui/CustomSelect";
import { TyreRing } from "@/components/visual/TyreRing";

type Gp = "All" | (typeof GRAND_PRIX_LIST)[number];
type Drv = "All" | (typeof DRIVER_LIST)[number]["code"];
type Cmp = "All" | CompoundType;
type SortField = "mean_lap_time" | "fastest_lap" | "deg_slope_sec_per_lap" | "lap_count" | "start_lap";

export function AnalyticsWorkbench() {
  const { openAi, openCrud } = useAppUi();

  // Default to latest completed race (2026 Mexico City)
  const [seasonYear, setSeasonYear] = useState<SeasonYear>(LATEST_RACE.year);
  const [gp, setGp] = useState<Gp>(LATEST_RACE.grandPrix);
  const [team, setTeam] = useState<string>("All");
  const [driver, setDriver] = useState<Drv>("All");
  const [compound, setCompound] = useState<Cmp>("All");
  const [stintNum, setStintNum] = useState<number | "All">("All");

  // Tab switcher state (Degradation & Pace | Worm Chart | Sector Matrix)
  const [activeTab, setActiveTab] = useState<"degradation" | "racetrace" | "sectors">("degradation");
  const [raceTraceData, setRaceTraceData] = useState<RaceTraceResponse | null>(null);
  const [raceTraceLoading, setRaceTraceLoading] = useState(false);
  const [sectorMatrixData, setSectorMatrixData] = useState<SectorMatrixResponse | null>(null);
  const [sectorLoading, setSectorLoading] = useState(false);
  const [hiddenWormDrivers, setHiddenWormDrivers] = useState<Set<string>>(new Set());
  const [sectorSortField, setSectorSortField] = useState<"actual" | "ideal" | "unclaimed">("ideal");

  // Chart & table interactive controls
  const [degMetric, setDegMetric] = useState<"residual" | "laptime">("residual");
  const [sortField, setSortField] = useState<SortField>("mean_lap_time");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const [catalog, setCatalog] = useState<SessionCatalogResponse | null>(null);
  const [backtest, setBacktest] = useState<BacktestMetricsResponse | null>(null);
  const [backtestErr, setBacktestErr] = useState<string | null>(null);

  const [strategies, setStrategies] = useState<RaceStrategyRead[]>([]);
  const [strategiesErr, setStrategiesErr] = useState<string | null>(null);
  const [strategiesLoaded, setStrategiesLoaded] = useState(false);

  const [stintsData, setStintsData] = useState<StintsResponse | null>(null);
  const [stintsErr, setStintsErr] = useState<string | null>(null);
  const [stintsLoading, setStintsLoading] = useState(false);
  const [stintsMs, setStintsMs] = useState(0);

  // Load session catalog, backtest, and saved strategies once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cat, bt, st] = await Promise.all([
        apexApi.getSessionCatalog(),
        apexApi.getBacktestMetrics(),
        apexApi.listStrategies(),
      ]);
      if (cancelled) return;
      if (cat.ok && cat.data) setCatalog(cat.data);

      if (bt.ok && bt.data) setBacktest(bt.data);
      else setBacktestErr(bt.error ?? "Backtest metrics unavailable");

      if (st.ok && st.data) setStrategies(st.data);
      else setStrategiesErr(st.error ?? "Saved strategies unavailable");
      setStrategiesLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);


  const seasonRaces = useMemo(() => {
    const list = catalog?.seasons?.[String(seasonYear)]?.races ?? [];
    const map: Record<string, import("@/lib/api").CatalogRaceEntry> = {};
    for (const r of list) {
      map[r.grand_prix] = r;
    }
    return map;
  }, [catalog, seasonYear]);

  // Enforce participation rules when season, gp, or team changes
  useEffect(() => {
    if (gp !== "All" && seasonYear === 2026 && UPCOMING_2026_RACES.has(gp)) {
      setGp(LATEST_RACE.grandPrix);
      return;
    }
    if (gp !== "All" && catalog?.seasons?.[String(seasonYear)]) {
      const raceMeta = seasonRaces[gp];
      if (!raceMeta || !raceMeta.completed) {
        const completedGps = GRAND_PRIX_LIST.filter((g) => seasonRaces[g]?.completed);
        const fallbackGp = completedGps.includes(LATEST_RACE.grandPrix)
          ? LATEST_RACE.grandPrix
          : completedGps[completedGps.length - 1] ?? "All";
        setGp(fallbackGp);
        return;
      }
      if (driver !== "All" && raceMeta && !raceMeta.drivers.some((d) => d.code === driver)) {
        setDriver("All");
      }
    }
  }, [seasonYear, gp, driver, seasonRaces, catalog]);

  // 1. Query filtered stints & degradation curves whenever any filter changes
  useEffect(() => {
    let cancelled = false;
    setStintsLoading(true);
    apexApi
      .getStints({
        year: seasonYear,
        grand_prix: gp,
        driver,
        team,
        compound,
        stint_number: stintNum === "All" ? undefined : stintNum,
      })
      .then((res) => {
        if (cancelled) return;
        setStintsLoading(false);
        setStintsMs(res.measured_roundtrip_ms);
        if (res.ok && res.data) {
          setStintsData(res.data);
          setStintsErr(null);
        } else {
          setStintsErr(res.error ?? "Filtered stints query failed");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [seasonYear, gp, team, driver, compound, stintNum]);

  // 2. Lazy-query full-field Race Trace only when "racetrace" tab is active
  useEffect(() => {
    if (activeTab !== "racetrace") return;
    const ac = new AbortController();
    const targetGp = gp === "All" ? LATEST_RACE.grandPrix : gp;
    setRaceTraceLoading(true);
    apexApi
      .getRaceTrace({ year: seasonYear, grand_prix: targetGp }, { signal: ac.signal })
      .then((rt) => {
        if (ac.signal.aborted) return;
        setRaceTraceLoading(false);
        setRaceTraceData(rt.ok && rt.data ? rt.data : null);
      });
    return () => {
      ac.abort();
    };
  }, [activeTab, seasonYear, gp]);

  // 3. Lazy-query Sector Matrix only when "sectors" tab is active
  useEffect(() => {
    if (activeTab !== "sectors") return;
    const ac = new AbortController();
    const targetGp = gp === "All" ? LATEST_RACE.grandPrix : gp;
    setSectorLoading(true);
    apexApi
      .getSectorMatrix({ year: seasonYear, grand_prix: targetGp }, { signal: ac.signal })
      .then((sm) => {
        if (ac.signal.aborted) return;
        setSectorLoading(false);
        setSectorMatrixData(sm.ok && sm.data ? sm.data : null);
      });
    return () => {
      ac.abort();
    };
  }, [activeTab, seasonYear, gp]);

  // Build CustomSelect options for Season, Grand Prix, Constructor (Team), and Driver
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

  const gpOptions: SelectOption[] = useMemo(() => {
    const allOpt: SelectOption = {
      value: "All",
      label: `All ${seasonYear} Grand Prix`,
      sublabel: "Full season aggregate",
      badge: "ALL",
    };
    const hasSeasonCatalog = Boolean(catalog?.seasons?.[String(seasonYear)]);
    const circuitOpts: SelectOption[] = GRAND_PRIX_LIST.map((g) => {
      const spec = CIRCUIT_DEFAULTS[g];
      const raceMeta = seasonRaces?.[g];
      const notOnCalendar = hasSeasonCatalog && raceMeta === undefined;
      const isUpcoming =
        raceMeta !== undefined
          ? !raceMeta.completed
          : seasonYear === 2026 && UPCOMING_2026_RACES.has(g);
      const driverDidRace =
        driver === "All" || !raceMeta
          ? true
          : raceMeta.drivers.some((d) => d.code === driver);

      const disabled = notOnCalendar || isUpcoming || !driverDidRace;
      const disabledReason = notOnCalendar
        ? `Not on ${seasonYear} calendar`
        : isUpcoming
          ? "Upcoming"
          : !driverDidRace
            ? `${driver} did not race`
            : undefined;

      return {
        value: g,
        label: `${seasonYear} ${g}`,
        sublabel: `${spec.totalLaps} laps · Pit loss ${spec.pitLossS}s`,
        badge:
          seasonYear === LATEST_RACE.year && g === LATEST_RACE.grandPrix
            ? "LATEST"
            : undefined,
        disabled,
        disabledReason,
      };
    });
    return [allOpt, ...circuitOpts];
  }, [seasonYear, seasonRaces, driver, catalog]);

  const teamOptions: SelectOption[] = useMemo(() => {
    const allTeam: SelectOption = {
      value: "All",
      label: "All Constructors",
      sublabel: `All ${CONSTRUCTOR_LIST.length} F1 Teams`,
      badge: "ALL",
    };
    const constructors: SelectOption[] = CONSTRUCTOR_LIST.map((t) => ({
      value: t,
      label: t,
      colorDot: getTeamColor(t),
    }));
    return [allTeam, ...constructors];
  }, []);

  const driverOptions: SelectOption[] = useMemo(() => {
    const participatingSet =
      gp !== "All" && seasonRaces?.[gp]?.drivers
        ? new Set(seasonRaces[gp].drivers.map((d) => d.code))
        : null;

    const allDrv: SelectOption = {
      value: "All",
      label: team === "All" ? "All Drivers" : `All ${team} Drivers`,
      sublabel: "Full driver roster",
      badge: "ALL",
    };

    const filteredDrivers = DRIVER_LIST.filter((d) => {
      if (team === "All") return true;
      return d.team.toLowerCase().includes(team.toLowerCase()) || team.toLowerCase().includes(d.team.toLowerCase());
    });

    const opts: SelectOption[] = filteredDrivers.map((d) => {
      const didRace = participatingSet ? participatingSet.has(d.code) : true;
      return {
        value: d.code,
        label: d.name,
        sublabel: d.team,
        badge: d.code,
        colorDot: getTeamColor(d.team),
        disabled: !didRace,
        disabledReason: !didRace ? `Did not race ${seasonYear} ${gp}` : undefined,
      };
    });

    return [allDrv, ...opts];
  }, [gp, seasonRaces, team, seasonYear]);

  const resetFilters = () => {
    setSeasonYear(LATEST_RACE.year);
    setGp(LATEST_RACE.grandPrix);
    setTeam("All");
    setDriver("All");
    setCompound("All");
    setStintNum("All");
  };

  const hasCustomFilters =
    seasonYear !== LATEST_RACE.year ||
    gp !== LATEST_RACE.grandPrix ||
    team !== "All" ||
    driver !== "All" ||
    compound !== "All" ||
    stintNum !== "All";

  const isStintsCurrent = useMemo(() => {
    if (!stintsData) return false;
    if (stintsData.filters.year !== seasonYear) return false;
    const fGp = stintsData.filters.grand_prix ?? null;
    if (gp === "All") return !fGp;
    return fGp?.toLowerCase() === gp.toLowerCase();
  }, [stintsData, seasonYear, gp]);

  const activeStintsData = isStintsCurrent ? stintsData : null;
  const isStintsBusy = stintsLoading || !isStintsCurrent;

  const isRaceTraceCurrent = useMemo(() => {
    if (!raceTraceData) return false;
    const targetGp = gp === "All" ? LATEST_RACE.grandPrix : gp;
    return (
      raceTraceData.year === seasonYear &&
      raceTraceData.grand_prix.toLowerCase() === targetGp.toLowerCase()
    );
  }, [raceTraceData, seasonYear, gp]);

  const isSectorCurrent = useMemo(() => {
    if (!sectorMatrixData) return false;
    const targetGp = gp === "All" ? LATEST_RACE.grandPrix : gp;
    return (
      sectorMatrixData.year === seasonYear &&
      sectorMatrixData.grand_prix.toLowerCase() === targetGp.toLowerCase()
    );
  }, [sectorMatrixData, seasonYear, gp]);

  const circuits =
    gp === "All"
      ? GRAND_PRIX_LIST.map((g) => CIRCUIT_DEFAULTS[g]).filter(Boolean)
      : [CIRCUIT_DEFAULTS[gp]].filter(Boolean);
  const pitLoss =
    activeStintsData?.kpis?.pit_loss_sec ??
    (circuits.length > 0
      ? circuits.reduce((s, c) => s + c.pitLossS, 0) / circuits.length
      : 22.1);
  const lapsLabel =
    gp === "All"
      ? `${Math.min(...circuits.map((c) => c.totalLaps))}–${Math.max(...circuits.map((c) => c.totalLaps))}`
      : String(circuits[0]?.totalLaps ?? 71);

  const avgSlope = activeStintsData?.kpis?.deg_slope_sec_per_lap ?? null;

  const race = useMemo(() => {
    if (!backtest || gp === "All") return null;
    return Object.values(backtest.held_out_races).find((r) => r.grand_prix.includes(gp)) ?? null;
  }, [backtest, gp]);
  const mae = race
    ? race.apexpulse_lightgbm_quantile.single_lap_mae_s
    : backtest?.aggregate_held_out_metrics.single_lap_mae_s;

  const matching = useMemo(
    () =>
      strategies.filter(
        (s) =>
          (gp === "All" || s.grand_prix === gp) &&
          (driver === "All" || s.driver === driver) &&
          (compound === "All" || s.stints?.some((st) => st.compound === compound))
      ),
    [strategies, gp, driver, compound]
  );
  const bestPlan = matching
    .filter((s) => typeof s.projected_delta_s === "number")
    .sort((a, b) => (a.projected_delta_s ?? 0) - (b.projected_delta_s ?? 0))[0];

  // Build Multi-Compound Tyre Degradation SVG Chart geometry
  const degChart = useMemo(() => {
    const curvesMap = activeStintsData?.degradation_curves ?? {};
    const softPts = [...(curvesMap["SOFT"] ?? [])].sort((a, b) => a.tyre_life - b.tyre_life);
    const medPts = [...(curvesMap["MEDIUM"] ?? [])].sort((a, b) => a.tyre_life - b.tyre_life);
    const hardPts = [...(curvesMap["HARD"] ?? [])].sort((a, b) => a.tyre_life - b.tyre_life);
    const interPts = [...(curvesMap["INTERMEDIATE"] ?? [])].sort((a, b) => a.tyre_life - b.tyre_life);
    const wetPts = [...(curvesMap["WET"] ?? [])].sort((a, b) => a.tyre_life - b.tyre_life);
    const allPts = [...softPts, ...medPts, ...hardPts, ...interPts, ...wetPts];
    if (allPts.length === 0) return null;

    const byCompound = {
      SOFT: softPts,
      MEDIUM: medPts,
      HARD: hardPts,
      INTERMEDIATE: interPts,
      WET: wetPts,
    };

    const maxAge = Math.max(25, ...allPts.map((c) => c.tyre_life));
    const vals = allPts.map((c) =>
      degMetric === "residual" ? c.mean_residual_s : c.mean_lap_time
    );
    const minY = Math.min(...vals) - 0.15;
    const maxY = Math.max(...vals) + 0.25;
    const spanY = Math.max(0.5, maxY - minY);

    const toX = (age: number) => 46 + ((age - 1) / Math.max(1, maxAge - 1)) * 568;
    const toY = (v: number) => 186 - ((v - minY) / spanY) * 156;

    const buildPath = (pts: typeof allPts) => {
      if (pts.length === 0) return "";
      return (
        "M " +
        pts
          .map((p) => {
            const val = degMetric === "residual" ? p.mean_residual_s : p.mean_lap_time;
            return `${toX(p.tyre_life).toFixed(1)},${toY(val).toFixed(1)}`;
          })
          .join(" L ")
      );
    };

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const v = minY + f * spanY;
      return { val: v, y: toY(v) };
    });

    const xTicks = [1, 5, 10, 15, 20, 25, 30, 35].filter((a) => a <= maxAge);

    return {
      paths: {
        SOFT: buildPath(byCompound.SOFT),
        MEDIUM: buildPath(byCompound.MEDIUM),
        HARD: buildPath(byCompound.HARD),
        INTERMEDIATE: buildPath(byCompound.INTERMEDIATE),
        WET: buildPath(byCompound.WET),
      },
      points: byCompound,
      yTicks,
      xTicks,
      toX,
      toY,
      maxAge,
    };
  }, [activeStintsData?.degradation_curves, degMetric]);

  // Sorted Stints Table
  const sortedStints = useMemo(() => {
    const list = [...(activeStintsData?.stints ?? [])];
    list.sort((a, b) => {
      const va = a[sortField];
      const vb = b[sortField];
      return sortAsc ? va - vb : vb - va;
    });
    return list;
  }, [activeStintsData?.stints, sortField, sortAsc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const filterSummary = {
    year: seasonYear,
    grand_prix: gp,
    team,
    driver,
    compound,
    stint_number: stintNum,
    pit_loss_s: Number(pitLoss.toFixed(1)),
    wear_slope_s_per_lap: avgSlope !== null ? Number(avgSlope.toFixed(3)) : null,
    lap_count: activeStintsData?.kpis?.lap_count ?? 0,
    mean_lap_time_s: activeStintsData?.kpis?.mean_lap_time ?? 0,
    held_out_mae_s: mae ?? null,
    saved_plans_matching: matching.length,
  };

  const filterWords =
    [String(seasonYear), gp, team, driver, compound]
      .filter((v) => v !== "All")
      .join(" · ") || `${seasonYear} Full Season`;
  const question = `Analyze tyre degradation and constructor pace for ${filterWords}`;

  useRegisterPageContext({
    route: "/analytics",
    label: `Season analytics (${filterWords})`,
    summary: filterSummary,
    chips: [
      question,
      "Which constructor has the most consistent race pace here?",
      "Where is the Soft vs Medium crossover window?",
    ],
  });

  const saveView = () =>
    openCrud({
      name: `Analytics: ${filterWords}`,
      driver: driver === "All" ? "NOR" : driver,
      grand_prix: gp === "All" ? LATEST_RACE.grandPrix : gp,
      year: seasonYear,
      stints:
        CIRCUIT_DEFAULTS[gp === "All" ? LATEST_RACE.grandPrix : gp]?.actualStints ??
        CIRCUIT_DEFAULTS["Mexico City"].actualStints,
      notes: `Filters: ${JSON.stringify({ seasonYear, gp, team, driver, compound, stintNum })}`,
    });

  const maxSlope = Math.max(...Object.values(DEG_SLOPE));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase text-accent">
            Season &amp; Constructor Intelligence
          </p>
          <h1 className="font-display text-3xl font-extrabold text-balance text-ink sm:text-5xl">
            How do tyres, teams, and pit windows shape a race?
          </h1>
          <p className="max-w-2xl text-base text-ink-2 text-pretty">
            Full championship standings, fuel-corrected tyre degradation curves, constructor pace
            consistency, and stint-by-stint strategy telemetry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FeatureTutorial
            routeKey="analytics"
            heading="Explore deep race analytics in 3 steps"
            onLoadDemo={() => {
              setSeasonYear(LATEST_RACE.year);
              setGp(LATEST_RACE.grandPrix);
              setTeam("All");
              setDriver("All");
              setCompound("All");
              setStintNum("All");
            }}
            cards={[
              {
                title: "Filter by Circuit, Team & Driver",
                text: "Use the clean dropdown bar to slice stints by season, Grand Prix, constructor, driver, or compound.",
                visual: (
                  <div className="flex gap-1.5">
                    {["2026", "Mexico City", "McLaren"].map((t) => (
                      <span
                        key={t}
                        className="rounded-full border border-hairline-strong px-2.5 py-1 text-xs font-bold text-ink"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                ),
              },
              {
                title: "Inspect Degradation & Consistency",
                text: "Compare Soft/Medium/Hard wear curves across tyre age and see each driver's IQR pace spread.",
                visual: (
                  <div className="flex items-end gap-1.5">
                    {[18, 34, 52].map((h) => (
                      <span key={h} className="w-6 rounded-t bg-accent" style={{ height: h }} />
                    ))}
                  </div>
                ),
              },
              {
                title: "Jump Straight to Simulator",
                text: "Click Simulate on any historical stint row to challenge that exact driver and race.",
                visual: (
                  <div className="flex items-center gap-2 text-ink">
                    <Bot className="size-7" />
                    <Bookmark className="size-7" />
                  </div>
                ),
              },
            ]}
            tour={[
              {
                step: 1,
                title: "Compact filter bar",
                text: "Filter by Season, Grand Prix, Constructor (Team), Driver, Compound, or Stint.",
              },
              {
                step: 2,
                title: "Degradation & pace consistency",
                text: "Analyze non-linear tyre wear cliffs and driver median pace vs IQR consistency.",
              },
              {
                step: 3,
                title: "Sortable stints & simulator handoff",
                text: "Sort historical stints by pace or degradation and launch any stint in the Simulator.",
              },
            ]}
          />
          <button
            type="button"
            onClick={() => openAi(question)}
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bot className="size-4" aria-hidden="true" />
            Ask ApexAI
          </button>
          <button
            type="button"
            onClick={saveView}
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bookmark className="size-4" aria-hidden="true" />
            Save view
          </button>
        </div>
      </header>


      {/* Step 1 — Clean, Uncluttered Filter Bar with Team-Wise & Driver CustomSelect */}
      <div data-tour-step="1" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-5">
          {/* Primary Row: 4 CustomSelect Dropdowns */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <CustomSelect
              id="analytics-season"
              label="Championship Season"
              value={String(seasonYear)}
              options={seasonOptions}
              onChange={(v) => setSeasonYear(Number(v) as SeasonYear)}
            />
            <CustomSelect
              id="analytics-gp"
              label="Grand Prix Circuit"
              value={gp}
              options={gpOptions}
              onChange={(v) => setGp(v as Gp)}
              searchable
            />
            <CustomSelect
              id="analytics-team"
              label="Constructor (Team)"
              value={team}
              options={teamOptions}
              onChange={(nextTeam) => {
                setTeam(nextTeam);
                if (nextTeam !== "All" && driver !== "All") {
                  const drvMeta = DRIVER_LIST.find((d) => d.code === driver);
                  if (
                    drvMeta &&
                    !drvMeta.team.toLowerCase().includes(nextTeam.toLowerCase()) &&
                    !nextTeam.toLowerCase().includes(drvMeta.team.toLowerCase())
                  ) {
                    setDriver("All");
                  }
                }
              }}
              searchable
            />
            <CustomSelect
              id="analytics-driver"
              label="Driver"
              value={driver}
              options={driverOptions}
              onChange={(v) => setDriver(v as Drv)}
              searchable
            />
          </div>

          {/* Secondary Row: Compound Segmented Pills + Stint Segmented Pills + Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3.5">
            <div className="flex flex-wrap items-center gap-4">
              {/* Compound Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase text-muted">
                  Compound
                </span>
                <div
                  className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-1"
                  role="radiogroup"
                  aria-label="Tyre compound"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={compound === "All"}
                    onClick={() => setCompound("All")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      compound === "All"
                        ? "bg-ink text-canvas"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    All
                  </button>
                  {ALL_COMPOUNDS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={compound === c}
                      onClick={() => setCompound(c)}
                      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                        compound === c
                          ? "bg-ink text-canvas"
                          : "text-ink-2 hover:text-ink"
                      }`}
                    >
                      <TyreRing compound={c} size={15} />
                      {COMPOUNDS[c].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Stint Number Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase text-muted">
                  Stint
                </span>
                <div
                  className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-1"
                  role="radiogroup"
                  aria-label="Stint number"
                >
                  {(["All", 1, 2, 3] as const).map((st) => (
                    <button
                      key={String(st)}
                      type="button"
                      role="radio"
                      aria-checked={stintNum === st}
                      onClick={() => setStintNum(st)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                        stintNum === st
                          ? "bg-ink text-canvas"
                          : "text-ink-2 hover:text-ink"
                      }`}
                    >
                      {st === "All" ? "All" : `S${st}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {activeStintsData?.data_source && (
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    activeStintsData.data_source === "openf1_real" || activeStintsData.data_source === "fastf1_real"
                      ? "border-gain/40 bg-gain/10 text-gain"
                      : "border-contender/40 bg-contender/10 text-contender"
                  }`}
                >
                  {activeStintsData.data_source === "openf1_real" || activeStintsData.data_source === "fastf1_real"
                    ? "Real FIA Timing (OpenF1)"
                    : activeStintsData.data_source === "mixed"
                      ? "Real FIA + 2026 Modelled"
                      : "Physics-Modelled (2026 Projection)"}
                </span>
              )}
              <span className="font-mono text-[11px] text-ink-2">
                Active: <strong className="text-ink">{filterWords}</strong> (
                {activeStintsData?.kpis?.lap_count ?? 0} laps)
              </span>
              <button
                type="button"
                onClick={() => openCrud()}
                className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-well px-2.5 py-1 font-mono text-[11px] font-semibold text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
              >
                <Bookmark className="size-3 text-accent" aria-hidden="true" />
                {matching.length} saved {matching.length === 1 ? "plan" : "plans"}
                {bestPlan?.projected_delta_s !== undefined
                  ? ` (best ${bestPlan.projected_delta_s > 0 ? "+" : ""}${bestPlan.projected_delta_s.toFixed(2)}s)`
                  : ""}
              </button>
              {hasCustomFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="flex items-center gap-1 rounded-xl border border-hairline-strong bg-well px-2.5 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                >
                  <FilterX className="size-3.5" aria-hidden="true" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {(backtestErr || strategiesErr || stintsErr) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="text-pretty">
            {[
              backtestErr && `Model accuracy: ${backtestErr}`,
              strategiesErr && `Saved plans: ${strategiesErr}`,
              stintsErr && `Stint analytics: ${stintsErr}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}

      {!isStintsBusy && !stintsErr && activeStintsData && activeStintsData.kpis.lap_count === 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hairline-strong bg-well/80 px-4 py-3.5 text-sm text-ink-2"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden="true" />
            <p className="text-pretty">
              No clean green-flag laps matched <strong className="text-ink">{filterWords}</strong>
              {stintNum !== "All" ? ` (Stint ${stintNum})` : ""}. Try broadening your filter or resetting to the latest Grand Prix.
            </p>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:opacity-90"
          >
            <FilterX className="size-3.5" aria-hidden="true" />
            Reset Filters
          </button>
        </div>
      )}

      {/* Step 2 — KPI Summary Cards */}
      <section data-tour-step="2" aria-label="Key numbers" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          {
            label: "Fastest Green-Flag Lap",
            value: isStintsBusy
              ? "…"
              : activeStintsData?.kpis?.fastest_lap
                ? `${activeStintsData.kpis.fastest_lap.toFixed(3)}s`
                : "—",
            note: activeStintsData?.kpis?.mean_lap_time
              ? `Mean pace: ${activeStintsData.kpis.mean_lap_time.toFixed(2)}s (${activeStintsData.kpis.lap_count.toLocaleString("en-US")} laps)`
              : "Clean green-flag racing laps",
            bar: activeStintsData?.kpis?.fastest_lap ? 84 : 0,
            tone: "bg-gain",
          },
          {
            label:
              compound === "All"
                ? "Mean Stint Degradation"
                : `${COMPOUNDS[compound].label} Degradation`,
            value: isStintsBusy ? "…" : avgSlope !== null ? `+${avgSlope.toFixed(3)}s/L` : "—",
            note: `Fuel-corrected wear slope (${lapsLabel} laps)`,
            bar: avgSlope !== null ? Math.min(100, (avgSlope / maxSlope) * 100) : 0,
            tone: "bg-accent",
          },
          {
            label: "Pit-Lane Turnaround Loss",
            value: isStintsBusy ? "…" : `${pitLoss.toFixed(1)}s`,
            note: gp === "All" ? "Season average pit loss" : `${gp} green-flag pit loss`,
            bar: Math.min(100, (pitLoss / 28) * 100),
            tone: "bg-warn",
          },
          {
            label: "Pace Model Accuracy (MAE)",
            value: mae ? `${mae.toFixed(3)}s` : "—",
            note: backtest?.aggregate_held_out_metrics
              ? `−${backtest.aggregate_held_out_metrics.mae_reduction_vs_ols_pct.toFixed(1)}% vs OLS · ${backtest.aggregate_held_out_metrics.p10_p90_empirical_coverage_pct.toFixed(1)}% P10–P90`
              : "Held-out backtest benchmark",
            bar: 81,
            tone: "bg-contender",
          },
        ].map((k) => (
          <article key={k.label} className="double-bezel-shell">
            <div className="double-bezel-core flex h-full flex-col gap-2 p-4">
              <span className="text-xs font-semibold text-muted">{k.label}</span>
              <span className="font-mono text-2xl font-bold tabular-nums text-ink sm:text-3xl">
                {k.value}
              </span>
              <div className="h-1.5 overflow-hidden rounded-full bg-well" aria-hidden="true">
                <div className={`h-full rounded-full ${k.tone}`} style={{ width: `${k.bar}%` }} />
              </div>
              <span className="truncate text-xs text-ink-2">{k.note}</span>
            </div>
          </article>
        ))}
      </section>

      {/* 3-Way Segmented Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-2">
        <div
          role="tablist"
          aria-label="Analytics deep-dive perspectives"
          className="flex items-center gap-1 rounded-2xl border border-hairline bg-well p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "degradation"}
            onClick={() => setActiveTab("degradation")}
            className={`rounded-xl px-4 py-2 font-mono text-xs font-bold transition-colors ${
              activeTab === "degradation"
                ? "bg-accent text-white shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            Degradation &amp; Pace IQR
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "racetrace"}
            onClick={() => setActiveTab("racetrace")}
            className={`rounded-xl px-4 py-2 font-mono text-xs font-bold transition-colors ${
              activeTab === "racetrace"
                ? "bg-accent text-white shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            Race Trace (Worm Chart)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sectors"}
            onClick={() => setActiveTab("sectors")}
            className={`rounded-xl px-4 py-2 font-mono text-xs font-bold transition-colors ${
              activeTab === "sectors"
                ? "bg-accent text-white shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            Ideal Lap &amp; Sector Matrix
          </button>
        </div>
        <span className="font-mono text-xs text-muted">
          Active Circuit: <span className="font-semibold text-ink">{gp === "All" ? LATEST_RACE.grandPrix : gp}</span>
        </span>
      </div>

      {activeTab === "degradation" && (
        <>
          {/* Deep Analysis Section 1: Tyre Compound Degradation Curves + Compound Slope Breakdown */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.55fr_1fr]">
        <section
          aria-label="Tyre degradation curve by tyre age"
          className="double-bezel-shell"
        >
          <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Tyre Degradation Curve by Stint Age (Soft vs Medium vs Hard)
                </h2>
                <p className="text-xs text-ink-2">
                  Empirical pace progression across tyre age (L1–L{degChart?.maxAge ?? 35}) with
                  thermal cliff thresholds
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-0.5">
                <button
                  type="button"
                  onClick={() => setDegMetric("residual")}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                    degMetric === "residual"
                      ? "bg-accent text-white"
                      : "text-ink-2 hover:text-ink"
                  }`}
                >
                  Fuel-Corrected Δ (s)
                </button>
                <button
                  type="button"
                  onClick={() => setDegMetric("laptime")}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                    degMetric === "laptime"
                      ? "bg-accent text-white"
                      : "text-ink-2 hover:text-ink"
                  }`}
                >
                  Raw Lap Time (s)
                </button>
              </div>
            </div>

            {degChart ? (
              <svg
                viewBox="0 0 640 220"
                className="h-auto w-full select-none"
                role="img"
                aria-label="Multi-compound tyre degradation curves across tyre age in laps"
              >
                {/* Y-axis gridlines */}
                {degChart.yTicks.map((t, idx) => (
                  <g key={idx}>
                    <line
                      x1="46"
                      x2="618"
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
                      {degMetric === "residual"
                        ? `${t.val >= 0 ? "+" : ""}${t.val.toFixed(2)}s`
                        : `${t.val.toFixed(1)}s`}
                    </text>
                  </g>
                ))}

                {/* X-axis age ticks */}
                {degChart.xTicks.map((age) => {
                  const x = degChart.toX(age);
                  return (
                    <g key={age}>
                      <line
                        x1={x}
                        x2={x}
                        y1="186"
                        y2="191"
                        className="stroke-hairline-strong"
                      />
                      <text
                        x={x}
                        y="204"
                        textAnchor="middle"
                        className="fill-muted font-mono"
                        fontSize="9"
                      >
                        {age}L
                      </text>
                    </g>
                  );
                })}

                {/* Thermal Cliff Vertical Reference Markers */}
                {[
                  { age: 14, label: "Soft Cliff ~14L", color: "rgb(var(--c-accent))" },
                  { age: 22, label: "Med Cliff ~22L", color: "rgb(var(--c-warn))" },
                ]
                  .filter((c) => c.age <= degChart.maxAge)
                  .map((cliff) => {
                    const cx = degChart.toX(cliff.age);
                    return (
                      <g key={cliff.label}>
                        <line
                          x1={cx}
                          x2={cx}
                          y1="20"
                          y2="186"
                          stroke={cliff.color}
                          strokeOpacity="0.45"
                          strokeWidth="1.2"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={cx + 4}
                          y="28"
                          fill={cliff.color}
                          fontFamily="monospace"
                          fontSize="8.5"
                          fontWeight="bold"
                        >
                          {cliff.label}
                        </text>
                      </g>
                    );
                  })}

                {/* Compound Curve Paths */}
                {degChart.paths.WET && (
                  <path
                    d={degChart.paths.WET}
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />
                )}
                {degChart.paths.INTERMEDIATE && (
                  <path
                    d={degChart.paths.INTERMEDIATE}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                  />
                )}
                {degChart.paths.HARD && (
                  <path
                    d={degChart.paths.HARD}
                    fill="none"
                    stroke="var(--tyre-hard)"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />
                )}
                {degChart.paths.MEDIUM && (
                  <path
                    d={degChart.paths.MEDIUM}
                    fill="none"
                    stroke="#F5B800"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />
                )}
                {degChart.paths.SOFT && (
                  <path
                    d={degChart.paths.SOFT}
                    fill="none"
                    stroke="#E10600"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            ) : (
              <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-2xl bg-well px-4 text-center text-xs text-muted">
                {stintsLoading ? (
                  <span>Computing degradation curves…</span>
                ) : (
                  <>
                    <span>No stint laps for current filter ({filterWords}).</span>
                    {hasCustomFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="rounded-full border border-hairline-strong bg-surface px-3 py-1 font-semibold text-ink hover:border-accent"
                      >
                        Reset Filters
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            <ul className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-2 text-xs text-ink-2">
              <div className="flex flex-wrap items-center gap-3">
                <li className="flex items-center gap-1.5">
                  <span className="h-1 w-4 rounded-full bg-[#E10600]" /> Soft
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="h-1 w-4 rounded-full bg-[#F5B800]" /> Medium
                </li>
                <li className="flex items-center gap-1.5">
                  <span
                    className="h-1 w-4 rounded-full"
                    style={{ backgroundColor: "var(--tyre-hard)" }}
                  />{" "}
                  Hard
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="h-1 w-4 rounded-full bg-[#10B981]" /> Inter
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="h-1 w-4 rounded-full bg-[#0EA5E9]" /> Wet
                </li>
              </div>
              <span className="font-mono text-[11px] text-muted">X-axis: Tyre Age (Laps)</span>
            </ul>
          </div>
        </section>

        {/* Compound Wear Summary & Quick Actions */}
        <section className="double-bezel-shell" aria-label="Compound wear rate breakdown">
          <div className="double-bezel-core flex h-full flex-col justify-between gap-4 p-4 sm:p-6">
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Compound Wear &amp; Crossover Guide</h2>
                <p className="text-xs text-ink-2">
                  Calibrated pace loss per lap of tyre age and recommended stint window.
                </p>
              </div>
              <ul className="flex flex-col gap-3">
                {ALL_COMPOUNDS.map((c) => {
                  const dim = compound !== "All" && compound !== c;
                  return (
                    <li
                      key={c}
                      className={`flex items-center gap-3 rounded-2xl border border-hairline bg-well/40 p-2.5 ${
                        dim ? "opacity-40" : ""
                      }`}
                    >
                      <TyreRing compound={c} size={30} />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-semibold text-ink">{COMPOUNDS[c].label}</span>
                          <span className="font-mono font-bold tabular-nums text-ink">
                            +{DEG_SLOPE[c].toFixed(3)} s/lap
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-well">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${(DEG_SLOPE[c] / maxSlope) * 100}%`,
                              backgroundColor: COMPOUNDS[c].color,
                            }}
                          />
                        </div>
                        <span className="text-[11px] text-ink-2">
                          {COMPOUNDS[c].note} · −1.0s every ~{Math.round(1 / DEG_SLOPE[c])} laps
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-hairline pt-3">
              <button
                type="button"
                onClick={() => openAi(question)}
                className="button-island group w-full"
              >
                <span className="text-xs font-semibold">Ask ApexAI to synthesize this slice</span>
                <span className="button-island-icon">
                  <Bot className="size-4" aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Deep Analysis Section 2: Constructor & Driver Pace Consistency Breakdown */}
      {activeStintsData?.driver_pace_summary && activeStintsData.driver_pace_summary.length > 0 && (
        <section
          aria-label="Constructor and driver pace consistency analysis"
          className="double-bezel-shell"
        >
          <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Constructor &amp; Driver Race Pace Consistency ({filterWords})
                </h2>
                <p className="text-xs text-ink-2">
                  Ranked by median green-flag race pace · IQR bar shows lap-to-lap consistency (tighter
                  = more consistent)
                </p>
              </div>
              <span className="rounded-full border border-hairline bg-well px-3 py-1 font-mono text-[11px] text-ink-2">
                {activeStintsData.driver_pace_summary.length} Drivers Ranked
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {activeStintsData.driver_pace_summary.slice(0, 14).map((d, idx) => {
                const fastestMedian = activeStintsData.driver_pace_summary![0].median_lap_time;
                const gapToLeader = d.median_lap_time - fastestMedian;
                const tColor = getTeamColor(d.team);
                const iqrWidthPct = Math.min(100, Math.max(12, (d.iqr_lap_time / 1.8) * 100));

                return (
                  <div
                    key={d.driver}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-hairline bg-well/40 px-3.5 py-2.5 transition-colors hover:border-hairline-strong"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-5 font-mono text-xs font-bold tabular-nums text-muted">
                        {idx + 1}
                      </span>
                      <span
                        className="h-7 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: tColor }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-ink">
                            {d.driver}
                          </span>
                          <span className="truncate text-xs text-ink-2">{d.team}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div
                            className="h-1.5 w-20 overflow-hidden rounded-full bg-canvas"
                            title={`Lap consistency IQR: ±${d.iqr_lap_time.toFixed(3)}s`}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${iqrWidthPct}%`,
                                backgroundColor: tColor,
                              }}
                            />
                          </div>
                          <span className="font-mono text-[10px] tabular-nums text-muted">
                            IQR ±{d.iqr_lap_time.toFixed(2)}s · {d.lap_count}L
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums">
                      <TyreRing compound={d.dominant_compound} size={20} />
                      <div className="flex flex-col items-end">
                        <span className="font-bold text-ink">{d.median_lap_time.toFixed(3)}s</span>
                        <span
                          className={`text-[10px] ${
                            idx === 0 ? "font-semibold text-gain" : "text-ink-2"
                          }`}
                        >
                          {idx === 0 ? "PACE BENCHMARK" : `+${gapToLeader.toFixed(3)}s/lap`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
        </>
      )}

      {/* Tab 2: Race Trace Worm Chart */}
      {activeTab === "racetrace" && (
        <section aria-label="Race trace worm chart" className="double-bezel-shell">
          <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Full-Field Race Trace (&ldquo;Worm Chart&rdquo;) · Cumulative Pace vs Winner
                </h2>
                <p className="text-xs text-ink-2">
                  Cumulative gap to winner&apos;s average lap time ({raceTraceData?.ref_lap_time_s.toFixed(3) ?? "—"}s) across Laps 1..{raceTraceData?.total_laps ?? 50} · Higher on chart = further ahead on track
                </p>
              </div>
              <span className="rounded-full border border-hairline bg-well px-3 py-1 font-mono text-[11px] text-ink-2">
                {raceTraceData?.series?.length ?? 0} Cars Tracked
              </span>
            </div>

            {/* Driver Toggle Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted mr-1 font-mono">Filter Drivers:</span>
              {(raceTraceData?.series ?? []).slice(0, 10).map((s) => {
                const hidden = hiddenWormDrivers.has(s.driver);
                const tColor = getTeamColor(s.team);
                return (
                  <button
                    key={s.driver}
                    type="button"
                    onClick={() => {
                      setHiddenWormDrivers((prev) => {
                        const next = new Set(prev);
                        if (next.has(s.driver)) next.delete(s.driver);
                        else next.add(s.driver);
                        return next;
                      });
                    }}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold transition-all ${
                      hidden
                        ? "border-hairline bg-well/30 text-muted opacity-50"
                        : "border-hairline-strong bg-well text-ink shadow-sm"
                    }`}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: tColor }}
                    />
                    <span>{s.driver}</span>
                    <span className="text-[10px] tabular-nums font-normal text-muted">
                      {s.final_gap_s >= 0 ? "+" : ""}{s.final_gap_s.toFixed(1)}s
                    </span>
                  </button>
                );
              })}
            </div>

            {/* SVG Worm Chart */}
            {isRaceTraceCurrent && raceTraceData && raceTraceData.series.length > 0 ? (() => {
              const totalLaps = Math.max(10, raceTraceData.total_laps);
              const visibleSeries = raceTraceData.series.filter((s) => !hiddenWormDrivers.has(s.driver)).slice(0, 10);
              
              let minGap = -20;
              let maxGap = 10;
              for (const s of visibleSeries) {
                for (const pt of s.laps) {
                  if (pt.gap_to_ref_s < minGap) minGap = pt.gap_to_ref_s;
                  if (pt.gap_to_ref_s > maxGap) maxGap = pt.gap_to_ref_s;
                }
              }
              minGap = Math.floor(minGap / 10) * 10 - 5;
              maxGap = Math.ceil(maxGap / 10) * 10 + 5;
              const gapRange = maxGap - minGap || 1;

              const padL = 54;
              const padR = 44;
              const padT = 20;
              const padB = 250;
              const plotW = 680 - padL - padR;
              const plotH = padB - padT;

              const toX = (lap: number) => padL + ((lap - 1) / Math.max(1, totalLaps - 1)) * plotW;
              const toY = (gap: number) => padB - ((gap - minGap) / gapRange) * plotH;

              // De-collide right-edge driver labels vertically
              const MIN_GAP = 10;
              const labelTargets = visibleSeries
                .filter((s) => s.laps.length > 0)
                .map((s) => {
                  const last = s.laps[s.laps.length - 1];
                  const rawY = toY(last.gap_to_ref_s) + 3;
                  return { driver: s.driver, x: toX(last.lap), rawY, labelY: rawY };
                })
                .sort((a, b) => a.rawY - b.rawY);

              for (let i = 1; i < labelTargets.length; i++) {
                if (labelTargets[i].labelY - labelTargets[i - 1].labelY < MIN_GAP) {
                  labelTargets[i].labelY = labelTargets[i - 1].labelY + MIN_GAP;
                }
              }
              for (let i = labelTargets.length - 1; i >= 0; i--) {
                const maxAllowed = padB - 2 - (labelTargets.length - 1 - i) * MIN_GAP;
                if (labelTargets[i].labelY > maxAllowed) {
                  labelTargets[i].labelY = Math.max(padT + 8, maxAllowed);
                }
              }
              const labelPosByDriver = new Map(labelTargets.map((t) => [t.driver, t]));

              const zeroY = toY(0);

              const lapTicks = [];
              const lapStep = totalLaps > 50 ? 10 : 5;
              for (let l = lapStep; l <= totalLaps; l += lapStep) {
                lapTicks.push(l);
              }

              const gapTicks = [];
              const gapStep = gapRange > 100 ? 25 : gapRange > 50 ? 15 : 10;
              for (let g = Math.ceil(minGap / gapStep) * gapStep; g <= maxGap; g += gapStep) {
                gapTicks.push(g);
              }

              return (
                <div className="overflow-hidden rounded-2xl border border-hairline bg-[var(--chart-surface)] p-2">
                  <svg
                    viewBox="0 0 680 280"
                    className="h-auto w-full select-none"
                    role="img"
                    aria-label="Race trace worm chart plotting cumulative gap to reference pace"
                  >
                    {/* Gap horizontal gridlines */}
                    {gapTicks.map((g) => {
                      const y = toY(g);
                      return (
                        <g key={g}>
                          <line
                            x1={padL}
                            x2={680 - padR}
                            y1={y}
                            y2={y}
                            stroke="var(--chart-grid)"
                            strokeDasharray="2 3"
                          />
                          <text
                            x={padL - 8}
                            y={y + 3}
                            textAnchor="end"
                            fontSize="8.5"
                            className="fill-muted font-mono tabular-nums"
                          >
                            {g > 0 ? "+" : ""}{g}s
                          </text>
                        </g>
                      );
                    })}

                    {/* Lap vertical gridlines */}
                    {lapTicks.map((l) => {
                      const x = toX(l);
                      return (
                        <g key={l}>
                          <line
                            x1={x}
                            x2={x}
                            y1={padT}
                            y2={padB}
                            stroke="var(--chart-grid)"
                            strokeOpacity="0.7"
                          />
                          <text
                            x={x}
                            y={padB + 14}
                            textAnchor="middle"
                            fontSize="8.5"
                            className="fill-muted font-mono tabular-nums"
                          >
                            L{l}
                          </text>
                        </g>
                      );
                    })}

                    {/* Zero Reference Baseline */}
                    {zeroY >= padT && zeroY <= padB && (
                      <g>
                        <line
                          x1={padL}
                          x2={680 - padR}
                          y1={zeroY}
                          y2={zeroY}
                          className="stroke-gain"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                          strokeOpacity="0.85"
                        />
                        <text
                          x={padL + 6}
                          y={zeroY - 5}
                          fontSize="8.5"
                          className="fill-gain font-mono font-bold"
                        >
                          Winner Reference Pace (0.0s)
                        </text>
                      </g>
                    )}

                    {/* Series Lines & Pit Markers */}
                    {visibleSeries.map((s) => {
                      const tColor = getTeamColor(s.team);
                      const pathStr = s.laps
                        .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${toX(pt.lap).toFixed(1)},${toY(pt.gap_to_ref_s).toFixed(1)}`)
                        .join(" ");

                      return (
                        <g key={s.driver}>
                          <path
                            d={pathStr}
                            fill="none"
                            stroke={tColor}
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                          {/* Pit Stop Dots */}
                          {s.laps.filter((pt) => pt.is_pit_lap).map((pt) => (
                            <circle
                              key={`pit-${s.driver}-${pt.lap}`}
                              cx={toX(pt.lap)}
                              cy={toY(pt.gap_to_ref_s)}
                              r="3.5"
                              fill={pt.compound === "SOFT" ? "#E10600" : pt.compound === "MEDIUM" ? "#F5B800" : "var(--tyre-hard)"}
                              stroke="var(--chart-surface)"
                              strokeWidth="1.5"
                            />
                          ))}
                          {/* De-collided Driver Code Label at Final Lap */}
                          {(() => {
                            const lbl = labelPosByDriver.get(s.driver);
                            if (!lbl) return null;
                            const shifted = Math.abs(lbl.labelY - lbl.rawY) > 3;
                            return (
                              <g>
                                {shifted && (
                                  <line
                                    x1={lbl.x + 2}
                                    y1={lbl.rawY - 3}
                                    x2={lbl.x + 8}
                                    y2={lbl.labelY - 3}
                                    stroke={tColor}
                                    strokeWidth="0.9"
                                    strokeOpacity="0.65"
                                  />
                                )}
                                <text
                                  x={lbl.x + (shifted ? 10 : 5)}
                                  y={lbl.labelY}
                                  fill={tColor}
                                  fontSize="8"
                                  fontWeight="bold"
                                  className="font-mono"
                                >
                                  {s.driver}
                                </text>
                              </g>
                            );
                          })()}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })() : (
              <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-2xl bg-well px-4 text-center text-xs text-muted">
                <span>
                  {raceTraceLoading
                    ? "Loading race trace worm chart data…"
                    : `No race trace laps available for ${seasonYear} ${gp === "All" ? LATEST_RACE.grandPrix : gp}.`}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-2 font-mono text-[11px] text-ink-2">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[#E10600]" /> Soft Pit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[#F5B800]" /> Medium Pit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: "var(--tyre-hard)" }}
                  />{" "}
                  Hard Pit
                </span>
              </div>
              <span className="text-muted">Pit circles denote in/out lap compound changeover</span>
            </div>
          </div>
        </section>
      )}

      {/* Tab 3: Ideal Lap & Sector Matrix */}
      {activeTab === "sectors" && (
        <section aria-label="Ideal lap and sector matrix" className="double-bezel-shell">
          <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Theoretical Ideal Lap vs Actual Fastest Lap &amp; Sector Execution Matrix
                </h2>
                <p className="text-xs text-ink-2">
                  Theoretical Best = min(S1) + min(S2) + min(S3) · Purple pill = overall session-fastest sector · Green = personal best
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-0.5 font-mono text-xs">
                <span className="px-2 text-muted text-[11px]">Sort By:</span>
                <button
                  type="button"
                  onClick={() => setSectorSortField("ideal")}
                  className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                    sectorSortField === "ideal" ? "bg-accent text-white" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  Ideal Lap
                </button>
                <button
                  type="button"
                  onClick={() => setSectorSortField("actual")}
                  className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                    sectorSortField === "actual" ? "bg-accent text-white" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  Actual Best
                </button>
                <button
                  type="button"
                  onClick={() => setSectorSortField("unclaimed")}
                  className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                    sectorSortField === "unclaimed" ? "bg-accent text-white" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  Unclaimed (ms)
                </button>
              </div>
            </div>

            {/* Sector Matrix Table */}
            {isSectorCurrent && sectorMatrixData && sectorMatrixData.drivers.length > 0 ? (() => {
              const sortedDrivers = [...sectorMatrixData.drivers].sort((a, b) => {
                if (sectorSortField === "ideal") return a.ideal_lap_s - b.ideal_lap_s;
                if (sectorSortField === "actual") return a.actual_best_s - b.actual_best_s;
                return b.unclaimed_s - a.unclaimed_s;
              });

              return (
                <div className="thin-scroll overflow-x-auto rounded-2xl border border-hairline">
                  <table className="w-full min-w-[50rem] text-left text-xs">
                    <thead className="bg-well font-mono text-[10px] uppercase text-muted">
                      <tr>
                        <th className="px-3.5 py-2.5 font-semibold">Pos</th>
                        <th className="px-3.5 py-2.5 font-semibold">Driver &amp; Team</th>
                        <th className="px-3.5 py-2.5 font-semibold">Compound</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Best Sector 1</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Best Sector 2</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Best Sector 3</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Ideal Lap</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Actual Best</th>
                        <th className="px-3.5 py-2.5 font-semibold">Unclaimed Potential</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline font-mono text-ink">
                      {sortedDrivers.map((r, idx) => {
                        const tColor = getTeamColor(r.team);
                        const unclaimedMs = Math.round(r.unclaimed_s * 1000);
                        const unclaimedBarWidth = Math.min(100, Math.max(6, (unclaimedMs / 420) * 100));

                        return (
                          <tr key={r.driver} className="hover:bg-well/30 transition-colors">
                            <td className="px-3.5 py-2.5 font-bold tabular-nums text-muted">{idx + 1}</td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-3 w-1 rounded-full"
                                  style={{ backgroundColor: tColor }}
                                  aria-hidden="true"
                                />
                                <span className="font-bold text-ink">{r.driver}</span>
                                <span className="text-[11px] text-muted font-sans truncate max-w-[8rem]">
                                  {r.team}
                                </span>
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className="inline-flex items-center gap-1.5">
                                <TyreRing compound={r.compound} size={18} />
                                <span className="text-[11px] text-ink-2">{r.compound}</span>
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 font-bold ${
                                  r.is_purple_s1
                                    ? "bg-purple-600 text-white"
                                    : "bg-gain/15 text-gain"
                                }`}
                              >
                                {r.best_s1_s.toFixed(3)}s
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 font-bold ${
                                  r.is_purple_s2
                                    ? "bg-purple-600 text-white"
                                    : "bg-gain/15 text-gain"
                                }`}
                              >
                                {r.best_s2_s.toFixed(3)}s
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 font-bold ${
                                  r.is_purple_s3
                                    ? "bg-purple-600 text-white"
                                    : "bg-gain/15 text-gain"
                                }`}
                              >
                                {r.best_s3_s.toFixed(3)}s
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-ink tabular-nums">
                              {r.ideal_lap_s.toFixed(3)}s
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-accent tabular-nums">
                              {r.actual_best_s.toFixed(3)}s
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <div className="h-2 w-24 overflow-hidden rounded-full bg-well">
                                  <div
                                    className="h-full rounded-full bg-warn"
                                    style={{ width: `${unclaimedBarWidth}%` }}
                                  />
                                </div>
                                <span className="tabular-nums font-semibold text-warn text-[11px]">
                                  +{unclaimedMs}ms
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })() : (
              <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-2xl bg-well px-4 text-center text-xs text-muted">
                <span>
                  {sectorLoading
                    ? "Loading ideal lap and sector matrix data…"
                    : `No sector matrix data available for ${seasonYear} ${gp === "All" ? LATEST_RACE.grandPrix : gp}.`}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-2 font-mono text-[11px] text-ink-2">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3 rounded-sm bg-purple-600" /> Session Purple Best
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3 rounded-sm bg-emerald-500" /> Personal Green Best
                </span>
              </div>
              <span className="text-muted">Unclaimed delta shows execution gap between ideal and actual lap</span>
            </div>
          </div>
        </section>
      )}

      {/* Deep Analysis Section 3: Sortable Historical Stint Strategy & Pit-Window Table */}
      {activeStintsData && activeStintsData.stints.length > 0 && (
        <section data-tour-step="3" aria-label="Filtered stint runs table" className="double-bezel-shell">
          <div className="double-bezel-core flex flex-col gap-3 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Stint-by-Stint Strategy &amp; Pit-Window Telemetry
                </h2>
                <p className="text-xs text-ink-2">
                  Showing {Math.min(25, sortedStints.length)} of {sortedStints.length} matching stints
                  ({activeStintsData.kpis.lap_count.toLocaleString("en-US")} clean laps queried in {stintsMs}ms) ·
                  Click column headers to sort
                </p>
              </div>
            </div>

            <div className="thin-scroll overflow-x-auto rounded-2xl border border-hairline">
              <table className="w-full min-w-[46rem] text-left text-xs">
                <thead className="bg-well font-mono text-[10px] uppercase text-muted">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Driver &amp; Team</th>
                    <th className="px-3 py-2.5 font-semibold">Grand Prix</th>
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("start_lap")}
                        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-ink"
                      >
                        Stint &amp; Window <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Compound</th>
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("lap_count")}
                        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-ink"
                      >
                        Laps <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("mean_lap_time")}
                        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-ink"
                      >
                        Mean Pace <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("fastest_lap")}
                        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-ink"
                      >
                        Fastest Lap <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("deg_slope_sec_per_lap")}
                        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-ink"
                      >
                        Deg Slope <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {sortedStints.slice(0, 25).map((s, idx) => {
                    const drvMeta = DRIVER_LIST.find((d) => d.code === s.driver);
                    const teamName = s.team || drvMeta?.team || "F1 Team";
                    const tColor = getTeamColor(teamName);
                    return (
                      <tr
                        key={`${s.session_key}-${s.driver}-${s.stint_number}-${idx}`}
                        className="transition-colors hover:bg-well/50"
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-5 w-1 shrink-0 rounded-full"
                              style={{ backgroundColor: tColor }}
                            />
                            <div>
                              <span className="font-mono font-bold text-ink">{s.driver}</span>
                              <span className="ml-1.5 text-[11px] text-muted">{teamName}</span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-ink-2">
                          {s.year} {s.grand_prix}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-ink">
                          S{s.stint_number}{" "}
                          <span className="text-muted">
                            (L{s.start_lap}–L{s.end_lap})
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                            <TyreRing compound={s.compound} size={16} />
                            {s.compound}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-ink-2">
                          {s.lap_count}L
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-ink">
                          {s.mean_lap_time.toFixed(3)}s
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-gain">
                          {s.fastest_lap.toFixed(3)}s
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-warn">
                          +{s.deg_slope_sec_per_lap.toFixed(3)}s/L
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link
                            href={`/simulator?year=${s.year}&gp=${encodeURIComponent(
                              s.grand_prix
                            )}&driver=${s.driver}`}
                            className="inline-flex items-center gap-1 rounded-full border border-hairline-strong bg-well px-2.5 py-1 font-mono text-[10px] font-bold text-ink transition-colors hover:border-accent hover:text-accent"
                          >
                            <Play className="size-2.5 fill-current" />
                            Simulate
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

    </div>
  );
}
