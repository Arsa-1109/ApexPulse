/**
 * Shared racing reference metadata for the 24-circuit F1 World Championship calendar.
 * All telemetry, simulation, and analytics data are fetched live via lib/api.ts.
 */
import type { StintConfig } from "@/lib/api";

export type Compound3 = "SOFT" | "MEDIUM" | "HARD";

export const STRATEGIST_ID = "student_1ms24ci024";

export const SEASON_YEARS = [2026, 2025, 2024, 2023] as const;
export type SeasonYear = (typeof SEASON_YEARS)[number];

export const GRAND_PRIX_LIST = ["Monza", "Bahrain", "Silverstone", "Spa", "Monaco", "Suzuka", "Melbourne", "Interlagos", "Spielberg", "Zandvoort", "Austin", "Singapore", "Jeddah", "Miami", "Imola", "Montreal", "Barcelona", "Budapest", "Baku", "Mexico City", "Las Vegas", "Lusail", "Yas Marina", "Shanghai"] as const;
export type GrandPrixName = (typeof GRAND_PRIX_LIST)[number];

export const DRIVER_LIST = [
  { code: "VER", name: "Max Verstappen" },
  { code: "NOR", name: "Lando Norris" },
  { code: "LEC", name: "Charles Leclerc" },
  { code: "PIA", name: "Oscar Piastri" },
  { code: "HAM", name: "Lewis Hamilton" },
  { code: "RUS", name: "George Russell" },
  { code: "ANT", name: "Kimi Antonelli" },
  { code: "SAI", name: "Carlos Sainz" },
  { code: "ALO", name: "Fernando Alonso" },
  { code: "GAS", name: "Pierre Gasly" },
  { code: "ALB", name: "Alexander Albon" },
  { code: "TSU", name: "Yuki Tsunoda" },
] as const;

export const COMPOUNDS: Record<
  Compound3,
  { label: string; letter: string; color: string; note: string }
> = {
  SOFT: { label: "Soft", letter: "S", color: "#E10600", note: "Fast, wears quickly" },
  MEDIUM: { label: "Medium", letter: "M", color: "#F5B800", note: "Balanced" },
  HARD: { label: "Hard", letter: "H", color: "var(--tyre-hard)", note: "Durable, lasts long" },
};

