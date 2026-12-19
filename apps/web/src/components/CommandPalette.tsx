"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Search, X } from "lucide-react";
import { CIRCUIT_NAMES } from "@/lib/circuit-meta";
import { LATEST_RACE } from "@/lib/racing";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  href: string;
}

const ROUTE_ITEMS: CommandItem[] = [
  { id: "r-home", group: "Pages", label: "Overview Home", href: "/" },
  { id: "r-standings", group: "Pages", label: "Championship Standings", href: "/standings" },
  { id: "r-sim", group: "Pages", label: "Counterfactual Strategy Simulator", href: "/simulator" },
  { id: "r-tel", group: "Pages", label: "Telemetry Comparison", href: "/telemetry" },
  { id: "r-ana", group: "Pages", label: "Analytics Workbench", href: "/analytics" },
];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allItems = useMemo<CommandItem[]>(() => {
    const circuits = CIRCUIT_NAMES.map((name) => ({
      id: `c-tel-${name}`,
      group: "Telemetry Circuits",
      label: `${name} Telemetry`,
      href: `/telemetry?year=${LATEST_RACE.year}&gp=${encodeURIComponent(name)}`,
    }));
    const sims = CIRCUIT_NAMES.map((name) => ({
      id: `c-sim-${name}`,
      group: "Strategy Circuits",
      label: `${name} Simulator`,
      href: `/simulator?year=${LATEST_RACE.year}&gp=${encodeURIComponent(name)}`,
    }));
    return [...ROUTE_ITEMS, ...circuits, ...sims];
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 12);
    return allItems.filter((item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)).slice(0, 12);
  }, [allItems, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-24 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-hairline-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-hairline px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to route or circuit (e.g. Spa, Monza, Simulator)..."
            className="w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick jump"
            className="flex size-7 items-center justify-center rounded-full text-muted hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
        <ul className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <li className="p-4 text-center text-xs text-muted">No matching routes or circuits.</li>
          ) : (
            filtered.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    router.push(item.href);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-ink hover:bg-well"
                >
                  <span>
                    <span className="mr-2 font-mono text-[10px] uppercase text-muted">{item.group}</span>
                    {item.label}
                  </span>
                  <ArrowUpRight className="size-3.5 text-muted" />
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
