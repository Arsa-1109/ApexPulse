"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Search, Shield, Trophy, Users, X } from "lucide-react";
import { apexApi, StandingsResponse } from "@/lib/api";
import { useRegisterPageContext } from "@/components/AppProviders";
import { getTeamColor, SEASON_YEARS, SeasonYear } from "@/lib/racing";

export interface StandingsBoardProps {
  year?: SeasonYear;
  onYearChange?: (year: SeasonYear) => void;
  initialData?: StandingsResponse | null;
  className?: string;
}

export function StandingsBoard({
  year: controlledYear,
  onYearChange,
  initialData,
  className = "",
}: StandingsBoardProps) {
  const [internalYear, setInternalYear] = useState<SeasonYear>(controlledYear ?? 2026);
  const activeYear = controlledYear ?? internalYear;

  const [tab, setTab] = useState<"drivers" | "constructors">("drivers");
  const [searchQuery, setSearchQuery] = useState("");
  const [standings, setStandings] = useState<StandingsResponse | null>(initialData ?? null);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (initialData && initialData.year === activeYear && retryTick === 0) {
      setStandings(initialData);
      setLoading(false);
      setError(null);
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    apexApi.getStandings(activeYear, { signal: ac.signal }).then((res) => {
      if (ac.signal.aborted) return;
      setLoading(false);
      if (res.ok && res.data) {
        setStandings(res.data);
      } else {
        setError(res.error || "Unable to load standings.");
      }
    });
    return () => {
      ac.abort();
    };
  }, [activeYear, initialData, retryTick]);

  const handleSelectYear = (yr: SeasonYear) => {
    if (onYearChange) {
      onYearChange(yr);
    } else {
      setInternalYear(yr);
    }
  };

  const drivers = useMemo(() => standings?.drivers ?? [], [standings?.drivers]);
  const constructors = useMemo(() => standings?.constructors ?? [], [standings?.constructors]);
  const maxDriverPts = Math.max(1, drivers[0]?.points ?? 1);
  const maxConsPts = Math.max(1, constructors[0]?.points ?? 1);

  const q = searchQuery.trim().toLowerCase();
  const filteredDrivers = useMemo(
    () =>
      !q
        ? drivers
        : drivers.filter(
            (d) =>
              d.name.toLowerCase().includes(q) ||
              d.code.toLowerCase().includes(q) ||
              d.team.toLowerCase().includes(q)
          ),
    [drivers, q]
  );
  const filteredConstructors = useMemo(
    () => (!q ? constructors : constructors.filter((c) => c.name.toLowerCase().includes(q))),
    [constructors, q]
  );

  useRegisterPageContext({
    route: "/standings",
    label: `${activeYear} FIA Championship Standings`,
    summary: {
      year: activeYear,
      active_tab: tab,
      source: standings?.source ?? "archive",
      top_drivers: drivers.slice(0, 10).map((d) => ({
        pos: d.position,
        code: d.code,
        name: d.name,
        team: d.team,
        points: d.points,
        wins: d.wins,
      })),
      constructors: constructors.map((c) => ({
        pos: c.position,
        name: c.name,
        points: c.points,
        wins: c.wins,
      })),
    },
    chips: [
      "Who is the best of the rest driver right now?",
      "Summarize the constructors' title fight.",
      "Compare the top 3 drivers on points and wins.",
    ],
  });

  return (
    <section aria-label="Championship Standings" className={`double-bezel-shell ${className}`}>
      <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
        {/* Header Row: Title + Tab Switcher + Season Pills */}
        <div className="flex flex-col justify-between gap-3 border-b border-hairline pb-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Trophy className="size-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold text-ink sm:text-lg">
                  {activeYear} FIA Formula 1 World Championship Standings
                </h2>
                <span className="rounded-md border border-hairline bg-well px-2 py-0.5 font-mono text-[10px] font-semibold text-muted">
                  {standings?.source === "jolpica_live" ? "Live Feed" : "Verified Archive"}
                </span>
              </div>
              <p className="text-xs text-ink-2">
                Complete classification across all {drivers.length} drivers and {constructors.length} constructors
                {loading ? " · Syncing…" : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Drivers | Constructors Segmented Switcher */}
            <div
              role="tablist"
              aria-label="Standings category"
              className="flex items-center rounded-xl border border-hairline-strong bg-well p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "drivers"}
                onClick={() => setTab("drivers")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                  tab === "drivers"
                    ? "bg-ink text-canvas shadow-sm"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                <Users className="size-3.5" />
                Drivers ({drivers.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "constructors"}
                onClick={() => setTab("constructors")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                  tab === "constructors"
                    ? "bg-ink text-canvas shadow-sm"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                <Shield className="size-3.5" />
                Constructors ({constructors.length})
              </button>
            </div>

            {/* Season Year Switcher */}
            <div
              role="group"
              aria-label="Championship season year"
              className="flex items-center rounded-xl border border-hairline-strong bg-well p-1"
            >
              {SEASON_YEARS.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => handleSelectYear(yr)}
                  className={`rounded-lg px-2.5 py-1.5 font-mono text-xs font-bold transition-colors ${
                    activeYear === yr
                      ? "bg-accent text-white"
                      : "text-ink-2 hover:text-ink"
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Search Filter */}
        <div className="flex items-center gap-2 rounded-xl border border-hairline-strong bg-well px-3 py-2">
          <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search driver, code, or team…"
            aria-label="Search drivers or constructors"
            className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-muted focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="flex size-7 items-center justify-center rounded-full text-muted hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Tab Panel 1: All Drivers (Zero Horizontal Scrollbars) */}
        {tab === "drivers" && (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {loading && !standings ? (
              Array.from({ length: 10 }, (_, idx) => (
                <div
                  key={`skel-${idx}`}
                  className="h-14 rounded-xl border border-hairline bg-well/60 motion-safe:animate-pulse"
                />
              ))
            ) : error && !standings ? (
              <div className="col-span-full flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn/10 p-4 text-xs text-warn">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="rounded-full border border-warn/50 bg-surface px-3 py-1 font-mono text-[11px] font-bold text-ink"
                >
                  Retry
                </button>
              </div>
            ) : filteredDrivers.length === 0 ? (
              <p className="col-span-full rounded-xl border border-dashed border-hairline-strong p-4 text-center text-xs text-muted">
                No drivers matched &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : filteredDrivers.map((d) => {
              const teamColor = getTeamColor(d.team);
              const pct = Math.max(2, Math.round((d.points / maxDriverPts) * 100));
              const gap = Math.max(0, maxDriverPts - d.points);
              return (
                <div
                  key={d.code}
                  className="group relative flex flex-col gap-1.5 overflow-hidden rounded-xl border border-hairline bg-well/75 px-3.5 py-2.5 transition-colors hover:border-hairline-strong hover:bg-well"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className="h-8 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: teamColor }}
                      aria-hidden="true"
                    />
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        className={`w-7 shrink-0 font-mono text-xs font-extrabold tabular-nums ${
                          d.position === 1
                            ? "text-accent"
                            : d.position <= 3
                              ? "text-ink"
                              : "text-muted"
                        }`}
                      >
                        P{d.position}
                      </span>

                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-ink">
                            {d.name}
                          </span>
                          <span className="shrink-0 rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-2">
                            {d.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted">
                          <span className="truncate">{d.team}</span>
                          {d.wins > 0 && (
                            <span className="shrink-0 font-mono text-[10px] font-semibold text-gain">
                              · {d.wins} {d.wins === 1 ? "win" : "wins"}
                            </span>
                          )}
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                            · {d.position === 1 ? "LEAD" : `−${gap}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-surface sm:block">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: teamColor }}
                        />
                      </div>
                      <span className="w-16 text-right font-mono text-xs font-bold tabular-nums text-ink">
                        {d.points}{" "}
                        <span className="font-normal text-muted">{d.points === 1 ? "pt" : "pts"}</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pl-11 text-[10px] font-mono">
                    <Link
                      href={`/simulator?year=${activeYear}&driver=${encodeURIComponent(d.code)}`}
                      className="rounded border border-hairline bg-surface/80 px-1.5 py-0.5 text-ink-2 hover:border-accent hover:text-accent"
                    >
                      Sim
                    </Link>
                    <Link
                      href={`/telemetry?year=${activeYear}&driver1=${encodeURIComponent(d.code)}`}
                      className="rounded border border-hairline bg-surface/80 px-1.5 py-0.5 text-ink-2 hover:border-accent hover:text-accent"
                    >
                      Telemetry
                    </Link>
                    <Link
                      href={`/analytics?year=${activeYear}&driver=${encodeURIComponent(d.code)}`}
                      className="rounded border border-hairline bg-surface/80 px-1.5 py-0.5 text-ink-2 hover:border-accent hover:text-accent"
                    >
                      Analytics
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tab Panel 2: All Constructors (Zero Horizontal Scrollbars) */}
        {tab === "constructors" && (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {filteredConstructors.length === 0 ? (
              <p className="col-span-full rounded-xl border border-dashed border-hairline-strong p-4 text-center text-xs text-muted">
                No constructors matched &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : filteredConstructors.map((c) => {
              const teamColor = getTeamColor(c.name);
              const pct = Math.max(3, Math.round((c.points / maxConsPts) * 100));
              return (
                <div
                  key={c.name}
                  className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-well/75 px-4 py-3 transition-colors hover:border-hairline-strong hover:bg-well"
                >
                  <span
                    className="h-9 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: teamColor }}
                    aria-hidden="true"
                  />

                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`w-7 shrink-0 font-mono text-xs font-extrabold tabular-nums ${
                        c.position === 1
                          ? "text-accent"
                          : c.position <= 3
                            ? "text-ink"
                            : "text-muted"
                      }`}
                    >
                      P{c.position}
                    </span>

                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-display text-sm font-bold text-ink">
                          {c.name}
                        </span>
                        {c.wins > 0 && (
                          <span className="shrink-0 rounded-full bg-gain/15 px-2 py-0.5 font-mono text-[10px] font-bold text-gain">
                            {c.wins} {c.wins === 1 ? "WIN" : "WINS"}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: teamColor }}
                        />
                      </div>
                    </div>
                  </div>

                  <span className="w-20 shrink-0 text-right font-mono text-sm font-extrabold tabular-nums text-ink">
                    {c.points}{" "}
                    <span className="text-xs font-normal text-muted">{c.points === 1 ? "pt" : "pts"}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
