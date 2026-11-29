/**
 * Shared racing reference metadata for the 24-circuit F1 World Championship calendar.
 * All telemetry, simulation, and analytics data are fetched live via lib/api.ts.
 */
import type { StintConfig } from "@/lib/api";

export type CompoundType = "SOFT" | "MEDIUM" | "HARD" | "INTERMEDIATE" | "WET";
export type Compound3 = CompoundType;

export const ALL_COMPOUNDS: readonly CompoundType[] = [
  "SOFT",
  "MEDIUM",
  "HARD",
  "INTERMEDIATE",
  "WET",
] as const;

export function normalizeCompound(compound?: string): CompoundType {
  const c = String(compound ?? "").toUpperCase().trim();
  if (c === "SOFT" || c === "S") return "SOFT";
  if (c === "MEDIUM" || c === "M") return "MEDIUM";
  if (c === "HARD" || c === "H") return "HARD";
  if (c === "INTERMEDIATE" || c === "INTER" || c === "INTERS" || c === "I") return "INTERMEDIATE";
  if (c === "WET" || c === "FULL WET" || c === "WETS" || c === "W") return "WET";
  return "MEDIUM";
}

export const STRATEGIST_ID = "pitwall_strategist";

export const SEASON_YEARS = [2026, 2025, 2024, 2023] as const;
export type SeasonYear = (typeof SEASON_YEARS)[number];

export const LATEST_RACE = {
  year: 2026 as SeasonYear,
  grandPrix: "Lusail" as GrandPrixName,
  round: 22,
  date: "2026-11-29",
  raceName: "Qatar Grand Prix",
};

export const SEASON_2026_STATUS = {
  completed: 22,
  total: 23,
  nextRound: 23 as number | null,
  nextRaceName: "Abu Dhabi Grand Prix" as string | null,
};

export const GRAND_PRIX_LIST = [
  "Mexico City",
  "Austin",
  "Singapore",
  "Baku",
  "Monza",
  "Zandvoort",
  "Spa",
  "Budapest",
  "Silverstone",
  "Spielberg",
  "Barcelona",
  "Monaco",
  "Montreal",
  "Miami",
  "Suzuka",
  "Shanghai",
  "Melbourne",
  "Jeddah",
  "Bahrain",
  "Imola",
  "Interlagos",
  "Las Vegas",
  "Lusail",
  "Yas Marina",
  "Madrid",
  "Sepang",
] as const;
export type GrandPrixName = (typeof GRAND_PRIX_LIST)[number];

export const UPCOMING_2026_RACES = new Set<string>([
  "Yas Marina",
]);

export const TEAM_COLORS: Record<string, string> = {
  "McLaren": "#FF8000",
  "Ferrari": "#E80020",
  "Red Bull": "#3671C6",
  "Mercedes": "#27F4D2",
  "Aston Martin": "#229971",
  "Alpine F1 Team": "#0093CC",
  "Alpine": "#0093CC",
  "Haas F1 Team": "#B6BABD",
  "RB F1 Team": "#6692FF",
  "AlphaTauri": "#5E8FAA",
  "Williams": "#64C4FF",
  "Audi": "#F50537",
  "Sauber": "#52E252",
  "Alfa Romeo": "#C92D4B",
  "Cadillac F1 Team": "#D4AF37",
};

export function getTeamColor(team?: string | null): string {
  if (!team) return "#94A3B8";
  if (TEAM_COLORS[team]) return TEAM_COLORS[team];
  const lower = team.toLowerCase();
  for (const [k, col] of Object.entries(TEAM_COLORS)) {
    if (lower.includes(k.toLowerCase())) return col;
  }
  return "#94A3B8";
}

export const CONSTRUCTOR_LIST = [
  "Mercedes",
  "Ferrari",
  "Red Bull",
  "McLaren",
  "RB F1 Team",
  "Alpine F1 Team",
  "Haas F1 Team",
  "Audi",
  "Williams",
  "Aston Martin",
  "Cadillac F1 Team",
  "Sauber",
] as const;

