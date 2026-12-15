import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Syne, Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import { AppProviders } from "@/components/AppProviders";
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
    "Race Engineering",
    "Undercut Simulation",
  ],
  other: {
    google: "notranslate",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#060608" },
    { media: "(prefers-color-scheme: light)", color: "#F8FAFC" },
  ],
  colorScheme: "dark light",
  width: "device-width",
  initialScale: 1,
};

/**
 * Pre-hydration theme bootstrap (prevents a flash of the wrong theme).
 * Only an explicit "dark" / "light" override sets data-theme; "system" (or no
 * stored value) leaves the attribute off so CSS follows prefers-color-scheme.
 */
const THEME_BOOTSTRAP = `try{var t=localStorage.getItem("apexpulse-theme");if(t==="dark"||t==="light"){document.documentElement.setAttribute("data-theme",t)}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      translate="no"
      suppressHydrationWarning
      className={`${syne.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="bg-canvas font-sans text-ink antialiased selection:bg-accent/30 min-h-[100dvh]">
        <Script id="apexpulse-theme-bootstrap" strategy="beforeInteractive">
          {THEME_BOOTSTRAP}
        </Script>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
