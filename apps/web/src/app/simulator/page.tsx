import type { Metadata } from "next";
import { CounterfactualSimulator } from "@/components/CounterfactualSimulator";

export const metadata: Metadata = {
  title: "Pit-Stop Simulator | ApexPulse",
  description: "Move the pit stop, swap the tyres and see whether the new plan beats the real race.",
};

export default function SimulatorPage() {
  return <CounterfactualSimulator />;
}