export const DRIVER_LIST = [
  { code: "ANT", name: "Andrea Kimi Antonelli", team: "Mercedes" },
  { code: "RUS", name: "George Russell", team: "Mercedes" },
  { code: "HAM", name: "Lewis Hamilton", team: "Ferrari" },
  { code: "VER", name: "Max Verstappen", team: "Red Bull" },
  { code: "LEC", name: "Charles Leclerc", team: "Ferrari" },
  { code: "NOR", name: "Lando Norris", team: "McLaren" },
  { code: "PIA", name: "Oscar Piastri", team: "McLaren" },
  { code: "HAD", name: "Isack Hadjar", team: "Red Bull" },
  { code: "LAW", name: "Liam Lawson", team: "RB F1 Team" },
  { code: "GAS", name: "Pierre Gasly", team: "Alpine F1 Team" },
  { code: "LIN", name: "Arvid Lindblad", team: "RB F1 Team" },
  { code: "COL", name: "Franco Colapinto", team: "Alpine F1 Team" },
  { code: "BEA", name: "Oliver Bearman", team: "Haas F1 Team" },
  { code: "HUL", name: "Nico Hulkenberg", team: "Audi" },
  { code: "BOR", name: "Gabriel Bortoleto", team: "Audi" },
  { code: "OCO", name: "Esteban Ocon", team: "Haas F1 Team" },
  { code: "ALO", name: "Fernando Alonso", team: "Aston Martin" },
  { code: "SAI", name: "Carlos Sainz", team: "Williams" },
  { code: "ALB", name: "Alexander Albon", team: "Williams" },
  { code: "TSU", name: "Yuki Tsunoda", team: "RB F1 Team" },
  { code: "STR", name: "Lance Stroll", team: "Aston Martin" },
  { code: "BOT", name: "Valtteri Bottas", team: "Cadillac F1 Team" },
  { code: "PER", name: "Sergio Perez", team: "Cadillac F1 Team" },
  { code: "RIC", name: "Daniel Ricciardo", team: "RB F1 Team" },
  { code: "MAG", name: "Kevin Magnussen", team: "Haas F1 Team" },
  { code: "ZHO", name: "Guanyu Zhou", team: "Sauber" },
  { code: "SAR", name: "Logan Sargeant", team: "Williams" },
  { code: "DOO", name: "Jack Doohan", team: "Alpine F1 Team" },
  { code: "DEV", name: "Nyck de Vries", team: "AlphaTauri" },
  { code: "HIR", name: "Ryo Hirakawa", team: "Haas F1 Team" },
] as const;

export const DRIVER_MAP: Record<string, { code: string; name: string; team: string }> = Object.fromEntries(
  DRIVER_LIST.map((d) => [d.code, d])
);

export const COMPOUNDS: Record<
  CompoundType,
  { label: string; letter: string; color: string; note: string }
> = {
  SOFT: { label: "Soft", letter: "S", color: "#E10600", note: "Fast, wears quickly" },
  MEDIUM: { label: "Medium", letter: "M", color: "#F5B800", note: "Balanced" },
  HARD: { label: "Hard", letter: "H", color: "var(--tyre-hard)", note: "Durable, lasts long" },
  INTERMEDIATE: { label: "Inter", letter: "I", color: "#10B981", note: "Damp / drying track" },
  WET: { label: "Wet", letter: "W", color: "#0EA5E9", note: "Heavy standing water" },
};

export const DEG_SLOPE: Record<CompoundType, number> = {
  SOFT: 0.068,
  MEDIUM: 0.038,
  HARD: 0.022,
  INTERMEDIATE: 0.048,
  WET: 0.032,
};

export interface CircuitSpec {
  totalLaps: number;
  pitLossS: number;
  actualStints: StintConfig[];
  defaultCfPitLap: number;
  lengthM: number;
}

