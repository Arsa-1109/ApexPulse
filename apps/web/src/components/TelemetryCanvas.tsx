"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bookmark, Bot, Pause, Play, RefreshCw } from "lucide-react";
import {
  apexApi,
  DriverLapOption,
  SessionCatalogResponse,
  TelemetryCompareResponse,
  TelemetrySamplePoint,
} from "@/lib/api";
import {
  CIRCUIT_META,
  getFallbackCircuit,
  loadCircuitGeometry,
  type CircuitGeometry,
  type CircuitMetadata,
} from "@/lib/circuits";
import {
  CIRCUIT_DEFAULTS,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  LATEST_RACE,
  SEASON_2026_STATUS,
  SEASON_YEARS,
  SeasonYear,
  UPCOMING_2026_RACES,
  getTeamColor,
} from "@/lib/racing";
import { useAppUi, useRegisterPageContext, useTheme } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
import { CornerDeltaTable } from "@/components/telemetry/CornerDeltaTable";
import { computeCornerDeltas, findNearestDistanceIndex } from "@/lib/telemetry-analysis";
import { CustomSelect, SelectOption } from "@/components/ui/CustomSelect";
import { CircuitMapMode, F1CircuitMap, MicroSectorDominance } from "@/components/visual/F1CircuitMap";

const CANVAS_PALETTE = {
  dark: {
    bg: "#08080C",
    trackBg: "rgba(255,255,255,0.03)",
    border: "rgba(255,255,255,0.14)",
    label: "#B4B4BE",
    d1: "#FF1E00",
    d2: "#38BDF8",
    delta: "#10B981",
    zero: "rgba(255,255,255,0.3)",
    crosshair: "#FFFFFF",
    aeroRibbon: "rgba(0, 240, 255, 0.75)",
  },
  light: {
    bg: "#F8FAFC",
    trackBg: "rgba(15,23,42,0.04)",
    border: "rgba(15,23,42,0.28)",
    label: "#334155",
    d1: "#E10600",
    d2: "#0284C7",
    delta: "#047857",
    zero: "rgba(15,23,42,0.45)",
    crosshair: "#0F172A",
    aeroRibbon: "rgba(2, 132, 199, 0.55)",
  },
} as const;

const HEADER_H = 18;
const PAD_R = 14;

function parsePathCoords(svgPath: string): Array<[number, number]> {
  const tokens = svgPath.match(/-?\d+(?:\.\d+)?/g);
  if (!tokens || tokens.length < 4) return [];
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    pts.push([ parseFloat(tokens[i]), parseFloat(tokens[i + 1]) ]);
  }
  return pts;
}

