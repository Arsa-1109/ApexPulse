"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, Bookmark, Bot, RefreshCw } from "lucide-react";
import { apexApi, TelemetryCompareResponse, TelemetrySamplePoint } from "@/lib/api";
import { DRIVER_LIST, GRAND_PRIX_LIST, CIRCUIT_DEFAULTS } from "@/lib/racing";
import { useAppUi, useRegisterPageContext, useTheme } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
import { UnderTheHoodPanel } from "@/components/UnderTheHoodPanel";

const CIRCUIT_CORNERS: Record<string, Array<{ name: string; short: string; distM: number }>> = {
  Monza: [
    { name: "T1 Rettifilo", short: "T1", distM: 920 },
    { name: "T4 Roggia", short: "T4", distM: 1940 },
    { name: "T7 Lesmo 2", short: "T7", distM: 2880 },
    { name: "T8–10 Ascari", short: "T8", distM: 4120 },
    { name: "T11 Parabolica", short: "T11", distM: 5280 },
  ],
  Bahrain: [
    { name: "T1 Michael", short: "T1", distM: 680 },
    { name: "T4 Braking", short: "T4", distM: 1450 },
    { name: "T9–10 Hairpin", short: "T9", distM: 2550 },
    { name: "T12 Sweep", short: "T12", distM: 3780 },
    { name: "T14–15 Final", short: "T14", distM: 4950 },
  ],
  Silverstone: [
    { name: "T3 Village", short: "T3", distM: 750 },
    { name: "T6 Brooklands", short: "T6", distM: 1620 },
    { name: "T9 Copse", short: "T9", distM: 2950 },
    { name: "T10–14 Maggotts", short: "T10", distM: 4210 },
    { name: "T16 Vale", short: "T16", distM: 5320 },
  ],
};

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
  },
} as const;

const CANVAS_H = 430;
const PAD_L = 52;
const PAD_R = 14;

function generateClientFallbackTelemetry(gp: string, d1: string, d2: string): TelemetryCompareResponse {
  const lengthM = CIRCUIT_DEFAULTS[gp]?.lengthM ?? 5793;
  const corners = (CIRCUIT_CORNERS[gp] || CIRCUIT_CORNERS.Monza).map((c) => c.distM);
  const d1List: TelemetrySamplePoint[] = [];
  const d2List: TelemetrySamplePoint[] = [];

  let t1 = 0;
  let t2 = 0;

  for (let d = 0; d < lengthM; d++) {
    let v1 = 346 - 12 * Math.exp(-d / 650);
    let v2 = 343 - 12 * Math.exp(-d / 650);
    let brk1 = 0;
    let brk2 = 0;
    let thr1 = 100;
    let thr2 = 100;

    for (const cDist of corners) {
      const rel1 = d - (cDist + 3);
      const rel2 = d - cDist;
      v1 -= 165 * Math.exp(-0.5 * Math.pow(rel1 / 115, 2));
      v2 -= 168 * Math.exp(-0.5 * Math.pow(rel2 / 115, 2));

      brk1 = Math.max(brk1, 98 * Math.exp(-0.5 * Math.pow((rel1 + 65) / 36, 2)));
      brk2 = Math.max(brk2, 95 * Math.exp(-0.5 * Math.pow((rel2 + 65) / 36, 2)));

      thr1 = Math.min(thr1, 100 - 90 * Math.exp(-0.5 * Math.pow((rel1 + 20) / 58, 2)));
      thr2 = Math.min(thr2, 100 - 92 * Math.exp(-0.5 * Math.pow((rel2 + 20) / 58, 2)));
    }

    v1 = Math.max(85, Math.min(352, v1));
    v2 = Math.max(82, Math.min(349, v2));
    brk1 = brk1 < 5 ? 0 : Number(brk1.toFixed(1));
    brk2 = brk2 < 5 ? 0 : Number(brk2.toFixed(1));
    thr1 = brk1 > 20 ? 0 : Number(Math.max(8, thr1).toFixed(1));
    thr2 = brk2 > 20 ? 0 : Number(Math.max(8, thr2).toFixed(1));

    const g1 = Math.max(1, Math.min(8, Math.floor((v1 - 55) / 36) + 1));
    const g2 = Math.max(1, Math.min(8, Math.floor((v2 - 55) / 36) + 1));

    t1 += 1 / (v1 / 3.6);
    t2 += 1 / (v2 / 3.6);
    const deltaT = Number((t2 - t1).toFixed(4));

    const theta = (2 * Math.PI * d) / lengthM;
    const x = Number((1200 * Math.cos(theta) + 320 * Math.sin(2 * theta)).toFixed(1));
    const y = Number((680 * Math.sin(theta) + 190 * Math.cos(3 * theta)).toFixed(1));

    d1List.push({ Distance: d, Speed: Number(v1.toFixed(1)), Throttle: thr1, Brake: brk1, nGear: g1, DeltaTime: 0, X: x, Y: y });
    d2List.push({ Distance: d, Speed: Number(v2.toFixed(1)), Throttle: thr2, Brake: brk2, nGear: g2, DeltaTime: deltaT, X: x, Y: y });
  }

  return {
    session: `2024 ${gp} - R`,
    source: "local_1m_buffer",
    step_meters: 1.0,
    samples_count: lengthM,
    driver1: { code: d1, lap_time: Number(t1.toFixed(3)), compound: "HARD", samples: lengthM, telemetry: d1List },
    driver2: { code: d2, lap_time: Number(t2.toFixed(3)), compound: "HARD", samples: lengthM, telemetry: d2List },
    lap_time_delta_seconds: Number((t1 - t2).toFixed(3)),
  };
}

