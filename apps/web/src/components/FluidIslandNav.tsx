"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { apexApi, HealthResponse } from "@/lib/api";
import { Activity, ShieldCheck, AlertTriangle, ArrowUpRight, Menu, X, Cpu } from "lucide-react";

export function FluidIslandNav() {
  const [health, setHealth] = useState<{
    loading: boolean;
    ok: boolean;
    ms: number;
    data: HealthResponse | null;
    error: string | null;
  }>({
    loading: true,
    ok: false,
    ms: 0,
    data: null,
    error: null,
  });

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const probeBackend = useCallback(async () => {
    setHealth((prev) => ({ ...prev, loading: true }));
    const res = await apexApi.checkHealth();
    setHealth({
      loading: false,
      ok: res.ok,
      ms: res.measured_roundtrip_ms,
      data: res.data,
      error: res.error,
    });
  }, []);

  useEffect(() => {
    probeBackend();
    const interval = setInterval(probeBackend, 30000);
    return () => clearInterval(interval);
  }, [probeBackend]);

  return (
    <>
      {/* 56px Fixed Pit-Wall Top Telemetry Bar */}
      <header className="fixed top-0 inset-x-0 h-14 z-50 bg-[#070709]/90 backdrop-blur-xl border-b border-white/[0.08] transition-all">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between">
          {/* Brand Identity */}
          <div className="flex items-center gap-3">
            <Link
              href="#top"
              className="group flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-telemetry-crimson rounded-md"
            >
              <div className="relative flex items-center justify-center size-8 rounded-lg bg-black border border-white/10 group-hover:border-telemetry-crimson/50 transition-colors">
                <span className="size-2 rounded-full bg-telemetry-crimson animate-ping absolute" />
                <span className="size-2 rounded-full bg-telemetry-crimson relative" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-display font-extrabold text-base tracking-tight text-white group-hover:text-telemetry-crimson transition-colors">
                  APEXPULSE
                </span>
                <span className="hidden sm:inline-block font-mono text-[10px] tracking-widest uppercase text-titanium/80 bg-white/[0.04] px-1.5 py-0.5 rounded border border-white/[0.06]">
                  24CIE554
                </span>
              </div>
            </Link>

            <div className="hidden lg:flex items-center text-xs text-titanium pl-2 border-l border-white/10 font-mono">
              <span className="text-white/40 mr-1.5">ENGINE:</span>
              <span className="text-chalk font-medium">LIGHTGBM P10/50/90</span>
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <nav
            aria-label="Pit-wall telemetry navigation"
            className="hidden md:flex items-center gap-1 text-xs font-medium text-titanium"
          >
            <Link
              href="#workbench"
              className="px-3 py-1.5 rounded-full hover:text-white hover:bg-white/[0.05] transition-colors"
            >
              01 Counterfactual Lab
            </Link>
            <Link
              href="#telemetry-bento"
              className="px-3 py-1.5 rounded-full hover:text-white hover:bg-white/[0.05] transition-colors"
            >
              02 Spatial Telemetry
            </Link>
            <Link
              href="#ml-validation"
              className="px-3 py-1.5 rounded-full hover:text-white hover:bg-white/[0.05] transition-colors"
            >
              03 Backtest Proof
            </Link>
            <Link
              href="#strategy-crud"
              className="px-3 py-1.5 rounded-full hover:text-white hover:bg-white/[0.05] transition-colors"
            >
              04 Strategy CRUD
            </Link>
          </nav>

          {/* Right Column: Live FastAPI Probe + Launch CTA */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Live Probe Pill (REQ-07 Anti-TARS Invariant: real performance.now() latency) */}
            <button
              onClick={probeBackend}
              title={
                health.ok
                  ? `FastAPI Gateway Online at 127.0.0.1:8000 (Roundtrip: ${health.ms}ms). Click to re-probe.`
                  : `FastAPI Disconnected. Running on offline cached Parquet corpus. Target: 127.0.0.1:8000. Click to re-probe.`
              }
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-all ${
                health.ok
                  ? "bg-emerald-950/40 text-emerald-400 border-emerald-500/30 hover:bg-emerald-900/50"
                  : "bg-amber-950/40 text-amber-400 border-amber-500/30 hover:bg-amber-900/50"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  health.ok ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                }`}
              />
              <span className="font-semibold tabular-nums">
                {health.ok ? `LIVE · ${health.ms}ms` : "OFFLINE — CACHED AUS GP"}
              </span>
            </button>

            {/* Launch Workbench CTA */}
            <Link
              href="#workbench"
              className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-medium border border-white/10 hover:border-white/20 transition-all"
            >
              <span>Workbench</span>
              <ArrowUpRight className="size-3.5 text-titanium" />
            </Link>

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden size-9 flex items-center justify-center rounded-lg bg-white/[0.04] border border-white/10 text-chalk hover:text-white"
              aria-label="Toggle mobile menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Flyout Navigation */}
        {mobileMenuOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="md:hidden fixed inset-x-0 top-14 bg-obsidian-950/98 backdrop-blur-2xl border-b border-white/10 px-6 py-8 flex flex-col gap-4 shadow-2xl animate-hero-1"
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/10 text-xs font-mono text-titanium">
              <span>APEXPULSE TELEMETRY CONSOLE</span>
              <span className="text-white/40">v0.1.0</span>
            </div>
            <Link
              href="#workbench"
              onClick={() => setMobileMenuOpen(false)}
              className="text-lg font-display font-semibold text-chalk hover:text-telemetry-crimson transition-colors"
            >
              01 Counterfactual Strategy Lab
            </Link>
            <Link
              href="#telemetry-bento"
              onClick={() => setMobileMenuOpen(false)}
              className="text-lg font-display font-semibold text-chalk hover:text-telemetry-crimson transition-colors"
            >
              02 Spatial Telemetry Dissector (Δd = 1.0m)
            </Link>
            <Link
              href="#ml-validation"
              onClick={() => setMobileMenuOpen(false)}
              className="text-lg font-display font-semibold text-chalk hover:text-telemetry-crimson transition-colors"
            >
              03 Held-Out Backtest Proof (LightGBM)
            </Link>
            <Link
              href="#strategy-crud"
              onClick={() => setMobileMenuOpen(false)}
              className="text-lg font-display font-semibold text-chalk hover:text-telemetry-crimson transition-colors"
            >
              04 Strategy CRUD & Analytics
            </Link>

            <div className="pt-4 mt-2 border-t border-white/10 flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-titanium">FastAPI Status:</span>
                <span
                  className={
                    health.ok ? "text-emerald-400 font-medium" : "text-amber-400 font-medium"
                  }
                >
                  {health.ok ? `ONLINE (${health.ms}ms)` : "OFFLINE — CACHED AUS GP"}
                </span>
              </div>
              <Link
                href="#workbench"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full text-center py-2.5 rounded-xl bg-telemetry-crimson text-white font-medium text-sm shadow-lg shadow-telemetry-crimson/20"
              >
                Launch Workbench ↗
              </Link>
            </div>
          </div>
        )}
      </header>
    </>
  );
}
