"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { FluidIslandNav } from "@/components/FluidIslandNav";
import { TelemetryPreviewCard } from "@/components/landing/TelemetryPreviewCard";
import { BentoWorkbenchSection } from "@/components/BentoWorkbenchSection";
import {
  ArrowUpRight,
  ShieldAlert,
  Cpu,
  Layers,
  ChevronRight,
  GitBranch,
  ExternalLink,
  Code2,
} from "lucide-react";

export default function LandingPage() {
  // Scroll reveal IntersectionObserver (awwwards-motion-design)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );

    document.querySelectorAll(".reveal-on-scroll").forEach((el) => {
      observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  return (
    <div className="relative min-h-[100dvh] bg-[#060608] text-white overflow-x-hidden">
      {/* Skip to Content for Accessibility (baseline-ui) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-telemetry-crimson focus:text-white focus:rounded-lg focus:shadow-xl focus:outline-none"
      >
        Skip to main content
      </a>

      {/* Background Pit-Wall Grid & Ambient Glow */}
      <div className="pointer-events-none fixed inset-0 z-0 bg-telemetry-grid opacity-70" />
      <div className="pointer-events-none fixed inset-0 z-0 bg-telemetry-radial opacity-60" />

      {/* Step 7 / Section 1: 56px Pit-Wall Top Telemetry Bar */}
      <FluidIslandNav />

      {/* Main Content Area */}
      <main id="main-content" className="relative z-10 pt-14">
        {/* ================================================================= */}
        {/* SECTION 2: ARCHITECTURE B ASYMMETRIC SPLIT HERO */}
        {/* ================================================================= */}
        <section
          id="top"
          className="relative min-h-[calc(100dvh-56px)] flex items-center max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16"
        >
          <div className="w-full grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] items-center gap-12 lg:gap-8">
            {/* Left Column: Typographic Anchor */}
            <div className="flex flex-col items-start justify-center">
              {/* Eyebrow Micro-Pill */}
              <div className="animate-hero-1 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] backdrop-blur-md mb-6">
                <span className="size-2 rounded-full bg-telemetry-crimson" />
                <span className="font-mono text-[11px] uppercase tracking-wider text-titanium font-medium">
                  Formula 1 Counterfactual Strategy &amp; 1.0m Telemetry
                </span>
              </div>

              {/* Viewport-Scale Headline (Syne font-display, line-height 0.94) */}
              <h1 className="animate-hero-2 font-display text-4xl sm:text-6xl lg:text-[4.75rem] font-extrabold tracking-[-0.035em] leading-[0.96] text-chalk text-balance mb-6">
                Simulate the pit stop not taken.
              </h1>

              {/* Muted Subtext strictly <= 20 words (awwwards-hero-section Phase 3) */}
              <p className="animate-hero-3 font-sans text-base sm:text-lg text-titanium text-pretty leading-relaxed max-w-xl mb-8">
                Backtested gradient-boosted stint counterfactuals and 1.0 m spatial
                telemetry dissection for Formula 1 race engineering.
              </p>

              {/* Single Hero CTA: Button-in-Button Island Architecture */}
              <div className="animate-hero-4 flex items-center">
                <Link
                  href="#workbench"
                  id="hero-cta"
                  className="button-island group"
                >
                  <span className="font-mono text-xs sm:text-sm tracking-wider uppercase font-bold">
                    Launch Strategy Workbench
                  </span>
                  <div className="button-island-icon">
                    <ArrowUpRight className="size-4 text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                </Link>
              </div>

              {/* Verification Micro-Badges */}
              <div className="animate-hero-4 flex flex-wrap items-center gap-4 mt-10 pt-6 border-t border-white/[0.06] text-xs font-mono text-titanium/80">
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-emerald-400" />
                  <span>LightGBM P10/P50/P90</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-cyan-400" />
                  <span>Uniform Δd = 1.0m</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-amber-400" />
                  <span>Zero Data Leakage Split</span>
                </div>
              </div>
            </div>

            {/* Right Column: Interactive Pit-Wall Telemetry Card */}
            <div className="animate-hero-console flex items-center justify-center w-full">
              <TelemetryPreviewCard />
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* SECTIONS 3, 4, 5: BENTO, PROOF, MARQUEE & CRUD WORKBENCH */}
        {/* ================================================================= */}
        <div id="workbench">
          <BentoWorkbenchSection />
        </div>

        {/* ================================================================= */}
        {/* SECTION 5 (SUPPLEMENTAL): MATHEMATICAL RIGOUR STRIP */}
        {/* ================================================================= */}
        <section className="reveal-on-scroll bg-[#08080C] border-y border-white/[0.06] py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="double-bezel-shell">
              <div className="double-bezel-core p-8 flex flex-col md:flex-row items-center justify-between gap-8">
                <div className="flex flex-col gap-2 max-w-xl">
                  <span className="font-mono text-xs uppercase tracking-widest text-telemetry-crimson font-bold">
                    MATHEMATICAL RIGOUR &amp; FORMULATION
                  </span>
                  <h3 className="font-display text-2xl font-bold text-chalk">
                    Fuel-Corrected Pace Residual Equation
                  </h3>
                  <p className="text-xs text-titanium font-mono leading-relaxed">
                    By explicitly removing linear fuel mass burn penalty (γ_fuel ≈ 0.033 s/lap),
                    we prevent the machine learning tree from conflating mass loss with tyre life:
                  </p>
                  <div className="bg-black/60 p-3 rounded-xl border border-white/10 font-mono text-sm sm:text-base text-cyan-300 overflow-x-auto">
                    T̃_i,l = T_i,l - T_base(c,s) - γ_fuel(c) · (L_total - l)
                  </div>
                </div>

                <div className="flex flex-col gap-3 min-w-[280px] bg-black/40 p-4 rounded-xl border border-white/5 font-mono text-xs">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-titanium">Validation Strategy:</span>
                    <span className="text-emerald-400 font-bold">
                      GroupKFold(session_key)
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-titanium">Monotonic Constraints:</span>
                    <span className="text-chalk font-semibold">
                      +1 on tyre_life
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-titanium">Traffic Hazard Horizon:</span>
                    <span className="text-amber-400 font-semibold">
                      Gap &lt; 1.5s Flagged
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-titanium">Quantile Loss Band:</span>
                    <span className="text-cyan-400 font-semibold">
                      α ∈ &#123;0.10, 0.50, 0.90&#125;
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* FINAL CTA BANNER */}
        {/* ================================================================= */}
        <section className="reveal-on-scroll py-24 text-center max-w-4xl mx-auto px-4">
          <div className="flex flex-col items-center gap-6">
            <span className="font-mono text-xs uppercase tracking-widest text-telemetry-crimson font-bold">
              GET STARTED
            </span>
            <h2 className="font-display text-4xl sm:text-5xl font-extrabold text-chalk tracking-tight text-balance">
              Engineered for the pit wall. Ready for your analysis.
            </h2>
            <p className="font-sans text-titanium text-sm sm:text-base max-w-xl text-pretty">
              Inspect telemetry traces, simulate counterfactual pit stops, and verify
              out-of-sample ML bounds across the 2023–2025 Formula 1 seasons.
            </p>
            <div className="pt-2">
              <Link href="#strategy-crud" className="button-island group">
                <span className="font-mono text-xs sm:text-sm tracking-wider uppercase font-bold">
                  Open Strategy CRUD Workbench
                </span>
                <div className="button-island-icon">
                  <ArrowUpRight className="size-4 text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </div>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* ===================================================================== */}
      {/* SECTION 6: DARK PIT-WALL FOOTER */}
      {/* ===================================================================== */}
      <footer className="relative z-10 border-t border-white/[0.08] bg-[#070709] py-12 text-titanium">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          {/* Left: Brand & Course Credits */}
          <div className="flex flex-col items-center md:items-start gap-1">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-telemetry-crimson" />
              <span className="font-display font-bold text-white tracking-tight">
                APEXPULSE
              </span>
              <span className="font-mono text-xs text-titanium/80 bg-white/[0.04] px-1.5 py-0.5 rounded border border-white/5">
                24CIE554
              </span>
            </div>
            <p className="text-xs text-titanium/70">
              Full Stack Development · Ramaiah Institute of Technology, Bengaluru
            </p>
            <p className="text-xs text-titanium/90 font-mono mt-1">
              Engineering Team:{" "}
              <span className="text-chalk font-semibold">
                Arya Salimatt (1MS24CI024)
              </span>{" "}
              &amp;{" "}
              <span className="text-chalk font-semibold">
                Aditya Jibrael (1MS24CI008)
              </span>
            </p>
          </div>

          {/* Right: Quick Links & Guide */}
          <div className="flex flex-wrap items-center gap-6 text-xs font-mono">
            <Link
              href="#top"
              className="hover:text-white transition-colors"
            >
              Back to Top ↑
            </Link>
            <Link
              href="#workbench"
              className="hover:text-white transition-colors"
            >
              Counterfactual Lab
            </Link>
            <Link
              href="#telemetry-bento"
              className="hover:text-white transition-colors"
            >
              1.0m Telemetry
            </Link>
            <Link
              href="#ml-validation"
              className="hover:text-white transition-colors"
            >
              ML Proof
            </Link>
            <a
              href="http://127.0.0.1:8000/docs"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 hover:text-white transition-colors"
            >
              <span>FastAPI Swagger</span>
              <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