const SELECT = "rounded-xl border border-hairline-strong bg-well px-3 py-2 text-sm text-ink";

export function TelemetryCanvas() {
  const { openAi, openCrud } = useAppUi();
  const { resolvedTheme } = useTheme();

  const [grandPrix, setGrandPrix] = useState<string>("Monza");
  const [driver1, setDriver1] = useState<string>("LEC");
  const [driver2, setDriver2] = useState<string>("PIA");
  const [telemetryData, setTelemetryData] = useState<TelemetryCompareResponse | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number>(2880);
  const [loading, setLoading] = useState(false);
  const [roundtripMs, setRoundtripMs] = useState(0);
  const [httpStatus, setHttpStatus] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [canvasWidth, setCanvasWidth] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const res = await apexApi.compareTelemetry({
        year: 2024,
        grand_prix: grandPrix,
        session_type: "R",
        driver1,
        driver2,
      });
      if (id !== requestId.current) return;
      setLoading(false);
      setRoundtripMs(res.measured_roundtrip_ms);
      setHttpStatus(res.status);
      if (res.ok && res.data && res.data.driver1?.telemetry?.length) {
        setTelemetryData(res.data);
        setApiError(null);
      } else {
        setApiError(res.error || "FastAPI backend unreachable on :8000");
        setTelemetryData(generateClientFallbackTelemetry(grandPrix, driver1, driver2));
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [grandPrix, driver1, driver2, retryTick]);

  const d1Samples = useMemo(() => telemetryData?.driver1.telemetry ?? [], [telemetryData]);
  const d2Samples = useMemo(() => telemetryData?.driver2.telemetry ?? [], [telemetryData]);
  const totalSamples = d1Samples.length;
  const clampedHover = Math.min(Math.max(0, hoverIndex), Math.max(0, totalSamples - 1));
  const activeD1 = d1Samples[clampedHover];
  const activeD2 = d2Samples[clampedHover];
  const corners = CIRCUIT_CORNERS[grandPrix] || CIRCUIT_CORNERS.Monza;

  // Track the canvas wrapper width so the plot stays crisp on resize.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setCanvasWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 60fps 5-channel canvas, theme reactive.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasWidth === 0 || d1Samples.length === 0 || d2Samples.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pal = CANVAS_PALETTE[resolvedTheme];

    const dpr = window.devicePixelRatio || 1;
    const width = canvasWidth;
    canvas.width = width * dpr;
    canvas.height = CANVAS_H * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, CANVAS_H);

    const tracks = [
      { label: "SPEED (km/h)", top: 10, h: 95, min: 70, max: 360 },
      { label: "THROTTLE (%)", top: 115, h: 65, min: 0, max: 105 },
      { label: "BRAKE (bar)", top: 190, h: 65, min: 0, max: 105 },
      { label: "GEAR (1–8)", top: 265, h: 60, min: 1, max: 8 },
      { label: "CUMULATIVE Δt(d) (s)", top: 335, h: 80, min: -0.6, max: 0.6 },
    ];

    const plotW = width - PAD_L - PAD_R;
    const n = d1Samples.length;
    const step = Math.max(1, Math.floor(n / plotW));

    tracks.forEach((tr) => {
      ctx.fillStyle = pal.trackBg;
      ctx.fillRect(PAD_L, tr.top, plotW, tr.h);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD_L, tr.top, plotW, tr.h);
      ctx.fillStyle = pal.label;
      ctx.font = "600 10px monospace";
      ctx.fillText(tr.label, PAD_L + 8, tr.top + 14);
    });

    const drawSeries = (
      samples: TelemetrySamplePoint[],
      accessor: (p: TelemetrySamplePoint) => number,
      tr: { top: number; h: number; min: number; max: number },
      color: string,
      lineWidth = 1.8
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      for (let i = 0; i < n; i += step) {
        const x = PAD_L + (i / (n - 1)) * plotW;
        const norm = (accessor(samples[i]) - tr.min) / (tr.max - tr.min || 1);
        const y = tr.top + tr.h - Math.max(0, Math.min(1, norm)) * (tr.h - 8) - 4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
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

    const t4 = tracks[4];
    const zeroY = t4.top + t4.h - ((0 - t4.min) / (t4.max - t4.min)) * (t4.h - 8) - 4;
    ctx.strokeStyle = pal.zero;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD_L, zeroY);
    ctx.lineTo(PAD_L + plotW, zeroY);
    ctx.stroke();
    drawSeries(d2Samples, (p) => p.DeltaTime, t4, pal.delta, 2);

    const hoverX = PAD_L + (clampedHover / Math.max(1, n - 1)) * plotW;
    ctx.save();
    ctx.strokeStyle = pal.crosshair;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(hoverX, 10);
    ctx.lineTo(hoverX, CANVAS_H - 12);
    ctx.stroke();
    ctx.restore();
  }, [d1Samples, d2Samples, clampedHover, resolvedTheme, canvasWidth]);

  const indexFromClientX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas || totalSamples === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const plotW = Math.max(1, rect.width - PAD_L - PAD_R);
    const relX = Math.max(0, Math.min(plotW, clientX - rect.left - PAD_L));
    return Math.round((relX / plotW) * (totalSamples - 1));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const idx = indexFromClientX(e.clientX);
    if (idx !== null) setHoverIndex(idx);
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

  // 2D GPS map: segments coloured by who is faster, with clickable corner markers.
  const map = useMemo(() => {
    const W = 640;
    const H = 380;
    const pad = 36;
    const n = d1Samples.length;
    if (n === 0) return null;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let i = 0; i < n; i += 4) {
      const x = d1Samples[i].X ?? 0;
      const y = d1Samples[i].Y ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    if (spanX < 1 && spanY < 1) return { W, H, hasGps: false as const };
    const scale = Math.min((W - pad * 2) / Math.max(1, spanX), (H - pad * 2) / Math.max(1, spanY));
    const offX = (W - spanX * scale) / 2;
    const offY = (H - spanY * scale) / 2;
    const proj = (i: number): [number, number] => {
      const s = d1Samples[Math.min(n - 1, i)];
      return [offX + ((s.X ?? 0) - minX) * scale, offY + (maxY - (s.Y ?? 0)) * scale];
    };

    const stride = 12;
    const runs: Array<{ color: "d1" | "d2"; pts: string[] }> = [];
    for (let i = 0; i < n; i += stride) {
      const j = Math.min(n - 1, i + stride);
      let s1 = 0;
      let s2 = 0;
      for (let k = i; k <= j; k++) {
        s1 += d1Samples[k].Speed;
        s2 += d2Samples[k].Speed;
      }
      const color = s1 >= s2 ? "d1" : "d2";
      const [x0, y0] = proj(i);
      const [x1, y1] = proj(j);
      const last = runs[runs.length - 1];
      if (last && last.color === color) last.pts.push(`${x1.toFixed(1)},${y1.toFixed(1)}`);
      else runs.push({ color, pts: [`${x0.toFixed(1)},${y0.toFixed(1)}`, `${x1.toFixed(1)},${y1.toFixed(1)}`] });
    }

    const cornerMarks = corners.map((c) => {
      const idx = Math.min(n - 1, c.distM);
      const [x, y] = proj(idx);
      let min1 = Infinity;
      let min2 = Infinity;
      for (let k = Math.max(0, idx - 60); k <= Math.min(n - 1, idx + 60); k++) {
        min1 = Math.min(min1, d1Samples[k].Speed);
        min2 = Math.min(min2, d2Samples[k].Speed);
      }
      const leader = min1 >= min2 ? "d1" : "d2";
      return { ...c, x, y, leader: leader as "d1" | "d2", gap: Math.abs(min1 - min2), apex1: min1, apex2: min2 };
    });

    return { W, H, hasGps: true as const, runs, cornerMarks, proj };
  }, [d1Samples, d2Samples, corners]);

  const cursor = map && map.hasGps ? map.proj(clampedHover) : null;

  const lap1 = telemetryData?.driver1.lap_time;
  const lap2 = telemetryData?.driver2.lap_time;
  const headline =
    lap1 !== undefined && lap2 !== undefined && Math.abs(lap1 - lap2) > 0.0005
      ? `${lap1 < lap2 ? driver1 : driver2} is ${Math.abs(lap1 - lap2).toFixed(3)} seconds quicker over the lap.`
      : "The two laps are level.";

  const nearestCorner = corners.reduce((best, c) =>
    Math.abs(c.distM - clampedHover) < Math.abs(best.distM - clampedHover) ? c : best
  );

  useRegisterPageContext({
    route: "/telemetry",
    label: `Telemetry: ${driver1} vs ${driver2} at ${grandPrix}`,
    summary: {
      grand_prix: grandPrix,
      driver_1: driver1,
      driver_2: driver2,
      lap_time_1_s: lap1 ?? null,
      lap_time_2_s: lap2 ?? null,
      cursor_distance_m: clampedHover,
      nearest_corner: nearestCorner.name,
      speed_at_cursor_kmh: { [driver1]: activeD1?.Speed ?? null, [driver2]: activeD2?.Speed ?? null },
      source: apiError ? "local_1m_buffer" : (telemetryData?.source ?? "fastapi"),
    },
    chips: [
      `Where is ${driver1} faster than ${driver2} on this lap?`,
      `Who brakes later at ${nearestCorner.name}?`,
      "Why does the time gap grow in this section?",
    ],
  });

  const loadDemo = () => {
    setGrandPrix("Monza");
    setDriver1("LEC");
    setDriver2("PIA");
    setHoverIndex(2880);
  };

  const saveBookmark = () =>
    openCrud({
      name: `${grandPrix} ${driver1} vs ${driver2} @ ${nearestCorner.name}`,
      driver: driver1,
      grand_prix: grandPrix,
      year: 2024,
      stints: CIRCUIT_DEFAULTS[grandPrix]?.actualStints ?? [],
      notes: `Telemetry bookmark: ${nearestCorner.name} (${clampedHover}m). ${headline}`,
    });

  const dominanceColor = (who: "d1" | "d2") => (who === "d1" ? "text-accent" : "text-contender");

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase text-accent">1.0m telemetry</p>
          <h1 className="font-display text-3xl font-extrabold text-balance text-ink sm:text-5xl">
            Where is the lap won?
          </h1>
          <p className="max-w-xl text-base text-ink-2 text-pretty">
            Compare two drivers metre by metre. Click a corner on the map to jump straight to it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FeatureTutorial
            routeKey="telemetry"
            heading="Compare two drivers in 3 steps"
            onLoadDemo={loadDemo}
            cards={[
              {
                title: "Pick Two Drivers",
                text: "Choose who to compare on the same track and race.",
                visual: (
                  <div className="flex items-center gap-2 font-mono text-sm font-bold">
                    <span className="rounded-full bg-accent px-2.5 py-1 text-white">LEC</span>
                    <span className="text-muted">vs</span>
                    <span className="rounded-full bg-contender px-2.5 py-1 text-white">PIA</span>
                  </div>
                ),
              },
              {
                title: "Tap a Corner",
                text: "Click any corner on the map to jump straight to that turn.",
                visual: (
                  <svg viewBox="0 0 80 50" className="h-14 w-24">
                    <path d="M8 38 C8 10 40 6 52 14 S74 36 60 42 S12 48 8 38Z" fill="none" className="stroke-ink-2" strokeWidth="5" strokeLinecap="round" />
                    <circle cx="52" cy="14" r="6" className="fill-accent" />
                  </svg>
                ),
              },
              {
                title: "Read the Traces",
                text: "Hover the graphs to see who brakes later and gets on the gas first.",
                visual: (
                  <svg viewBox="0 0 80 40" className="h-12 w-24">
                    <path d="M2 30 C20 4 30 34 46 14 S70 6 78 10" fill="none" className="stroke-accent" strokeWidth="2.5" />
                    <path d="M2 32 C20 8 30 36 46 18 S70 10 78 14" fill="none" className="stroke-contender" strokeWidth="2.5" />
                  </svg>
                ),
              },
            ]}
            tour={[
              { step: 1, title: "Driver pair", text: "Pick two drivers to compare head-to-head on the same track." },
              { step: 2, title: "Track map & corners", text: "Click any corner on the track map to jump straight to that turn." },
              { step: 3, title: "Speed & pedal traces", text: "Hover across the graphs to see who brakes later, gets on the gas earlier, and gains time." },
            ]}
          />
          <button
            type="button"
            onClick={() => openAi(`Where is ${driver1} faster than ${driver2} on this lap?`)}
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
              FastAPI offline ({apiError}). Showing the local 1.0m buffer instead of real laps.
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

      {/* Step 1 — driver pair */}
      <div data-tour-step="1" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-wrap items-end gap-4 p-4 sm:p-5">
          <label htmlFor="telemetry-race" className="flex flex-col gap-1.5 text-xs font-semibold text-ink-2">
            Race
            <select
              id="telemetry-race"
              name="telemetry_race"
              value={grandPrix}
              onChange={(e) => setGrandPrix(e.target.value)}
              className={SELECT}
            >
              {GRAND_PRIX_LIST.map((gp) => (
                <option key={gp} value={gp}>
                  2024 {gp} ({CIRCUIT_DEFAULTS[gp].lengthM.toLocaleString()}m)
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="telemetry-driver-1" className="flex flex-col gap-1.5 text-xs font-semibold text-accent">
            Driver 1 (red)
            <select
              id="telemetry-driver-1"
              name="driver_1"
              value={driver1}
              onChange={(e) => setDriver1(e.target.value)}
              className={`${SELECT} !border-accent/50`}
            >
              {DRIVER_LIST.map((d) => (
                <option key={d.code} value={d.code} disabled={d.code === driver2}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="telemetry-driver-2" className="flex flex-col gap-1.5 text-xs font-semibold text-contender">
            Driver 2 (blue)
            <select
              id="telemetry-driver-2"
              name="driver_2"
              value={driver2}
              onChange={(e) => setDriver2(e.target.value)}
              className={`${SELECT} !border-contender/50`}
            >
              {DRIVER_LIST.map((d) => (
                <option key={d.code} value={d.code} disabled={d.code === driver1}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </label>
          <p className="ml-auto max-w-sm text-sm font-semibold text-ink text-pretty" role="status">
            {loading ? "Loading laps…" : headline}
          </p>
        </div>
      </div>

      {/* Step 2 — map */}
      <div data-tour-step="2" className="double-bezel-shell">
        <div className="double-bezel-core grid grid-cols-1 gap-5 p-4 sm:p-6 lg:grid-cols-[1.6fr_1fr]">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">{grandPrix} circuit map</h2>
              <ul className="flex items-center gap-4 text-[11px] text-ink-2">
                <li className="flex items-center gap-1.5">
                  <span className="h-1.5 w-5 rounded-full bg-accent" /> {driver1} faster here
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="h-1.5 w-5 rounded-full bg-contender" /> {driver2} faster here
                </li>
              </ul>
            </div>
            <div className="rounded-2xl border border-hairline bg-well p-2">
              {map && map.hasGps ? (
                <svg
                  viewBox={`0 0 ${map.W} ${map.H}`}
                  className="h-auto w-full"
                  role="group"
                  aria-label={`${grandPrix} circuit map coloured by which driver is faster. Use the corner buttons to jump around the lap.`}
                >
                  <polyline
                    points={map.runs.flatMap((r) => r.pts).join(" ")}
                    fill="none"
                    className="stroke-ink"
                    strokeOpacity="0.12"
                    strokeWidth="18"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {map.runs.map((r, i) => (
                    <polyline
                      key={i}
                      points={r.pts.join(" ")}
                      fill="none"
                      className={r.color === "d1" ? "stroke-accent" : "stroke-contender"}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                  {map.cornerMarks.map((c) => {
                    const active = Math.abs(clampedHover - c.distM) < 120;
                    return (
                      <g
                        key={c.name}
                        role="button"
                        tabIndex={0}
                        aria-label={`Jump to ${c.name}`}
                        onClick={() => setHoverIndex(c.distM)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setHoverIndex(c.distM);
                          }
                        }}
                        className="cursor-pointer outline-none [&:focus-visible>circle]:stroke-accent"
                      >
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r="15"
                          className={active ? "fill-ink" : "fill-surface"}
                          stroke="currentColor"
                          strokeWidth="2"
                          style={{ color: "rgb(var(--c-ink))" }}
                        />
                        <text
                          x={c.x}
                          y={c.y + 4}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          className={active ? "fill-canvas" : "fill-ink"}
                        >
                          {c.short}
                        </text>
                      </g>
                    );
                  })}
                  {cursor && (
                    <circle
                      cx={cursor[0]}
                      cy={cursor[1]}
                      r="8"
                      className="fill-canvas stroke-ink"
                      strokeWidth="3"
                      pointerEvents="none"
                    />
                  )}
                </svg>
              ) : (
                <div className="flex h-56 items-center justify-center rounded-xl text-sm text-ink-2">
                  {loading ? "Loading circuit…" : "No GPS channel in this session."}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-ink">Corner by corner</h2>
            <ul className="flex flex-col gap-2">
              {(map && map.hasGps ? map.cornerMarks : []).map((c) => {
                const active = Math.abs(clampedHover - c.distM) < 120;
                const leaderCode = c.leader === "d1" ? driver1 : driver2;
                return (
                  <li key={c.name}>
                    <button
                      type="button"
                      onClick={() => setHoverIndex(c.distM)}
                      aria-pressed={active}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                        active ? "border-ink bg-well" : "border-hairline hover:border-hairline-strong"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-ink">{c.name}</span>
                        <span className="font-mono text-[11px] tabular-nums text-muted">{c.distM}m</span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full bg-well px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${dominanceColor(c.leader)}`}
                      >
                        {leaderCode} +{c.gap.toFixed(0)} km/h
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-ink-2 text-pretty">
              The badge shows who carries more speed through the middle of each corner.
            </p>
          </div>
        </div>
      </div>

      {/* Step 3 — synchronized traces */}
      <div data-tour-step="3" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Distance", value: `${activeD1?.Distance ?? clampedHover} m`, tone: "" },
              { label: "Speed", value: `${activeD1?.Speed ?? 0} / ${activeD2?.Speed ?? 0}`, tone: "pair" },
              { label: "Throttle %", value: `${activeD1?.Throttle ?? 0} / ${activeD2?.Throttle ?? 0}`, tone: "pair" },
              { label: "Brake", value: `${activeD1?.Brake ?? 0} / ${activeD2?.Brake ?? 0}`, tone: "pair" },
              { label: "Gear", value: `${activeD1?.nGear ?? "–"} / ${activeD2?.nGear ?? "–"}`, tone: "pair" },
              {
                label: "Gap Δt",
                value: `${(activeD2?.DeltaTime ?? 0) >= 0 ? "+" : ""}${(activeD2?.DeltaTime ?? 0).toFixed(3)} s`,
                tone: "gain",
              },
            ].map((s) => (
              <div key={s.label} className="flex flex-col rounded-xl bg-well px-3 py-2">
                <span className="text-[11px] font-semibold text-muted">{s.label}</span>
                <span
                  className={`font-mono text-base font-bold tabular-nums ${
                    s.tone === "gain" ? "text-gain" : "text-ink"
                  }`}
                >
                  {s.value}
                </span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted">
            Readouts show <span className="font-semibold text-accent">{driver1}</span> /{" "}
            <span className="font-semibold text-contender">{driver2}</span>. Hover the graph or use ← → keys (Shift = 100m).
          </p>

          <div ref={wrapRef} className="overflow-hidden rounded-2xl border border-hairline-strong">
            <canvas
              ref={canvasRef}
              tabIndex={0}
              onPointerMove={onPointerMove}
              onPointerDown={onPointerMove}
              onKeyDown={onKeyDown}
              style={{ height: CANVAS_H }}
              className="block w-full cursor-crosshair touch-pan-y"
              aria-label={`Five-channel telemetry comparison of ${driver1} and ${driver2}: speed, throttle, brake, gear and cumulative time gap. Cursor at ${clampedHover} metres.`}
            />
          </div>
        </div>
      </div>

      <UnderTheHoodPanel title="Spatial interpolation and cache latency">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well p-4">
            <h4 className="text-sm font-semibold text-ink">Uniform distance grid</h4>
            <p className="overflow-x-auto font-mono text-sm text-ink">
              Δd = 1.0 m &nbsp;·&nbsp; Δt(d) = ∫<sub>0</sub>
              <sup>d</sup> (1/v<sub>2</sub>(s) − 1/v<sub>1</sub>(s)) ds
            </p>
            <p className="text-xs text-ink-2 text-pretty">
              Both laps are resampled onto the same 1-metre grid, so the time gap is a running integral
              of inverse speed and traces line up exactly.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-hairline bg-well p-4 font-mono text-xs">
            {[
              ["Source", telemetryData?.source ?? "—"],
              ["Samples", `${(telemetryData?.samples_count ?? totalSamples).toLocaleString()} @ ${telemetryData?.step_meters ?? 1.0}m`],
              ["Round trip", `${roundtripMs}ms (HTTP ${httpStatus || "—"})`],
              ["Server latency", telemetryData?.latency_ms !== undefined ? `${telemetryData.latency_ms}ms` : "not reported"],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-col">
                <dt className="text-muted">{k}</dt>
                <dd className="font-semibold tabular-nums text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="font-mono text-[11px] text-muted">
          GET /api/v1/telemetry/compare · {apiError ? "offline, local buffer in use" : "live"} · Parquet cache latency is shown only when the API reports it.
        </p>
      </UnderTheHoodPanel>

      <p className="flex items-center gap-1 text-xs text-muted">
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
        Turn on “Under the Hood” in the top bar to see how the 1.0m grid is built.
      </p>
    </div>
  );
}
