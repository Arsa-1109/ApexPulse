"use client";

import React from "react";
import { Wrench } from "lucide-react";
import { useUnderTheHood } from "@/components/AppProviders";

/** Progressive-disclosure wrapper: renders only when "Under the Hood" is ON. */
export function UnderTheHoodPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { underTheHood } = useUnderTheHood();
  if (!underTheHood) return null;
  return (
    <section
      aria-label={`Under the Hood: ${title}`}
      className="animate-reveal flex flex-col gap-4 rounded-3xl border border-accent/40 bg-surface p-5"
    >
      <header className="flex items-center gap-2">
        <Wrench className="size-4 text-accent" aria-hidden="true" />
        <p className="font-mono text-[11px] font-semibold uppercase text-accent">Under the Hood</p>
        <h3 className="font-display text-lg font-bold text-ink">{title}</h3>
      </header>
      {children}
    </section>
  );
}
