"use client";

import React from "react";
import type { CornerDeltaRow } from "@/lib/telemetry-analysis";

export const CornerDeltaTable = React.memo(function CornerDeltaTable({
  rows,
  driver1,
  driver2,
  selectedCornerIdx,
  onSelectCorner,
}: {
  rows: CornerDeltaRow[];
  driver1: string;
  driver2: string;
  selectedCornerIdx: number;
  onSelectCorner: (idx: number, distM: number) => void;
}) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto rounded-2xl border border-hairline bg-surface p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-2">
          Corner-by-Corner Delta ({driver1} vs {driver2})
        </span>
        <span className="font-mono text-[10px] text-muted">Click a corner to zoom</span>
      </div>
      <table className="w-full min-w-[460px] text-left font-mono text-xs tabular-nums">
        <thead className="border-b border-hairline text-[10px] uppercase text-muted">
          <tr>
            <th className="py-1.5 pr-2">Corner</th>
            <th className="px-2 py-1.5 text-right">{driver1} Apex</th>
            <th className="px-2 py-1.5 text-right">{driver2} Apex</th>
            <th className="px-2 py-1.5 text-right">Apex Δ</th>
            <th className="px-2 py-1.5 text-right">Exit Δ</th>
            <th className="py-1.5 pl-2 text-right">Time Δ</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline/60">
          {rows.map((r) => {
            const active = r.idx === selectedCornerIdx;
            return (
              <tr
                key={r.idx}
                onClick={() => onSelectCorner(r.idx, r.distM)}
                className={`cursor-pointer transition-colors hover:bg-well ${
                  active ? "bg-accent/10" : ""
                }`}
              >
                <td className="py-1.5 pr-2 font-semibold text-ink">
                  {r.short} <span className="font-normal text-muted">{r.name}</span>
                </td>
                <td className="px-2 py-1.5 text-right text-ink">{r.apexSpeedD1} km/h</td>
                <td className="px-2 py-1.5 text-right text-ink-2">{r.apexSpeedD2} km/h</td>
                <td
                  className={`px-2 py-1.5 text-right font-semibold ${
                    r.apexDeltaKmh > 0 ? "text-gain" : r.apexDeltaKmh < 0 ? "text-warn" : "text-muted"
                  }`}
                >
                  {r.apexDeltaKmh > 0 ? "+" : ""}
                  {r.apexDeltaKmh}
                </td>
                <td
                  className={`px-2 py-1.5 text-right ${
                    r.exitDeltaKmh > 0 ? "text-gain" : r.exitDeltaKmh < 0 ? "text-warn" : "text-muted"
                  }`}
                >
                  {r.exitDeltaKmh > 0 ? "+" : ""}
                  {r.exitDeltaKmh}
                </td>
                <td
                  className={`py-1.5 pl-2 text-right font-bold ${
                    r.timeDeltaS < 0 ? "text-gain" : r.timeDeltaS > 0 ? "text-warn" : "text-muted"
                  }`}
                >
                  {r.timeDeltaS > 0 ? "+" : ""}
                  {r.timeDeltaS.toFixed(3)}s
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});
