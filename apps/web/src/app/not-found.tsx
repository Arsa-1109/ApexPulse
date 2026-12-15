import Link from "next/link";
import { ArrowUpRight, Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col items-center justify-center px-4 py-16 text-center">
      <div className="double-bezel-shell w-full">
        <div className="double-bezel-core flex flex-col items-center gap-4 p-6 sm:p-8">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-xs font-bold text-accent">
            <Compass className="size-3.5" aria-hidden="true" />
            404 · SECTOR NOT FOUND
          </span>
          <h1 className="font-display text-3xl font-extrabold text-ink">
            Off-track telemetry route
          </h1>
          <p className="max-w-md text-sm text-ink-2 text-pretty">
            This pit-wall route does not exist. Jump back to one of the active ApexPulse workbenches below.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-ink px-4 py-2 font-mono text-xs font-semibold text-canvas"
            >
              Overview <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
            <Link
              href="/simulator"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-4 py-2 font-mono text-xs font-semibold text-ink hover:border-accent/50"
            >
              Simulator
            </Link>
            <Link
              href="/telemetry"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-4 py-2 font-mono text-xs font-semibold text-ink hover:border-accent/50"
            >
              Telemetry
            </Link>
            <Link
              href="/analytics"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-hairline-strong bg-well px-4 py-2 font-mono text-xs font-semibold text-ink hover:border-accent/50"
            >
              Analytics
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
