"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { apexApi, HealthResponse } from "@/lib/api";
import { useAppUi, useTheme, ThemeChoice } from "@/components/AppProviders";
import { Bot, Bookmark, Menu, Monitor, Moon, Sun, X } from "lucide-react";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/standings", label: "Standings" },
  { href: "/simulator", label: "Simulator" },
  { href: "/telemetry", label: "Telemetry" },
  { href: "/analytics", label: "Analytics" },
] as const;

const THEME_OPTIONS: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "light", label: "Light", Icon: Sun },
];

function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="flex items-center rounded-full border border-hairline bg-well p-0.5"
    >
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} theme`}
            title={`${label} theme`}
            onClick={() => setTheme(value)}
            className={`flex size-7 items-center justify-center rounded-full transition-colors ${
              active ? "bg-ink text-canvas" : "text-ink-2 hover:text-ink"
            }`}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

export function FluidIslandNav() {
  const pathname = usePathname();
  const { openAi, openCrud } = useAppUi();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [health, setHealth] = useState<{
    loading: boolean;
    ok: boolean;
    ms: number;
    data: HealthResponse | null;
    error: string | null;
  }>({ loading: true, ok: false, ms: 0, data: null, error: null });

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
    const interval = setInterval(() => {
      if (!document.hidden) void probeBackend();
    }, 30000);
    const onVisibility = () => {
      if (!document.hidden) void probeBackend();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [probeBackend]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileMenuOpen]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const healthPill = (
    <button
      type="button"
      onClick={probeBackend}
      title={
        health.ok
          ? `Live data connected (${health.ms}ms). Click to refresh.`
          : `Live data unavailable. Click to retry.`
      }
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-1 font-mono text-[10px] font-semibold transition-colors sm:px-2.5 sm:text-[11px] ${
        health.ok
          ? "border-gain/40 bg-gain/10 text-gain"
          : "border-warn/40 bg-warn/10 text-warn"
      }`}
    >
      <span
        className={`size-1.5 shrink-0 rounded-full ${health.ok ? "bg-gain" : "bg-warn"}`}
        aria-hidden="true"
      />
      <span className="tabular-nums">
        {health.loading && !health.ok && health.ms === 0 ? (
          <>
            <span className="sm:hidden">…</span>
            <span className="hidden sm:inline">Connecting…</span>
          </>
        ) : health.ok ? (
          <>
            <span>LIVE</span>
            <span className="hidden sm:inline"> {health.ms}ms</span>
          </>
        ) : (
          "OFFLINE"
        )}
      </span>
    </button>
  );

  const aiButton = (
    <button
      type="button"
      onClick={() => openAi()}
      aria-label="Open ApexAI race engineer"
      title="ApexAI race engineer"
      className="flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-well px-3 text-xs font-semibold text-ink transition-colors hover:border-hairline-strong"
    >
      <Bot className="size-4" aria-hidden="true" />
      <span className="hidden 2xl:inline">ApexAI</span>
    </button>
  );

  const crudButton = (
    <button
      type="button"
      onClick={() => openCrud()}
      aria-label="Open saved strategies"
      title="Saved strategies"
      className="flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-well px-3 text-xs font-semibold text-ink transition-colors hover:border-hairline-strong"
    >
      <Bookmark className="size-4" aria-hidden="true" />
      <span className="hidden 2xl:inline">Strategies</span>
    </button>
  );

  return (
    <header className="fixed inset-x-3 top-3 z-nav">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 rounded-3xl border border-hairline-strong bg-surface/85 px-2.5 backdrop-blur-xl sm:gap-3 sm:px-4">
        <Link
          href="/"
          className="group flex min-w-0 shrink-0 items-center gap-2 rounded-full sm:gap-2.5"
          aria-label="ApexPulse home"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-hairline-strong bg-canvas">
            <span className="size-2.5 rounded-full bg-accent" />
          </span>
          <span className="font-display text-sm font-extrabold text-ink sm:text-base">APEXPULSE</span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden items-center gap-0.5 whitespace-nowrap text-xs font-semibold lg:flex"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isActive(link.href)
                  ? "bg-ink text-canvas"
                  : "text-ink-2 hover:bg-well hover:text-ink"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <ThemeSwitcher />
          {aiButton}
          {crudButton}
          {healthPill}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 lg:hidden sm:gap-2">
          {healthPill}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-menu"
            className="flex size-11 shrink-0 items-center justify-center rounded-full border border-hairline bg-well text-ink"
          >
            {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div
          id="mobile-menu"
          className="animate-reveal mx-auto mt-2 flex max-w-7xl flex-col gap-4 rounded-3xl border border-hairline-strong bg-surface/95 p-4 backdrop-blur-xl lg:hidden"
        >
          <nav aria-label="Primary mobile" className="flex flex-col gap-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive(link.href) ? "page" : undefined}
                className={`rounded-2xl px-4 py-3 font-display text-lg font-semibold ${
                  isActive(link.href) ? "bg-ink text-canvas" : "text-ink hover:bg-well"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-4">
            <ThemeSwitcher />
            {aiButton}
            {crudButton}
          </div>
        </div>
      )}
    </header>
  );
}