export const CIRCUIT_DEFAULTS: Record<string, CircuitSpec> = {
  "Monza": {
    "totalLaps": 53,
    "pitLossS": 24.2,
    "lengthM": 5793,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 36 },
      { "stint_number": 3, "compound": "HARD", "start_lap": 37, "end_lap": 53 }
    ],
    "defaultCfPitLap": 16
  },
  "Bahrain": {
    "totalLaps": 57,
    "pitLossS": 22.9,
    "lengthM": 5412,
    "actualStints": [
      { "stint_number": 1, "compound": "SOFT", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 39 },
      { "stint_number": 3, "compound": "HARD", "start_lap": 40, "end_lap": 57 }
    ],
    "defaultCfPitLap": 17
  },
  "Silverstone": {
    "totalLaps": 52,
    "pitLossS": 20.8,
    "lengthM": 5891,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 52 }
    ],
    "defaultCfPitLap": 16
  },
  "Spa": {
    "totalLaps": 44,
    "pitLossS": 23.1,
    "lengthM": 7004,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 13 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 14, "end_lap": 44 }
    ],
    "defaultCfPitLap": 13
  },
  "Monaco": {
    "totalLaps": 78,
    "pitLossS": 19.4,
    "lengthM": 3337,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 23 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 24, "end_lap": 78 }
    ],
    "defaultCfPitLap": 23
  },
  "Suzuka": {
    "totalLaps": 53,
    "pitLossS": 22.4,
    "lengthM": 5807,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 53 }
    ],
    "defaultCfPitLap": 16
  },
  "Melbourne": {
    "totalLaps": 58,
    "pitLossS": 20.1,
    "lengthM": 5278,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 58 }
    ],
    "defaultCfPitLap": 17
  },
  "Interlagos": {
    "totalLaps": 71,
    "pitLossS": 20.6,
    "lengthM": 4309,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 21 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 22, "end_lap": 71 }
    ],
    "defaultCfPitLap": 21
  },
  "Spielberg": {
    "totalLaps": 71,
    "pitLossS": 20.2,
    "lengthM": 4318,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 21 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 22, "end_lap": 71 }
    ],
    "defaultCfPitLap": 21
  },
  "Zandvoort": {
    "totalLaps": 72,
    "pitLossS": 21.1,
    "lengthM": 4259,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 22 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 23, "end_lap": 72 }
    ],
    "defaultCfPitLap": 22
  },
  "Austin": {
    "totalLaps": 56,
    "pitLossS": 21.3,
    "lengthM": 5513,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 56 }
    ],
    "defaultCfPitLap": 17
  },
  "Singapore": {
    "totalLaps": 62,
    "pitLossS": 27.8,
    "lengthM": 4940,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 19 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 20, "end_lap": 62 }
    ],
    "defaultCfPitLap": 19
  },
  "Jeddah": {
    "totalLaps": 50,
    "pitLossS": 20.4,
    "lengthM": 6174,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 15 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 16, "end_lap": 50 }
    ],
    "defaultCfPitLap": 15
  },
  "Miami": {
    "totalLaps": 57,
    "pitLossS": 21.5,
    "lengthM": 5412,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 57 }
    ],
    "defaultCfPitLap": 17
  },
  "Imola": {
    "totalLaps": 63,
    "pitLossS": 25.4,
    "lengthM": 4909,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 19 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 20, "end_lap": 63 }
    ],
    "defaultCfPitLap": 19
  },
  "Montreal": {
    "totalLaps": 70,
    "pitLossS": 18.8,
    "lengthM": 4361,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 21 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 22, "end_lap": 70 }
    ],
    "defaultCfPitLap": 21
  },
  "Barcelona": {
    "totalLaps": 66,
    "pitLossS": 21.7,
    "lengthM": 4657,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 20 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 21, "end_lap": 66 }
    ],
    "defaultCfPitLap": 20
  },
  "Budapest": {
    "totalLaps": 70,
    "pitLossS": 20.5,
    "lengthM": 4381,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 21 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 22, "end_lap": 70 }
    ],
    "defaultCfPitLap": 21
  },
  "Baku": {
    "totalLaps": 51,
    "pitLossS": 20.3,
    "lengthM": 6003,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 15 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 16, "end_lap": 51 }
    ],
    "defaultCfPitLap": 15
  },
  "Mexico City": {
    "totalLaps": 71,
    "pitLossS": 22.1,
    "lengthM": 4304,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 18 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 19, "end_lap": 44 },
      { "stint_number": 3, "compound": "MEDIUM", "start_lap": 45, "end_lap": 71 }
    ],
    "defaultCfPitLap": 24
  },
  "Las Vegas": {
    "totalLaps": 50,
    "pitLossS": 20.9,
    "lengthM": 6201,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 15 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 16, "end_lap": 50 }
    ],
    "defaultCfPitLap": 15
  },
  "Lusail": {
    "totalLaps": 57,
    "pitLossS": 24.8,
    "lengthM": 5419,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 57 }
    ],
    "defaultCfPitLap": 17
  },
  "Yas Marina": {
    "totalLaps": 58,
    "pitLossS": 21.6,
    "lengthM": 5281,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 58 }
    ],
    "defaultCfPitLap": 17
  },
  "Shanghai": {
    "totalLaps": 56,
    "pitLossS": 23.4,
    "lengthM": 5451,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 17 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 18, "end_lap": 56 }
    ],
    "defaultCfPitLap": 17
  },
  "Madrid": {
    "totalLaps": 57,
    "pitLossS": 21.8,
    "lengthM": 5474,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 19 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 20, "end_lap": 57 }
    ],
    "defaultCfPitLap": 19
  },
  "Sepang": {
    "totalLaps": 55,
    "pitLossS": 22.6,
    "lengthM": 5543,
    "actualStints": [
      { "stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16 },
      { "stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 38 },
      { "stint_number": 3, "compound": "MEDIUM", "start_lap": 39, "end_lap": 55 }
    ],
    "defaultCfPitLap": 17
  }
};
