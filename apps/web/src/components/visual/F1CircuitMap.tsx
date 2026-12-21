"use client";

import React, { useMemo } from "react";
import { CircuitMetadata } from "@/lib/circuit-meta";

export type CircuitMapMode = "sectors" | "dominance" | "speed";

export interface MicroSectorDominance {
  leader: "d1" | "d2";
  speedKmh?: number;
}

export interface F1CircuitMapProps {
  circuit: CircuitMetadata;
  activeCornerIdx?: number;
  onSelectCorner?: (idx: number) => void;
  cursorPoint?: { x: number; y: number } | null;
  ghost1Ref?: React.Ref<SVGGElement>;
  ghost2Ref?: React.Ref<SVGGElement>;
  compact?: boolean;
  className?: string;
  mapMode?: CircuitMapMode;
  onMapModeChange?: (mode: CircuitMapMode) => void;
  microSectors?: MicroSectorDominance[];
  driver1Code?: string;
  driver2Code?: string;
}

interface Point2D {
  x: number;
  y: number;
}

interface OccupiedBox {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

const VIEWBOX_MIN_X = -24;
const VIEWBOX_MIN_Y = -18;
const VIEWBOX_MAX_X = 584; // -24 + 608
const VIEWBOX_MAX_Y = 338; // -18 + 356

function parseSvgPoints(svgPath: string): Point2D[] {
  const regex = /([ML])\s*([-0-9.]+)[,\s]+([-0-9.]+)/gi;
  const pts: Point2D[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(svgPath)) !== null) {
    pts.push({
      x: parseFloat(match[2]),
      y: parseFloat(match[3]),
    });
  }
  return pts;
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= 2 * Math.PI;
  while (out < -Math.PI) out += 2 * Math.PI;
  return out;
}

function buildArcLoop(rawPts: Point2D[]) {
  const pts = [...rawPts];
  while (pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) < 0.5) {
      pts.pop();
    } else {
      break;
    }
  }
  const n = pts.length;
  const cumLen = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    cumLen[i + 1] = cumLen[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const totalArcLen = cumLen[n] || 1;

  const pointAtArc = (s: number): Point2D => {
    const wrapped = ((s % totalArcLen) + totalArcLen) % totalArcLen;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cumLen[mid] <= wrapped) lo = mid;
      else hi = mid - 1;
    }
    const segLen = cumLen[lo + 1] - cumLen[lo];
    const t = segLen > 1e-6 ? (wrapped - cumLen[lo]) / segLen : 0;
    const a = pts[lo];
    const b = pts[(lo + 1) % n];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    };
  };

  return { pts, totalArcLen, pointAtArc };
}

function clampToViewBox(x: number, y: number, halfW: number, halfH: number, pad = 4): Point2D {
  return {
    x: Math.min(VIEWBOX_MAX_X - halfW - pad, Math.max(VIEWBOX_MIN_X + halfW + pad, x)),
    y: Math.min(VIEWBOX_MAX_Y - halfH - pad, Math.max(VIEWBOX_MIN_Y + halfH + pad, y)),
  };
}

function boxesOverlap(a: OccupiedBox, b: OccupiedBox, gap = 3): boolean {
  return (
    Math.abs(a.x - b.x) < a.halfW + b.halfW + gap &&
    Math.abs(a.y - b.y) < a.halfH + b.halfH + gap
  );
}

function placeNonOverlapping(
  anchor: Point2D,
  normal: Point2D,
  tangent: Point2D,
  halfW: number,
  halfH: number,
  occupied: OccupiedBox[],
  trackSamples: Point2D[]
): Point2D {
  const offsets: Array<[number, number]> = [
    [normal.x * 22, normal.y * 22],
    [normal.x * 28 + tangent.x * 16, normal.y * 28 + tangent.y * 16],
    [normal.x * 28 - tangent.x * 16, normal.y * 28 - tangent.y * 16],
    [-normal.x * 22, -normal.y * 22],
    [-normal.x * 28 + tangent.x * 16, -normal.y * 28 + tangent.y * 16],
    [-normal.x * 28 - tangent.x * 16, -normal.y * 28 - tangent.y * 16],
    [normal.x * 38, normal.y * 38],
    [-normal.x * 38, -normal.y * 38],
    [0, -24],
    [0, 24],
    [36, -18],
    [-36, -18],
    [36, 18],
    [-36, 18],
    [normal.x * 48, normal.y * 48],
    [-normal.x * 48, -normal.y * 48],
  ];

  let best = clampToViewBox(anchor.x + offsets[0][0], anchor.y + offsets[0][1], halfW, halfH);
  let bestScore = Infinity;

  for (let idx = 0; idx < offsets.length; idx++) {
    const [dx, dy] = offsets[idx];
    const c = clampToViewBox(anchor.x + dx, anchor.y + dy, halfW, halfH);
    const box: OccupiedBox = { x: c.x, y: c.y, halfW, halfH };
    let penalty = idx * 0.5;

    for (const occ of occupied) {
      if (boxesOverlap(box, occ, 3)) {
        const ox = Math.max(0, box.halfW + occ.halfW + 3 - Math.abs(box.x - occ.x));
        const oy = Math.max(0, box.halfH + occ.halfH + 3 - Math.abs(box.y - occ.y));
        penalty += 500 + ox * oy * 10;
      }
    }

    let minTrackD = Infinity;
    for (let s = 0; s < trackSamples.length; s += 2) {
      const tp = trackSamples[s];
      const d = Math.hypot(c.x - tp.x, c.y - tp.y);
      if (d < minTrackD) minTrackD = d;
    }
    if (minTrackD < 13) {
      penalty += (13 - minTrackD) * 8;
    }

    if (penalty < bestScore) {
      bestScore = penalty;
      best = c;
    }
    if (penalty < 10) break;
  }

  return best;
}

