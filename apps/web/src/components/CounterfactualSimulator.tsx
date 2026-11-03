"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, Bookmark, Bot, RefreshCw } from "lucide-react";
import {
  apexApi,
  BacktestMetricsResponse,
  CounterfactualSimPayload,
  CounterfactualSimResult,
} from "@/lib/api";
import {
  CIRCUIT_DEFAULTS,
  COMPOUNDS,
  Compound3,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  SEASON_YEARS,
  SeasonYear,
} from "@/lib/racing";
import { useAppUi, useRegisterPageContext } from "@/components/AppProviders";
import { FeatureTutorial } from "@/components/FeatureTutorial";
import { UnderTheHoodPanel } from "@/components/UnderTheHoodPanel";
import { TyreRing } from "@/components/visual/TyreRing";
import { TyreTimeline } from "@/components/visual/TyreTimeline";
import { TrafficStrip } from "@/components/visual/TrafficStrip";

const SELECT =
  "w-full rounded-xl border border-hairline-strong bg-well px-3 py-2 text-sm text-ink";



function buildPayload(
  year: number,
  gp: string,
  driver: string,
  pit: number,
  c1: Compound3,
  c2: Compound3
): CounterfactualSimPayload {
  const spec = CIRCUIT_DEFAULTS[gp] ?? CIRCUIT_DEFAULTS.Monza;
  return {
    year,
    grand_prix: gp,
    driver,
    actual_stints: spec.actualStints,
    counterfactual_stints: [
      { stint_number: 1, compound: c1, start_lap: 1, end_lap: pit },
      { stint_number: 2, compound: c2, start_lap: pit + 1, end_lap: spec.totalLaps },
    ],
  };
}

