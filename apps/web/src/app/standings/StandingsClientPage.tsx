"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Trophy } from "lucide-react";
import { StandingsBoard } from "@/components/StandingsBoard";
import type { StandingsResponse } from "@/lib/api";
import { SeasonYear } from "@/lib/racing";

export function StandingsClientPage({
  initialYear = 2026,
  initialData = null,
}: {
  initialYear?: SeasonYear;
  initialData?: StandingsResponse | null;
}) {
  const [selectedYear, setSelectedYear] = useState<SeasonYear>(initialYear);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 pb-24 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-4 pt-6 sm:pt-10">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-ink-2 hover:text-ink"
          >
            <ArrowLeft className="size-3.5" />
            Back to Overview
          </Link>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-accent/10 text-accent">
              <Trophy className="size-4" />
            </span>
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-accent">
              FIA World Championship
            </span>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl">
            Driver &amp; Constructor Standings
          </h1>
          <p className="max-w-2xl text-sm text-ink-2 sm:text-base">
            Complete, live-synced Formula 1 World Championship standings across 2023–2026 seasons,
            including points, wins, and full constructor classifications.
          </p>
        </div>
      </header>

      {/* Standings Board Component */}
      <StandingsBoard
        year={selectedYear}
        onYearChange={setSelectedYear}
        initialData={selectedYear === initialYear ? initialData : null}
      />
    </div>
  );
}
