import React from "react";
import { HomeWorkbench } from "@/components/HomeWorkbench";
import { fetchServerJson } from "@/lib/server-api";
import type { BacktestMetricsResponse, CatalogSummaryResponse, HealthResponse } from "@/lib/api";

export const revalidate = 300;

export default async function HomePage() {
  const [healthRes, summaryRes, backtestRes] = await Promise.all([
    fetchServerJson<HealthResponse>("/api/v1/health", 60),
    fetchServerJson<CatalogSummaryResponse>("/api/v1/analytics/catalog/summary", 300),
    fetchServerJson<BacktestMetricsResponse>("/api/v1/strategy/backtest", 3600),
  ]);

  return (
    <HomeWorkbench
      initialHealth={healthRes.data}
      initialHealthMs={healthRes.ms}
      initialCatalog={null}
      initialCatalogSummary={summaryRes.data}
      initialBacktest={backtestRes.data}
    />
  );
}
