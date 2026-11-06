import type { Metadata } from "next";
import { StandingsClientPage } from "./StandingsClientPage";

export const metadata: Metadata = {
  title: "Championship Standings | ApexPulse",
  description:
    "Official Formula 1 World Championship driver and constructor standings across 2023–2026 seasons, synced with Jolpica F1 API.",
};

export default function StandingsPage() {
  return <StandingsClientPage />;
}