export function TelemetryCanvas() {
  const { openAi, openCrud } = useAppUi();
  const { resolvedTheme } = useTheme();

  // Default to the latest completed race (2026 Mexico City)
  const [seasonYear, setSeasonYear] = useState<SeasonYear>(LATEST_RACE.year);
  const [grandPrix, setGrandPrix] = useState<string>(LATEST_RACE.grandPrix);
  const [driver1, setDriver1] = useState<string>("NOR");
  const [driver2, setDriver2] = useState<string>("VER");
  const [sessionType, setSessionType] = useState<"R" | "Q" | "S">("R");
  const [driver1Lap, setDriver1Lap] = useState<number | "fastest">("fastest");
  const [driver2Lap, setDriver2Lap] = useState<number | "fastest">("fastest");
  const [availableLaps, setAvailableLaps] = useState<Record<string, DriverLapOption[]>>({});
  const [mapMode, setMapMode] = useState<CircuitMapMode>("dominance");
  const [showAeroChannel, setShowAeroChannel] = useState<boolean>(true);
  const [zoomDomain, setZoomDomain] = useState<[number, number] | null>(null);
  const [dragStartIdx, setDragStartIdx] = useState<number | null>(null);
  const [isBrushDragging, setIsBrushDragging] = useState<boolean>(false);
  const [catalog, setCatalog] = useState<SessionCatalogResponse | null>(null);

  const [telemetryData, setTelemetryData] = useState<TelemetryCompareResponse | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number>(850);
  const [selectedCornerIdx, setSelectedCornerIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<0.5 | 1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [canvasWidth, setCanvasWidth] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playheadCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const ghost1Ref = useRef<SVGGElement | null>(null);
  const ghost2Ref = useRef<SVGGElement | null>(null);
  const scrubberRef = useRef<HTMLInputElement | null>(null);
  const liveHudRef = useRef<HTMLSpanElement | null>(null);
  const cursorCaptionRef = useRef<HTMLParagraphElement | null>(null);
  const kpiValueRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const lastKpiFlushRef = useRef<number>(0);
  const playCursorRef = useRef<number>(850);
  const requestId = useRef(0);

  // Hydrate URL search params on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const yrParam = params.get("year");
    const gpParam = params.get("gp") || params.get("grand_prix");
    const d1Param = params.get("d1") || params.get("driver1");
    const d2Param = params.get("d2") || params.get("driver2");
    const sessionParam = params.get("session") || params.get("session_type");

    if (yrParam && [2023, 2024, 2025, 2026].includes(Number(yrParam))) {
      setSeasonYear(Number(yrParam) as SeasonYear);
    }
    if (gpParam && (GRAND_PRIX_LIST as readonly string[]).includes(gpParam)) {
      setGrandPrix(gpParam);
    }
    if (d1Param) {
      setDriver1(d1Param.toUpperCase());
    }
    if (d2Param) {
      setDriver2(d2Param.toUpperCase());
    }
    if (sessionParam && ["R", "Q", "S"].includes(sessionParam.toUpperCase())) {
      setSessionType(sessionParam.toUpperCase() as "R" | "Q" | "S");
    }
  }, []);

  // Auto-enable 6th Aero & SoC channel for 2026
  useEffect(() => {
    if (seasonYear === 2026) {
      setShowAeroChannel(true);
    }
  }, [seasonYear]);

  // Load session catalog for participation enforcement
  useEffect(() => {
    let cancelled = false;
    apexApi.getSessionCatalog().then((res) => {
      if (!cancelled && res.ok && res.data) {
        setCatalog(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch available laps catalog for lap-picker dropdowns
  useEffect(() => {
    const ac = new AbortController();
    apexApi
      .getTelemetryLaps(
        {
          year: seasonYear,
          grand_prix: grandPrix,
          session_type: sessionType,
          driver1,
          driver2,
        },
        { signal: ac.signal }
      )
      .then((res) => {
        if (!ac.signal.aborted && res.ok && res.data) {
          setAvailableLaps(res.data.drivers || {});
        }
      });
    return () => {
      ac.abort();
    };
  }, [seasonYear, grandPrix, sessionType, driver1, driver2]);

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

  // Enforce valid race and participating drivers when season or race changes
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
    const activeDrivers = seasonRaces[grandPrix]?.drivers ?? [];
    if (activeDrivers.length >= 2) {
      let nextD1 = driver1;
      let nextD2 = driver2;
      if (!activeDrivers.some((d) => d.code === nextD1)) {
        nextD1 = activeDrivers.find((d) => d.code !== nextD2)?.code ?? activeDrivers[0].code;
        setDriver1(nextD1);
      }
      if (!activeDrivers.some((d) => d.code === nextD2) || nextD2 === nextD1) {
        nextD2 = activeDrivers.find((d) => d.code !== nextD1)?.code ?? activeDrivers[1].code;
        setDriver2(nextD2);
      }
    }
  }, [catalog, seasonRaces, seasonYear, grandPrix, driver1, driver2]);

  // Fetch telemetry comparison from backend (columnar payload + AbortController)
  useEffect(() => {
    setZoomDomain(null);
    const id = ++requestId.current;
    const ac = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const res = await apexApi.compareTelemetry(
        {
          year: seasonYear,
          grand_prix: grandPrix,
          session_type: sessionType,
          driver1,
          driver2,
          driver1_lap: driver1Lap === "fastest" ? null : driver1Lap,
          driver2_lap: driver2Lap === "fastest" ? null : driver2Lap,
          format: "columnar",
        },
        { signal: ac.signal }
      );
      if (ac.signal.aborted || id !== requestId.current) return;
      setLoading(false);
      const hasData =
        res.ok &&
        res.data &&
        (Boolean(res.data.channels?.distance_m?.length) ||
          Boolean(res.data.driver1?.telemetry?.length));
      if (hasData && res.data) {
        setTelemetryData(res.data);
        setApiError(null);
      } else {
        setApiError(res.error || "Telemetry service temporarily unavailable");
        setTelemetryData(null);
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [seasonYear, grandPrix, driver1, driver2, sessionType, driver1Lap, driver2Lap, retryTick]);

  const [circuitGeom, setCircuitGeom] = useState<CircuitGeometry | null>(null);
  const activeCircuitMeta = CIRCUIT_META[grandPrix] ?? CIRCUIT_META["Mexico City"] ?? CIRCUIT_META.Monza;
  useEffect(() => {
    let cancelled = false;
    loadCircuitGeometry(activeCircuitMeta.name).then((geom) => {
      if (!cancelled) setCircuitGeom(geom);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCircuitMeta.name]);
  const circuit: CircuitMetadata = useMemo(
    () => (circuitGeom ? { ...activeCircuitMeta, ...circuitGeom } : getFallbackCircuit(activeCircuitMeta.name)),
    [activeCircuitMeta, circuitGeom]
  );
  const corners = circuit.corners;

  const { d1Samples, d2Samples } = useMemo(() => {
    if (!telemetryData) return { d1Samples: [], d2Samples: [] };
    if (telemetryData.driver1?.telemetry?.length && telemetryData.driver2?.telemetry?.length) {
      return {
        d1Samples: telemetryData.driver1.telemetry,
        d2Samples: telemetryData.driver2.telemetry,
      };
    }
    const ch = telemetryData.channels;
    if (!ch || !ch.distance_m?.length) return { d1Samples: [], d2Samples: [] };
    const n = ch.distance_m.length;
    const s1 = new Array(n);
    const s2 = new Array(n);
    for (let i = 0; i < n; i++) {
      const dist = ch.distance_m[i];
      const tx = ch.track_x?.[i];
      const ty = ch.track_y?.[i];
      s1[i] = {
        Distance: dist,
        Speed: ch.driver1_speed[i],
        Throttle: ch.driver1_throttle[i],
        Brake: ch.driver1_brake[i],
        nGear: ch.driver1_gear[i],
        DRS: ch.driver1_drs?.[i],
        AeroMode: ch.driver1_aero?.[i],
        BatterySoC: ch.driver1_soc?.[i],
        DeltaTime: 0,
        X: tx,
        Y: ty,
      };
      s2[i] = {
        Distance: dist,
        Speed: ch.driver2_speed[i],
        Throttle: ch.driver2_throttle[i],
        Brake: ch.driver2_brake[i],
        nGear: ch.driver2_gear[i],
        DRS: ch.driver2_drs?.[i],
        AeroMode: ch.driver2_aero?.[i],
        BatterySoC: ch.driver2_soc?.[i],
        DeltaTime: ch.delta_time_s[i],
        X: tx,
        Y: ty,
      };
    }
    return { d1Samples: s1, d2Samples: s2 };
  }, [telemetryData]);
  const totalSamples = d1Samples.length;
  const clampedHover = Math.min(Math.max(0, hoverIndex), Math.max(0, totalSamples - 1));
  const activeD1 = d1Samples[clampedHover];
  const activeD2 = d2Samples[clampedHover];

  const cornerDeltaRows = useMemo(
    () => computeCornerDeltas(d1Samples, d2Samples, corners),
    [d1Samples, d2Samples, corners]
  );

  // Build CustomSelect options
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

      return {
        value: gp,
        label: `${seasonYear} ${gp}`,
        sublabel: `${cSpec.lengthM.toLocaleString("en-US")}m · ${CIRCUIT_META[gp]?.turns ?? 14} corners`,
        badge:
          seasonYear === LATEST_RACE.year && gp === LATEST_RACE.grandPrix
            ? "LATEST"
            : undefined,
        disabled: notOnCalendar || isUpcoming,
        disabledReason: notOnCalendar
          ? `Not on ${seasonYear} calendar`
          : isUpcoming
            ? "Upcoming"
            : undefined,
      };
    });
  }, [seasonYear, seasonRaces, catalog]);

  const buildDriverOptions = (otherDriver: string): SelectOption[] => {
    const participatingSet = currentRaceEntry?.drivers
      ? new Set(currentRaceEntry.drivers.map((d) => d.code))
      : null;

    return DRIVER_LIST.map((d) => {
      const didRace = participatingSet ? participatingSet.has(d.code) : true;
      const isSameAsOther = d.code === otherDriver;
      const disabled = !didRace || isSameAsOther;
      const disabledReason = !didRace
        ? `Did not race ${seasonYear} ${grandPrix}`
        : isSameAsOther
          ? "Selected in other slot"
          : undefined;

      return {
        value: d.code,
        label: d.name,
        sublabel: d.team,
        badge: d.code,
        colorDot: getTeamColor(d.team),
        disabled,
        disabledReason,
      };
    });
  };

  const driver1Options = useMemo(
    () => buildDriverOptions(driver2),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentRaceEntry, seasonYear, grandPrix, driver2]
  );

  const driver2Options = useMemo(
    () => buildDriverOptions(driver1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentRaceEntry, seasonYear, grandPrix, driver1]
  );

  // Track the canvas wrapper width so the plot stays crisp on resize.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setCanvasWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const microSectors = useMemo((): MicroSectorDominance[] => {
    if (d1Samples.length === 0 || d2Samples.length === 0) return [];
    const n = d1Samples.length;
    const sectors: MicroSectorDominance[] = [];
    const step = n / 25;
    for (let s = 0; s < 25; s++) {
      const startIdx = Math.floor(s * step);
      const endIdx = Math.min(n - 1, Math.floor((s + 1) * step));
      const deltaStart = d2Samples[startIdx]?.DeltaTime ?? 0;
      const deltaEnd = d2Samples[endIdx]?.DeltaTime ?? 0;
      const netDelta = deltaEnd - deltaStart;
      const leader: "d1" | "d2" = netDelta >= 0 ? "d1" : "d2";

      let sumSpeed = 0;
      const count = Math.max(1, endIdx - startIdx + 1);
      for (let k = startIdx; k <= endIdx; k++) {
        sumSpeed += d1Samples[k]?.Speed ?? 200;
      }
      const speedKmh = Math.round(sumSpeed / count);
      sectors.push({ leader, speedKmh });
    }
    return sectors;
  }, [d1Samples, d2Samples]);

  const padL = canvasWidth > 0 && canvasWidth < 480 ? 36 : 52;
  const isCompactCanvas = canvasWidth > 0 && canvasWidth < 480;
  const canvasHeight = showAeroChannel ? 580 : 490;

  // 60fps multi-channel canvas, theme reactive & brush-zoom aware
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasWidth === 0 || d1Samples.length === 0 || d2Samples.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pal = CANVAS_PALETTE[resolvedTheme];

    const dpr = window.devicePixelRatio || 1;
    const width = canvasWidth;
    canvas.width = width * dpr;
    canvas.height = canvasHeight * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, canvasHeight);

    const n = d1Samples.length;
    const zoomStart = zoomDomain ? zoomDomain[0] : 0;
    const zoomEnd = zoomDomain ? zoomDomain[1] : n - 1;
    const viewSpan = Math.max(2, zoomEnd - zoomStart);

    // Dynamic delta scale so cumulative delta never clips in zoomed domain
    let maxAbsDelta = 0.45;
    for (let i = zoomStart; i <= zoomEnd; i += Math.max(1, Math.floor(viewSpan / 100))) {
      const absD = Math.abs(d2Samples[i]?.DeltaTime ?? 0);
      if (absD > maxAbsDelta) maxAbsDelta = absD;
    }
    const deltaBound = Math.ceil((maxAbsDelta + 0.1) * 10) / 10;

    const tracks = [
      {
        label: isCompactCanvas ? "SPEED" : "SPEED (km/h)",
        top: 8,
        h: 98,
        min: 65,
        max: 360,
        minLbl: "65",
        maxLbl: "360",
      },
      {
        label: isCompactCanvas ? "THROTTLE %" : "THROTTLE (%)",
        top: 114,
        h: 72,
        min: 0,
        max: 105,
        minLbl: "0",
        maxLbl: "100",
      },
      {
        label: isCompactCanvas ? "BRAKE bar" : "BRAKE (bar)",
        top: 194,
        h: 72,
        min: 0,
        max: 105,
        minLbl: "0",
        maxLbl: "100",
      },
      {
        label: isCompactCanvas ? "GEAR" : "GEAR (1–8)",
        top: 274,
        h: 66,
        min: 1,
        max: 8,
        minLbl: "1",
        maxLbl: "8",
      },
      {
        label: isCompactCanvas
          ? `Δt (±${deltaBound.toFixed(1)}s)`
          : `CUMULATIVE Δt(d) (±${deltaBound.toFixed(1)}s)`,
        top: 348,
        h: 86,
        min: -deltaBound,
        max: deltaBound,
        minLbl: `-${deltaBound.toFixed(1)}`,
        maxLbl: `+${deltaBound.toFixed(1)}`,
      },
    ];

    if (showAeroChannel) {
      tracks.push({
        label: isCompactCanvas
          ? "AERO & SoC (EST.)"
          : "2026 ACTIVE AERO (X/Z) & 350kW BATTERY SoC (EST. %)",
        top: 442,
        h: 88,
        min: 0,
        max: 100,
        minLbl: "0%",
        maxLbl: "100%",
      });
    }

    const plotW = width - padL - PAD_R;
    const sampleStep = Math.max(1, Math.floor(viewSpan / plotW));

    tracks.forEach((tr) => {
      ctx.fillStyle = pal.trackBg;
      ctx.fillRect(padL, tr.top, plotW, tr.h);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, tr.top, plotW, tr.h);

      // Dedicated top header lane divider
      ctx.beginPath();
      ctx.moveTo(padL, tr.top + HEADER_H);
      ctx.lineTo(padL + plotW, tr.top + HEADER_H);
      ctx.stroke();

      ctx.fillStyle = pal.label;
      ctx.font = isCompactCanvas ? "600 9px monospace" : "600 10px monospace";
      ctx.textAlign = "left";
      ctx.fillText(tr.label, padL + 8, tr.top + 13);

      // Left-margin Y-axis min/max labels
      ctx.font = "500 9px monospace";
      ctx.textAlign = "right";
      ctx.fillText(tr.maxLbl, padL - 5, tr.top + HEADER_H + 10);
      ctx.fillText(tr.minLbl, padL - 5, tr.top + tr.h - 4);
      ctx.textAlign = "left";
    });

    const drawSeries = (
      samples: TelemetrySamplePoint[],
      accessor: (p: TelemetrySamplePoint) => number,
      tr: { top: number; h: number; min: number; max: number },
      color: string,
      lineWidth = 1.8
    ) => {
      const plotTop = tr.top + HEADER_H + 4;
      const plotSpanH = Math.max(10, tr.h - HEADER_H - 8);
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      let isFirst = true;
      for (let i = zoomStart; i <= zoomEnd; i += sampleStep) {
        const x = padL + ((i - zoomStart) / viewSpan) * plotW;
        const pt = samples[i] ?? samples[samples.length - 1];
        const val = accessor(pt);
        const norm = (val - tr.min) / (tr.max - tr.min || 1);
        const y = plotTop + plotSpanH - Math.max(0, Math.min(1, norm)) * plotSpanH;
        if (isFirst) {
          ctx.moveTo(x, y);
          isFirst = false;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    const channels: Array<(p: TelemetrySamplePoint) => number> = [
      (p) => p.Speed,
      (p) => p.Throttle,
      (p) => p.Brake,
      (p) => p.nGear,
    ];
    channels.forEach((acc, i) => {
      drawSeries(d1Samples, acc, tracks[i], pal.d1);
      drawSeries(d2Samples, acc, tracks[i], pal.d2, 1.5);
    });

    // Track 4: Cumulative delta
    const t4 = tracks[4];
    const t4Top = t4.top + HEADER_H + 4;
    const t4SpanH = Math.max(10, t4.h - HEADER_H - 8);
    const zeroY = t4Top + t4SpanH - ((0 - t4.min) / (t4.max - t4.min)) * t4SpanH;
    ctx.strokeStyle = pal.zero;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, zeroY);
    ctx.lineTo(padL + plotW, zeroY);
    ctx.stroke();
    drawSeries(d2Samples, (p) => p.DeltaTime, t4, pal.delta, 2);

    // Track 5: 2026 Aero & 350kW Battery SoC
    if (showAeroChannel && tracks[5]) {
      const tAero = tracks[5];
      drawSeries(d1Samples, (p) => p.BatterySoC ?? 85, tAero, pal.d1);
      drawSeries(d2Samples, (p) => p.BatterySoC ?? 85, tAero, pal.d2, 1.5);

      // Ribbon indicator strictly below dedicated header lane for X-Mode / DRS
      for (let i = zoomStart; i <= zoomEnd; i += sampleStep) {
        const pt1 = d1Samples[i];
        if (pt1 && (pt1.AeroMode === "X" || pt1.DRS === 1)) {
          const x = padL + ((i - zoomStart) / viewSpan) * plotW;
          const rw = Math.max(2, (sampleStep / viewSpan) * plotW);
          ctx.fillStyle = pal.aeroRibbon;
          ctx.fillRect(x, tAero.top + HEADER_H + 1, rw, 4);
        }
      }
    }

    // Distance X-axis tick bar along canvas footer
    ctx.fillStyle = pal.label;
    ctx.font = isCompactCanvas ? "600 9px monospace" : "600 10px monospace";
    const tickY = canvasHeight - 6;
    const tickCount = isCompactCanvas ? 3 : 5;
    for (let t = 0; t <= tickCount; t++) {
      const ratio = t / tickCount;
      const sampleIdx = Math.min(n - 1, Math.round(zoomStart + ratio * viewSpan));
      const distVal = Math.round(d1Samples[sampleIdx]?.Distance ?? sampleIdx);
      const xPos = padL + ratio * plotW;
      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      ctx.moveTo(xPos, canvasHeight - 22);
      ctx.lineTo(xPos, canvasHeight - 17);
      ctx.stroke();
      ctx.textAlign = t === 0 ? "left" : t === tickCount ? "right" : "center";
      ctx.fillText(`${distVal}m`, xPos, tickY);
    }
    ctx.textAlign = "left";

    // Brush zoom dragging highlight box
    if (isBrushDragging && dragStartIdx !== null && dragStartIdx !== clampedHover) {
      const selMin = Math.min(dragStartIdx, clampedHover);
      const selMax = Math.max(dragStartIdx, clampedHover);
      const startX = padL + ((selMin - zoomStart) / viewSpan) * plotW;
      const endX = padL + ((selMax - zoomStart) / viewSpan) * plotW;
      ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
      ctx.fillRect(startX, 8, endX - startX, canvasHeight - 30);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(startX, 8, endX - startX, canvasHeight - 30);
    }

    // Crosshair cursor (only when paused and within zoom bounds; moving playhead draws on overlay during playback)
    if (!isPlaying && clampedHover >= zoomStart && clampedHover <= zoomEnd) {
      const hoverX = padL + ((clampedHover - zoomStart) / viewSpan) * plotW;
      ctx.save();
      ctx.strokeStyle = pal.crosshair;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(hoverX, 8);
      ctx.lineTo(hoverX, canvasHeight - 22);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    d1Samples,
    d2Samples,
    clampedHover,
    isPlaying,
    resolvedTheme,
    canvasWidth,
    showAeroChannel,
    canvasHeight,
    padL,
    isCompactCanvas,
    zoomDomain,
    isBrushDragging,
    dragStartIdx,
  ]);

  const indexFromClientX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas || totalSamples === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const plotW = Math.max(1, rect.width - padL - PAD_R);
    const relX = Math.max(0, Math.min(plotW, clientX - rect.left - padL));
    const zStart = zoomDomain ? zoomDomain[0] : 0;
    const zEnd = zoomDomain ? zoomDomain[1] : totalSamples - 1;
    return Math.round(zStart + (relX / plotW) * (zEnd - zStart));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId
    }
    const idx = indexFromClientX(e.clientX);
    if (idx !== null) {
      setHoverIndex(idx);
      setDragStartIdx(idx);
      setIsBrushDragging(true);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const idx = indexFromClientX(e.clientX);
    if (idx !== null) setHoverIndex(idx);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer events
    }
    if (isBrushDragging && dragStartIdx !== null) {
      const idx = indexFromClientX(e.clientX);
      if (idx !== null && Math.abs(idx - dragStartIdx) > 20) {
        const start = Math.max(0, Math.min(dragStartIdx, idx));
        const end = Math.min(totalSamples - 1, Math.max(dragStartIdx, idx));
        setZoomDomain([start, end]);
      }
    }
    setDragStartIdx(null);
    setIsBrushDragging(false);
  };

  const onTouchScrub = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length > 0) {
      const idx = indexFromClientX(e.touches[0].clientX);
      if (idx !== null) setHoverIndex(idx);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const stepM = e.shiftKey ? 100 : 10;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setHoverIndex((i) => Math.min(totalSamples - 1, i + stepM));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setHoverIndex((i) => Math.max(0, i - stepM));
    }
  };

  // Compute cursor position on F1CircuitMap from hovered distance ratio
  const pathPoints = useMemo(() => parsePathCoords(circuit.svgPath), [circuit.svgPath]);
  const cursorPoint = useMemo((): { x: number; y: number } | null => {
    if (pathPoints.length === 0) return null;
    const ratio = totalSamples > 1 ? clampedHover / (totalSamples - 1) : 0;
    const ptIdx = Math.min(
      pathPoints.length - 1,
      Math.max(0, Math.round(ratio * (pathPoints.length - 1)))
    );
    const pt = pathPoints[ptIdx];
    return pt ? { x: pt[0], y: pt[1] } : null;
  }, [pathPoints, clampedHover, totalSamples]);

  // Helper to paint only the playhead overlay canvas + Ghost-Car SVG transforms at 60fps without React re-renders
  const drawPlayheadVisuals = useCallback(
    (idxFloat: number, playing: boolean) => {
      const n = d1Samples.length;
      if (n === 0) {
        if (liveHudRef.current) {
          liveHudRef.current.textContent = "Loading telemetry…";
        }
        return;
      }
      const idx1 = Math.min(n - 1, Math.max(0, Math.round(idxFloat)));
      const d1Pt = d1Samples[idx1];
      const d2Pt = d2Samples[idx1];

      if (ghost1Ref.current && ghost2Ref.current) {
        if (!playing || pathPoints.length === 0) {
          ghost1Ref.current.style.display = "none";
          ghost2Ref.current.style.display = "none";
        } else {
          const speedMps = Math.max(15, (d1Pt?.Speed ?? 180) / 3.6);
          const idx2 = Math.min(
            n - 1,
            Math.max(0, Math.round(idxFloat - (d2Pt?.DeltaTime ?? 0) * speedMps))
          );
          const mapIdx1 = Math.min(
            pathPoints.length - 1,
            Math.max(0, Math.round((idx1 / Math.max(1, n - 1)) * (pathPoints.length - 1)))
          );
          const mapIdx2 = Math.min(
            pathPoints.length - 1,
            Math.max(0, Math.round((idx2 / Math.max(1, n - 1)) * (pathPoints.length - 1)))
          );
          const p1 = pathPoints[mapIdx1];
          const p2 = pathPoints[mapIdx2];
          if (p1) {
            ghost1Ref.current.style.display = "";
            ghost1Ref.current.setAttribute("transform", `translate(${p1[0]}, ${p1[1]})`);
          }
          if (p2) {
            ghost2Ref.current.style.display = "";
            ghost2Ref.current.setAttribute("transform", `translate(${p2[0]}, ${p2[1]})`);
          }
        }
      }

      if (scrubberRef.current) {
        scrubberRef.current.value = String(idx1);
      }
      const distVal = Math.round(d1Pt?.Distance ?? idx1);
      const s1 = d1Pt?.Speed ?? 0;
      const s2 = d2Pt?.Speed ?? 0;
      const t1 = d1Pt?.Throttle ?? 0;
      const t2 = d2Pt?.Throttle ?? 0;
      const b1 = d1Pt?.Brake ?? 0;
      const b2 = d2Pt?.Brake ?? 0;
      const soc1 = d1Pt?.BatterySoC ?? 90;
      const soc2 = d2Pt?.BatterySoC ?? 90;
      const dt = d2Pt?.DeltaTime ?? 0;
      const padFig = (val: number, width: number) =>
        String(Math.round(val)).padStart(width, "\u2007");
      const nowMs = performance.now();
      const shouldFlushText = !playing || nowMs - lastKpiFlushRef.current >= 66;
      if (shouldFlushText) {
        lastKpiFlushRef.current = nowMs;
        if (liveHudRef.current) {
          liveHudRef.current.textContent = `${padFig(distVal, 4)}m · ${driver1} ${padFig(s1, 3)} / ${driver2} ${padFig(s2, 3)} km/h · Δt ${dt >= 0 ? "+" : ""}${dt.toFixed(3)}s`;
        }
        // Keep all 8 KPI cards and map cursor caption live with fixed-width broadcast formatting (~15Hz during playback for readability)
        const kpis = kpiValueRefs.current;
        if (kpis[0]) kpis[0].textContent = `${padFig(distVal, 4)} m`;
        if (kpis[1]) kpis[1].textContent = `${padFig(s1, 3)} / ${padFig(s2, 3)}`;
        if (kpis[2]) kpis[2].textContent = `${padFig(t1, 3)} / ${padFig(t2, 3)}`;
        if (kpis[3]) kpis[3].textContent = `${padFig(b1, 3)} / ${padFig(b2, 3)}`;
        if (kpis[4]) kpis[4].textContent = `${d1Pt?.nGear ?? "–"} / ${d2Pt?.nGear ?? "–"}`;
        if (kpis[5]) kpis[5].textContent = `${dt >= 0 ? "+" : ""}${dt.toFixed(3)} s`;
        if (kpis[6]) {
          const d1Aero = d1Pt?.AeroMode ?? (d1Pt?.DRS ? "X" : "Z");
          const d2Aero = d2Pt?.AeroMode ?? (d2Pt?.DRS ? "X" : "Z");
          kpis[6].textContent = `${d1Aero} ${d1Pt?.DRS ? "DRS" : "OFF"} / ${d2Aero}`;
          kpis[6].className = `font-mono text-sm font-bold tabular-nums whitespace-nowrap ${
            d1Pt?.AeroMode === "X" ? "text-gain" : "text-ink"
          }`;
        }
        if (kpis[7]) kpis[7].textContent = `${soc1.toFixed(1)} / ${soc2.toFixed(1)}%`;
        if (cursorCaptionRef.current && corners.length > 0) {
          let bestCorner = corners[0];
          let bestDist = Math.abs(bestCorner.distM - distVal);
          for (let ci = 1; ci < corners.length; ci++) {
            const cd = Math.abs(corners[ci].distM - distVal);
            if (cd < bestDist) {
              bestDist = cd;
              bestCorner = corners[ci];
            }
          }
          cursorCaptionRef.current.textContent = `Cursor at ${padFig(distVal, 4)}m · Nearest apex: ${bestCorner.name} (${bestCorner.distM}m)`;
        }
      }

      const ov = playheadCanvasRef.current;
      if (!ov || canvasWidth === 0) return;
      const dpr = window.devicePixelRatio || 1;
      const targetW = canvasWidth * dpr;
      const targetH = canvasHeight * dpr;
      if (ov.width !== targetW || ov.height !== targetH) {
        ov.width = targetW;
        ov.height = targetH;
      }
      const octx = ov.getContext("2d");
      if (!octx) return;
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, canvasWidth, canvasHeight);
      if (!playing) return;

      const zStart = zoomDomain ? zoomDomain[0] : 0;
      const zEnd = zoomDomain ? zoomDomain[1] : n - 1;
      const viewSpan = Math.max(1, zEnd - zStart);
      if (idx1 >= zStart && idx1 <= zEnd) {
        const plotW = canvasWidth - padL - PAD_R;
        const x = padL + ((idx1 - zStart) / viewSpan) * plotW;
        octx.save();
        octx.strokeStyle = "#FF1E00";
        octx.lineWidth = 2;
        octx.beginPath();
        octx.moveTo(x, 8);
        octx.lineTo(x, canvasHeight - 22);
        octx.stroke();
        octx.restore();
      }
    },
    [d1Samples, d2Samples, pathPoints, corners, driver1, driver2, canvasWidth, canvasHeight, padL, zoomDomain]
  );

  useEffect(() => {
    if (!isPlaying) {
      playCursorRef.current = clampedHover;
      drawPlayheadVisuals(clampedHover, false);
    }
  }, [isPlaying, clampedHover, drawPlayheadVisuals]);

  useEffect(() => {
    setIsPlaying(false);
  }, [seasonYear, grandPrix, driver1, driver2, driver1Lap, driver2Lap]);

  useEffect(() => {
    if (!isPlaying || d1Samples.length < 2) return;
    let rafId = 0;
    let lastTs = performance.now();
    const zStart = zoomDomain ? zoomDomain[0] : 0;
    const zEnd = zoomDomain ? zoomDomain[1] : d1Samples.length - 1;
    if (playCursorRef.current < zStart || playCursorRef.current >= zEnd - 2) {
      playCursorRef.current = zStart;
    }

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const idx = Math.min(d1Samples.length - 1, Math.max(0, Math.round(playCursorRef.current)));
      const speedMps = Math.max(25, (d1Samples[idx]?.Speed ?? 200) / 3.6);
      let nextPos = playCursorRef.current + speedMps * playSpeed * dtSec;
      if (nextPos >= zEnd) {
        nextPos = zStart;
      }
      playCursorRef.current = nextPos;
      drawPlayheadVisuals(nextPos, true);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, playSpeed, d1Samples, zoomDomain, drawPlayheadVisuals]);

  // Compute authentic corner-by-corner apex speeds and time deltas
  const cornerMarks = useMemo(() => {
    if (d1Samples.length === 0 || d2Samples.length === 0) return [];
    const n = d1Samples.length;
    return corners.map((c, idx) => {
      const sampleIdx = Math.min(n - 1, Math.max(0, c.distM));
      let min1 = Infinity;
      let min2 = Infinity;
      for (let k = Math.max(0, sampleIdx - 55); k <= Math.min(n - 1, sampleIdx + 55); k++) {
        if (d1Samples[k].Speed < min1) min1 = d1Samples[k].Speed;
        if (d2Samples[k].Speed < min2) min2 = d2Samples[k].Speed;
      }
      const entryIdx = Math.max(0, sampleIdx - 80);
      const exitIdx = Math.min(n - 1, sampleIdx + 80);
      const cornerDeltaS =
        (d2Samples[exitIdx]?.DeltaTime ?? 0) - (d2Samples[entryIdx]?.DeltaTime ?? 0);
      const speedDiff = min1 - min2;
      const leader: "d1" | "d2" =
        Math.abs(speedDiff) >= 0.5
          ? speedDiff >= 0
            ? "d1"
            : "d2"
          : cornerDeltaS >= 0
            ? "d1"
            : "d2";

      return {
        ...c,
        idx,
        leader,
        gapKmh: Math.max(1, Math.abs(speedDiff)),
        apex1: Math.round(min1),
        apex2: Math.round(min2),
        cornerDeltaS,
      };
    });
  }, [d1Samples, d2Samples, corners]);

  // Sync selectedCornerIdx with nearest corner to clampedHover
  const nearestCornerIdx = useMemo(() => {
    if (corners.length === 0) return 0;
    let bestIdx = 0;
    let bestDist = Infinity;
    corners.forEach((c, idx) => {
      const d = Math.abs(c.distM - clampedHover);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }, [corners, clampedHover]);

  const nearestCorner = corners[nearestCornerIdx] ?? {
    name: "Turn 1",
    short: "T1",
    distM: 800,
    x: 0,
    y: 0,
  };

  const lap1 = telemetryData?.driver1.lap_time;
  const lap2 = telemetryData?.driver2.lap_time;
  const headline =
    lap1 !== undefined && lap2 !== undefined && Math.abs(lap1 - lap2) > 0.0005
      ? `${lap1 < lap2 ? driver1 : driver2} is ${Math.abs(lap1 - lap2).toFixed(3)}s quicker over ${seasonYear} ${grandPrix} (${lap1.toFixed(3)}s vs ${lap2.toFixed(3)}s).`
      : "The two laps are level.";

  useRegisterPageContext({
    route: "/telemetry",
    label: `Telemetry: ${driver1} vs ${driver2} at ${seasonYear} ${grandPrix}`,
    summary: {
      year: seasonYear,
      grand_prix: grandPrix,
      driver_1: driver1,
      driver_2: driver2,
      lap_time_1_s: lap1 ?? null,
      lap_time_2_s: lap2 ?? null,
      cursor_distance_m: clampedHover,
      nearest_corner: nearestCorner.name,
      speed_at_cursor_kmh: {
        [driver1]: activeD1?.Speed ?? null,
        [driver2]: activeD2?.Speed ?? null,
      },
      source: apiError ? "local_1m_buffer" : (telemetryData?.source ?? "fastapi"),
    },
    chips: [
      `Where is ${driver1} faster than ${driver2} on this ${grandPrix} lap?`,
      `Who carries more apex speed through ${nearestCorner.name}?`,
      "Explain the speed delta across Sector 1, Sector 2, and Sector 3.",
    ],
  });

  const saveBookmark = () =>
    openCrud({
      defaultTab: "bookmarks",
      bookmarkCorner: `${nearestCorner.name} (${clampedHover}m)`,
      bookmarkDriver1: driver1,
      bookmarkDriver2: driver2,
      bookmarkSession: `${seasonYear}-${grandPrix}-${sessionType}`,
      bookmarkNotes: `Telemetry bookmark: ${nearestCorner.name} (${clampedHover}m). ${headline}`,
      name: `${seasonYear} ${grandPrix} ${driver1} vs ${driver2} @ ${nearestCorner.name}`,
      driver: driver1,
      grand_prix: grandPrix,
      year: seasonYear,
      stints: CIRCUIT_DEFAULTS[grandPrix]?.actualStints ?? [],
      notes: `Telemetry bookmark: ${nearestCorner.name} (${clampedHover}m). ${headline}`,
    });

  const dominanceColor = (who: "d1" | "d2") => (who === "d1" ? "text-accent" : "text-contender");

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase text-accent">
            1.0m Spatial Telemetry &amp; 3-Sector Track Analysis
          </p>
          <h1 className="font-display text-3xl font-extrabold text-balance text-ink sm:text-5xl">
            Where is the lap won?
          </h1>
          <p className="max-w-xl text-base text-ink-2 text-pretty">
            Compare two drivers metre by metre across Sector 1, Sector 2, and Sector 3. Click any
            numbered corner badge on the circuit map to jump straight to that apex.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FeatureTutorial
            routeKey="telemetry"
            heading="Compare two drivers in 3 steps"
            onLoadDemo={() => {
              setSeasonYear(LATEST_RACE.year);
              setGrandPrix(LATEST_RACE.grandPrix);
              setDriver1("NOR");
              setDriver2("VER");
              setHoverIndex(980);
            }}
            cards={[
              {
                title: "Pick Two Drivers",
                text: "Choose any two drivers who competed in the selected Grand Prix.",
                visual: (
                  <div className="flex items-center gap-2 font-mono text-sm font-bold">
                    <span className="rounded-full bg-accent px-2.5 py-1 text-white">NOR</span>
                    <span className="text-muted">vs</span>
                    <span className="rounded-full bg-contender px-2.5 py-1 text-white">VER</span>
                  </div>
                ),
              },
              {
                title: "Tap a Corner Badge",
                text: "Click any 01–20 corner badge on the 3-sector F1 map to jump to that turn.",
                visual: (
                  <div className="flex items-center gap-1.5 font-mono text-xs font-bold">
                    <span className="rounded-full bg-[#E10600] px-2 py-0.5 text-white">S1</span>
                    <span className="rounded-full bg-[#00C3FF] px-2 py-0.5 text-slate-950">S2</span>
                    <span className="rounded-full bg-[#F5C400] px-2 py-0.5 text-slate-950">S3</span>
                  </div>
                ),
              },
              {
                title: "Scrub the 5-Channel Traces",
                text: "Hover or touch-drag across the graphs to inspect speed, throttle, brake, gear, and Δt.",
                visual: (
                  <svg viewBox="0 0 80 40" className="h-12 w-24">
                    <path
                      d="M2 30 C20 4 30 34 46 14 S70 6 78 10"
                      fill="none"
                      className="stroke-accent"
                      strokeWidth="2.5"
                    />
                    <path
                      d="M2 32 C20 8 30 36 46 18 S70 10 78 14"
                      fill="none"
                      className="stroke-contender"
                      strokeWidth="2.5"
                    />
                  </svg>
                ),
              },
            ]}
            tour={[
              {
                step: 1,
                title: "Session & driver pair",
                text: "Pick the season, Grand Prix, and two drivers to compare head-to-head.",
              },
              {
                step: 2,
                title: "3-Sector map & corner apexes",
                text: "Click any corner badge on the F1 circuit map or corner list to jump straight to that turn.",
              },
              {
                step: 3,
                title: "Synchronized 5-channel traces",
                text: "Hover or touch-drag across the traces to see who brakes later and carries more apex speed.",
              },
            ]}
          />
          <button
            type="button"
            onClick={() =>
              openAi(`Where is ${driver1} faster than ${driver2} on this ${seasonYear} ${grandPrix} lap?`)
            }
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bot className="size-4" aria-hidden="true" />
            Ask ApexAI
          </button>
          <button
            type="button"
            onClick={saveBookmark}
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bookmark className="size-4" aria-hidden="true" />
            Bookmark corner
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
              Live telemetry temporarily unavailable. Showing cached 1.0m reference laps.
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

      {/* Step 1 — Season, Grand Prix, Driver 1 & Driver 2 with CustomSelect */}
      <div data-tour-step="1" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const prevD1 = driver1;
                const prevL1 = driver1Lap;
                setDriver1(driver2);
                setDriver2(prevD1);
                setDriver1Lap(driver2Lap);
                setDriver2Lap(prevL1);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-hairline-strong bg-surface px-3 py-1 font-mono text-xs font-semibold text-ink hover:border-accent hover:text-accent"
            >
              Swap {driver1} ↔ {driver2}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <CustomSelect
              id="telemetry-year"
              label="Season"
              value={String(seasonYear)}
              options={seasonOptions}
              onChange={(v) => {
                setSeasonYear(Number(v) as SeasonYear);
                setDriver1Lap("fastest");
                setDriver2Lap("fastest");
                setZoomDomain(null);
              }}
            />
            <CustomSelect
              id="telemetry-race"
              label={`Grand Prix (${GRAND_PRIX_LIST.length} Circuits)`}
              value={grandPrix}
              options={raceOptions}
              onChange={(gp) => {
                setGrandPrix(gp);
                setSelectedCornerIdx(0);
                setHoverIndex(800);
                setDriver1Lap("fastest");
                setDriver2Lap("fastest");
                setZoomDomain(null);
              }}
              searchable
            />
            <CustomSelect
              id="telemetry-driver-1"
              label="Driver 1 (Red Trace)"
              value={driver1}
              options={driver1Options}
              onChange={(d) => {
                setDriver1(d);
                setDriver1Lap("fastest");
              }}
              searchable
              accentClassName="!border-accent/50"
            />
            <CustomSelect
              id="telemetry-driver-2"
              label="Driver 2 (Cyan Trace)"
              value={driver2}
              options={driver2Options}
              onChange={(d) => {
                setDriver2(d);
                setDriver2Lap("fastest");
              }}
              searchable
              accentClassName="!border-contender/50"
            />
          </div>

          {/* Session (R/Q/S) & Lap Pickers */}
          <div className="grid grid-cols-1 gap-4 border-t border-hairline pt-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-muted">Session Mode</label>
              <div
                role="radiogroup"
                aria-label="Telemetry Session Mode"
                className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-1"
              >
                {(["R", "Q", "S"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={sessionType === s}
                    onClick={() => {
                      setSessionType(s);
                      setDriver1Lap("fastest");
                      setDriver2Lap("fastest");
                    }}
                    className={`flex-1 rounded-lg py-1.5 text-center font-mono text-xs font-bold transition-colors ${
                      sessionType === s
                        ? "bg-accent text-white"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {s === "R" ? "Race (R)" : s === "Q" ? "Quali (Q)" : "Sprint (S)"}
                  </button>
                ))}
              </div>
            </div>

            <CustomSelect
              id="telemetry-driver-1-lap"
              label={`${driver1} Lap Select`}
              value={String(driver1Lap)}
              options={[
                {
                  value: "fastest",
                  label: "Fastest Session Lap",
                  sublabel: "Official Session Benchmark",
                },
                ...(availableLaps[driver1] || []).map((l) => ({
                  value: String(l.lap_number),
                  label: `Lap ${l.lap_number} · ${l.lap_time_s.toFixed(3)}s`,
                  sublabel: `${l.compound} · ${l.tyre_life}L · Stint ${l.stint_number}`,
                  badge: l.is_personal_best ? "PB" : undefined,
                })),
              ]}
              onChange={(v) => setDriver1Lap(v === "fastest" ? "fastest" : Number(v))}
            />

            <CustomSelect
              id="telemetry-driver-2-lap"
              label={`${driver2} Lap Select`}
              value={String(driver2Lap)}
              options={[
                {
                  value: "fastest",
                  label: "Fastest Session Lap",
                  sublabel: "Official Session Benchmark",
                },
                ...(availableLaps[driver2] || []).map((l) => ({
                  value: String(l.lap_number),
                  label: `Lap ${l.lap_number} · ${l.lap_time_s.toFixed(3)}s`,
                  sublabel: `${l.compound} · ${l.tyre_life}L · Stint ${l.stint_number}`,
                  badge: l.is_personal_best ? "PB" : undefined,
                })),
              ]}
              onChange={(v) => setDriver2Lap(v === "fastest" ? "fastest" : Number(v))}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-semibold text-ink text-pretty" role="status">
                {loading ? "Loading 1.0m telemetry channels…" : headline}
              </p>
              {telemetryData && (
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    telemetryData.telemetry_source === "openf1_real" || telemetryData.telemetry_source === "fastf1_real"
                      ? "border-gain/40 bg-gain/10 text-gain"
                      : "border-contender/40 bg-contender/10 text-contender"
                  }`}
                >
                  {telemetryData.telemetry_source === "openf1_real" || telemetryData.telemetry_source === "fastf1_real"
                    ? "Real FIA 1.0m Telemetry · Aero/SoC Physics-Estimated"
                    : telemetryData.is_projected_circuit
                      ? "Physics-Modelled (2026 / GeoJSON Projection)"
                      : "Physics-Modelled (FIA GeoJSON 1.0m)"}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowAeroChannel((prev) => !prev)}
                className={`rounded-full border px-3 py-1 font-mono text-[11px] font-bold transition-colors ${
                  showAeroChannel
                    ? "border-contender/50 bg-contender/15 text-contender"
                    : "border-hairline bg-well text-muted hover:text-ink"
                }`}
              >
                2026 Active Aero (X/Z) &amp; 350kW SoC: {showAeroChannel ? "ON" : "OFF"}
              </button>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
              {lap1 !== undefined && (
                <span className="rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1 font-bold text-accent">
                  {driver1}: {lap1.toFixed(3)}s
                </span>
              )}
              {lap2 !== undefined && (
                <span className="rounded-lg border border-contender/40 bg-contender/10 px-2.5 py-1 font-bold text-contender">
                  {driver2}: {lap2.toFixed(3)}s
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Step 2 — Authentic 3-Sector F1 Circuit Map & Corner-by-Corner Apex Breakdown */}
      <div data-tour-step="2" className="double-bezel-shell">
        <div className="double-bezel-core grid grid-cols-1 gap-5 p-4 sm:p-6 lg:grid-cols-[1.55fr_1fr]">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  {circuit.officialName} · 3-Sector Broadcast Map
                </h2>
                <p ref={cursorCaptionRef} className="font-mono text-[11px] text-ink-2">
                  Cursor at {clampedHover}m · Nearest apex: {nearestCorner.name} ({nearestCorner.distM}m)
                </p>
              </div>
              <span className="rounded-full border border-hairline bg-well px-2.5 py-1 font-mono text-[11px] text-ink-2">
                {(circuit.lengthM / 1000).toFixed(3)} km · {corners.length} Corners
              </span>
            </div>

            <F1CircuitMap
              circuit={circuit}
              activeCornerIdx={nearestCornerIdx}
              onSelectCorner={(idx) => {
                setSelectedCornerIdx(idx);
                if (corners[idx]) {
                  setIsPlaying(false);
                  setHoverIndex(corners[idx].distM);
                }
              }}
              cursorPoint={isPlaying ? null : cursorPoint}
              ghost1Ref={ghost1Ref}
              ghost2Ref={ghost2Ref}
              mapMode={mapMode}
              onMapModeChange={setMapMode}
              microSectors={microSectors}
              driver1Code={driver1}
              driver2Code={driver2}
            />
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">
                Corner-by-Corner Apex Speed &amp; Delta
              </h2>
              <span className="font-mono text-[11px] text-muted">
                {corners.length} FIA Turns
              </span>
            </div>

            <ul className="thin-scroll flex max-h-[26rem] flex-col gap-2 overflow-y-auto pr-1">
              {cornerMarks.map((c) => {
                const active = c.idx === nearestCornerIdx;
                const leaderCode = c.leader === "d1" ? driver1 : driver2;
                const cornerNum = String(c.idx + 1).padStart(2, "0");
                return (
                  <li key={`${c.name}-${c.idx}`}>
                    <div
                      className={`flex w-full items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? "border-accent bg-accent/10"
                          : "border-hairline bg-well/40 hover:border-hairline-strong"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCornerIdx(c.idx);
                          setHoverIndex(c.distM);
                        }}
                        aria-pressed={active}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span
                          className={`flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-extrabold ${
                            active
                              ? "bg-accent text-white"
                              : "border border-hairline-strong bg-canvas text-ink"
                          }`}
                        >
                          {cornerNum}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-ink">
                            {c.name}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-muted">
                            {c.distM}m · Apex {driver1} {c.apex1} vs {driver2} {c.apex2} km/h
                          </span>
                        </span>
                      </button>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`rounded-full bg-well px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${dominanceColor(
                            c.leader
                          )}`}
                        >
                          {leaderCode} +{c.gapKmh.toFixed(0)} km/h
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] tabular-nums text-ink-2">
                            Δt {c.cornerDeltaS >= 0 ? "+" : ""}
                            {c.cornerDeltaS.toFixed(3)}s
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const start = Math.max(0, c.distM - 150);
                              const end = Math.min(totalSamples - 1, c.distM + 150);
                              setZoomDomain([start, end]);
                              setSelectedCornerIdx(c.idx);
                              setHoverIndex(c.distM);
                            }}
                            aria-label={`Zoom to ${c.name} plus or minus 150 metres`}
                            className="inline-flex min-h-[44px] items-center rounded-md border border-hairline bg-well/90 px-2.5 py-1 font-mono text-[10px] font-semibold text-accent hover:border-accent"
                          >
                            Zoom ±150m
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-ink-2 text-pretty">
              Each badge compares minimum apex speed (<span className="font-mono">km/h</span>) and net corner sector delta (<span className="font-mono">Δt</span>)
              between <span className="font-semibold text-accent">{driver1}</span> and{" "}
              <span className="font-semibold text-contender">{driver2}</span>.
            </p>
          </div>
        </div>
      </div>

      {/* Step 3 — Synchronized 5/6-channel traces with touch + brush zoom */}
      <div data-tour-step="3" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
          {/* Synchronized Ghost-Car Telemetry Replay Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hairline bg-well/60 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isPlaying) {
                    setIsPlaying(false);
                    setHoverIndex(Math.round(playCursorRef.current));
                  } else {
                    setIsPlaying(true);
                  }
                }}
                aria-label={isPlaying ? "Pause ghost car replay" : "Play ghost car replay"}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                  isPlaying
                    ? "bg-accent text-white"
                    : "border border-accent/50 bg-accent/15 text-accent hover:bg-accent hover:text-white"
                }`}
              >
                {isPlaying ? (
                  <Pause className="size-3.5" aria-hidden="true" />
                ) : (
                  <Play className="size-3.5" aria-hidden="true" />
                )}
                {isPlaying ? "Pause Replay" : "Play Ghost Lap"}
              </button>
              <div
                role="radiogroup"
                aria-label="Replay playback speed"
                className="flex items-center gap-1 rounded-xl border border-hairline bg-canvas p-0.5"
              >
                {([0.5, 1, 2] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    role="radio"
                    aria-checked={playSpeed === spd}
                    onClick={() => setPlaySpeed(spd)}
                    className={`rounded-lg px-2 py-1 font-mono text-[11px] font-bold tabular-nums transition-colors ${
                      playSpeed === spd ? "bg-accent text-white" : "text-muted hover:text-ink"
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex min-w-[200px] flex-1 items-center gap-3">
              <label htmlFor="ghost-scrubber" className="sr-only">
                Lap distance scrubber
              </label>
              <input
                ref={scrubberRef}
                id="ghost-scrubber"
                type="range"
                aria-label="Lap distance scrubber"
                min={0}
                max={Math.max(1, totalSamples - 1)}
                defaultValue={clampedHover}
                onChange={(e) => {
                  const nextIdx = Number(e.target.value);
                  playCursorRef.current = nextIdx;
                  if (isPlaying) setIsPlaying(false);
                  setHoverIndex(nextIdx);
                }}
                className="h-2 w-full cursor-pointer accent-accent"
              />
            </div>

            <span
              ref={liveHudRef}
              aria-live="off"
              className="font-mono text-xs font-semibold tabular-nums text-ink-2 whitespace-nowrap md:min-w-[305px] md:text-right"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-8">
            {(() => {
              const padFig = (val: number, width: number) =>
                String(Math.round(val)).padStart(width, "\u2007");
              return [
                {
                  label: "Distance",
                  value: `${padFig(activeD1?.Distance ?? clampedHover, 4)} m`,
                  tone: "",
                },
                {
                  label: "Speed (km/h)",
                  value: `${padFig(activeD1?.Speed ?? 0, 3)} / ${padFig(activeD2?.Speed ?? 0, 3)}`,
                  tone: "pair",
                },
                {
                  label: "Throttle %",
                  value: `${padFig(activeD1?.Throttle ?? 0, 3)} / ${padFig(activeD2?.Throttle ?? 0, 3)}`,
                  tone: "pair",
                },
                {
                  label: "Brake %",
                  value: `${padFig(activeD1?.Brake ?? 0, 3)} / ${padFig(activeD2?.Brake ?? 0, 3)}`,
                  tone: "pair",
                },
                {
                  label: "Gear",
                  value: `${activeD1?.nGear ?? "–"} / ${activeD2?.nGear ?? "–"}`,
                  tone: "pair",
                },
                {
                  label: `Gap (${driver2} vs ${driver1})`,
                  value: `${(activeD2?.DeltaTime ?? 0) >= 0 ? "+" : ""}${(activeD2?.DeltaTime ?? 0).toFixed(3)} s`,
                  tone: "gain",
                },
                {
                  label: "Aero & DRS",
                  value: `${activeD1?.AeroMode ?? (activeD1?.DRS ? "X" : "Z")} ${activeD1?.DRS ? "DRS" : "OFF"} / ${activeD2?.AeroMode ?? (activeD2?.DRS ? "X" : "Z")}`,
                  tone: activeD1?.AeroMode === "X" ? "gain" : "",
                },
                {
                  label: "Battery SoC",
                  value: `${(activeD1?.BatterySoC ?? 90).toFixed(1)} / ${(activeD2?.BatterySoC ?? 90).toFixed(1)}%`,
                  tone: "",
                },
              ];
            })().map((s, idx) => (
              <div key={s.label} className="flex min-w-0 flex-col justify-between gap-0.5 rounded-xl bg-well px-3 py-2">
                <span className="truncate whitespace-nowrap text-[11px] font-semibold text-muted">{s.label}</span>
                <span
                  ref={(el) => {
                    kpiValueRefs.current[idx] = el;
                  }}
                  className={`font-mono text-sm font-bold tabular-nums whitespace-nowrap ${
                    s.tone === "gain" ? "text-gain" : "text-ink"
                  }`}
                >
                  {s.value}
                </span>
              </div>
            ))}
          </div>

          {zoomDomain && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-contender/50 bg-contender/10 px-3.5 py-2">
              <div className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-contender animate-pulse" />
                <span className="font-mono text-xs font-semibold text-ink">
                  Zoomed Domain: <span className="font-bold text-contender tabular-nums">{d1Samples[zoomDomain[0]]?.Distance ?? zoomDomain[0]}m</span> – <span className="font-bold text-contender tabular-nums">{d1Samples[zoomDomain[1]]?.Distance ?? zoomDomain[1]}m</span> (Span: {Math.round((d1Samples[zoomDomain[1]]?.Distance ?? zoomDomain[1]) - (d1Samples[zoomDomain[0]]?.Distance ?? zoomDomain[0]))}m)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setZoomDomain(null)}
                className="rounded-full border border-contender/50 bg-well px-3 py-1 font-mono text-xs font-bold text-contender hover:bg-contender/15"
              >
                Reset Full Lap Zoom
              </button>
            </div>
          )}

          <p className="text-[11px] text-muted">
            Readouts show <span className="font-semibold text-accent">{driver1}</span> /{" "}
            <span className="font-semibold text-contender">{driver2}</span>. Drag horizontally across
            traces to brush-zoom; click corner buttons or Reset to clear.
          </p>

          <div ref={wrapRef} className="relative overflow-hidden rounded-2xl border border-hairline-strong">
            <canvas
              ref={canvasRef}
              tabIndex={0}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKeyDown}
              style={{ height: canvasHeight }}
              className="block w-full cursor-crosshair touch-pan-y"
              aria-label={`Telemetry comparison of ${driver1} and ${driver2}: speed, throttle, brake, gear, cumulative time gap and active aero/battery SoC. Cursor at ${clampedHover} metres.`}
            />
            <canvas
              ref={playheadCanvasRef}
              aria-hidden="true"
              style={{ height: canvasHeight }}
              className="pointer-events-none absolute inset-0 block w-full"
            />
          </div>
        </div>
      </div>

      <CornerDeltaTable
        rows={cornerDeltaRows}
        driver1={driver1}
        driver2={driver2}
        selectedCornerIdx={selectedCornerIdx}
        onSelectCorner={(idx, distM) => {
          setSelectedCornerIdx(idx);
          const distances = d1Samples.map((s) => s.Distance);
          if (distances.length > 0) {
            const lo = findNearestDistanceIndex(distances, Math.max(0, distM - 150));
            const hi = findNearestDistanceIndex(distances, distM + 150);
            if (hi > lo) setZoomDomain([lo, hi]);
          }
        }}
      />
    </div>
  );
}