export const DEG_SLOPE: Record<Compound3, number> = {
  SOFT: 0.068,
  MEDIUM: 0.038,
  HARD: 0.022,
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
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 16
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 17,
        "end_lap": 36
      },
      {
        "stint_number": 3,
        "compound": "HARD",
        "start_lap": 37,
        "end_lap": 53
      }
    ],
    "defaultCfPitLap": 16
  },
  "Bahrain": {
    "totalLaps": 57,
    "pitLossS": 22.9,
    "lengthM": 5412,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "SOFT",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 39
      },
      {
        "stint_number": 3,
        "compound": "HARD",
        "start_lap": 40,
        "end_lap": 57
      }
    ],
    "defaultCfPitLap": 17
  },
  "Silverstone": {
    "totalLaps": 52,
    "pitLossS": 20.8,
    "lengthM": 5891,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 16
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 17,
        "end_lap": 52
      }
    ],
    "defaultCfPitLap": 16
  },
  "Spa": {
    "totalLaps": 44,
    "pitLossS": 23.1,
    "lengthM": 7004,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 13
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 14,
        "end_lap": 44
      }
    ],
    "defaultCfPitLap": 13
  },
  "Monaco": {
    "totalLaps": 78,
    "pitLossS": 19.4,
    "lengthM": 3337,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 23
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 24,
        "end_lap": 78
      }
    ],
    "defaultCfPitLap": 23
  },
  "Suzuka": {
    "totalLaps": 53,
    "pitLossS": 22.4,
    "lengthM": 5807,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 16
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 17,
        "end_lap": 53
      }
    ],
    "defaultCfPitLap": 16
  },
  "Melbourne": {
    "totalLaps": 58,
    "pitLossS": 20.1,
    "lengthM": 5278,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 58
      }
    ],
    "defaultCfPitLap": 17
  },
  "Interlagos": {
    "totalLaps": 71,
    "pitLossS": 20.6,
    "lengthM": 4309,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 21
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 22,
        "end_lap": 71
      }
    ],
    "defaultCfPitLap": 21
  },
  "Spielberg": {
    "totalLaps": 71,
    "pitLossS": 20.2,
    "lengthM": 4318,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 21
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 22,
        "end_lap": 71
      }
    ],
    "defaultCfPitLap": 21
  },
  "Zandvoort": {
    "totalLaps": 72,
    "pitLossS": 21.1,
    "lengthM": 4259,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 22
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 23,
        "end_lap": 72
      }
    ],
    "defaultCfPitLap": 22
  },
  "Austin": {
    "totalLaps": 56,
    "pitLossS": 21.3,
    "lengthM": 5513,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 56
      }
    ],
    "defaultCfPitLap": 17
  },
  "Singapore": {
    "totalLaps": 62,
    "pitLossS": 27.8,
    "lengthM": 4940,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 19
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 20,
        "end_lap": 62
      }
    ],
    "defaultCfPitLap": 19
  },
  "Jeddah": {
    "totalLaps": 50,
    "pitLossS": 20.4,
    "lengthM": 6174,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 15
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 16,
        "end_lap": 50
      }
    ],
    "defaultCfPitLap": 15
  },
  "Miami": {
    "totalLaps": 57,
    "pitLossS": 21.5,
    "lengthM": 5412,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 57
      }
    ],
    "defaultCfPitLap": 17
  },
  "Imola": {
    "totalLaps": 63,
    "pitLossS": 25.4,
    "lengthM": 4909,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 19
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 20,
        "end_lap": 63
      }
    ],
    "defaultCfPitLap": 19
  },
  "Montreal": {
    "totalLaps": 70,
    "pitLossS": 18.8,
    "lengthM": 4361,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 21
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 22,
        "end_lap": 70
      }
    ],
    "defaultCfPitLap": 21
  },
  "Barcelona": {
    "totalLaps": 66,
    "pitLossS": 21.7,
    "lengthM": 4657,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 20
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 21,
        "end_lap": 66
      }
    ],
    "defaultCfPitLap": 20
  },
  "Budapest": {
    "totalLaps": 70,
    "pitLossS": 20.5,
    "lengthM": 4381,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 21
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 22,
        "end_lap": 70
      }
    ],
    "defaultCfPitLap": 21
  },
  "Baku": {
    "totalLaps": 51,
    "pitLossS": 20.3,
    "lengthM": 6003,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 15
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 16,
        "end_lap": 51
      }
    ],
    "defaultCfPitLap": 15
  },
  "Mexico City": {
    "totalLaps": 71,
    "pitLossS": 22.1,
    "lengthM": 4304,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 21
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 22,
        "end_lap": 71
      }
    ],
    "defaultCfPitLap": 21
  },
  "Las Vegas": {
    "totalLaps": 50,
    "pitLossS": 20.9,
    "lengthM": 6201,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 15
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 16,
        "end_lap": 50
      }
    ],
    "defaultCfPitLap": 15
  },
  "Lusail": {
    "totalLaps": 57,
    "pitLossS": 24.8,
    "lengthM": 5419,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 57
      }
    ],
    "defaultCfPitLap": 17
  },
  "Yas Marina": {
    "totalLaps": 58,
    "pitLossS": 21.6,
    "lengthM": 5281,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 58
      }
    ],
    "defaultCfPitLap": 17
  },
  "Shanghai": {
    "totalLaps": 56,
    "pitLossS": 23.4,
    "lengthM": 5451,
    "actualStints": [
      {
        "stint_number": 1,
        "compound": "MEDIUM",
        "start_lap": 1,
        "end_lap": 17
      },
      {
        "stint_number": 2,
        "compound": "HARD",
        "start_lap": 18,
        "end_lap": 56
      }
    ],
    "defaultCfPitLap": 17
  }
};
