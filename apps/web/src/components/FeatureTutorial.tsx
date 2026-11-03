"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, CircleHelp, Compass, X } from "lucide-react";

export interface TutorialCard {
  title: string;
  text: string;
  visual: React.ReactNode;
}

export interface TourStop {
  /** Matches the `data-tour-step` attribute on the live control. */
  step: 1 | 2 | 3;
  title: string;
  text: string;
}

interface FeatureTutorialProps {
  /** Per-route key, stored as `apexpulse-tutorial-seen-<routeKey>`. */
  routeKey: string;
  heading: string;
  cards: TutorialCard[];
  tour: TourStop[];
  onLoadDemo?: () => void;
}

type Mode = "closed" | "welcome" | "tour";
interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const POPOVER_W = 336;
const POPOVER_H = 188;

/**
 * Dual-layer beginner tutorial.
 * Layer 1: three-card visual welcome (first visit, or via "How It Works").
 * Layer 2: spotlight tour over elements tagged data-tour-step="1|2|3".
 */
export function FeatureTutorial({ routeKey, heading, cards, tour, onLoadDemo }: FeatureTutorialProps) {
  const storageKey = `apexpulse-tutorial-seen-${routeKey}`;
  const [mode, setMode] = useState<Mode>("closed");
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const markSeen = useCallback(() => {
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // Storage blocked: the card simply shows again next visit.
    }
  }, [storageKey]);

  // First visit per route.
  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(storageKey) === "1";
    } catch {
      seen = false;
    }
    if (!seen) {
      setMode("welcome");
      markSeen();
    }
  }, [storageKey, markSeen]);

  // Layer 1 uses the native dialog top layer.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mode === "welcome" && !dialog.open) dialog.showModal();
    if (mode !== "welcome" && dialog.open) dialog.close();
  }, [mode]);

  const current = tour[stepIndex];

  // Layer 2: locate and track the live control.
  useLayoutEffect(() => {
    if (mode !== "tour" || !current) return;
    const el = document.querySelector<HTMLElement>(`[data-tour-step="${current.step}"]`);
    if (!el) {
      setRect(null);
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });

    const measure = () => {
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const settle = window.setTimeout(measure, 350);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [mode, current]);

  useEffect(() => {
    if (mode === "tour") nextRef.current?.focus();
  }, [mode, stepIndex]);

  useEffect(() => {
    if (mode !== "tour") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMode("closed");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const startTour = () => {
    setStepIndex(0);
    setMode("tour");
  };

  const demo = () => {
    if (onLoadDemo) {
      onLoadDemo();
    }
    setMode("closed");
  };

  const isLast = stepIndex === tour.length - 1;

  // Popover placement: below the target when it fits, otherwise above.
  const popover = (() => {
    if (!rect || typeof window === "undefined") return { top: 96, left: 16 };
    const below = rect.top + rect.height + 14;
    const fitsBelow = below + POPOVER_H < window.innerHeight;
    const top = fitsBelow ? below : Math.max(12, rect.top - POPOVER_H - 14);
    const left = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - POPOVER_W - 12)
    );
    return { top, left };
  })();

  return (
    <>
      <button
        type="button"
        onClick={() => setMode("welcome")}
        className="flex items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/60"
      >
        <CircleHelp className="size-4 text-accent" aria-hidden="true" />
        How It Works
      </button>

      {/* Layer 1 — visual welcome card */}
      <dialog
        ref={dialogRef}
        className="tutorial-dialog"
        aria-labelledby={`${routeKey}-tutorial-title`}
        onClose={() => setMode((m) => (m === "welcome" ? "closed" : m))}
        onClick={(e) => {
          if (e.target === e.currentTarget) setMode("closed");
        }}
      >
        <div className="double-bezel-shell">
          <div className="double-bezel-core flex flex-col gap-6 p-5 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase text-accent">
                  How it works · 3 steps
                </p>
                <h2
                  id={`${routeKey}-tutorial-title`}
                  className="font-display text-2xl font-bold text-balance text-ink sm:text-3xl"
                >
                  {heading}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setMode("closed")}
                aria-label="Close tutorial"
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-hairline text-ink-2 hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </div>

            <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {cards.slice(0, 3).map((card, i) => (
                <li key={card.title} className="flex flex-col gap-3 rounded-2xl border border-hairline bg-well p-4">
                  <div
                    className="flex h-24 items-center justify-center rounded-xl border border-hairline bg-surface"
                    aria-hidden="true"
                  >
                    {card.visual}
                  </div>
                  <h3 className="font-display text-lg font-bold text-ink">
                    <span className="mr-1.5 text-accent tabular-nums">{i + 1}.</span>
                    {card.title}
                  </h3>
                  <p className="text-sm text-ink-2 text-pretty">{card.text}</p>
                </li>
              ))}
            </ol>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" onClick={demo} className="button-island group self-start">
                <span className="text-sm font-semibold">
                  {onLoadDemo ? "Load Demo Scenario & Try It" : "Explore Workbench"}
                </span>
                <span className="button-island-icon">
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startTour}
                  className="flex items-center gap-2 rounded-full border border-hairline-strong px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-well"
                >
                  <Compass className="size-4" aria-hidden="true" />
                  Start 3-Step Guided Tour
                </button>
                <button
                  type="button"
                  onClick={() => setMode("closed")}
                  className="rounded-full px-3 py-2.5 text-sm font-semibold text-ink-2 hover:text-ink"
                >
                  Skip
                </button>
              </div>
            </div>
          </div>
        </div>
      </dialog>

      {/* Layer 2 — spotlight tour */}
      {mode === "tour" &&
        current &&
        createPortal(
          <div className="contents">
            <div className="fixed inset-0 z-tour" aria-hidden="true" />
            {rect && (
              <div
                aria-hidden="true"
                className="pointer-events-none fixed z-tour rounded-2xl ring-2 ring-accent shadow-[0_0_0_9999px_rgb(0_0_0/0.62)]"
                style={{
                  top: rect.top - 6,
                  left: rect.left - 6,
                  width: rect.width + 12,
                  height: rect.height + 12,
                }}
              />
            )}
            <div
              role="dialog"
              aria-label={`Tour step ${stepIndex + 1} of ${tour.length}: ${current.title}`}
              className="fixed z-tour flex flex-col gap-3 rounded-2xl border border-hairline-strong bg-surface p-4 shadow-xl"
              style={{ top: popover.top, left: popover.left, width: POPOVER_W, maxWidth: "calc(100vw - 24px)" }}
            >
              <p className="font-mono text-[11px] font-semibold uppercase text-accent tabular-nums">
                Step {stepIndex + 1} of {tour.length}
              </p>
              <h3 className="font-display text-lg font-bold text-ink">{current.title}</h3>
              <p className="text-sm text-ink-2 text-pretty">{current.text}</p>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setMode("closed")}
                  className="text-xs font-semibold text-ink-2 hover:text-ink"
                >
                  Exit tour
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={stepIndex === 0}
                    onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                    className="rounded-full border border-hairline-strong px-4 py-1.5 text-sm font-semibold text-ink disabled:opacity-40"
                  >
                    Back
                  </button>
                  <button
                    ref={nextRef}
                    type="button"
                    onClick={() => (isLast ? setMode("closed") : setStepIndex((i) => i + 1))}
                    className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-white transition-transform active:scale-95"
                  >
                    {isLast ? "Done" : "Next"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
