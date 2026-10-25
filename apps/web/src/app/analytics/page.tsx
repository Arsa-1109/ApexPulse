import type { Metadata } from "next";
import { AnalyticsWorkbench } from "@/components/AnalyticsWorkbench";

export const metadata: Metadata = {
  title: "Season Analytics | ApexPulse",
  description: "Filter by Grand Prix, driver and tyre compound to compare wear, pit loss and model accuracy.",
};

export default function AnalyticsPage() {
  return <AnalyticsWorkbench />;
}
