"use client";

import React, { useState } from "react";
import { PitRejoinAnalysis } from "@/lib/api";
import { DRIVER_LIST, getTeamColor } from "@/lib/racing";
import { TyreRing } from "@/components/visual/TyreRing";

export function TrafficStrip({
  totalLaps,
  trafficLaps,
  pitLaps,
  penaltyS,
  pitRejoins = [],
  actualFinishPosition = 4,
  projectedFinishPosition = 3,
  driver = "NOR",
}: {
  totalLaps: number;
  trafficLaps: number[];
  pitLaps: number[];
  penaltyS: number;
  pitRejoins?: PitRejoinAnalysis[];
  actualFinishPosition?: number;
  projectedFinishPosition?: number;
  driver?: string;
}) {
  const [selectedStopIdx, setSelectedStopIdx] = useState(0);
  const safeIdx = Math.min(selectedStopIdx, Math.max(0, pitRejoins.length - 1));
  const activeRejoin: PitRejoinAnalysis | undefined = pitRejoins[safeIdx];

  const dirty = trafficLaps.length > 0;
  const trafficSet = new Set(trafficLaps);
  const pitSet = new Set(pitLaps);

  const driverMeta = DRIVER_LIST.find((d) => d.code === driver);
  const driverColor = getTeamColor(driverMeta?.team);

  const posDelta = actualFinishPosition - projectedFinishPosition;

  // Group contiguous dirty-air lap ranges for readable summary
  const dirtyRanges: string[] = [];
  if (trafficLaps.length > 0) {
    const sorted = [...trafficLaps].sort((a, b) => a - b);
    let start = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        dirtyRanges.push(start === prev ? `L${start}` : `L${start}–L${prev}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }
    dirtyRanges.push(start === prev ? `L${start}` : `L${start}–L${prev}`);
  }

  return (
    <figure
      className="flex flex-col gap-4"
      aria-label={
        dirty
          ? `After pit stops the car spends ${trafficLaps.length} laps in dirty air, costing ${penaltyS.toFixed(2)} seconds.`
          : "After pit stops the car rejoins in clean air with zero traffic penalty."
      }
    >
      {/* Header + Multi-stop selector */}
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-ink">Where You Rejoin · Pit-Exit Traffic</span>
          <span className="font-mono text-[11px] text-ink-2">
            Track position &amp; rival gaps on pit exit
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {pitRejoins.length > 1 && (
            <div className="flex items-center gap-1 rounded-xl border border-hairline bg-well p-0.5">
              {pitRejoins.map((r, idx) => (
                <button
                  key={r.stop_number}
                  type="button"
                  onClick={() => setSelectedStopIdx(idx)}
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-bold transition-colors ${
                    safeIdx === idx
                      ? "bg-accent text-white"
                      : "text-ink-2 hover:text-ink"
                  }`}
                >
                  Stop {r.stop_number} (L{r.pit_lap})
                </button>
              ))}
            </div>
          )}
          <span
            className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${
              activeRejoin
                ? activeRejoin.clean_air
                  ? "bg-gain/15 text-gain"
                  : "bg-warn/15 text-warn"
                : dirty
                  ? "bg-warn/15 text-warn"
                  : "bg-gain/15 text-gain"
            }`}
          >
            {activeRejoin
              ? activeRejoin.clean_air
                ? `Clean Air · ${activeRejoin.gap_ahead_s.toFixed(2)}s gap`
                : `Dirty Air · +${activeRejoin.gap_ahead_s.toFixed(2)}s behind ${activeRejoin.car_ahead}`
              : dirty
                ? "Dirty Air · gap < 1.5s"
                : "Clean Air · gap > 1.5s"}
          </span>
        </div>
      </figcaption>

      {/* Position Progression Flow: Before Pit -> Rejoin Exit -> Projected Flag */}
      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-hairline bg-well p-3">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-[10px] uppercase text-muted">
            Before Stop {activeRejoin?.stop_number ?? 1}
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-xl font-extrabold tabular-nums text-ink">
              P{activeRejoin?.position_before_pit ?? Math.max(1, actualFinishPosition - 1)}
            </span>
            <span className="font-mono text-[10px] text-ink-2">
              Lap {activeRejoin?.pit_lap ?? pitLaps[0] ?? 16}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-0.5 border-x border-hairline px-2.5">
          <span className="font-mono text-[10px] uppercase text-muted">Pit Exit Rejoin</span>
          <div className="flex items-baseline gap-1.5">
            <span
              className={`font-display text-xl font-extrabold tabular-nums ${
                activeRejoin && !activeRejoin.clean_air ? "text-warn" : "text-ink"
              }`}
            >
              P{activeRejoin?.position_after_pit ?? Math.min(20, actualFinishPosition + 3)}
            </span>
            <span className="font-mono text-[10px] text-muted">
              {activeRejoin
                ? `−${Math.max(0, activeRejoin.position_after_pit - activeRejoin.position_before_pit)} pos`
                : "in traffic"}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-0.5 pl-1">
          <span className="font-mono text-[10px] uppercase text-muted">Projected Finish</span>
          <div className="flex items-baseline gap-1.5">
            <span
              className={`font-display text-xl font-extrabold tabular-nums ${
                posDelta > 0 ? "text-gain" : posDelta < 0 ? "text-warn" : "text-ink"
              }`}
            >
              P{projectedFinishPosition}
            </span>
            <span
              className={`font-mono text-[10px] font-semibold ${
                posDelta > 0 ? "text-gain" : posDelta < 0 ? "text-warn" : "text-ink-2"
              }`}
            >
              {posDelta > 0
                ? `+${posDelta} vs P${actualFinishPosition}`
                : posDelta < 0
                  ? `${posDelta} vs P${actualFinishPosition}`
                  : `= Actual P${actualFinishPosition}`}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Pit-Exit Track Gap Visualizer */}
      {activeRejoin && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-hairline bg-well/70 p-3.5">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase text-muted">
            <span>← Behind on Track (−4.0s)</span>
            <span className="font-bold text-ink">Pit Exit Gap Window (Lap {activeRejoin.pit_lap + 1})</span>
            <span>Ahead on Track (+4.0s) →</span>
          </div>

          {/* Track Lane with Wake Zone */}
          <div className="relative h-16 overflow-hidden rounded-xl border border-hairline-strong bg-canvas px-3">
            {/* Center dashed track line */}
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t border-dashed border-hairline-strong" />

            {/* 1.5s Dirty Air Wake Zone ahead of YOU (50% to 68.75% of strip) */}
            <div
              className="absolute top-1.5 bottom-1.5 rounded-lg border border-warn/30 bg-warn/10"
              style={{ left: "50%", width: "18.75%" }}
              title="1.5s Dirty Air Wake Zone (+0.45s/lap degradation & aero loss)"
            >
              <span className="absolute top-0.5 right-1 font-mono text-[9px] font-semibold text-warn">
                &lt;1.5s WAKE
              </span>
            </div>

            {/* Rivals Behind (left side: 5% to 44%) */}
            {activeRejoin.rivals_behind.slice(0, 2).map((rival, idx) => {
              const clampedGap = Math.min(3.8, Math.max(0.4, Math.abs(rival.gap_s)));
              const leftPct = Math.max(6, 50 - (clampedGap / 4.0) * 44);
              const rivalMeta = DRIVER_LIST.find((d) => d.code === rival.driver);
              const rColor = getTeamColor(rivalMeta?.team);
              return (
                <div
                  key={`behind-${rival.driver}-${idx}`}
                  className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                  style={{ left: `${leftPct}%` }}
                >
                  <span
                    className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink shadow-sm"
                    style={{
                      backgroundColor: "#13131B",
                      borderColor: rColor,
                    }}
                  >
                    {rival.driver}
                  </span>
                  <span className="mt-0.5 font-mono text-[9px] tabular-nums text-muted">
                    {rival.gap_s.toFixed(1)}s
                  </span>
                </div>
              );
            })}

            {/* YOU (Center 50%) */}
            <div
              className="absolute top-1/2 left-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            >
              <span
                className="rounded-lg border-2 px-2 py-0.5 font-mono text-[11px] font-extrabold text-white shadow-md"
                style={{
                  backgroundColor: driverColor,
                  borderColor: "#FFFFFF",
                }}
              >
                YOU · {driver}
              </span>
              <span className="mt-0.5 font-mono text-[9px] font-bold text-ink">
                P{activeRejoin.position_after_pit} EXIT
              </span>
            </div>

            {/* Rivals Ahead (right side: 54% to 94%) */}
            {activeRejoin.rivals_ahead.slice(0, 2).map((rival, idx) => {
              const clampedGap = Math.min(3.8, Math.max(0.35, Math.abs(rival.gap_s)));
              const leftPct = Math.min(93, 50 + (clampedGap / 4.0) * 44);
              const inWake = clampedGap < 1.5;
              const rivalMeta = DRIVER_LIST.find((d) => d.code === rival.driver);
              const rColor = getTeamColor(rivalMeta?.team);
              return (
                <div
                  key={`ahead-${rival.driver}-${idx}`}
                  className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                  style={{ left: `${leftPct}%` }}
                >
                  <span
                    className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-sm ${
                      inWake ? "bg-warn/20 text-warn" : "bg-well text-ink"
                    }`}
                    style={{
                      borderColor: inWake ? "#F59E0B" : rColor,
                    }}
                  >
                    {rival.driver}
                  </span>
                  <span
                    className={`mt-0.5 font-mono text-[9px] font-semibold tabular-nums ${
                      inWake ? "text-warn" : "text-gain"
                    }`}
                  >
                    +{clampedGap.toFixed(2)}s
                  </span>
                </div>
              );
            })}
          </div>

          {/* Direct Rival Breakdown Cards (Car Ahead vs Car Behind) */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {activeRejoin.rivals_ahead[0] && (
              <div
                className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                  !activeRejoin.clean_air
                    ? "border-warn/40 bg-warn/10"
                    : "border-hairline bg-canvas/60"
                }`}
              >
                <div className="flex items-center gap-2">
                  <TyreRing compound={activeRejoin.rivals_ahead[0].compound} size={22} />
                  <div className="flex flex-col">
                    <span className="font-mono text-xs font-bold text-ink">
                      Ahead: {activeRejoin.rivals_ahead[0].driver}{" "}
                      <span className="font-normal text-ink-2">
                        (P{activeRejoin.rivals_ahead[0].position})
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-muted">
                      {activeRejoin.rivals_ahead[0].compound} · {activeRejoin.rivals_ahead[0].tyre_age}L old
                    </span>
                  </div>
                </div>
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    !activeRejoin.clean_air ? "text-warn" : "text-gain"
                  }`}
                >
                  +{activeRejoin.gap_ahead_s.toFixed(2)}s
                </span>
              </div>
            )}

            {activeRejoin.rivals_behind[0] && (
              <div className="flex items-center justify-between rounded-xl border border-hairline bg-canvas/60 px-3 py-2">
                <div className="flex items-center gap-2">
                  <TyreRing compound={activeRejoin.rivals_behind[0].compound} size={22} />
                  <div className="flex flex-col">
                    <span className="font-mono text-xs font-bold text-ink">
                      Behind: {activeRejoin.rivals_behind[0].driver}{" "}
                      <span className="font-normal text-ink-2">
                        (P{activeRejoin.rivals_behind[0].position})
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-muted">
                      {activeRejoin.rivals_behind[0].compound} · {activeRejoin.rivals_behind[0].tyre_age}L old
                    </span>
                  </div>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-ink-2">
                  −{activeRejoin.gap_behind_s.toFixed(2)}s
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Race-Long Lap-by-Lap Air Quality Bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-mono uppercase text-muted">
            Lap-by-Lap Air Quality (L1–L{totalLaps})
          </span>
          <span className="font-mono tabular-nums text-ink-2">
            {dirty
              ? `Dirty air on ${dirtyRanges.join(", ")} (−${penaltyS.toFixed(2)}s)`
              : "100% Clean Air"}
          </span>
        </div>
        <div className="flex h-3.5 gap-px rounded-lg bg-well p-0.5" aria-hidden="true">
          {Array.from({ length: totalLaps }, (_, i) => i + 1).map((lap) => {
            const isPit = pitSet.has(lap);
            const isDirty = trafficSet.has(lap);
            return (
              <span
                key={lap}
                title={`Lap ${lap}${isPit ? " · PIT STOP" : isDirty ? " · Dirty Air (<1.5s)" : " · Clean Air"}`}
                className={`flex-1 rounded-[2px] transition-colors ${
                  isPit
                    ? "bg-white"
                    : isDirty
                      ? "bg-warn"
                      : "bg-gain/45"
                }`}
              />
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-2">
          <span>
            {dirty
              ? `${trafficLaps.length} lap${trafficLaps.length > 1 ? "s" : ""} in turbulent wake (< 1.5s), costing ${penaltyS.toFixed(2)}s total.`
              : "Zero laps compromised by dirty air across this strategy."}
          </span>
          <div className="flex items-center gap-3 font-mono text-[10px] text-muted">
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-xs bg-gain/60" /> Clean
            </span>
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-xs bg-warn" /> Wake (&lt;1.5s)
            </span>
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-xs bg-white" /> Pit Lap
            </span>
          </div>
        </div>
      </div>
    </figure>
  );
}
