import React from "react";
import { COMPOUNDS, CompoundType, normalizeCompound } from "@/lib/racing";
import { TyreRing } from "@/components/visual/TyreRing";

export interface TimelineStint {
  compound: CompoundType | string;
  start: number;
  end: number;
  initialAge?: number;
}

export interface CautionWindowOverlay {
  caution_type: "VSC" | "SC";
  start_lap: number;
  end_lap: number;
}

function getCompoundMeta(compound: string) {
  return COMPOUNDS[normalizeCompound(compound)];
}

/** Pirelli-style stint bar: Lap 1 ─── [PIT] ─── Lap N with optional caution overlay. */
export const TyreTimeline = React.memo(function TyreTimeline({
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
  const safeTotalLaps = Math.max(1, totalLaps);
  const summary = stints
    .map((s) => `${getCompoundMeta(s.compound).label} laps ${s.start} to ${s.end}`)
    .join(", then ");

  return (
    <figure className="flex flex-col gap-1.5" aria-label={`${label}: ${summary}`}>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={`font-semibold ${tone === "plan" ? "text-ink" : "text-ink-2"}`}>{label}</span>
        <span className="font-mono tabular-nums text-muted whitespace-nowrap">
          Lap 1 — Lap {totalLaps}
        </span>
      </figcaption>
      <div className={`relative pt-4 ${cautionWindow ? "pb-6" : ""}`}>
        <div className="relative flex h-12 overflow-hidden rounded-2xl border border-hairline-strong bg-well/80 shadow-inner">
          {stints.map((s, i) => {
            const laps = Math.max(1, s.end - s.start + 1);
            const meta = getCompoundMeta(s.compound);
            return (
              <div
                key={`${i}-${s.start}-${s.end}`}
                className={`relative flex min-w-0 items-center gap-2 px-2.5 ${
                  i > 0 ? "border-l-2 border-canvas" : ""
                }`}
                style={{
                  width: `${(laps / safeTotalLaps) * 100}%`,
                  backgroundImage: `linear-gradient(180deg, color-mix(in srgb, ${meta.color} 24%, rgb(var(--c-surface))) 0%, color-mix(in srgb, ${meta.color} 10%, rgb(var(--c-well))) 100%)`,
                  boxShadow: `inset 0 -3px 0 ${meta.color}, inset 0 1px 0 rgb(var(--c-line) / 0.12)`,
                }}
              >
                <TyreRing compound={s.compound} size={24} />
                <span className="truncate font-mono text-[10px] font-bold tabular-nums text-ink sm:hidden">
                  {meta.label[0]}·{laps}L
                </span>
                <div className="hidden min-w-0 items-center gap-1.5 sm:flex">
                  <span className="truncate font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {meta.label} · {laps}L
                  </span>
                  <span className="hidden shrink-0 rounded-md border border-hairline bg-surface/75 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-2 md:inline">
                    L{s.start}–{s.end}
                  </span>
                  {s.initialAge ? (
                    <span className="hidden shrink-0 rounded-md bg-warn/20 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-warn lg:inline">
                      +{s.initialAge}L
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}

          {cautionWindow && (
            <div
              className="pointer-events-none absolute inset-y-0 z-10 border-x-2 border-amber-400 bg-amber-400/20 backdrop-blur-[0.5px]"
              style={{
                left: `${Math.max(0, (cautionWindow.start_lap - 1) / safeTotalLaps) * 100}%`,
                width: `${Math.min(100, ((cautionWindow.end_lap - cautionWindow.start_lap + 1) / safeTotalLaps) * 100)}%`,
              }}
            />
          )}
        </div>

        {cautionWindow && (
          <span
            className="pointer-events-none absolute bottom-0 z-20 -translate-x-1/2 rounded-full bg-amber-400 px-2 py-0.5 font-mono text-[9px] font-extrabold tracking-wider text-black uppercase shadow-sm whitespace-nowrap"
            style={{
              left: `${Math.min(92, Math.max(8, ((cautionWindow.start_lap + cautionWindow.end_lap) / 2 / safeTotalLaps) * 100))}%`,
            }}
          >
            {cautionWindow.caution_type} L{cautionWindow.start_lap}–L{cautionWindow.end_lap}
          </span>
        )}

        {(() => {
          let prevPct = -999;
          let stagger = false;
          return stints.slice(0, -1).map((s, idx) => {
            const pct = Math.min(94, Math.max(6, (s.end / safeTotalLaps) * 100));
            if (Math.abs(pct - prevPct) < 10) {
              stagger = !stagger;
            } else {
              stagger = false;
            }
            prevPct = pct;
            return (
              <span
                key={`pit-${idx}-${s.end}`}
                className={`absolute z-20 -translate-x-1/2 rounded-full border border-hairline-strong bg-ink px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-canvas shadow-sm whitespace-nowrap ${
                  stagger ? "top-3" : "top-0"
                }`}
                style={{ left: `${pct}%` }}
              >
                PIT L{s.end}
              </span>
            );
          });
        })()}
      </div>
    </figure>
  );
});
