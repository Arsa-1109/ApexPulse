/**
 * Pure-TS telemetry analysis utilities for corner-by-corner deltas and summary KPIs.
 */

import type { TelemetrySamplePoint } from "@/lib/api";
import type { CircuitCornerMarker } from "@/lib/circuit-meta";

export interface CornerDeltaRow {
  idx: number;
  name: string;
  short: string;
  distM: number;
  apexSpeedD1: number;
  apexSpeedD2: number;
  apexDeltaKmh: number;
  exitDeltaKmh: number;
  timeDeltaS: number;
}

export interface TelemetrySummaryKpis {
  speedTrapD1: number;
  speedTrapD2: number;
  fullThrottlePctD1: number;
  fullThrottlePctD2: number;
  brakingPctD1: number;
  brakingPctD2: number;
}

export function findNearestDistanceIndex(distances: number[], targetM: number): number {
  const n = distances.length;
  if (n === 0) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (distances[mid] < targetM) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(distances[lo - 1] - targetM) < Math.abs(distances[lo] - targetM)) {
    return lo - 1;
  }
  return lo;
}

export function computeCornerDeltas(
  d1: TelemetrySamplePoint[],
  d2: TelemetrySamplePoint[],
  corners: CircuitCornerMarker[]
): CornerDeltaRow[] {
  if (!d1.length || !d2.length || !corners.length) return [];
  const distances = d1.map((s) => s.Distance);
  return corners.map((c, idx) => {
    const iEntry = findNearestDistanceIndex(distances, Math.max(0, c.distM - 120));
    const iApex = findNearestDistanceIndex(distances, c.distM);
    const iExit = findNearestDistanceIndex(distances, c.distM + 60);
    let min1 = Infinity;
    let min2 = Infinity;
    for (let i = iEntry; i <= iExit; i++) {
      if (d1[i] && d1[i].Speed < min1) min1 = d1[i].Speed;
      if (d2[i] && d2[i].Speed < min2) min2 = d2[i].Speed;
    }
    const apex1 = Number.isFinite(min1) ? min1 : d1[iApex]?.Speed ?? 0;
    const apex2 = Number.isFinite(min2) ? min2 : d2[iApex]?.Speed ?? 0;
    const exitDelta = (d1[iExit]?.Speed ?? 0) - (d2[iExit]?.Speed ?? 0);
    const timeDelta = (d2[iExit]?.DeltaTime ?? 0) - (d2[iEntry]?.DeltaTime ?? 0);
    return {
      idx,
      name: c.name,
      short: c.short,
      distM: c.distM,
      apexSpeedD1: Math.round(apex1),
      apexSpeedD2: Math.round(apex2),
      apexDeltaKmh: Math.round(apex1 - apex2),
      exitDeltaKmh: Math.round(exitDelta),
      timeDeltaS: Number(timeDelta.toFixed(3)),
    };
  });
}

export function computeTelemetrySummaryKpis(
  d1: TelemetrySamplePoint[],
  d2: TelemetrySamplePoint[]
): TelemetrySummaryKpis {
  const n = Math.min(d1.length, d2.length);
  if (n === 0) {
    return {
      speedTrapD1: 0,
      speedTrapD2: 0,
      fullThrottlePctD1: 0,
      fullThrottlePctD2: 0,
      brakingPctD1: 0,
      brakingPctD2: 0,
    };
  }
  let max1 = 0;
  let max2 = 0;
  let ft1 = 0;
  let ft2 = 0;
  let br1 = 0;
  let br2 = 0;
  for (let i = 0; i < n; i++) {
    if (d1[i].Speed > max1) max1 = d1[i].Speed;
    if (d2[i].Speed > max2) max2 = d2[i].Speed;
    if (d1[i].Throttle >= 98) ft1++;
    if (d2[i].Throttle >= 98) ft2++;
    if (d1[i].Brake >= 10) br1++;
    if (d2[i].Brake >= 10) br2++;
  }
  return {
    speedTrapD1: Math.round(max1),
    speedTrapD2: Math.round(max2),
    fullThrottlePctD1: Math.round((ft1 / n) * 100),
    fullThrottlePctD2: Math.round((ft2 / n) * 100),
    brakingPctD1: Math.round((br1 / n) * 100),
    brakingPctD2: Math.round((br2 / n) * 100),
  };
}
