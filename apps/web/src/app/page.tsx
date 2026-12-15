import React from "react";
import { HomeWorkbench } from "@/components/HomeWorkbench";
import type { BacktestMetricsResponse, HealthResponse, SessionCatalogResponse } from "@/lib/api";

export const dynamic = "force-dynamic";

const SERVER_API_BASE =
  process.env.API_INTERNAL_URL?.replace(/\/$/, "") ||
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ||
  "http://127.0.0.1:8000";

async function fetchJsonSafe<T>(path: string): Promise<{ data: T | null; ms: number }> {
  const start = Date.now();
  try {
    const res = await fetch(`${SERVER_API_BASE}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });
    const ms = Math.max(1, Date.now() - start);
    if (!res.ok) return { data: null, ms };
    const data = (await res.json()) as T;
    return { data, ms };
  } catch {
    return { data: null, ms: 0 };
  }
}

export default async function HomePage() {
  const [healthRes, catalogRes, backtestRes] = await Promise.all([
    fetchJsonSafe<HealthResponse>("/api/v1/health"),
    fetchJsonSafe<SessionCatalogResponse>("/api/v1/analytics/catalog"),
    fetchJsonSafe<BacktestMetricsResponse>("/api/v1/strategy/backtest"),
  ]);

  return (
    <HomeWorkbench
      initialHealth={healthRes.data}
      initialHealthMs={healthRes.ms}
      initialCatalog={catalogRes.data}
      initialBacktest={backtestRes.data}
    />
  );
}
