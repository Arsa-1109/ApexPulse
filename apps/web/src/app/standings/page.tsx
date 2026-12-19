import type { Metadata } from "next";
import { StandingsClientPage } from "./StandingsClientPage";
import { fetchServerJson } from "@/lib/server-api";
import type { StandingsResponse } from "@/lib/api";
import type { SeasonYear } from "@/lib/racing";

export const metadata: Metadata = {
  title: "Championship Standings | ApexPulse",
  description:
    "Formula 1 World Championship driver and constructor standings across 2023–2026 seasons.",
};

const VALID_YEARS = new Set<number>([2023, 2024, 2025, 2026]);

export default async function StandingsPage({
  searchParams,
}: {
  searchParams?: { year?: string };
}) {
  const parsed = Number(searchParams?.year);
  const initialYear: SeasonYear = (VALID_YEARS.has(parsed) ? parsed : 2026) as SeasonYear;
  const res = await fetchServerJson<StandingsResponse>(
    `/api/v1/analytics/standings?year=${initialYear}`,
    initialYear < 2026 ? 3600 : 300
  );
  return <StandingsClientPage initialYear={initialYear} initialData={res.data} />;
}
