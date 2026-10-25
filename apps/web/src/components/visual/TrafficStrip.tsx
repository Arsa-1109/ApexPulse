import React from "react";

function CarIcon({ className, label }: { className?: string; label: string }) {
  return (
    <svg viewBox="0 0 48 20" className={className} role="img" aria-label={label}>
      <rect x="2" y="2" width="9" height="5" rx="1.5" fill="currentColor" opacity="0.65" />
      <rect x="2" y="13" width="9" height="5" rx="1.5" fill="currentColor" opacity="0.65" />
      <rect x="31" y="1.5" width="10" height="5.5" rx="1.5" fill="currentColor" opacity="0.65" />
      <rect x="31" y="13" width="10" height="5.5" rx="1.5" fill="currentColor" opacity="0.65" />
      <path d="M4 8h30l8 2-8 2H4z" fill="currentColor" />
      <rect x="44" y="4" width="2.5" height="12" rx="1" fill="currentColor" />
    </svg>
  );
}

/** Car traffic-gap strip: clean air (green) vs dirty air < 1.5 s (amber). */
export function TrafficStrip({
  totalLaps,
  trafficLaps,
  pitLap,
  penaltyS,
}: {
  totalLaps: number;
  trafficLaps: number[];
  pitLap: number;
  penaltyS: number;
}) {
  const dirty = trafficLaps.length > 0;
  const trafficSet = new Set(trafficLaps);

  return (
    <figure
      className="flex flex-col gap-3"
      aria-label={
        dirty
          ? `After the stop the car rejoins in dirty air for ${trafficLaps.length} laps, costing ${penaltyS.toFixed(2)} seconds.`
          : "After the stop the car rejoins in clean air."
      }
    >
      <figcaption className="flex items-center justify-between text-xs">
        <span className="font-semibold text-ink">Where you rejoin</span>
        <span
          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
            dirty ? "bg-warn/15 text-warn" : "bg-gain/15 text-gain"
          }`}
        >
          {dirty ? "Dirty air · gap < 1.5s" : "Clean air"}
        </span>
      </figcaption>

      {/* Road */}
      <div
        className={`relative h-14 overflow-hidden rounded-2xl border ${
          dirty ? "border-warn/40" : "border-gain/40"
        } bg-well`}
        aria-hidden="true"
      >
        <div className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-hairline-strong" />
        <CarIcon
          label="Car ahead"
          className={`absolute top-2 h-8 w-16 text-muted transition-transform duration-200 ease-out ${
            dirty ? "left-[48%]" : "left-[78%]"
          }`}
        />
        <CarIcon
          label="Your car"
          className={`absolute top-2 h-8 w-16 ${dirty ? "text-warn" : "text-gain"} left-[22%]`}
        />
        <span className="absolute bottom-1 left-[22%] font-mono text-[10px] font-semibold text-ink">YOU</span>
        <span
          className={`absolute bottom-1 font-mono text-[10px] text-muted ${
            dirty ? "left-[48%]" : "left-[78%]"
          }`}
        >
          AHEAD
        </span>
      </div>

      {/* Per-lap strip */}
      <div>
        <div className="flex h-3 gap-px" aria-hidden="true">
          {Array.from({ length: totalLaps }, (_, i) => i + 1).map((lap) => (
            <span
              key={lap}
              title={`Lap ${lap}${trafficSet.has(lap) ? ": dirty air" : ""}`}
              className={`flex-1 rounded-[2px] ${
                trafficSet.has(lap) ? "bg-warn" : lap === pitLap ? "bg-ink" : "bg-gain/45"
              }`}
            />
          ))}
        </div>
        <p className="mt-1.5 text-xs text-ink-2 text-pretty">
          {dirty
            ? `${trafficLaps.length} laps stuck behind traffic, costing about ${penaltyS.toFixed(2)}s.`
            : "No laps lost to traffic with this plan."}
        </p>
      </div>
    </figure>
  );
}
