import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-display)", "sans-serif"],
        sans: ["var(--font-sans)", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
      colors: {
        obsidian: {
          950: "#060608",
          900: "#0A0A0D",
          800: "#101015",
          700: "#181820",
        },
        carbon: {
          void: "#070709",
          surface: "#0E0E12",
          elevated: "#14141A",
          chalk: "#F4F4F6",
          titanium: "#8E929F",
          crimson: "#E10600",
          cyan: "#00F5D4",
          amber: "#FFB800",
        },
        telemetry: {
          red: "#FF1E00",
          crimson: "#E10600",
          amber: "#F59E0B",
          emerald: "#10B981",
          cyan: "#00F5D4",
        },
        chalk: "#F4F4F6",
        titanium: "#8E929F",
      },
      animation: {
        "pulse-subtle": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
