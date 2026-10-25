import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { TyreRing } from "@/components/visual/TyreRing";

/**
 * "/" is a clean visual hub. Its final storytelling layout is reserved for a
 * dedicated design session; this page only launches the three workbenches.
 */
function LaunchCard({
  href,
  eyebrow,
  title,
  blurb,
  cta,
  className,
  children,
}: {
  href: string;
  eyebrow: string;
  title: string;
  blurb: string;
  cta: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`group double-bezel-shell block transition-transform duration-200 ease-out hover:-translate-y-0.5 ${className ?? ""}`}
    >
      <article className="double-bezel-core flex h-full flex-col gap-6 p-5 sm:p-7">
        <div
          className="flex min-h-40 flex-1 items-center justify-center rounded-2xl border border-hairline bg-well p-4"
          aria-hidden="true"
        >
          {children}
        </div>
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <p className="font-mono text-[11px] font-semibold uppercase text-accent">{eyebrow}</p>
            <h2 className="font-display text-2xl font-bold text-balance text-ink">{title}</h2>
            <p className="max-w-md text-sm text-ink-2 text-pretty">{blurb}</p>
          </div>
          <span className="flex shrink-0 items-center gap-2 rounded-full bg-ink py-1.5 pl-4 pr-1.5 text-sm font-semibold text-canvas">
            {cta}
            <span className="flex size-8 items-center justify-center rounded-full bg-canvas/20 transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
              <ArrowUpRight className="size-4" />
            </span>
          </span>
        </div>
      </article>
    </Link>
  );
}

export default function HomePage() {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 pb-24 sm:px-6 lg:px-8">
      <section className="flex flex-col items-start gap-5 pt-6 sm:pt-12">
        <p className="animate-hero-1 rounded-full border border-hairline-strong px-3 py-1 font-mono text-[11px] font-semibold uppercase text-ink-2">
          Formula 1 strategy &amp; telemetry
        </p>
        <h1 className="animate-hero-2 max-w-4xl font-display text-5xl font-extrabold text-balance text-ink sm:text-7xl">
          Simulate the pit stop not taken.
        </h1>
        <p className="animate-hero-3 max-w-xl text-lg text-ink-2 text-pretty">
          Pick a tool below. Each one explains itself in three steps.
        </p>
      </section>

      <section aria-label="Tools" className="animate-hero-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <LaunchCard
          href="/simulator"
          eyebrow="Strategy"
          title="Pit-Stop Simulator"
          blurb="Move the stop, swap the tyres, and see if the new plan wins time."
          cta="Open"
          className="lg:col-span-7"
        >
          <div className="flex w-full max-w-md flex-col gap-3">
            <div className="flex h-11 overflow-hidden rounded-2xl border border-hairline-strong">
              <div className="flex w-[30%] items-center gap-2 bg-[#F5B800]/25 px-2 shadow-[inset_0_-4px_0_#F5B800]">
                <TyreRing compound="MEDIUM" size={24} />
              </div>
              <div className="flex flex-1 items-center gap-2 border-l-2 border-canvas bg-ink/10 px-2 shadow-[inset_0_-4px_0_var(--tyre-hard)]">
                <TyreRing compound="HARD" size={24} />
              </div>
            </div>
            <div className="flex h-3 gap-px">
              {Array.from({ length: 40 }, (_, i) => (
                <span
                  key={i}
                  className={`flex-1 rounded-[2px] ${i > 19 && i < 23 ? "bg-warn" : "bg-gain/45"}`}
                />
              ))}
            </div>
            <p className="font-display text-lg font-bold text-gain">Saves 2.64 seconds</p>
          </div>
        </LaunchCard>

        <LaunchCard
          href="/telemetry"
          eyebrow="Telemetry"
          title="1.0m Telemetry"
          blurb="Compare two drivers metre by metre on a live circuit map."
          cta="Open"
          className="lg:col-span-5"
        >
          <svg viewBox="0 0 200 120" className="h-36 w-full max-w-xs">
            <path
              d="M24 92 C10 40 60 16 108 26 S188 50 170 86 S60 112 24 92Z"
              fill="none"
              className="stroke-ink"
              strokeOpacity="0.12"
              strokeWidth="16"
              strokeLinejoin="round"
            />
            <path d="M24 92 C10 40 60 16 108 26" fill="none" className="stroke-accent" strokeWidth="6" strokeLinecap="round" />
            <path d="M108 26 S188 50 170 86" fill="none" className="stroke-contender" strokeWidth="6" strokeLinecap="round" />
            <path d="M170 86 S60 112 24 92" fill="none" className="stroke-accent" strokeWidth="6" strokeLinecap="round" />
            <circle cx="108" cy="26" r="9" className="fill-surface stroke-ink" strokeWidth="2" />
            <text x="108" y="30" textAnchor="middle" fontSize="9" fontWeight="700" className="fill-ink">
              T4
            </text>
          </svg>
        </LaunchCard>

        <LaunchCard
          href="/analytics"
          eyebrow="Analytics"
          title="Season Analytics"
          blurb="Filter by race, driver and tyre to compare wear and pit cost."
          cta="Open"
          className="lg:col-span-12"
        >
          <div className="flex w-full max-w-xl flex-col gap-3">
            {[
              { c: "SOFT", w: "100%" },
              { c: "MEDIUM", w: "56%" },
              { c: "HARD", w: "32%" },
            ].map((b) => (
              <div key={b.c} className="flex items-center gap-3">
                <TyreRing compound={b.c} size={26} />
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: b.w,
                      backgroundColor: b.c === "SOFT" ? "#E10600" : b.c === "MEDIUM" ? "#F5B800" : "var(--tyre-hard)",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </LaunchCard>
      </section>

      <footer className="flex flex-col gap-1 border-t border-hairline pt-6 text-xs text-ink-2">
        <p>
          <span className="font-display font-bold text-ink">APEXPULSE</span> · 24CIE554 · Full Stack Development · Ramaiah Institute of
          Technology, Bengaluru
        </p>
        <p>Arya Salimatt (1MS24CI024) &amp; Aditya Jibrael (1MS24CI008)</p>
      </footer>
    </div>
  );
}