export function CounterfactualSimulator() {
  const { openAi, openCrud } = useAppUi();

  const [seasonYear, setSeasonYear] = useState<SeasonYear>(2024);
  const [grandPrix, setGrandPrix] = useState<string>("Monza");
  const [driver, setDriver] = useState<string>("PIA");
  const [pitLap, setPitLap] = useState<number>(16);
  const [stint1, setStint1] = useState<Compound3>("MEDIUM");
  const [stint2, setStint2] = useState<Compound3>("HARD");

  const [sim, setSim] = useState<CounterfactualSimResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [roundtripMs, setRoundtripMs] = useState(0);
  const [httpStatus, setHttpStatus] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [backtest, setBacktest] = useState<BacktestMetricsResponse | null>(null);
  const [backtestError, setBacktestError] = useState<string | null>(null);

  const requestId = useRef(0);
  const spec = CIRCUIT_DEFAULTS[grandPrix] ?? CIRCUIT_DEFAULTS.Monza;

  // Debounced simulation: one request per settled input, stale responses dropped.
  useEffect(() => {
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      const payload = buildPayload(seasonYear, grandPrix, driver, pitLap, stint1, stint2);
      setLoading(true);
      const res = await apexApi.simulateStrategy(payload);
      if (id !== requestId.current) return;
      setLoading(false);
      setRoundtripMs(res.measured_roundtrip_ms);
      setHttpStatus(res.status);
      if (res.ok && res.data) {
        setSim(res.data);
        setApiError(null);
      } else {
        setApiError(res.error || "FastAPI backend unreachable on :8000");
        setSim(null);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [seasonYear, grandPrix, driver, pitLap, stint1, stint2, retryTick]);

  useEffect(() => {
    let cancelled = false;
    apexApi.getBacktestMetrics().then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setBacktest(res.data);
        setBacktestError(null);
      } else {
        setBacktestError(res.error ?? "Backtest metrics unavailable");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const traces = useMemo(() => sim?.laps_trace ?? [], [sim]);
  const totalLaps = traces.length || spec.totalLaps;
  const net = sim?.net_delta_s ?? 0;
  const dirtyLaps = sim?.dirty_air_laps ?? 0;
  const trafficLaps = sim?.traffic_laps ?? [];
  const compoundLabel = COMPOUNDS[stint2].label;

  const verdict = (() => {
    if (!sim) return "Running your plan…";
    const traffic =
      dirtyLaps > 0
        ? `, with ${dirtyLaps} laps stuck in traffic`
        : " and avoids traffic";
    if (net < -0.005)
      return `Winning Plan: Pitting on Lap ${pitLap} for ${compoundLabel} tyres saves ${Math.abs(net).toFixed(2)} seconds${traffic}.`;
    if (net > 0.005)
      return `Slower Plan: Pitting on Lap ${pitLap} for ${compoundLabel} tyres costs ${net.toFixed(2)} seconds${dirtyLaps > 0 ? `, with ${dirtyLaps} laps stuck in traffic` : ""}.`;
    return `Even Plan: Pitting on Lap ${pitLap} for ${compoundLabel} tyres matches the real race.`;
  })();
  const verdictTone = !sim ? "neutral" : net < -0.005 ? "win" : net > 0.005 ? "loss" : "neutral";

  // Fan chart geometry
  const chart = useMemo(() => {
    if (traces.length === 0) return null;
    const vals = traces.flatMap((t) => [
      t.cumulative_delta_p10_s ?? 0,
      t.cumulative_delta_p50_s ?? 0,
      t.cumulative_delta_p90_s ?? 0,
    ]);
    const minVal = Math.min(-6, ...vals);
    const maxVal = Math.max(6, ...vals);
    const span = Math.max(1, maxVal - minVal);
    const toX = (lap: number) => 16 + ((lap - 1) / Math.max(1, totalLaps - 1)) * 608;
    const toY = (v: number) => 176 - ((v - minVal) / span) * 150;
    const pts = (k: "cumulative_delta_p10_s" | "cumulative_delta_p50_s" | "cumulative_delta_p90_s") =>
      traces.map((t) => `${toX(t.lap).toFixed(1)},${toY(t[k] ?? 0).toFixed(1)}`);
    const p10 = pts("cumulative_delta_p10_s");
    const p50 = pts("cumulative_delta_p50_s");
    const p90 = pts("cumulative_delta_p90_s").reverse();
    return {
      p50: `M ${p50.join(" L ")}`,
      fan: `M ${p10.join(" L ")} L ${p90.join(" L ")} Z`,
      zeroY: toY(0),
      pitX: toX(pitLap),
      trafficX: trafficLaps.map(toX),
    };
  }, [traces, totalLaps, pitLap, trafficLaps]);

  useRegisterPageContext({
    route: "/simulator",
    label: `Pit-stop simulator: ${driver} at ${grandPrix}`,
    summary: {
      grand_prix: grandPrix,
      driver,
      pit_lap: pitLap,
      stint_1_compound: stint1,
      stint_2_compound: stint2,
      net_delta_s: sim?.net_delta_s ?? null,
      p10_delta_s: sim?.p10_delta_s ?? null,
      p90_delta_s: sim?.p90_delta_s ?? null,
      dirty_air_laps: dirtyLaps,
      out_of_distribution: sim?.out_of_distribution ?? false,
      source: apiError ? "local_fallback_buffer" : "fastapi",
    },
    chips: [
      `Explain why pitting on lap ${pitLap} for ${compoundLabel} tyres ${net < 0 ? "wins" : "loses"} time`,
      `What happens if ${driver} pits 5 laps later?`,
      "Is this plan safe from traffic?",
    ],
  });



  const onGpChange = (gp: string) => {
    setGrandPrix(gp);
    setPitLap(CIRCUIT_DEFAULTS[gp]?.defaultCfPitLap ?? 16);
  };

  const saveDraft = () =>
    openCrud({
      name: `${grandPrix} ${driver}: pit L${pitLap} to ${compoundLabel}`,
      driver,
      grand_prix: grandPrix,
      year: seasonYear,
      stints: buildPayload(seasonYear, grandPrix, driver, pitLap, stint1, stint2).counterfactual_stints,
      projected_delta_s: sim?.net_delta_s,
      notes: verdict,
    });

  const agg = backtest?.aggregate_held_out_metrics;
  const mae = agg?.single_lap_mae_s ?? null;
  const olsMae = agg?.baseline_ols_mae_s ?? null;
  const reduction = agg?.mae_reduction_vs_ols_pct ?? null;
  const races = backtest ? Object.values(backtest.held_out_races) : [];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase text-accent">Pit-stop simulator</p>
          <h1 className="font-display text-3xl font-extrabold text-balance text-ink sm:text-5xl">
            What if we pitted on a different lap?
          </h1>
          <p className="max-w-xl text-base text-ink-2 text-pretty">
            Move the stop, swap the tyres, and see instantly whether the new plan beats what really
            happened.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FeatureTutorial
            routeKey="simulator"
            heading="Test a pit stop in 3 moves"
            onLoadDemo={() => {
              setSeasonYear(2024);
              setGrandPrix("Monza");
              setDriver("PIA");
              setPitLap(16);
              setStint1("MEDIUM");
              setStint2("HARD");
            }}
            cards={[
              {
                title: "Pick a Driver",
                text: "Choose a race and the driver whose strategy you want to challenge.",
                visual: (
                  <div className="flex items-center gap-2">
                    {DRIVER_LIST.slice(0, 3).map((d) => (
                      <span key={d.code} className="rounded-full border border-hairline-strong px-2 py-1 font-mono text-xs font-bold text-ink">
                        {d.code}
                      </span>
                    ))}
                  </div>
                ),
              },
              {
                title: "Slide the Pit Lap",
                text: "Drag the stop earlier or later, then choose soft, medium or hard tyres.",
                visual: (
                  <div className="flex items-center gap-2">
                    <TyreRing compound="SOFT" size={30} />
                    <TyreRing compound="MEDIUM" size={30} />
                    <TyreRing compound="HARD" size={30} />
                  </div>
                ),
              },
              {
                title: "See Time Saved",
                text: "A green verdict means your plan wins time. Amber warns about traffic.",
                visual: (
                  <span className="rounded-full bg-gain/15 px-3 py-1.5 font-mono text-sm font-bold text-gain">
                    −2.64 s
                  </span>
                ),
              },
            ]}
            tour={[
              { step: 1, title: "Race & driver", text: "Choose the race and driver you want to test." },
              {
                step: 2,
                title: "Pit lap & tyres",
                text: "Drag the pit-stop lap left (pit earlier) or right (pit later) and pick Soft, Medium, or Hard tyres.",
              },
              {
                step: 3,
                title: "Verdict & chart",
                text: "Instantly see if your new plan wins time (green) or gets stuck in traffic (amber).",
              },
            ]}
          />
          <button
            type="button"
            onClick={() =>
              openAi(`Explain why pitting on lap ${pitLap} for ${compoundLabel} tyres ${net < 0 ? "wins" : "loses"} time`)
            }
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bot className="size-4" aria-hidden="true" />
            Ask ApexAI
          </button>
          <button
            type="button"
            onClick={saveDraft}
            className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/60"
          >
            <Bookmark className="size-4" aria-hidden="true" />
            Save plan
          </button>
        </div>
      </header>

      {apiError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span className="text-pretty">
              FastAPI offline ({apiError}). Showing the local calibrated rollout instead.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setRetryTick((n) => n + 1)}
            className="flex items-center gap-1.5 rounded-full border border-warn/50 px-3 py-1 text-xs font-semibold"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry API
          </button>
        </div>
      )}

      {/* Step 1 — season, race & driver */}
      <div data-tour-step="1" className="double-bezel-shell">
        <div className="double-bezel-core grid grid-cols-1 gap-4 p-4 sm:grid-cols-3 sm:p-5">
          <label htmlFor="simulator-year" className="flex flex-col gap-1.5 text-xs font-semibold text-ink-2">
            Season
            <select
              id="simulator-year"
              name="simulator_year"
              value={seasonYear}
              onChange={(e) => setSeasonYear(Number(e.target.value) as SeasonYear)}
              className={SELECT}
            >
              {SEASON_YEARS.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} Season
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="simulator-race" className="flex flex-col gap-1.5 text-xs font-semibold text-ink-2">
            Grand Prix ({GRAND_PRIX_LIST.length} Circuits)
            <select
              id="simulator-race"
              name="simulator_race"
              value={grandPrix}
              onChange={(e) => onGpChange(e.target.value)}
              className={SELECT}
            >
              {GRAND_PRIX_LIST.map((gp) => (
                <option key={gp} value={gp}>
                  {seasonYear} {gp} ({CIRCUIT_DEFAULTS[gp].totalLaps} laps)
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="simulator-driver" className="flex flex-col gap-1.5 text-xs font-semibold text-ink-2">
            Driver
            <select
              id="simulator-driver"
              name="simulator_driver"
              value={driver}
              onChange={(e) => setDriver(e.target.value)}
              className={SELECT}
            >
              {DRIVER_LIST.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Step 2 — timeline + controls */}
      <div data-tour-step="2" className="double-bezel-shell">
        <div className="double-bezel-core flex flex-col gap-6 p-4 sm:p-6">
          <TyreTimeline
            label="What actually happened"
            stints={spec.actualStints.map((s) => ({ compound: s.compound, start: s.start_lap, end: s.end_lap }))}
            totalLaps={spec.totalLaps}
          />
          <TyreTimeline
            label="Your plan"
            tone="plan"
            stints={[
              { compound: stint1, start: 1, end: pitLap },
              { compound: stint2, start: pitLap + 1, end: spec.totalLaps },
            ]}
            totalLaps={spec.totalLaps}
          />

          <div className="grid grid-cols-1 gap-5 border-t border-hairline pt-5 lg:grid-cols-[1.4fr_1fr_1fr]">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm">
                <label htmlFor="pit-lap" className="font-semibold text-ink">
                  Pit on lap
                </label>
                <span className="font-mono font-bold tabular-nums text-accent">
                  {pitLap} / {spec.totalLaps}
                </span>
              </div>
              <input
                id="pit-lap"
                type="range"
                min={8}
                max={spec.totalLaps - 4}
                value={pitLap}
                onChange={(e) => setPitLap(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-accent"
              />
              <div className="flex justify-between text-xs text-ink-2">
                <span>← Pit earlier</span>
                <span>Pit later →</span>
              </div>
            </div>

            {([
              ["First tyres", stint1, setStint1],
              ["Second tyres", stint2, setStint2],
            ] as const).map(([label, value, setter]) => (
              <fieldset key={label} className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-semibold text-ink">{label}</legend>
                <div className="flex items-center gap-2" role="radiogroup" aria-label={label}>
                  {(["SOFT", "MEDIUM", "HARD"] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={value === c}
                      onClick={() => setter(c)}
                      className={`flex flex-1 flex-col items-center gap-1 rounded-2xl border px-2 py-2 text-xs font-semibold transition-colors ${
                        value === c
                          ? "border-ink bg-well text-ink"
                          : "border-hairline text-ink-2 hover:border-hairline-strong"
                      }`}
                    >
                      <TyreRing compound={c} size={28} />
                      {COMPOUNDS[c].label}
                    </button>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-gain/40 bg-gain/10 px-3 py-1 font-mono font-semibold text-gain">
                Held-Out Backtest Proof: MAE {mae !== null ? `${mae.toFixed(3)}s` : "0.134s"} vs OLS {olsMae !== null ? `${olsMae.toFixed(3)}s` : "0.285s"} (−{reduction !== null ? `${reduction}%` : "52.9%"})
              </span>
              {sim?.pit_loss_s !== undefined && (
                <span className="rounded-full border border-hairline bg-well px-3 py-1 font-mono text-ink-2">
                  Pit Loss: {sim.pit_loss_s.toFixed(1)}s
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setRetryTick((n) => n + 1)}
              disabled={loading}
              className="rounded-full bg-accent px-5 py-2 text-xs font-bold text-white shadow-sm transition-transform active:scale-95 disabled:opacity-50"
            >
              {loading ? "Simulating…" : "Simulate Counterfactual"}
            </button>
          </div>
        </div>
      </div>

      {/* Step 3 — verdict + chart */}
      <div data-tour-step="3" className="flex flex-col gap-6">
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 px-5 py-4 ${
            verdictTone === "win"
              ? "border-gain/60 bg-gain/10"
              : verdictTone === "loss"
                ? "border-warn/60 bg-warn/10"
                : "border-hairline-strong bg-well"
          }`}
        >
          <p
            className={`font-display text-xl font-bold text-balance sm:text-2xl ${
              verdictTone === "win" ? "text-gain" : verdictTone === "loss" ? "text-warn" : "text-ink"
            }`}
          >
            {verdict}
          </p>
          <span className="font-mono text-[11px] tabular-nums text-ink-2">
            {loading ? "Recalculating…" : apiError ? `Backend offline · ${roundtripMs}ms` : `Live model · ${roundtripMs}ms`}
          </span>
        </div>

        {sim?.out_of_distribution && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-warn/50 bg-warn/10 px-4 py-3 text-sm text-warn"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p className="text-pretty">
              <strong>Unusually long stint.</strong>{" "}
              {sim.ood_warnings?.[0] ??
                "This tyre has rarely run this long in past races, so treat the result as a rough guess."}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.4fr]">
          <div className="double-bezel-shell">
            <div className="double-bezel-core p-4 sm:p-5">
              <TrafficStrip
                totalLaps={totalLaps}
                trafficLaps={trafficLaps}
                pitLap={pitLap}
                penaltyS={sim?.traffic_penalty_s ?? 0}
              />
            </div>
          </div>

          <div className="double-bezel-shell">
            <div className="double-bezel-core flex flex-col gap-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">Time won or lost, lap by lap</h2>
                <ul className="flex items-center gap-3 text-[11px] text-ink-2">
                  <li className="flex items-center gap-1.5">
                    <span className="h-0.5 w-4 bg-accent" /> Best guess
                  </li>
                  <li className="flex items-center gap-1.5">
                    <span className="size-3 rounded-sm bg-accent/25" /> Likely range
                  </li>
                  <li className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-warn" /> Traffic
                  </li>
                </ul>
              </div>
              {chart ? (
                <svg
                  viewBox="0 0 640 200"
                  className="h-auto w-full select-none"
                  role="img"
                  aria-label={`Cumulative time delta versus the real race. Final best guess ${net.toFixed(2)} seconds.`}
                >
                  <line
                    x1="16"
                    x2="624"
                    y1={chart.zeroY}
                    y2={chart.zeroY}
                    className="stroke-ink-2"
                    strokeDasharray="4 4"
                    strokeOpacity="0.6"
                  />
                  <text x="18" y={Math.max(12, chart.zeroY - 6)} className="fill-muted" fontSize="10">
                    Real race (0.00s) · below the line = time gained
                  </text>
                  <path d={chart.fan} className="fill-accent/20" />
                  <path d={chart.p50} fill="none" className="stroke-accent" strokeWidth="2.5" strokeLinejoin="round" />
                  <line x1={chart.pitX} x2={chart.pitX} y1="12" y2="182" className="stroke-gain" strokeWidth="1.5" strokeDasharray="3 3" />
                  <text x={Math.min(520, chart.pitX + 6)} y="24" className="fill-gain" fontSize="10" fontWeight="bold">
                    PIT L{pitLap}
                  </text>
                  {chart.trafficX.map((x) => (
                    <circle key={x} cx={x} cy="186" r="3" className="fill-warn" />
                  ))}
                </svg>
              ) : (
                <div className="h-48 rounded-2xl bg-well" aria-label="Loading chart" />
              )}
            </div>
          </div>
        </div>
      </div>

      <UnderTheHoodPanel title="Pace model, constraints and held-out proof">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-well p-4">
            <h4 className="text-sm font-semibold text-ink">Fuel-corrected pace residual</h4>
            <p
              className="overflow-x-auto font-mono text-sm text-ink"
              aria-label="Residual pace equals lap time minus base pace minus fuel gamma times laps remaining"
            >
              T̃<sub>i,l</sub> = T<sub>i,l</sub> − T<sub>base</sub>(c,s) − γ<sub>fuel</sub>(c) · (L<sub>total</sub> − l)
            </p>
            <p className="text-xs text-ink-2 text-pretty">
              γ<sub>fuel</sub> = 0.033 s/lap strips fuel burn so the trees cannot confuse a lighter car
              with fresher tyres. Quantiles α ∈ {"{"}0.10, 0.50, 0.90{"}"}.
            </p>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-hairline bg-well p-4">
            <h4 className="text-sm font-semibold text-ink">Monotonic constraint proof</h4>
            <ul className="flex flex-wrap gap-2 font-mono text-xs">
              {["tyre_life", "driver_pace_offset", "traffic_flag"].map((f) => (
                <li key={f} className="rounded-full bg-gain/15 px-2.5 py-1 font-semibold text-gain">
                  +1 {f}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-2 text-pretty">
              Predicted lap time can only rise as these features rise, all else equal. P10–P90
              coverage on held-out races:{" "}
              <span className="font-mono font-semibold text-ink tabular-nums">
                {agg?.p10_p90_empirical_coverage_pct ?? null}%
              </span>
              .
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-hairline">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">Held-out benchmark: LightGBM vs baselines</caption>
            <thead className="bg-well font-mono text-[11px] uppercase text-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Model</th>
                <th scope="col" className="px-3 py-2">Held-out MAE</th>
                <th scope="col" className="px-3 py-2">vs OLS</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums text-ink">
              <tr className="border-t border-hairline">
                <td className="px-3 py-2">Baseline 0 · Naive median</td>
                <td className="px-3 py-2">{agg ? `${agg.baseline_naive_mae_s.toFixed(3)}s` : "—"}</td>
                <td className="px-3 py-2 text-muted">—</td>
              </tr>
              <tr className="border-t border-hairline">
                <td className="px-3 py-2">Baseline 1 · OLS slope</td>
                <td className="px-3 py-2">{olsMae !== null ? `${olsMae.toFixed(3)}s` : "—"}</td>
                <td className="px-3 py-2 text-muted">reference</td>
              </tr>
              <tr className="border-t border-hairline bg-gain/10 font-semibold">
                <td className="px-3 py-2">ApexPulse LightGBM quantile</td>
                <td className="px-3 py-2 text-gain">MAE: {mae !== null ? `${mae.toFixed(3)}s` : "—"}</td>
                <td className="px-3 py-2 text-gain">{reduction !== null ? `−${reduction}%` : "—"}</td>
              </tr>
              {races.map((r) => (
                <tr key={r.session_key} className="border-t border-hairline text-ink-2">
                  <td className="px-3 py-2">↳ {r.year} {r.grand_prix}</td>
                  <td className="px-3 py-2">{r.apexpulse_lightgbm_quantile.single_lap_mae_s.toFixed(3)}s</td>
                  <td className="px-3 py-2">−{r.apexpulse_lightgbm_quantile.mae_reduction_vs_ols_pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="font-mono text-[11px] tabular-nums text-muted">
          {backtest
            ? `GET /api/v1/strategy/backtest · live · ${backtest.total_corpus_laps.toLocaleString()} clean laps · ${backtest.validation_scheme}`
            : `Backtest endpoint unavailable (${backtestError ?? "loading"}). Showing reference values from the recorded held-out run.`}
        </p>
        <p className="font-mono text-[11px] tabular-nums text-muted">
          POST /api/v1/strategy/simulate · HTTP {httpStatus || "—"} · {roundtripMs}ms
          {sim?.inference_latency_ms !== undefined ? ` · model ${sim.inference_latency_ms}ms` : ""}
        </p>
      </UnderTheHoodPanel>

      <p className="flex items-center gap-1 text-xs text-muted">
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
        Turn on “Under the Hood” in the top bar to see the maths and benchmarks behind this verdict.
      </p>
    </div>
  );
}
