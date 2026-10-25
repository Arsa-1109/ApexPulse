import React from "react";
import { COMPOUNDS, Compound3 } from "@/lib/racing";
import { TyreRing } from "@/components/visual/TyreRing";

export interface TimelineStint {
  compound: Compound3 | string;
  start: number;
  end: number;
}

/** Pirelli-style stint bar: Lap 1 ─── [PIT] ─── Lap N. */
export function TyreTimeline({
  label,
  stints,
  totalLaps,
  tone = "neutral",
}: {
  label: string;
  stints: TimelineStint[];
  totalLaps: number;
  tone?: "neutral" | "plan";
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
                  {meta.label} · {laps}L
                </span>
              </div>
            );
          })}
        </div>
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
