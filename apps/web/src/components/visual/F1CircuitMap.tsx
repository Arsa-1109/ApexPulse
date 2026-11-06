"use client";

import React, { useMemo } from "react";
import { CircuitMetadata } from "@/lib/circuits";

export interface F1CircuitMapProps {
  circuit: CircuitMetadata;
  activeCornerIdx?: number;
  onSelectCorner?: (idx: number) => void;
  cursorPoint?: { x: number; y: number } | null;
  compact?: boolean;
  className?: string;
}

function parseSvgPoints(svgPath: string): Array<{ x: number; y: number }> {
  const regex = /([ML])\s*([-0-9.]+)[,\s]+([-0-9.]+)/gi;
  const pts: Array<{ x: number; y: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(svgPath)) !== null) {
    pts.push({
      x: parseFloat(match[2]),
      y: parseFloat(match[3]),
    });
  }
  return pts;
}

export function F1CircuitMap({
  circuit,
  activeCornerIdx = 0,
  onSelectCorner,
  cursorPoint,
  compact = false,
  className = "",
}: F1CircuitMapProps) {
  const geo = useMemo(() => {
    const pts = parseSvgPoints(circuit.svgPath);
    if (pts.length < 10) {
      return {
        center: { x: 280, y: 160 },
        s1Len: 333,
        s2Len: 333,
        s3Len: 334,
        s1Mid: { x: 180, y: 90 },
        s2Mid: { x: 350, y: 90 },
        s3Mid: { x: 280, y: 250 },
        drsSubPath: "",
        drsDetPt: { x: 180, y: 220 },
        speedTrapPt: { x: 420, y: 180 },
        sfTangentAngle: 0,
      };
    }

    const cx = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
    const cy = pts.reduce((acc, p) => acc + p.y, 0) / pts.length;

    const s1Ratio = circuit.sectors[0]
      ? Math.min(0.45, Math.max(0.24, circuit.sectors[0].distM / circuit.lengthM))
      : 0.333;
    const s2EndRatio = circuit.sectors[1]
      ? Math.min(0.78, Math.max(s1Ratio + 0.22, circuit.sectors[1].distM / circuit.lengthM))
      : 0.666;

    const s1Len = Math.round(s1Ratio * 1000);
    const s2Len = Math.round((s2EndRatio - s1Ratio) * 1000);
    const s3Len = Math.max(100, 1000 - s1Len - s2Len);

    const ptAtRatio = (r: number) => {
      const idx = Math.min(pts.length - 1, Math.max(0, Math.floor(r * pts.length)));
      return pts[idx];
    };

    const s1Mid = ptAtRatio(s1Ratio * 0.52);
    const s2Mid = ptAtRatio(s1Ratio + (s2EndRatio - s1Ratio) * 0.5);
    const s3Mid = ptAtRatio(s2EndRatio + (1 - s2EndRatio) * 0.5);

    // Build parallel green dashed DRS zone along a straight segment (~55% to 72% of lap)
    const drsStartIdx = Math.floor(pts.length * 0.56);
    const drsEndIdx = Math.min(pts.length - 1, Math.floor(pts.length * 0.72));
    const drsSlice = pts.slice(drsStartIdx, drsEndIdx + 1);
    const drsOffsetPts = drsSlice.map((p, i) => {
      const next = drsSlice[Math.min(drsSlice.length - 1, i + 1)];
      const prev = drsSlice[Math.max(0, i - 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      let nx = -dy / len;
      let ny = dx / len;
      // Push outward from track center
      if ((p.x - cx) * nx + (p.y - cy) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      return { x: p.x + nx * 13, y: p.y + ny * 13 };
    });
    const drsSubPath =
      drsOffsetPts.length > 1
        ? drsOffsetPts
            .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
            .join(" ")
        : "";

    const drsDetPt = ptAtRatio(0.53);
    const speedTrapPt = ptAtRatio(0.86);

    const p0 = pts[0];
    const p1 = pts[Math.min(pts.length - 1, 4)];
    const sfTangentAngle = (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI;

    return {
      center: { x: cx, y: cy },
      s1Len,
      s2Len,
      s3Len,
      s1Mid,
      s2Mid,
      s3Mid,
      drsSubPath,
      drsDetPt,
      speedTrapPt,
      sfTangentAngle,
    };
  }, [circuit]);

  return (
    <div className={`relative flex flex-col gap-2.5 ${className}`}>
      {/* F1.com Sector & Telemetry Legend Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-bold text-ink">
            <span className="h-2.5 w-4 rounded-xs bg-[#E10600]" />
            SECTOR 1
          </span>
          <span className="inline-flex items-center gap-1.5 font-bold text-ink">
            <span className="h-2.5 w-4 rounded-xs bg-[#00C3FF]" />
            SECTOR 2
          </span>
          <span className="inline-flex items-center gap-1.5 font-bold text-ink">
            <span className="h-2.5 w-4 rounded-xs bg-[#F5C400]" />
            SECTOR 3
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#18C93E]">
            <span className="h-2 w-3.5 border-b-2 border-dashed border-[#18C93E]" />
            DRS ZONE ({circuit.drsZones})
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#FF00D4]">
            <span className="size-2 rounded-full bg-[#FF00D4]" />
            SPEED TRAP
          </span>
        </div>
        <span className="text-muted">
          Click turn badge (01–{String(circuit.corners.length).padStart(2, "0")})
        </span>
      </div>

      {/* Main Broadcast SVG Stage */}
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden rounded-2xl border border-hairline bg-[#0B0B10] ${
          compact ? "h-64 sm:h-72" : "h-72 sm:h-88"
        }`}
      >
        <svg
          viewBox="-24 -18 608 356"
          className="h-full w-full max-w-3xl select-none"
          role="img"
          aria-label={`Official F1 3-Sector broadcast circuit map of ${circuit.officialName}`}
        >
          {/* 1. Outer Subtle Kerb / Casing */}
          <path
            d={circuit.svgPath}
            fill="none"
            stroke="#2E2E3A"
            strokeWidth="20"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 2. Thick Dark Asphalt Track Bed (#15151E) */}
          <path
            d={circuit.svgPath}
            fill="none"
            stroke="#15151E"
            strokeWidth="15"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 3. Parallel Green Dashed DRS Zone Line */}
          {geo.drsSubPath && (
            <path
              d={geo.drsSubPath}
              fill="none"
              stroke="#18C93E"
              strokeWidth="3.5"
              strokeDasharray="3 3.5"
              strokeLinecap="butt"
            />
          )}

          {/* 4. Discrete 3-Sector Colored Racing Line (S1 Red, S2 Cyan, S3 Yellow) */}
          {/* Sector 1: Red #E10600 */}
          <path
            d={circuit.svgPath}
            pathLength={1000}
            fill="none"
            stroke="#E10600"
            strokeWidth="4.2"
            strokeDasharray={`${geo.s1Len} 1000`}
            strokeDashoffset={0}
            strokeLinecap="butt"
            strokeLinejoin="round"
          />
          {/* Sector 2: Cyan #00C3FF */}
          <path
            d={circuit.svgPath}
            pathLength={1000}
            fill="none"
            stroke="#00C3FF"
            strokeWidth="4.2"
            strokeDasharray={`${geo.s2Len} 1000`}
            strokeDashoffset={-geo.s1Len}
            strokeLinecap="butt"
            strokeLinejoin="round"
          />
          {/* Sector 3: Yellow #F5C400 */}
          <path
            d={circuit.svgPath}
            pathLength={1000}
            fill="none"
            stroke="#F5C400"
            strokeWidth="4.2"
            strokeDasharray={`${geo.s3Len} 1000`}
            strokeDashoffset={-(geo.s1Len + geo.s2Len)}
            strokeLinecap="butt"
            strokeLinejoin="round"
          />

          {/* 5. Sector Boundary Split Ticks */}
          {circuit.sectors.map((sec) => (
            <g key={sec.label}>
              <circle
                cx={sec.x}
                cy={sec.y}
                r="4.5"
                fill="#0B0B10"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
            </g>
          ))}

          {/* 6. Inline Sector Callout Pills */}
          {!compact && (
            <>
              <g transform={`translate(${geo.s1Mid.x}, ${geo.s1Mid.y})`}>
                <rect
                  x="-26"
                  y="-7"
                  width="52"
                  height="14"
                  rx="4"
                  fill="#15151E"
                  stroke="#E10600"
                  strokeWidth="1.2"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight="800"
                  fill="#E10600"
                  className="font-mono"
                >
                  SECTOR 1
                </text>
              </g>
              <g transform={`translate(${geo.s2Mid.x}, ${geo.s2Mid.y})`}>
                <rect
                  x="-26"
                  y="-7"
                  width="52"
                  height="14"
                  rx="4"
                  fill="#15151E"
                  stroke="#00C3FF"
                  strokeWidth="1.2"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight="800"
                  fill="#00C3FF"
                  className="font-mono"
                >
                  SECTOR 2
                </text>
              </g>
              <g transform={`translate(${geo.s3Mid.x}, ${geo.s3Mid.y})`}>
                <rect
                  x="-26"
                  y="-7"
                  width="52"
                  height="14"
                  rx="4"
                  fill="#15151E"
                  stroke="#F5C400"
                  strokeWidth="1.2"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight="800"
                  fill="#F5C400"
                  className="font-mono"
                >
                  SECTOR 3
                </text>
              </g>
            </>
          )}

          {/* 7. DRS Detection Marker (Green Dot + Badge) */}
          <g>
            <circle
              cx={geo.drsDetPt.x}
              cy={geo.drsDetPt.y}
              r="5.5"
              fill="#18C93E"
              stroke="#0B0B10"
              strokeWidth="1.8"
            />
            {!compact && (
              <g
                transform={`translate(${
                  geo.drsDetPt.x + (geo.drsDetPt.x > geo.center.x ? 38 : -38)
                }, ${geo.drsDetPt.y - 18})`}
              >
                <rect
                  x="-32"
                  y="-9"
                  width="64"
                  height="18"
                  rx="4"
                  fill="#18C93E"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="7"
                  fontWeight="800"
                  fill="#FFFFFF"
                  className="font-mono"
                >
                  DRS ZONE
                </text>
              </g>
            )}
          </g>

          {/* 8. Speed Trap Marker (Magenta Dot + Badge) */}
          <g>
            <circle
              cx={geo.speedTrapPt.x}
              cy={geo.speedTrapPt.y}
              r="5.5"
              fill="#FF00D4"
              stroke="#0B0B10"
              strokeWidth="1.8"
            />
            {!compact && (
              <g
                transform={`translate(${
                  geo.speedTrapPt.x + (geo.speedTrapPt.x > geo.center.x ? 38 : -38)
                }, ${geo.speedTrapPt.y + 18})`}
              >
                <rect
                  x="-32"
                  y="-9"
                  width="64"
                  height="18"
                  rx="4"
                  fill="#FF00D4"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="7"
                  fontWeight="800"
                  fill="#FFFFFF"
                  className="font-mono"
                >
                  SPEED TRAP
                </text>
              </g>
            )}
          </g>

          {/* 9. Start / Finish Line Checkered Marker & Direction Arrow */}
          <g transform={`translate(${circuit.startFinish.x}, ${circuit.startFinish.y})`}>
            <rect
              x="-8"
              y="-8"
              width="16"
              height="16"
              rx="3"
              fill="#FFFFFF"
              stroke="#0B0B10"
              strokeWidth="1.5"
            />
            <rect x="-8" y="-8" width="8" height="8" fill="#15151E" />
            <rect x="0" y="0" width="8" height="8" fill="#15151E" />
            <text
              x="0"
              y="-13"
              textAnchor="middle"
              fontSize="8"
              fontWeight="800"
              fill="#FFFFFF"
              className="font-mono"
            >
              S/F
            </text>
          </g>

          {/* 10. Zero-Padded Dark Circular Corner Badges Offset From Apexes */}
          {circuit.corners.map((c, idx) => {
            const isSelected = idx === activeCornerIdx;
            const rawNum = c.short.replace(/[^0-9]/g, "") || String(idx + 1);
            const paddedNum = rawNum.padStart(2, "0");

            // Compute radial outward vector from track center so badge sits neatly off the racing line
            const vx = c.x - geo.center.x;
            const vy = c.y - geo.center.y;
            const vLen = Math.hypot(vx, vy) || 1;
            const offsetDist = 18;
            const bx = Math.min(556, Math.max(4, c.x + (vx / vLen) * offsetDist));
            const by = Math.min(318, Math.max(4, c.y + (vy / vLen) * offsetDist));

            return (
              <g
                key={c.name}
                role={onSelectCorner ? "button" : undefined}
                tabIndex={onSelectCorner ? 0 : undefined}
                onClick={() => onSelectCorner?.(idx)}
                onKeyDown={(e) => {
                  if (onSelectCorner && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onSelectCorner(idx);
                  }
                }}
                className={onSelectCorner ? "cursor-pointer" : ""}
              >
                {/* Leader pin from apex to badge */}
                <line
                  x1={c.x}
                  y1={c.y}
                  x2={bx}
                  y2={by}
                  stroke={isSelected ? "#E10600" : "#525264"}
                  strokeWidth="1.2"
                />
                {/* Small apex dot on track */}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r="2.8"
                  fill={isSelected ? "#E10600" : "#FFFFFF"}
                />
                {/* Dark circular badge */}
                <circle
                  cx={bx}
                  cy={by}
                  r={isSelected ? "11.5" : "9.5"}
                  fill={isSelected ? "#E10600" : "#15151E"}
                  stroke={isSelected ? "#FFFFFF" : "#3F3F50"}
                  strokeWidth={isSelected ? "2" : "1.5"}
                />
                <text
                  x={bx}
                  y={by + 3.2}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="800"
                  fill="#FFFFFF"
                  className="font-mono"
                >
                  {paddedNum}
                </text>
              </g>
            );
          })}

          {/* 11. Live Telemetry Cursor Dot (if scrubbing on /telemetry) */}
          {cursorPoint && (
            <g>
              <circle
                cx={cursorPoint.x}
                cy={cursorPoint.y}
                r="11"
                fill="#E10600"
                fillOpacity="0.28"
              />
              <circle
                cx={cursorPoint.x}
                cy={cursorPoint.y}
                r="6"
                fill="#E10600"
                stroke="#FFFFFF"
                strokeWidth="2.2"
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
