import type { Metadata, Viewport } from "next";
import { Syne, Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const syne = Syne({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["600", "700", "800"],
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "ApexPulse | Formula 1 Telemetry Intelligence & Counterfactual Strategy Platform",
  description:
    "Simulate the pit stop not taken. Backtested gradient-boosted stint counterfactuals and 1.0 m spatial telemetry dissection for Formula 1 race engineering.",
  keywords: [
    "Formula 1",
    "Telemetry",
    "Counterfactual Strategy",
    "LightGBM",
    "FastF1",
    "Race Engineering",
    "Undercut Simulation",
  ],
  authors: [
    { name: "Arya Salimatt (1MS24CI024)" },
    { name: "Aditya Jibrael (1MS24CI008)" },
  ],
};

export const viewport: Viewport = {
  themeColor: "#060608",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${syne.variable} ${plusJakarta.variable} ${jetbrainsMono.variable} dark`}
    >
      <body className="bg-obsidian-950 text-chalk antialiased selection:bg-telemetry-crimson/30 selection:text-white min-h-[100dvh]">
        {children}
      </body>
    </html>
  );
}
