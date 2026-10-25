import React from "react";
import { COMPOUNDS, Compound3 } from "@/lib/racing";

/** Pirelli-style tyre ring: coloured sidewall band around a dark hub with the compound letter. */
export function TyreRing({
  compound,
  size = 28,
}: {
  compound: Compound3 | string;
  size?: number;
}) {
  const meta = COMPOUNDS[(compound as Compound3) in COMPOUNDS ? (compound as Compound3) : "HARD"];
  return (
    <span
      role="img"
      aria-label={`${meta.label} tyre`}
      className="inline-flex shrink-0 items-center justify-center rounded-full ring-1 ring-ink/25"
      style={{
        width: size,
        height: size,
        backgroundColor: meta.color,
        padding: Math.max(3, Math.round(size * 0.17)),
      }}
    >
      <span
        className="flex size-full items-center justify-center rounded-full bg-canvas font-mono font-bold text-ink"
        style={{ fontSize: Math.round(size * 0.4) }}
      >
        {meta.letter}
      </span>
    </span>
  );
}
