"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, Bookmark, Bot, RefreshCw, Trophy } from "lucide-react";
import {
  apexApi,
  BacktestMetricsResponse,
  RaceStrategyRead,
  StandingsResponse,
  StintsResponse,
} from "@/lib/api";
import {
  CIRCUIT_DEFAULTS,
  COMPOUNDS,
  Compound3,
  DEG_SLOPE,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  SEASON_YEARS,
  SeasonYear,
} from "@/lib/racing";
import { useAppUi, useRegisterPageContext } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
import { UnderTheHoodPanel } from "@/components/UnderTheHoodPanel";
import { TyreRing } from "@/components/visual/TyreRing";

type Gp = "All" | (typeof GRAND_PRIX_LIST)[number];
type Drv = "All" | (typeof DRIVER_LIST)[number]["code"];
type Cmp = "All" | Compound3;

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
        active
          ? "border-ink bg-ink text-canvas"
          : "border-hairline-strong bg-well text-ink-2 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

export function AnalyticsWorkbench() {
  const { openAi, openCrud } = useAppUi();
  const [seasonYear, setSeasonYear] = useState<SeasonYear>(2024);
  const [gp, setGp] = useState<Gp>("Monza");
  const [driver, setDriver] = useState<Drv>("All");
  const [compound, setCompound] = useState<Cmp>("HARD");
  const [stintNum, setStintNum] = useState<number | "All">("All");

  const [backtest, setBacktest] = useState<BacktestMetricsResponse | null>(null);
  const [backtestErr, setBacktestErr] = useState<string | null>(null);
  const [backtestMs, setBacktestMs] = useState(0);

  const [strategies, setStrategies] = useState<RaceStrategyRead[]>([]);
  const [strategiesErr, setStrategiesErr] = useState<string | null>(null);
  const [strategiesLoaded, setStrategiesLoaded] = useState(false);

  // Dynamic Standings & Filtered Stints
  const [standings, setStandings] = useState<StandingsResponse | null>(null);
  const [standingsErr, setStandingsErr] = useState<string | null>(null);

  const [stintsData, setStintsData] = useState<StintsResponse | null>(null);
  const [stintsErr, setStintsErr] = useState<string | null>(null);
  const [stintsLoading, setStintsLoading] = useState(false);
  const [stintsMs, setStintsMs] = useState(0);

  // Load standings & strategies & backtest on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [bt, st, sd] = await Promise.all([
        apexApi.getBacktestMetrics(),
        apexApi.listStrategies(),
        apexApi.getStandings(seasonYear),
      ]);
      if (cancelled) return;
      setBacktestMs(bt.measured_roundtrip_ms);
      if (bt.ok && bt.data) setBacktest(bt.data);
      else setBacktestErr(bt.error ?? "Backtest metrics unavailable");

      if (st.ok && st.data) setStrategies(st.data);
      else setStrategiesErr(st.error ?? "Saved strategies unavailable");
      setStrategiesLoaded(true);

      if (sd.ok && sd.data) setStandings(sd.data);
      else setStandingsErr(sd.error ?? "Championship standings unavailable");
    })();
    return () => {
      cancelled = true;
    };
  }, [seasonYear]);

  // Filter stints from backend when filters change
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStintsLoading(true);
      const res = await apexApi.getStints({
        year: seasonYear,
        grand_prix: gp,
        driver,
        compound,
        stint_number: stintNum === "All" ? undefined : stintNum,
      });
      if (cancelled) return;
      setStintsLoading(false);
      setStintsMs(res.measured_roundtrip_ms);
      if (res.ok && res.data) {
        setStintsData(res.data);
        setStintsErr(null);
      } else {
        setStintsErr(res.error ?? "Filtered stints query failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seasonYear, gp, driver, compound, stintNum]);

  const circuits = gp === "All" ? GRAND_PRIX_LIST.map((g) => CIRCUIT_DEFAULTS[g]).filter(Boolean) : [CIRCUIT_DEFAULTS[gp]].filter(Boolean);
  const pitLoss = stintsData?.kpis?.pit_loss_sec ?? (circuits.length > 0 ? circuits.reduce((s, c) => s + c.pitLossS, 0) / circuits.length : 24.2);
  const lapsLabel =
    gp === "All"
      ? `${Math.min(...circuits.map((c) => c.totalLaps))}–${Math.max(...circuits.map((c) => c.totalLaps))}`
      : String(circuits[0]?.totalLaps ?? 53);

  const avgSlope = stintsData?.kpis?.deg_slope_sec_per_lap ?? null;

  const race = useMemo(() => {
    if (!backtest || gp === "All") return null;
    return Object.values(backtest.held_out_races).find((r) => r.grand_prix.includes(gp)) ?? null;
  }, [backtest, gp]);
  const mae = race
    ? race.apexpulse_lightgbm_quantile.single_lap_mae_s
    : backtest?.aggregate_held_out_metrics.single_lap_mae_s;

  const matching = useMemo(
    () =>
      strategies.filter(
        (s) =>
          (gp === "All" || s.grand_prix === gp) &&
          (driver === "All" || s.driver === driver) &&
          (compound === "All" || s.stints?.some((st) => st.compound === compound))
      ),
    [strategies, gp, driver, compound]
  );
  const bestPlan = matching
    .filter((s) => typeof s.projected_delta_s === "number")
    .sort((a, b) => (a.projected_delta_s ?? 0) - (b.projected_delta_s ?? 0))[0];

  const filterSummary = {
    grand_prix: gp,
    driver,
    compound,
    pit_loss_s: Number(pitLoss.toFixed(1)),
    wear_slope_s_per_lap: avgSlope !== null ? Number(avgSlope.toFixed(3)) : null,
    lap_count: stintsData?.kpis?.lap_count ?? 0,
    mean_lap_time_s: stintsData?.kpis?.mean_lap_time ?? 0,
    held_out_mae_s: mae ?? null,
    saved_plans_matching: matching.length,
  };

  const filterWords = [gp, driver, compound].filter((v) => v !== "All").join(", ") || "the whole season";
  const question = `What stands out for ${filterWords}?`;

  useRegisterPageContext({
    route: "/analytics",
    label: `Season analytics (${filterWords})`,
    summary: filterSummary,
    chips: [
      question,
      "Which tyre compound degrades fastest here?",
      "Is pitting early or late better at this circuit?",
    ],
  });



  const saveView = () =>
    openCrud({
      name: `Analytics view: ${filterWords}`,
      driver: driver === "All" ? "PIA" : driver,
      grand_prix: gp === "All" ? "Monza" : gp,
      year: seasonYear,
      stints: CIRCUIT_DEFAULTS[gp === "All" ? "Monza" : gp].actualStints,
      notes: `Filters: ${JSON.stringify({ gp, driver, compound })}`,
    });

  const maxSlope = Math.max(...Object.values(DEG_SLOPE));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase text-accent">Season analytics</p>
          <h1 className="font-display text-3xl font-extrabold text-balance text-ink sm:text-5xl">
            How do tyres and pit stops shape a race?
          </h1>
          <p className="max-w-xl text-base text-ink-2 text-pretty">
            Live-synced Jolpica standings and multi-filter stint telemetry from green-flag racing laps.
          </p>
        </div>
        <FeatureTutorial
          routeKey="analytics"
          heading="Explore the season in 3 steps"
          onLoadDemo={() => {
            setSeasonYear(2024);
            setGp("Monza");
            setDriver("LEC");
            setCompound("HARD");
            setStintNum("All");
          }}
          cards={[
            {
              title: "Filter the Season",
              text: "Pick a circuit, a driver, or a tyre to narrow the picture.",
              visual: (
                <div className="flex gap-1.5">
                  {["Monza", "PIA", "H"].map((t) => (
                    <span key={t} className="rounded-full border border-hairline-strong px-2.5 py-1 text-xs font-bold text-ink">
                      {t}
                    </span>
                  ))}
                </div>
              ),
            },
            {
              title: "Scan the Cards",
              text: "Compare pit-lane cost, tyre wear and model accuracy in one glance.",
              visual: (
                <div className="flex items-end gap-1.5">
                  {[18, 34, 52].map((h) => (
                    <span key={h} className="w-6 rounded-t bg-accent" style={{ height: h }} />
                  ))}
                </div>
              ),
            },
            {
              title: "Save or Ask",
              text: "Send what you found to ApexAI or save it as a strategy.",
              visual: (
                <div className="flex items-center gap-2 text-ink">
                  <Bot className="size-7" />
                  <Bookmark className="size-7" />
                </div>
              ),
            },
          ]}
          tour={[
            { step: 1, title: "Filter bar", text: "Filter by circuit, driver, or tyre type." },
            { step: 2, title: "Visual cards", text: "Compare pit-lane time loss, tyre wear and model accuracy at a glance." },
            { step: 3, title: "Save & ask", text: "Send your findings to ApexAI, or save them as a strategy from here or the top bar." },
          ]}
        />
      </header>

      {/* Championship Standings Ribbon */}
      {standings && standings.drivers.length > 0 && (
        <section aria-label="Live championship standings" className="double-bezel-shell">
          <div className="double-bezel-core flex flex-col gap-2 p-3 sm:p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-muted">
              <span className="flex items-center gap-1.5">
                <Trophy className="size-3.5 text-accent" />
                {seasonYear} Formula 1 Championship Standings ({standings.source === "jolpica_live" ? "Jolpica Live" : "Verified Season Snapshot"})
              </span>
              <span className="font-mono text-[11px] text-ink-2">Top Drivers</span>
            </div>
            <div className="thin-scroll flex gap-2.5 overflow-x-auto pb-1">
              {standings.drivers.slice(0, 8).map((d) => (
                <div
                  key={d.code}
                  className="flex shrink-0 items-center gap-2 rounded-xl border border-hairline bg-well px-3 py-1.5 text-xs"
                >
                  <span className="font-mono font-bold text-accent">P{d.position}</span>
                  <span className="font-semibold text-ink">{d.code}</span>
                  <span className="text-[11px] text-muted">{d.team}</span>
                  <span className="font-mono font-semibold tabular-nums text-ink">{d.points} pts</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Step 1 — filter bar */}
      <div data-tour-step="1" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-muted">Championship Season</span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Season Year">
                {SEASON_YEARS.map((yr) => (
                  <Chip key={yr} active={seasonYear === yr} onClick={() => setSeasonYear(yr)}>
                    {yr}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-muted">Stint Number</span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Stint Number">
                {(["All", 1, 2, 3] as const).map((st) => (
                  <Chip key={String(st)} active={stintNum === st} onClick={() => setStintNum(st)}>
                    {st === "All" ? "All Stints" : `Stint ${st}`}
                  </Chip>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Grand Prix">
            <span className="text-xs font-semibold text-muted">Grand Prix</span>
            <div className="flex flex-wrap gap-2">
              {(["All", ...GRAND_PRIX_LIST] as Gp[]).map((g) => (
                <Chip key={g} active={gp === g} onClick={() => setGp(g)}>
                  {g}
                </Chip>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Driver">
            <span className="text-xs font-semibold text-muted">Driver</span>
            <div className="flex flex-wrap gap-2">
              {(["All", ...DRIVER_LIST.map((d) => d.code)] as Drv[]).map((d) => (
                <Chip key={d} active={driver === d} onClick={() => setDriver(d)}>
                  {d}
                </Chip>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Tyre compound">
            <span className="text-xs font-semibold text-muted">Tyre compound</span>
            <div className="flex flex-wrap gap-2">
              <Chip active={compound === "All"} onClick={() => setCompound("All")}>
                All
              </Chip>
              {(["SOFT", "MEDIUM", "HARD"] as const).map((c) => (
                <Chip key={c} active={compound === c} onClick={() => setCompound(c)}>
                  <TyreRing compound={c} size={18} />
                  {COMPOUNDS[c].label}
                </Chip>
              ))}
            </div>
          </div>
          </div>
        </div>
      </div>

      {(backtestErr || strategiesErr || stintsErr || standingsErr) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="text-pretty">
            {[
              backtestErr && `Model accuracy: ${backtestErr}`,
              strategiesErr && `Saved plans: ${strategiesErr}`,
              stintsErr && `Stint analytics: ${stintsErr}`,
              standingsErr && `Standings: ${standingsErr}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}

      {/* Step 2 — KPI cards */}
      <section data-tour-step="2" aria-label="Key numbers" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          {
            label: "Fastest Lap",
            value: stintsLoading
              ? "…"
              : stintsData?.kpis?.fastest_lap
                ? `${stintsData.kpis.fastest_lap.toFixed(3)}s`
                : "—",
            note: stintsData?.kpis?.mean_lap_time
              ? `Mean pace: ${stintsData.kpis.mean_lap_time.toFixed(2)}s (${stintsData.kpis.lap_count} laps)`
              : "Clean green-flag racing laps",
            bar: stintsData?.kpis?.fastest_lap ? 82 : 0,
            tone: "bg-gain",
          },
          {
            label: compound === "All" ? "Mean Stint Degradation" : `${COMPOUNDS[compound].label} Degradation`,
            value: stintsLoading ? "…" : avgSlope !== null ? `${avgSlope.toFixed(3)}s/lap` : "—",
            note: `Fuel-corrected slope (${lapsLabel} laps)`,
            bar: avgSlope !== null ? Math.min(100, (avgSlope / maxSlope) * 100) : 0,
            tone: "bg-accent",
          },
          {
            label: "Pit Lane Loss",
            value: `${pitLoss.toFixed(1)}s`,
            note: gp === "All" ? "Average across season" : `${gp} pit turnaround loss`,
            bar: Math.min(100, (pitLoss / 30) * 100),
            tone: "bg-warn",
          },
          {
            label: "Total Race Time",
            value: stintsLoading
              ? "…"
              : stintsData?.kpis?.total_race_time
                ? `${stintsData.kpis.total_race_time.toFixed(1)}s`
                : `${((stintsData?.kpis?.mean_lap_time || 84.5) * 53).toFixed(1)}s`,
            note: bestPlan
              ? `Saved plan delta: ${bestPlan.projected_delta_s!.toFixed(2)}s (${matching.length} saved)`
              : `Cumulative race horizon (${matching.length} saved plans)`,
            bar: Math.min(100, Math.max(25, matching.length * 20)),
            tone: "bg-contender",
          },
        ].map((k) => (
          <article key={k.label} className="double-bezel-shell">
            <div className="double-bezel-core flex h-full flex-col gap-2 p-4">
              <span className="text-xs font-semibold text-muted">{k.label}</span>
              <span className="font-display text-3xl font-extrabold tabular-nums text-ink">{k.value}</span>
              <div className="h-1.5 overflow-hidden rounded-full bg-well" aria-hidden="true">
                <div className={`h-full rounded-full ${k.tone}`} style={{ width: `${k.bar}%` }} />
              </div>
              <span className="truncate text-xs text-ink-2">{k.note}</span>
            </div>
          </article>
        ))}
      </section>

      {/* Step 3 — wear bars and actions */}
      <div data-tour-step="3" className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="double-bezel-shell" aria-label="Tyre degradation comparison">
          <div className="double-bezel-core flex flex-col gap-4 p-4 sm:p-6">
            <div>
              <h2 className="text-sm font-semibold text-ink">How fast each tyre loses pace</h2>
              <p className="text-xs text-ink-2">Seconds lost per lap of tyre age (model-calibrated). Shorter is better.</p>
            </div>
            <ul className="flex flex-col gap-3">
              {(["SOFT", "MEDIUM", "HARD"] as const).map((c) => {
                const dim = compound !== "All" && compound !== c;
                return (
                  <li key={c} className={`flex items-center gap-3 ${dim ? "opacity-40" : ""}`}>
                    <TyreRing compound={c} size={32} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-baseline justify-between text-sm">
                        <span className="font-semibold text-ink">{COMPOUNDS[c].label}</span>
                        <span className="font-mono text-xs font-bold tabular-nums text-ink">
                          {DEG_SLOPE[c].toFixed(3)} s/lap
                        </span>
                      </div>
                      <div className="h-3 overflow-hidden rounded-full bg-well">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${(DEG_SLOPE[c] / maxSlope) * 100}%`, backgroundColor: COMPOUNDS[c].color }}
                        />
                      </div>
                      <span className="text-xs text-ink-2">
                        {COMPOUNDS[c].note} · loses a full second every ~{Math.round(1 / DEG_SLOPE[c])} laps
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section className="double-bezel-shell" aria-label="Next actions">
          <div className="double-bezel-core flex h-full flex-col justify-between gap-4 p-4 sm:p-6">
            <div>
              <h2 className="text-sm font-semibold text-ink">Do something with this view</h2>
              <p className="mt-1 text-sm text-ink-2 text-pretty">
                Viewing: <span className="font-semibold text-ink">{filterWords}</span>.
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <button type="button" onClick={() => openAi(question)} className="button-island group w-full">
                <span className="text-sm font-semibold">Ask ApexAI about this</span>
                <span className="button-island-icon">
                  <Bot className="size-4" aria-hidden="true" />
                </span>
              </button>
              <button
                type="button"
                onClick={saveView}
                className="flex items-center justify-between rounded-full border border-hairline-strong px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-well"
              >
                Save this view as a strategy
                <Bookmark className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Filtered Stint Telemetry Table */}
      {stintsData && stintsData.stints.length > 0 && (
        <section aria-label="Filtered stint runs table" className="double-bezel-shell">
          <div className="double-bezel-core flex flex-col gap-3 p-4 sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">Historical Stint Telemetry Data</h2>
                <p className="text-xs text-ink-2">
                  Matching green-flag stints ({stintsData.stints.length} stints, {stintsData.kpis.lap_count} laps queried in {stintsMs}ms)
                </p>
              </div>
            </div>
            <div className="thin-scroll overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline text-muted">
                    <th className="py-2 pr-3 font-semibold">Driver</th>
                    <th className="py-2 pr-3 font-semibold">Grand Prix</th>
                    <th className="py-2 pr-3 font-semibold">Stint #</th>
                    <th className="py-2 pr-3 font-semibold">Tyre</th>
                    <th className="py-2 pr-3 font-semibold">Laps Window</th>
                    <th className="py-2 pr-3 font-semibold">Lap Count</th>
                    <th className="py-2 pr-3 font-semibold">Mean Pace</th>
                    <th className="py-2 pr-3 font-semibold">Fastest Lap</th>
                    <th className="py-2 font-semibold">Degradation Slope</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {stintsData.stints.slice(0, 15).map((s, idx) => (
                    <tr key={`${s.session_key}-${s.driver}-${s.stint_number}-${idx}`} className="hover:bg-well/50">
                      <td className="py-2.5 pr-3 font-bold text-ink">{s.driver}</td>
                      <td className="py-2.5 pr-3 text-ink-2">{s.grand_prix} {s.year}</td>
                      <td className="py-2.5 pr-3 font-mono">Stint {s.stint_number}</td>
                      <td className="py-2.5 pr-3">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <TyreRing compound={s.compound as Compound3} size={16} />
                          {s.compound}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-muted">L{s.start_lap} – L{s.end_lap}</td>
                      <td className="py-2.5 pr-3 font-mono">{s.lap_count} laps</td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-ink">{s.mean_lap_time.toFixed(3)}s</td>
                      <td className="py-2.5 pr-3 font-mono text-gain">{s.fastest_lap.toFixed(3)}s</td>
                      <td className="py-2.5 font-mono text-warn">+{s.deg_slope_sec_per_lap.toFixed(3)}s/lap</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <UnderTheHoodPanel title="Filter payload and data sources">
        <pre className="thin-scroll overflow-auto rounded-2xl border border-hairline bg-well p-3 font-mono text-xs text-ink-2">
          {JSON.stringify(filterSummary, null, 2)}
        </pre>
        <p className="font-mono text-[11px] tabular-nums text-muted">
          GET /api/v1/analytics/standings · {standings ? `live (${standings.source})` : "unavailable"} · GET
          /api/v1/analytics/stints · {stintsData ? `live · ${stintsMs}ms` : "unavailable"} · GET
          /api/v1/strategy/backtest · {backtest ? `live · ${backtestMs}ms` : "unavailable"} · GET
          /api/v1/strategies/ · {strategiesLoaded && !strategiesErr ? "live" : "unavailable"}.
        </p>
      </UnderTheHoodPanel>

      <p className="flex items-center gap-1 text-xs text-muted">
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
        Turn on “Under the Hood” in the top bar for the raw filter payload and data sources.
      </p>
    </div>
  );
}
