import type { Metadata } from "next";
import { TelemetryCanvas } from "@/components/TelemetryCanvas";

export const metadata: Metadata = {
  title: "1.0m Telemetry | ApexPulse",
  description: "Compare two Formula 1 drivers metre by metre on an interactive circuit map.",
};

export default function TelemetryPage() {
  return <TelemetryCanvas />;
}
