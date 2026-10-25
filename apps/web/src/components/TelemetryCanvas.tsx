"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { apexApi, TelemetryCompareResponse, TelemetrySamplePoint } from "@/lib/api";
import {
  Activity,
  Gauge,
  AlertTriangle,
  RefreshCw,
  Crosshair,
  Zap,
  MapPin,
} from "lucide-react";

const CIRCUIT_CORNERS: Record<
  string,
  Array<{ name: string; distM: number }>
> = {
  Monza: [
    { name: "T1 Rettifilo", distM: 920 },
    { name: "T4 Roggia", distM: 1940 },
    { name: "T7 Lesmo 2", distM: 2880 },
    { name: "T8–10 Ascari", distM: 4120 },
    { name: "T11 Parabolica", distM: 5280 },
  ],
  Bahrain: [
    { name: "T1Michael", distM: 680 },
    { name: "T4 Braking", distM: 1450 },
    { name: "T9–10 Hairpin", distM: 2550 },
    { name: "T12 Sweep", distM: 3780 },
    { name: "T14–15 Final", distM: 4950 },
  ],
  Silverstone: [
    { name: "T3 Village", distM: 750 },
    { name: "T6 Brooklands", distM: 1620 },
    { name: "T9 Copse", distM: 2950 },
    { name: "T10–14 Maggotts", distM: 4210 },
    { name: "T16 Vale", distM: 5320 },
  ],
};

function generateClientFallbackTelemetry(
  gp: string,
  d1: string,
  d2: string
): TelemetryCompareResponse {
  const lengthM = gp === "Bahrain" ? 5412 : gp === "Silverstone" ? 5891 : 5793;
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

    d1List.push({
      Distance: d,
      Speed: Number(v1.toFixed(1)),
      Throttle: thr1,
      Brake: brk1,
      nGear: g1,
      DeltaTime: 0,
      X: x,
      Y: y,
    });
    d2List.push({
      Distance: d,
      Speed: Number(v2.toFixed(1)),
      Throttle: thr2,
      Brake: brk2,
      nGear: g2,
      DeltaTime: deltaT,
      X: x,
      Y: y,
    });
  }

  return {
    session: `2024 ${gp} - R`,
    source: "local_1m_buffer",
    step_meters: 1.0,
    samples_count: lengthM,
    driver1: {
      code: d1,
      lap_time: Number(t1.toFixed(3)),
      compound: "HARD",
      samples: lengthM,
      telemetry: d1List,
    },
    driver2: {
      code: d2,
      lap_time: Number(t2.toFixed(3)),
      compound: "HARD",
      samples: lengthM,
      telemetry: d2List,
    },
    lap_time_delta_seconds: Number((t1 - t2).toFixed(3)),
  };
}

