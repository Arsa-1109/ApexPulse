"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("ApexPulse route error:", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col items-center justify-center px-4 py-16 text-center">
      <div className="double-bezel-shell w-full">
        <div className="double-bezel-core flex flex-col items-center gap-4 p-6 sm:p-8">
          <span className="flex size-12 items-center justify-center rounded-full bg-warn/15 text-warn">
            <AlertTriangle className="size-6" aria-hidden="true" />
          </span>
          <h1 className="font-display text-2xl font-bold text-ink">
            Workbench encountered a runtime error
          </h1>
          <p className="max-w-md text-sm text-ink-2 text-pretty">
            {error.message || "An unexpected error occurred while rendering this view."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-white transition-transform active:scale-95"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Try again
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-hairline-strong bg-well px-5 py-2 text-xs font-semibold text-ink hover:border-accent/50"
            >
              <Home className="size-4" aria-hidden="true" />
              Return to Overview
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
