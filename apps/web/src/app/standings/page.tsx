import type { Metadata } from "next";
import { StandingsClientPage } from "./StandingsClientPage";

export const metadata: Metadata = {
  title: "Championship Standings | ApexPulse",
  description:
    "Formula 1 World Championship driver and constructor standings across 2023–2026 seasons.",
};

export default function StandingsPage() {
  return <StandingsClientPage />;
}