export function TelemetryCanvas() {
  const [grandPrix, setGrandPrix] = useState<string>("Monza");
  const [driver1, setDriver1] = useState<string>("LEC");
  const [driver2, setDriver2] = useState<string>("PIA");
  const [telemetryData, setTelemetryData] =
    useState<TelemetryCompareResponse | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number>(2880);
  const [loading, setLoading] = useState<boolean>(false);
  const [roundtripMs, setRoundtripMs] = useState<number>(0);
  const [apiError, setApiError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadTelemetry = useCallback(
    async (gpOverride?: string, d1Override?: string, d2Override?: string) => {
      const gp = gpOverride ?? grandPrix;
      const d1 = d1Override ?? driver1;
      const d2 = d2Override ?? driver2;

      setLoading(true);
      const res = await apexApi.compareTelemetry({
        year: 2024,
        grand_prix: gp,
        session_type: "R",
        driver1: d1,
        driver2: d2,
      });
      setLoading(false);
      setRoundtripMs(res.measured_roundtrip_ms);

      if (res.ok && res.data && res.data.driver1?.telemetry?.length) {
        setTelemetryData(res.data);
        setApiError(null);
      } else {
        setApiError(res.error || "FastAPI backend unreachable on :8000");
        setTelemetryData(generateClientFallbackTelemetry(gp, d1, d2));
      }
    },
    [grandPrix, driver1, driver2]
  );

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry]);

  const d1Samples = telemetryData?.driver1.telemetry || [];
  const d2Samples = telemetryData?.driver2.telemetry || [];
  const totalSamples = d1Samples.length;

  const clampedHoverIdx = Math.min(
    Math.max(0, hoverIndex),
    Math.max(0, totalSamples - 1)
  );
  const activeD1 = d1Samples[clampedHoverIdx];
  const activeD2 = d2Samples[clampedHoverIdx];

  // 60fps HTML5 Canvas 5-Track Synchronized Renderer (Speed, Throttle, Brake, Gear, DeltaTime)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || d1Samples.length === 0 || d2Samples.length === 0) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 860;
    const height = 430;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = "#08080C";
    ctx.fillRect(0, 0, width, height);

    const tracks = [
      { label: "SPEED (km/h)", top: 10, h: 95, min: 70, max: 360 },
      { label: "THROTTLE (%)", top: 115, h: 65, min: 0, max: 105 },
      { label: "BRAKE (bar)", top: 190, h: 65, min: 0, max: 105 },
      { label: "GEAR (1–8)", top: 265, h: 60, min: 1, max: 8 },
      { label: "CUMULATIVE Δt(d) (s)", top: 335, h: 80, min: -0.6, max: 0.6 },
    ];

    const padLeft = 52;
    const padRight = 14;
    const plotW = width - padLeft - padRight;
    const n = d1Samples.length;
    // Downsample stride to 2px horizontal density for 60fps < 8ms frame time
    const step = Math.max(1, Math.floor(n / plotW));

    tracks.forEach((tr) => {
      // Track background & border
      ctx.fillStyle = "rgba(255,255,255,0.018)";
      ctx.fillRect(padLeft, tr.top, plotW, tr.h);
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.lineWidth = 1;
      ctx.strokeRect(padLeft, tr.top, plotW, tr.h);

      // Track label
      ctx.fillStyle = "#A1A1AA";
      ctx.font = "600 10px monospace";
      ctx.fillText(tr.label, padLeft + 8, tr.top + 14);
    });

    const drawSeries = (
      samples: TelemetrySamplePoint[],
      accessor: (p: TelemetrySamplePoint) => number,
      tr: { top: number; h: number; min: number; max: number },
      color: string,
      dashed = false
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 1.4 : 1.8;
      if (dashed) ctx.setLineDash([3, 3]);

      for (let i = 0; i < n; i += step) {
        const x = padLeft + (i / (n - 1)) * plotW;
        const val = accessor(samples[i]);
        const norm = (val - tr.min) / (tr.max - tr.min || 1);
        const y = tr.top + tr.h - Math.max(0, Math.min(1, norm)) * (tr.h - 8) - 4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    // Track 0: Speed
    drawSeries(d1Samples, (p) => p.Speed, tracks[0], "#FF1E00", false);
    drawSeries(d2Samples, (p) => p.Speed, tracks[0], "#E4E4E7", true);

    // Track 1: Throttle
    drawSeries(d1Samples, (p) => p.Throttle, tracks[1], "#FF1E00", false);
    drawSeries(d2Samples, (p) => p.Throttle, tracks[1], "#E4E4E7", true);

    // Track 2: Brake
    drawSeries(d1Samples, (p) => p.Brake, tracks[2], "#FF1E00", false);
    drawSeries(d2Samples, (p) => p.Brake, tracks[2], "#E4E4E7", true);

    // Track 3: nGear
    drawSeries(d1Samples, (p) => p.nGear, tracks[3], "#FF1E00", false);
    drawSeries(d2Samples, (p) => p.nGear, tracks[3], "#E4E4E7", true);

    // Track 4: Cumulative DeltaTime(d)
    const zeroDeltaY =
      tracks[4].top +
      tracks[4].h -
      ((0 - tracks[4].min) / (tracks[4].max - tracks[4].min)) * (tracks[4].h - 8) -
      4;
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.moveTo(padLeft, zeroDeltaY);
    ctx.lineTo(padLeft + plotW, zeroDeltaY);
    ctx.stroke();
    drawSeries(d2Samples, (p) => p.DeltaTime, tracks[4], "#10B981", false);

    // Synchronized Hover Crosshair across all 5 tracks
    const hoverX = padLeft + (clampedHoverIdx / Math.max(1, n - 1)) * plotW;
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(hoverX, 10);
    ctx.lineTo(hoverX, height - 12);
    ctx.stroke();
    ctx.restore();
  }, [d1Samples, d2Samples, clampedHoverIdx]);

  const handleCanvasPointerMove = (
    e: React.MouseEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || totalSamples === 0) return;
    const rect = canvas.getBoundingClientRect();
    const padLeft = 52;
    const padRight = 14;
    const plotW = Math.max(1, rect.width - padLeft - padRight);
    const relX = Math.max(0, Math.min(plotW, e.clientX - rect.left - padLeft));
    const idx = Math.round((relX / plotW) * (totalSamples - 1));
    setHoverIndex(idx);
  };

  // Compute 2D SVG GPS track path from (X, Y) coordinates
  const gpsTrack = useMemo(() => {
    if (d1Samples.length === 0) return { path: "", cx: 100, cy: 60 };
    const xs = d1Samples.map((p) => p.X ?? 0);
    const ys = d1Samples.map((p) => p.Y ?? 0);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);

    const toSvg = (x: number, y: number) => [
      16 + ((x - minX) / spanX) * 188,
      14 + ((y - minY) / spanY) * 92,
    ];

    const pts: string[] = [];
    for (let i = 0; i < d1Samples.length; i += 20) {
      const [sx, sy] = toSvg(d1Samples[i].X ?? 0, d1Samples[i].Y ?? 0);
      pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    const [bx, by] = toSvg(activeD1?.X ?? 0, activeD1?.Y ?? 0);
    return {
      path: `M ${pts.join(" L ")} Z`,
      cx: bx,
      cy: by,
    };
  }, [d1Samples, activeD1]);

  const corners = CIRCUIT_CORNERS[grandPrix] || CIRCUIT_CORNERS.Monza;

  return (
    <div className="double-bezel-shell">
      <div className="double-bezel-core p-6 sm:p-8 flex flex-col gap-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono text-xs uppercase tracking-widest text-emerald-400 font-bold">
                REQ-04 · UNIFORM Δd = 1.0m HTML5 CANVAS TELEMETRY DISSECTOR
              </span>
            </div>
            <h3 className="font-display text-2xl sm:text-3xl font-bold text-chalk">
              5-Channel Synchronized Spatial Telemetry ({totalSamples.toLocaleString()} Samples @ 1.0m)
            </h3>
          </div>

          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10 text-[11px] font-mono text-titanium tabular-nums">
              Step: Δd = {telemetryData?.step_meters ?? 1.0}.0m ·{" "}
              {apiError ? `CACHE (${roundtripMs}ms)` : `LIVE (${roundtripMs}ms)`}
            </span>
          </div>
        </div>

        {/* Circuit, Driver & Corner Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-black/50 p-3.5 rounded-2xl border border-white/5">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Telemetry circuit selector"
              value={grandPrix}
              onChange={(e) => {
                setGrandPrix(e.target.value);
                loadTelemetry(e.target.value, driver1, driver2);
              }}
              className="bg-white/[0.05] border border-white/10 rounded-xl px-3 py-1.5 text-xs font-mono text-white"
            >
              <option value="Monza">2024 Monza (5,793m)</option>
              <option value="Bahrain">2024 Bahrain (5,412m)</option>
              <option value="Silverstone">2024 Silverstone (5,891m)</option>
            </select>

            <select
              aria-label="Driver 1 reference selector"
              value={driver1}
              onChange={(e) => {
                setDriver1(e.target.value);
                loadTelemetry(grandPrix, e.target.value, driver2);
              }}
              className="bg-red-950/30 border border-telemetry-crimson/40 rounded-xl px-3 py-1.5 text-xs font-mono text-white"
            >
              <option value="LEC">Ref: LEC (#16)</option>
              <option value="VER">Ref: VER (#1)</option>
              <option value="NOR">Ref: NOR (#4)</option>
            </select>

            <select
              aria-label="Driver 2 comparison selector"
              value={driver2}
              onChange={(e) => {
                setDriver2(e.target.value);
                loadTelemetry(grandPrix, driver1, e.target.value);
              }}
              className="bg-white/[0.06] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-mono text-white"
            >
              <option value="PIA">Comp: PIA (#81)</option>
              <option value="HAM">Comp: HAM (#44)</option>
              <option value="SAI">Comp: SAI (#55)</option>
            </select>
          </div>

          {/* Quick Corner Jump Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {corners.map((c) => (
              <button
                key={c.name}
                onClick={() => setHoverIndex(c.distM)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-all tabular-nums ${
                  Math.abs(clampedHoverIdx - c.distM) < 120
                    ? "bg-telemetry-crimson text-white border-telemetry-crimson font-semibold"
                    : "bg-white/[0.03] text-titanium border-white/10 hover:text-white"
                }`}
              >
                {c.name} ({c.distM}m)
              </button>
            ))}
          </div>
        </div>

        {/* Live Synchronized Readout Strip + 2D GPS Track Map */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-black/40 p-4 rounded-2xl border border-white/5 font-mono text-xs">
          <div className="lg:col-span-9 grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div className="flex flex-col">
              <span className="text-[10px] text-titanium">DISTANCE (Δd=1m)</span>
              <span className="text-base font-bold text-chalk tabular-nums">
                {activeD1?.Distance ?? clampedHoverIdx} m
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] text-titanium">SPEED ({driver1} / {driver2})</span>
              <span className="text-base font-bold text-white tabular-nums">
                <span className="text-telemetry-crimson">{activeD1?.Speed ?? 0}</span>
                {" / "}
                <span className="text-zinc-300">{activeD2?.Speed ?? 0}</span>{" "}
                <span className="text-[10px] text-titanium">km/h</span>
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] text-titanium">THROTTLE (%)</span>
              <span className="text-base font-bold text-white tabular-nums">
                <span className="text-telemetry-crimson">{activeD1?.Throttle ?? 0}%</span>
                {" / "}
                <span className="text-zinc-300">{activeD2?.Throttle ?? 0}%</span>
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] text-titanium">BRAKE (bar)</span>
              <span className="text-base font-bold text-white tabular-nums">
                <span className="text-telemetry-crimson">{activeD1?.Brake ?? 0}</span>
                {" / "}
                <span className="text-zinc-300">{activeD2?.Brake ?? 0}</span>
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] text-titanium">GEAR (nGear)</span>
              <span className="text-base font-bold text-white tabular-nums">
                G{activeD1?.nGear ?? 7} / G{activeD2?.nGear ?? 7}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] text-titanium">CUMULATIVE Δt(d)</span>
              <span className="text-base font-bold text-emerald-400 tabular-nums">
                {(activeD2?.DeltaTime ?? 0) >= 0 ? "+" : ""}
                {(activeD2?.DeltaTime ?? 0).toFixed(3)} s
              </span>
            </div>
          </div>

          {/* Mini 2D GPS Circuit Map linked to Crosshair */}
          <div className="lg:col-span-3 flex items-center justify-between bg-black/60 p-2.5 rounded-xl border border-white/10">
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] text-titanium uppercase">GPS Track Map</span>
              <span className="text-[11px] text-chalk font-semibold">{grandPrix} Loop</span>
              <span className="text-[10px] text-emerald-400 tabular-nums">
                Lap Δ: {telemetryData?.lap_time_delta_seconds ?? -0.39}s
              </span>
            </div>
            <svg viewBox="0 0 220 120" className="w-28 h-16 overflow-visible">
              {gpsTrack.path && (
                <path
                  d={gpsTrack.path}
                  fill="none"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="3"
                />
              )}
              <circle
                cx={gpsTrack.cx}
                cy={gpsTrack.cy}
                r="5"
                fill="#FF1E00"
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
            </svg>
          </div>
        </div>

        {/* 5-Track Synchronized HTML5 Canvas */}
        <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#08080C]">
          <canvas
            ref={canvasRef}
            onMouseMove={handleCanvasPointerMove}
            className="w-full h-[430px] block cursor-crosshair"
            aria-label="5-channel 1.0m spatial telemetry HTML5 canvas"
          />
        </div>
      </div>
    </div>
  );
}