interface ComputedCircuitGeo {
  center: Point2D;
  s1Len: number;
  s2Len: number;
  s3Len: number;
  s1Mid: Point2D;
  s2Mid: Point2D;
  s3Mid: Point2D;
  s1Anchor: Point2D;
  s2Anchor: Point2D;
  s3Anchor: Point2D;
  drsSubPaths: string[];
  drsDetPt: Point2D;
  drsPillPos: Point2D;
  speedTrapPt: Point2D;
  speedTrapPillPos: Point2D;
  sfTangentAngle: number;
  sfLabelPos: Point2D;
  cornerBadges: Point2D[];
  microPaths: string[];
}

// Module-level geometry + collision-label cache keyed by circuit geoId + svg length
const GEO_LAYOUT_CACHE = new Map<string, ComputedCircuitGeo>();

export const F1CircuitMap = React.memo(function F1CircuitMap({
  circuit,
  activeCornerIdx = 0,
  onSelectCorner,
  cursorPoint,
  ghost1Ref,
  ghost2Ref,
  compact = false,
  className = "",
  mapMode = "sectors",
  onMapModeChange,
  microSectors,
  driver1Code,
  driver2Code,
}: F1CircuitMapProps) {
  const geo: ComputedCircuitGeo = useMemo(() => {
    const cacheKey = `${circuit.geoId || circuit.name}:${circuit.svgPath.length}`;
    const hit = circuit.svgPath.length > 0 ? GEO_LAYOUT_CACHE.get(cacheKey) : undefined;
    if (hit) return hit;
    const rawPts = parseSvgPoints(circuit.svgPath);
    if (rawPts.length < 10) {
      return {
        center: { x: 280, y: 160 },
        s1Len: 333,
        s2Len: 333,
        s3Len: 334,
        s1Mid: { x: 180, y: 90 },
        s2Mid: { x: 350, y: 90 },
        s3Mid: { x: 280, y: 250 },
        s1Anchor: { x: 180, y: 90 },
        s2Anchor: { x: 350, y: 90 },
        s3Anchor: { x: 280, y: 250 },
        drsSubPaths: [] as string[],
        drsDetPt: { x: 180, y: 220 },
        drsPillPos: { x: 180, y: 200 },
        speedTrapPt: { x: 420, y: 180 },
        speedTrapPillPos: { x: 420, y: 198 },
        sfTangentAngle: 0,
        sfLabelPos: { x: circuit.startFinish.x, y: circuit.startFinish.y - 16 },
        cornerBadges: circuit.corners.map((c) => ({ x: c.x, y: c.y })),
        microPaths: [] as string[],
      };
    }

    const { pts, totalArcLen, pointAtArc } = buildArcLoop(rawPts);
    const cx = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
    const cy = pts.reduce((acc, p) => acc + p.y, 0) / pts.length;

    // Loop orientation via shoelace signed area (SVG coords: x right, y down)
    let signedArea2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      signedArea2 += a.x * b.y - b.x * a.y;
    }
    const outwardLeft = signedArea2 >= 0 ? 1 : -1;

    const s1Ratio = circuit.sectors[0]
      ? Math.min(0.45, Math.max(0.24, circuit.sectors[0].distM / circuit.lengthM))
      : 0.333;
    const s2EndRatio = circuit.sectors[1]
      ? Math.min(0.78, Math.max(s1Ratio + 0.22, circuit.sectors[1].distM / circuit.lengthM))
      : 0.666;

    const s1Len = Math.round(s1Ratio * 1000);
    const s2Len = Math.round((s2EndRatio - s1Ratio) * 1000);
    const s3Len = Math.max(100, 1000 - s1Len - s2Len);

    // Build 25 contiguous arc-length microPaths along the centerline
    const microPaths: string[] = [];
    const subStepsPerMicro = 10;
    for (let i = 0; i < 25; i++) {
      const sStart = (i / 25) * totalArcLen;
      const sEnd = ((i + 1) / 25) * totalArcLen;
      const segPts: Point2D[] = [];
      for (let k = 0; k <= subStepsPerMicro; k++) {
        segPts.push(pointAtArc(sStart + ((sEnd - sStart) * k) / subStepsPerMicro));
      }
      microPaths.push(
        segPts.map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
      );
    }

    // Uniform arc-length resampling around closed loop (spacing-invariant)
    const M = 280;
    const ds = totalArcLen / M;
    const samples: Point2D[] = new Array(M);
    for (let k = 0; k < M; k++) {
      samples[k] = pointAtArc(k * ds);
    }

    // Local tangent & scale-invariant curvature |dTheta / ds| * totalArcLen (rad/lap)
    const thetas = new Array<number>(M);
    for (let k = 0; k < M; k++) {
      const prev = samples[(k - 1 + M) % M];
      const next = samples[(k + 1) % M];
      thetas[k] = Math.atan2(next.y - prev.y, next.x - prev.x);
    }

    const rawCurv = new Array<number>(M);
    for (let k = 0; k < M; k++) {
      const t1 = thetas[(k - 1 + M) % M];
      const t2 = thetas[(k + 1) % M];
      rawCurv[k] = Math.abs(wrapAngle(t2 - t1)) / (2 / M);
    }
    const normCurvature = new Array<number>(M);
    for (let k = 0; k < M; k++) {
      normCurvature[k] =
        (rawCurv[(k - 1 + M) % M] + 2 * rawCurv[k] + rawCurv[(k + 1) % M]) / 4;
    }

    const straightThreshold = 7.2;
    const isStraight = normCurvature.map((c) => c < straightThreshold);

    // Merge micro-gaps (< 3% of loop) only when collinear (no chicane bridging)
    const maxGap = Math.max(2, Math.floor(M * 0.03));
    const filled = [...isStraight];
    if (!filled.every(Boolean) && filled.some(Boolean)) {
      const firstTrue = filled.indexOf(true);
      let i = firstTrue;
      let scanned = 0;
      while (scanned < M) {
        if (!filled[i % M]) {
          const gapStart = i;
          let count = 0;
          while (count < M && !filled[(gapStart + count) % M]) {
            count++;
          }
          if (count > 0 && count <= maxGap) {
            const pA = samples[(gapStart - 1 + M) % M];
            const pB = samples[(gapStart + count) % M];
            const chordDx = pB.x - pA.x;
            const chordDy = pB.y - pA.y;
            const chordLen = Math.hypot(chordDx, chordDy) || 1;
            const turnAcross = Math.abs(
              wrapAngle(thetas[(gapStart + count) % M] - thetas[(gapStart - 1 + M) % M])
            );
            let maxDev = 0;
            let maxGapCurv = 0;
            for (let g = 0; g < count; g++) {
              const p = samples[(gapStart + g) % M];
              const perp = Math.abs((p.x - pA.x) * chordDy - (p.y - pA.y) * chordDx) / chordLen;
              if (perp > maxDev) maxDev = perp;
              const c = normCurvature[(gapStart + g) % M];
              if (c > maxGapCurv) maxGapCurv = c;
            }
            if (turnAcross < 0.25 && maxDev < 2.0 && maxGapCurv < 13) {
              for (let g = 0; g < count; g++) filled[(gapStart + g) % M] = true;
            }
          }
          i += count;
          scanned += count;
        } else {
          i++;
          scanned++;
        }
      }
    }

    // Extract contiguous closed-loop straight runs (preserving wrap-around across index 0)
    const runs: Array<{ start: number; len: number }> = [];
    if (filled.every(Boolean)) {
      runs.push({ start: 0, len: M });
    } else if (filled.some(Boolean)) {
      const firstFalse = filled.indexOf(false);
      let idx = (firstFalse + 1) % M;
      let visited = 0;
      while (visited < M) {
        if (filled[idx]) {
          const start = idx;
          let len = 0;
          while (visited < M && filled[idx]) {
            len++;
            idx = (idx + 1) % M;
            visited++;
          }
          runs.push({ start, len });
        } else {
          idx = (idx + 1) % M;
          visited++;
        }
      }
    }

    const minRunSteps = Math.max(8, Math.round(M * 0.035));
    const scoredRuns = runs
      .filter((r) => r.len >= minRunSteps)
      .map((r) => {
        const trim = Math.max(1, Math.round(r.len * 0.12));
        const tLen = Math.max(4, r.len - 2 * trim);
        const tStart = (r.start + trim) % M;

        let maxC = 0;
        for (let t = 0; t < tLen; t++) {
          const c = normCurvature[(tStart + t) % M];
          if (c > maxC) maxC = c;
        }
        const pA = samples[tStart];
        const pB = samples[(tStart + tLen - 1) % M];
        const chordLen = Math.hypot(pB.x - pA.x, pB.y - pA.y);
        const arcLen = (r.len - 1) * ds;
        const trimmedArcLen = (tLen - 1) * ds;
        const straightness = chordLen / Math.max(1e-6, trimmedArcLen);

        let containsSF = false;
        for (let k = 0; k < r.len; k++) {
          if ((r.start + k) % M === 0) {
            containsSF = true;
            break;
          }
        }
        const score = arcLen * straightness * straightness * (containsSF ? 1.35 : 1.0);
        return { ...r, tStart, tLen, trimmedArcLen, straightness, maxC, containsSF, score };
      })
      .filter((r) => r.straightness >= 0.96 && r.maxC < 14)
      .sort((a, b) => b.score - a.score);

    const targetZones = Math.min(3, Math.max(1, circuit.drsZones));
    const pickedZones = scoredRuns.slice(0, targetZones);

    // Outward tangent/normal helper over +/-20px arc-length window
    const halfTanPxSteps = Math.max(2, Math.round(20 / ds));
    const tangentNormalAtSample = (k: number) => {
      const pPrev = samples[(k - halfTanPxSteps + M) % M];
      const pNext = samples[(k + halfTanPxSteps) % M];
      const dx = pNext.x - pPrev.x;
      const dy = pNext.y - pPrev.y;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      const nx = outwardLeft > 0 ? ty : -ty;
      const ny = outwardLeft > 0 ? -tx : tx;
      return { t: { x: tx, y: ty }, n: { x: nx, y: ny } };
    };

    // Offset parallel Straight Mode / DRS paths cleanly outside the track casing
    const OFFSET_DIST = 13.5;
    const isNearZone = (k: number, start: number, len: number, margin: number) => {
      for (let d = -margin; d < len + margin; d++) {
        if (((start + d) % M + M) % M === k) return true;
      }
      return false;
    };

    const drsSubPaths = pickedZones.map((zone) => {
      const rawNormals: Point2D[] = [];
      for (let t = 0; t < zone.tLen; t++) {
        rawNormals.push(tangentNormalAtSample((zone.tStart + t) % M).n);
      }
      const smoothNormals = rawNormals.map((_, idx) => {
        let sx = 0;
        let sy = 0;
        for (let w = -2; w <= 2; w++) {
          const j = Math.min(rawNormals.length - 1, Math.max(0, idx + w));
          sx += rawNormals[j].x;
          sy += rawNormals[j].y;
        }
        const sl = Math.hypot(sx, sy) || 1;
        return { x: sx / sl, y: sy / sl };
      });

      const minClearanceForSide = (sign: number) => {
        let minClear = Infinity;
        for (let t = 0; t < zone.tLen; t++) {
          const base = samples[(zone.tStart + t) % M];
          const n = smoothNormals[t];
          const ox = base.x + sign * n.x * OFFSET_DIST;
          const oy = base.y + sign * n.y * OFFSET_DIST;
          for (let j = 0; j < M; j++) {
            if (isNearZone(j, zone.tStart, zone.tLen, 8)) continue;
            const d = Math.hypot(ox - samples[j].x, oy - samples[j].y);
            if (d < minClear) minClear = d;
          }
        }
        return minClear;
      };

      const clearPos = minClearanceForSide(1);
      const clearNeg = minClearanceForSide(-1);
      const sideSign = clearPos < 14 && clearNeg > clearPos + 1.5 ? -1 : 1;

      const offsetPts = smoothNormals.map((n, t) => {
        const base = samples[(zone.tStart + t) % M];
        return {
          x: base.x + sideSign * n.x * OFFSET_DIST,
          y: base.y + sideSign * n.y * OFFSET_DIST,
        };
      });
      return offsetPts
        .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ");
    });

    const primaryZone = pickedZones[0] ?? null;
    const longestZone =
      pickedZones.length > 0
        ? pickedZones.reduce(
            (best, z) => (z.trimmedArcLen > best.trimmedArcLen ? z : best),
            pickedZones[0]
          )
        : null;

    // Precompute corner badge positions and register occupied bounding boxes
    const occupied: OccupiedBox[] = [];
    const cornerBadges = circuit.corners.map((c) => {
      const vx = c.x - cx;
      const vy = c.y - cy;
      const vLen = Math.hypot(vx, vy) || 1;
      const bx = Math.min(556, Math.max(4, c.x + (vx / vLen) * 18));
      const by = Math.min(318, Math.max(4, c.y + (vy / vLen) * 18));
      occupied.push({ x: bx, y: by, halfW: 11, halfH: 11 });
      return { x: bx, y: by };
    });
    occupied.push({
      x: circuit.startFinish.x,
      y: circuit.startFinish.y,
      halfW: 11,
      halfH: 11,
    });

    // S/F tangent angle & non-overlapping S/F badge
    const sfPrev = pointAtArc(-6);
    const sfNext = pointAtArc(6);
    const sfTangentAngle = (Math.atan2(sfNext.y - sfPrev.y, sfNext.x - sfPrev.x) * 180) / Math.PI;
    const sfTN = tangentNormalAtSample(0);
    const sfLabelPos = placeNonOverlapping(
      circuit.startFinish,
      sfTN.n,
      sfTN.t,
      14,
      7,
      occupied,
      samples
    );
    occupied.push({ x: sfLabelPos.x, y: sfLabelPos.y, halfW: 14, halfH: 7 });

    // Sector callout pills along arc-length midpoints avoiding collisions
    const s1AnchorIdx = Math.round(s1Ratio * 0.52 * M) % M;
    const s2AnchorIdx = Math.round((s1Ratio + (s2EndRatio - s1Ratio) * 0.5) * M) % M;
    const s3AnchorIdx = Math.round((s2EndRatio + (1 - s2EndRatio) * 0.5) * M) % M;

    const s1Anchor = samples[s1AnchorIdx];
    const s1TN = tangentNormalAtSample(s1AnchorIdx);
    const s1Mid = placeNonOverlapping(s1Anchor, s1TN.n, s1TN.t, 27, 7.5, occupied, samples);
    occupied.push({ x: s1Mid.x, y: s1Mid.y, halfW: 27, halfH: 7.5 });

    const s2Anchor = samples[s2AnchorIdx];
    const s2TN = tangentNormalAtSample(s2AnchorIdx);
    const s2Mid = placeNonOverlapping(s2Anchor, s2TN.n, s2TN.t, 27, 7.5, occupied, samples);
    occupied.push({ x: s2Mid.x, y: s2Mid.y, halfW: 27, halfH: 7.5 });

    const s3Anchor = samples[s3AnchorIdx];
    const s3TN = tangentNormalAtSample(s3AnchorIdx);
    const s3Mid = placeNonOverlapping(s3Anchor, s3TN.n, s3TN.t, 27, 7.5, occupied, samples);
    occupied.push({ x: s3Mid.x, y: s3Mid.y, halfW: 27, halfH: 7.5 });

    // Primary Straight Mode / DRS detection dot & pill near entry of primary straightaway
    const drsEntryOffset = primaryZone
      ? Math.min(primaryZone.tLen - 1, Math.max(0, Math.round(primaryZone.tLen * 0.08)))
      : 0;
    const drsIdx = primaryZone ? (primaryZone.tStart + drsEntryOffset) % M : Math.round(M * 0.05);
    const drsDetPt = samples[drsIdx];
    const drsTN = tangentNormalAtSample(drsIdx);
    const drsPillPos = placeNonOverlapping(drsDetPt, drsTN.n, drsTN.t, 48, 8.5, occupied, samples);
    occupied.push({ x: drsPillPos.x, y: drsPillPos.y, halfW: 48, halfH: 8.5 });

    // Speed trap dot & pill at ~88% of the single longest straightaway before braking zone
    const trapOffset = longestZone
      ? Math.min(longestZone.tLen - 1, Math.max(0, Math.round(longestZone.tLen * 0.88)))
      : 0;
    const trapIdx = longestZone ? (longestZone.tStart + trapOffset) % M : Math.round(M * 0.88);
    const speedTrapPt = samples[trapIdx];
    const trapTN = tangentNormalAtSample(trapIdx);
    const speedTrapPillPos = placeNonOverlapping(
      speedTrapPt,
      trapTN.n,
      trapTN.t,
      34,
      8.5,
      occupied,
      samples
    );

    const computed = {
      center: { x: cx, y: cy },
      s1Len,
      s2Len,
      s3Len,
      s1Mid,
      s2Mid,
      s3Mid,
      s1Anchor,
      s2Anchor,
      s3Anchor,
      drsSubPaths,
      drsDetPt,
      drsPillPos,
      speedTrapPt,
      speedTrapPillPos,
      sfTangentAngle,
      sfLabelPos,
      cornerBadges,
      microPaths,
    };
    if (circuit.svgPath.length > 0) {
      GEO_LAYOUT_CACHE.set(cacheKey, computed);
    }
    return computed;
  }, [circuit]);

  return (
    <div className={`relative flex flex-col gap-2.5 ${className}`}>
      {/* Mode Switcher (when onMapModeChange provided) */}
      {onMapModeChange && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div
            role="radiogroup"
            aria-label="Circuit map display mode"
            className="flex items-center gap-1 rounded-full border border-hairline bg-well p-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mapMode === "sectors"}
              onClick={() => onMapModeChange("sectors")}
              className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                mapMode === "sectors"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-ink"
              }`}
            >
              3-Sector Broadcast
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mapMode === "dominance"}
              onClick={() => onMapModeChange("dominance")}
              className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                mapMode === "dominance"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-ink"
              }`}
            >
              Driver Dominance
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mapMode === "speed"}
              onClick={() => onMapModeChange("speed")}
              className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                mapMode === "speed"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-ink"
              }`}
            >
              Speed Heatmap
            </button>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-muted">
            Click turn badge (01–{String(circuit.corners.length).padStart(2, "0")})
          </span>
        </div>
      )}

      {/* Dynamic Map Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px] tabular-nums">
        {mapMode === "dominance" ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#FF1E00]" />
              {driver1Code || "DRIVER 1"} DOMINANCE
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#38BDF8]" />
              {driver2Code || "DRIVER 2"} DOMINANCE
            </span>
            <span className="text-muted">(25 micro-sectors evaluated)</span>
          </div>
        ) : mapMode === "speed" ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#F59E0B]" />
              &lt; 150 km/h (Slow Corner)
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#10B981]" />
              150–280 km/h (Medium)
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#EC4899]" />
              280+ km/h (Straight)
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#E10600]" />
              SECTOR 1
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#00C3FF]" />
              SECTOR 2
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <span className="h-2.5 w-4 rounded-sm bg-[#F5C400]" />
              SECTOR 3
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <span className="h-2 w-4 border-b-2 border-dashed border-[#18C93E]" />
              STRAIGHT / DRS ZONES ({geo.drsSubPaths.length || circuit.drsZones})
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <span className="size-2 rounded-full bg-[#FF00D4]" />
              SPEED TRAP
            </span>
          </div>
        )}
        {!onMapModeChange && (
          <span className="tabular-nums text-muted">
            Click turn badge (01–{String(circuit.corners.length).padStart(2, "0")})
          </span>
        )}
      </div>

      {/* Main Broadcast SVG Stage */}
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden rounded-2xl border border-hairline bg-[var(--map-bg)] ${
          compact ? "h-64 sm:h-72" : "h-72 sm:h-[22rem]"
        }`}
      >
        <svg
          viewBox="-24 -18 608 356"
          className="h-full w-full max-w-3xl select-none"
          role="img"
          aria-label={`Official F1 3-Sector broadcast circuit map of ${circuit.officialName}`}
        >
          {/* 1. Outer Kerb Edge & Track Casing */}
          <path
            d={circuit.svgPath}
            fill="none"
            stroke="var(--map-kerb-outer)"
            strokeWidth="21"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={circuit.svgPath}
            fill="none"
            stroke="var(--map-kerb-inner)"
            strokeWidth="18.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 2. Thick Asphalt Track Bed */}
          <path
            d={circuit.svgPath}
            fill="none"
            stroke="var(--map-asphalt)"
            strokeWidth="14.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 3. Parallel Green Dashed Straight Mode / DRS Zone Lines */}
          {geo.drsSubPaths.map((subPath, idx) => (
            <path
              key={`drs-zone-${idx}`}
              d={subPath}
              fill="none"
              stroke="var(--map-drs-line)"
              strokeWidth="3.2"
              strokeDasharray="4 3.5"
              strokeLinecap="butt"
              strokeLinejoin="round"
            />
          ))}

          {/* 4. Racing Line: Micro-Sectors (Dominance / Speed) or Discrete 3-Sector Colored Line */}
          {mapMode === "dominance" && microSectors && microSectors.length > 0 && geo.microPaths.length > 0 ? (
            geo.microPaths.map((p, idx) => {
              if (!p) return null;
              const leader = microSectors[idx]?.leader ?? "d1";
              return (
                <path
                  key={`dom-${idx}`}
                  d={p}
                  fill="none"
                  stroke={leader === "d1" ? "#FF1E00" : "#38BDF8"}
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })
          ) : mapMode === "speed" && microSectors && microSectors.length > 0 && geo.microPaths.length > 0 ? (
            geo.microPaths.map((p, idx) => {
              if (!p) return null;
              const spd = microSectors[idx]?.speedKmh ?? 200;
              const color = spd < 150 ? "#F59E0B" : spd < 280 ? "#10B981" : "#EC4899";
              return (
                <path
                  key={`spd-${idx}`}
                  d={p}
                  fill="none"
                  stroke={color}
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })
          ) : (
            <>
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
            </>
          )}

          {/* 5. Sector Boundary Split Ticks */}
          {circuit.sectors.map((sec) => (
            <g key={sec.label}>
              <circle
                cx={sec.x}
                cy={sec.y}
                r="4.5"
                fill="var(--map-pill-bg)"
                stroke="var(--map-stroke)"
                strokeWidth="2"
              />
            </g>
          ))}

          {/* 6. Inline Sector Callout Pills (collision-avoided) */}
          {!compact && (
            <>
              <g>
                <line
                  x1={geo.s1Anchor.x}
                  y1={geo.s1Anchor.y}
                  x2={geo.s1Mid.x}
                  y2={geo.s1Mid.y}
                  stroke="#E10600"
                  strokeOpacity="0.55"
                  strokeWidth="1"
                />
                <g transform={`translate(${geo.s1Mid.x.toFixed(1)}, ${geo.s1Mid.y.toFixed(1)})`}>
                  <rect
                    x="-26"
                    y="-7"
                    width="52"
                    height="14"
                    rx="4"
                    fill="var(--map-pill-bg)"
                    stroke="#E10600"
                    strokeWidth="1.2"
                  />
                  <text
                    x="0"
                    y="2.8"
                    textAnchor="middle"
                    fontSize="7.2"
                    fontWeight="800"
                    fill="var(--map-s1-text)"
                    className="font-mono"
                  >
                    SECTOR 1
                  </text>
                </g>
              </g>
              <g>
                <line
                  x1={geo.s2Anchor.x}
                  y1={geo.s2Anchor.y}
                  x2={geo.s2Mid.x}
                  y2={geo.s2Mid.y}
                  stroke="var(--map-s2-border)"
                  strokeOpacity="0.55"
                  strokeWidth="1"
                />
                <g transform={`translate(${geo.s2Mid.x.toFixed(1)}, ${geo.s2Mid.y.toFixed(1)})`}>
                  <rect
                    x="-26"
                    y="-7"
                    width="52"
                    height="14"
                    rx="4"
                    fill="var(--map-pill-bg)"
                    stroke="var(--map-s2-border)"
                    strokeWidth="1.2"
                  />
                  <text
                    x="0"
                    y="2.8"
                    textAnchor="middle"
                    fontSize="7.2"
                    fontWeight="800"
                    fill="var(--map-s2-text)"
                    className="font-mono"
                  >
                    SECTOR 2
                  </text>
                </g>
              </g>
              <g>
                <line
                  x1={geo.s3Anchor.x}
                  y1={geo.s3Anchor.y}
                  x2={geo.s3Mid.x}
                  y2={geo.s3Mid.y}
                  stroke="var(--map-s3-border)"
                  strokeOpacity="0.55"
                  strokeWidth="1"
                />
                <g transform={`translate(${geo.s3Mid.x.toFixed(1)}, ${geo.s3Mid.y.toFixed(1)})`}>
                  <rect
                    x="-26"
                    y="-7"
                    width="52"
                    height="14"
                    rx="4"
                    fill="var(--map-pill-bg)"
                    stroke="var(--map-s3-border)"
                    strokeWidth="1.2"
                  />
                  <text
                    x="0"
                    y="2.8"
                    textAnchor="middle"
                    fontSize="7.2"
                    fontWeight="800"
                    fill="var(--map-s3-text)"
                    className="font-mono"
                  >
                    SECTOR 3
                  </text>
                </g>
              </g>
            </>
          )}

          {/* 7. Straight Mode / DRS Detection Marker & Pill */}
          <g>
            {!compact && (
              <line
                x1={geo.drsDetPt.x}
                y1={geo.drsDetPt.y}
                x2={geo.drsPillPos.x}
                y2={geo.drsPillPos.y}
                stroke="var(--map-drs-line)"
                strokeOpacity="0.6"
                strokeWidth="1.1"
              />
            )}
            <circle
              cx={geo.drsDetPt.x}
              cy={geo.drsDetPt.y}
              r="5.2"
              fill="var(--map-drs-line)"
              stroke="var(--map-bg)"
              strokeWidth="1.8"
            />
            {!compact && (
              <g
                transform={`translate(${geo.drsPillPos.x.toFixed(1)}, ${geo.drsPillPos.y.toFixed(1)})`}
              >
                <rect
                  x="-47"
                  y="-8"
                  width="94"
                  height="16"
                  rx="4"
                  fill="var(--map-pill-bg)"
                  stroke="var(--map-drs-line)"
                  strokeWidth="1.25"
                />
                <text
                  x="0"
                  y="2.6"
                  textAnchor="middle"
                  fontSize="6.6"
                  fontWeight="800"
                  fill="var(--map-drs-text)"
                  className="font-mono"
                >
                  STRAIGHT MODE / DRS
                </text>
              </g>
            )}
          </g>

          {/* 8. Speed Trap Marker & Pill (at ~88% of single longest straightaway) */}
          <g>
            {!compact && (
              <line
                x1={geo.speedTrapPt.x}
                y1={geo.speedTrapPt.y}
                x2={geo.speedTrapPillPos.x}
                y2={geo.speedTrapPillPos.y}
                stroke="var(--map-trap-border)"
                strokeOpacity="0.6"
                strokeWidth="1.1"
              />
            )}
            <circle
              cx={geo.speedTrapPt.x}
              cy={geo.speedTrapPt.y}
              r="5.2"
              fill="var(--map-trap-border)"
              stroke="var(--map-bg)"
              strokeWidth="1.8"
            />
            {!compact && (
              <g
                transform={`translate(${geo.speedTrapPillPos.x.toFixed(1)}, ${geo.speedTrapPillPos.y.toFixed(1)})`}
              >
                <rect
                  x="-33"
                  y="-8"
                  width="66"
                  height="16"
                  rx="4"
                  fill="var(--map-pill-bg)"
                  stroke="var(--map-trap-border)"
                  strokeWidth="1.25"
                />
                <text
                  x="0"
                  y="2.6"
                  textAnchor="middle"
                  fontSize="6.8"
                  fontWeight="800"
                  fill="var(--map-trap-text)"
                  className="font-mono"
                >
                  SPEED TRAP
                </text>
              </g>
            )}
          </g>

          {/* 9. Start / Finish Line Checkered Strip (tangent-aligned) & S/F Pill */}
          <g>
            <line
              x1={circuit.startFinish.x}
              y1={circuit.startFinish.y}
              x2={geo.sfLabelPos.x}
              y2={geo.sfLabelPos.y}
              stroke="var(--map-sf-border)"
              strokeOpacity="0.55"
              strokeWidth="1"
            />
            <g
              transform={`translate(${circuit.startFinish.x}, ${circuit.startFinish.y}) rotate(${geo.sfTangentAngle.toFixed(1)})`}
            >
              <rect
                x="-3.5"
                y="-8.5"
                width="7"
                height="17"
                rx="1.2"
                fill="#FFFFFF"
                stroke="var(--map-asphalt)"
                strokeWidth="1.2"
              />
              <rect x="-3.5" y="-8.5" width="3.5" height="4.25" fill="#14141D" />
              <rect x="0" y="-4.25" width="3.5" height="4.25" fill="#14141D" />
              <rect x="-3.5" y="0" width="3.5" height="4.25" fill="#14141D" />
              <rect x="0" y="4.25" width="3.5" height="4.25" fill="#14141D" />
            </g>
            <g transform={`translate(${geo.sfLabelPos.x.toFixed(1)}, ${geo.sfLabelPos.y.toFixed(1)})`}>
              <rect
                x="-13"
                y="-6.5"
                width="26"
                height="13"
                rx="3.5"
                fill="var(--map-pill-bg)"
                stroke="var(--map-sf-border)"
                strokeWidth="1.1"
              />
              <text
                x="0"
                y="2.6"
                textAnchor="middle"
                fontSize="7.2"
                fontWeight="800"
                fill="var(--map-sf-text)"
                className="font-mono"
              >
                S/F
              </text>
            </g>
          </g>

          {/* 10. Zero-Padded Circular Corner Badges Offset From Apexes */}
          {circuit.corners.map((c, idx) => {
            const isSelected = idx === activeCornerIdx;
            const rawNum = c.short.replace(/[^0-9]/g, "") || String(idx + 1);
            const paddedNum = rawNum.padStart(2, "0");
            const badgePos = geo.cornerBadges[idx] ?? { x: c.x, y: c.y };

            return (
              <g
                key={c.name}
                role={onSelectCorner ? "button" : undefined}
                tabIndex={onSelectCorner ? 0 : undefined}
                aria-label={onSelectCorner ? `Select ${c.name} (Turn ${paddedNum})` : undefined}
                onClick={() => onSelectCorner?.(idx)}
                onKeyDown={(e) => {
                  if (onSelectCorner && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onSelectCorner(idx);
                  }
                }}
                className={
                  onSelectCorner
                    ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                    : ""
                }
              >
                {/* Leader pin from apex to badge */}
                <line
                  x1={c.x}
                  y1={c.y}
                  x2={badgePos.x}
                  y2={badgePos.y}
                  stroke={isSelected ? "#E10600" : "var(--map-badge-stroke)"}
                  strokeWidth="1.2"
                />
                {/* Small apex dot on track */}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r="2.8"
                  fill={isSelected ? "#E10600" : "#FFFFFF"}
                />
                {/* Circular corner badge */}
                <circle
                  cx={badgePos.x}
                  cy={badgePos.y}
                  r={isSelected ? "11" : "9.5"}
                  fill={isSelected ? "#D00500" : "var(--map-badge-bg)"}
                  stroke={isSelected ? "#FFFFFF" : "var(--map-badge-stroke)"}
                  strokeWidth={isSelected ? "2" : "1.5"}
                />
                <text
                  x={badgePos.x}
                  y={badgePos.y + 3.1}
                  textAnchor="middle"
                  fontSize="8.2"
                  fontWeight="800"
                  fill={isSelected ? "#FFFFFF" : "var(--map-badge-text)"}
                  className="font-mono tabular-nums"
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

          {/* 12. Ghost-Car Telemetry Replay Dots (driven directly via SVG transform refs during playback) */}
          <g ref={ghost2Ref} style={{ display: "none" }} className="pointer-events-none">
            <circle cx="0" cy="0" r="10" fill="#00D2FF" fillOpacity="0.28" />
            <circle cx="0" cy="0" r="5.5" fill="#00D2FF" stroke="#FFFFFF" strokeWidth="2" />
          </g>
          <g ref={ghost1Ref} style={{ display: "none" }} className="pointer-events-none">
            <circle cx="0" cy="0" r="11" fill="#E10600" fillOpacity="0.30" />
            <circle cx="0" cy="0" r="6" fill="#E10600" stroke="#FFFFFF" strokeWidth="2.2" />
          </g>
        </svg>
      </div>
    </div>
  );
});
