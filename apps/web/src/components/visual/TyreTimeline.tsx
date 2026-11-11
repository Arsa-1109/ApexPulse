import React from "react";
import { COMPOUNDS, Compound3 } from "@/lib/racing";
import { TyreRing } from "@/components/visual/TyreRing";

export interface TimelineStint {
  compound: Compound3 | string;
  start: number;
  end: number;
  initialAge?: number;
}

export interface CautionWindowOverlay {
  caution_type: "VSC" | "SC";
  start_lap: number;
  end_lap: number;
}

/** Pirelli-style stint bar: Lap 1 ─── [PIT] ─── Lap N with optional caution overlay. */
export function TyreTimeline({
  label,
  stints,
  totalLaps,
  tone = "neutral",
  cautionWindow = null,
}: {
  label: string;
  stints: TimelineStint[];
  totalLaps: number;
  tone?: "neutral" | "plan";
  cautionWindow?: CautionWindowOverlay | null;
}) {
  const summary = stints
    .map((s) => `${COMPOUNDS[s.compound as Compound3]?.label ?? s.compound} laps ${s.start} to ${s.end}`)
    .join(", then ");

  return (
    <figure className="flex flex-col gap-1.5" aria-label={`${label}: ${summary}`}>
      <figcaption className="flex items-center justify-between text-xs">
        <span className={`font-semibold ${tone === "plan" ? "text-ink" : "text-ink-2"}`}>{label}</span>
        <span className="font-mono tabular-nums text-muted">
          Lap 1 — Lap {totalLaps}
        </span>
      </figcaption>
      <div className="relative">
        <div className="flex h-12 overflow-hidden rounded-2xl border border-hairline-strong bg-well">
          {stints.map((s, i) => {
            const laps = s.end - s.start + 1;
            const meta = COMPOUNDS[s.compound as Compound3] ?? COMPOUNDS.HARD;
            return (
              <div
                key={`${s.start}-${s.end}`}
                className={`relative flex min-w-0 items-center gap-2 px-2 ${
                  i > 0 ? "border-l-2 border-canvas" : ""
                }`}
                style={{
                  width: `${(laps / totalLaps) * 100}%`,
                  backgroundColor: `color-mix(in srgb, ${meta.color} 22%, transparent)`,
                  boxShadow: `inset 0 -4px 0 ${meta.color}`,
                }}
              >
                <TyreRing compound={s.compound} size={26} />
                <span className="hidden min-w-0 truncate font-mono text-[11px] font-semibold tabular-nums text-ink sm:inline">
                  {meta.label} · {laps}L{s.initialAge ? ` (+${s.initialAge}L)` : ""}
                </span>
              </div>
            );
          })}
        </div>
        {cautionWindow && (
          <div
            className="pointer-events-none absolute inset-y-0 z-10 flex items-center justify-center border-x-2 border-amber-400 bg-amber-400/25 backdrop-blur-[0.5px]"
            style={{
              left: `${Math.max(0, (cautionWindow.start_lap - 1) / totalLaps) * 100}%`,
              width: `${Math.min(100, ((cautionWindow.end_lap - cautionWindow.start_lap + 1) / totalLaps) * 100)}%`,
            }}
          >
            <span className="rounded-full bg-amber-400 px-1.5 py-0.5 font-mono text-[9px] font-extrabold tracking-wider text-black uppercase shadow-xs">
              {cautionWindow.caution_type} L{cautionWindow.start_lap}–L{cautionWindow.end_lap}
            </span>
          </div>
        )}
        {stints.slice(0, -1).map((s) => (
          <span
            key={`pit-${s.end}`}
            className="absolute -top-2 -translate-x-1/2 rounded-full bg-ink px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-canvas"
            style={{ left: `${(s.end / totalLaps) * 100}%` }}
          >
            PIT L{s.end}
          </span>
        ))}
      </div>
    </figure>
  );
}
