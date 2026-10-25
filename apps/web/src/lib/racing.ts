/**
 * Shared racing reference data for the feature pages.
 * No network access lives here: every request still goes through lib/api.ts.
 */
import type {
  CounterfactualLapTrace,
  CounterfactualSimPayload,
  CounterfactualSimResult,
  StintConfig,
} from "@/lib/api";

export type Compound3 = "SOFT" | "MEDIUM" | "HARD";

/** Symbolic strategist id; the API derives a deterministic UUID from it. */
export const STRATEGIST_ID = "student_1ms24ci024";

export const GRAND_PRIX_LIST = ["Monza", "Bahrain", "Silverstone"] as const;
export type GrandPrixName = (typeof GRAND_PRIX_LIST)[number];

export const DRIVER_LIST = [
  { code: "PIA", name: "Oscar Piastri" },
  { code: "LEC", name: "Charles Leclerc" },
  { code: "VER", name: "Max Verstappen" },
  { code: "NOR", name: "Lando Norris" },
  { code: "HAM", name: "Lewis Hamilton" },
  { code: "SAI", name: "Carlos Sainz" },
] as const;

export const COMPOUNDS: Record<
  Compound3,
  { label: string; letter: string; color: string; note: string }
> = {
  SOFT: { label: "Soft", letter: "S", color: "#E10600", note: "Fast, wears quickly" },
  MEDIUM: { label: "Medium", letter: "M", color: "#F5B800", note: "Balanced" },
  HARD: { label: "Hard", letter: "H", color: "var(--tyre-hard)", note: "Durable, lasts long" },
};

/** Calibrated degradation slopes (s per lap of tyre age) used by the local rollout buffer. */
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
  Monza: {
    totalLaps: 53,
    pitLossS: 24.2,
    lengthM: 5793,
    actualStints: [
      { stint_number: 1, compound: "MEDIUM", start_lap: 1, end_lap: 16 },
      { stint_number: 2, compound: "HARD", start_lap: 17, end_lap: 38 },
      { stint_number: 3, compound: "HARD", start_lap: 39, end_lap: 53 },
    ],
    defaultCfPitLap: 16,
  },
  Bahrain: {
    totalLaps: 57,
    pitLossS: 22.9,
    lengthM: 5412,
    actualStints: [
      { stint_number: 1, compound: "SOFT", start_lap: 1, end_lap: 14 },
      { stint_number: 2, compound: "HARD", start_lap: 15, end_lap: 35 },
      { stint_number: 3, compound: "HARD", start_lap: 36, end_lap: 57 },
    ],
    defaultCfPitLap: 21,
  },
  Silverstone: {
    totalLaps: 52,
    pitLossS: 20.8,
    lengthM: 5891,
    actualStints: [
      { stint_number: 1, compound: "MEDIUM", start_lap: 1, end_lap: 19 },
      { stint_number: 2, compound: "HARD", start_lap: 20, end_lap: 52 },
    ],
    defaultCfPitLap: 17,
  },
};

/**
 * Physics-calibrated local rollout used ONLY when FastAPI is unreachable.
 * The simulator surfaces an explicit offline banner whenever this runs (REQ-07).
 */
export function buildLocalFallbackSimulation(
  payload: CounterfactualSimPayload
): CounterfactualSimResult {
  const gp = payload.grand_prix in CIRCUIT_DEFAULTS ? payload.grand_prix : "Monza";
  const spec = CIRCUIT_DEFAULTS[gp];
  const totalLaps = spec.totalLaps;
  const cfStints = payload.counterfactual_stints;
  const firstStint = cfStints[0] || {
    stint_number: 1,
    compound: "MEDIUM",
    start_lap: 1,
    end_lap: 16,
  };
  const secondStint = cfStints[1] || {
    stint_number: 2,
    compound: "HARD",
    start_lap: 17,
    end_lap: totalLaps,
  };

  const pitLap = firstStint.end_lap;
  const secondLen = secondStint.end_lap - secondStint.start_lap + 1;
  const isOod =
    (secondStint.compound === "SOFT" && secondLen > 24) ||
    (firstStint.compound === "SOFT" && pitLap > 24) ||
    (secondStint.compound === "MEDIUM" && secondLen > 34) ||
    secondLen > 44;

  const trafficLaps: number[] = [];
  if (pitLap >= 19 && pitLap <= 25) {
    trafficLaps.push(pitLap + 1, pitLap + 2, pitLap + 3);
  }

  const lapsTrace: CounterfactualLapTrace[] = [];
  let cumDeltaP50 = 0;
  let cumDeltaP10 = 0;
  let cumDeltaP90 = 0;

  for (let l = 1; l <= totalLaps; l++) {
    const inStint1 = l <= pitLap;
    const comp = inStint1 ? firstStint.compound : secondStint.compound;
    const tyreLife = inStint1 ? l : l - pitLap;
    const fuelTerm = 0.033 * (totalLaps - l);

    const degSlope = DEG_SLOPE[(comp as Compound3) in DEG_SLOPE ? (comp as Compound3) : "HARD"];
    const oodPenalty = isOod && tyreLife > 24 ? 0.095 * Math.pow(tyreLife - 24, 1.3) : 0;
    const trafficHit = trafficLaps.includes(l) ? 0.45 : 0;

    const p50Lap =
      81.5 +
      fuelTerm +
      degSlope * tyreLife +
      oodPenalty +
      trafficHit +
      (l === pitLap ? spec.pitLossS * 0.35 : l === pitLap + 1 ? spec.pitLossS * 0.65 : 0);
    const actualLap =
      81.5 +
      fuelTerm +
      0.031 * ((l % 19) + 1) +
      (l === 16 || l === 38 ? spec.pitLossS * 0.5 : 0);

    const lapDiff = p50Lap - actualLap;
    cumDeltaP50 += lapDiff;
    cumDeltaP10 += lapDiff - 0.035;
    cumDeltaP90 += lapDiff + 0.04;

    lapsTrace.push({
      lap: l,
      actual_lap_time: Number(actualLap.toFixed(3)),
      p10_lap_time: Number((p50Lap - 0.24).toFixed(3)),
      p50_lap_time: Number(p50Lap.toFixed(3)),
      p90_lap_time: Number((p50Lap + 0.26).toFixed(3)),
      cumulative_delta_p10_s: Number(cumDeltaP10.toFixed(3)),
      cumulative_delta_p50_s: Number(cumDeltaP50.toFixed(3)),
      cumulative_delta_p90_s: Number(cumDeltaP90.toFixed(3)),
      compound: comp,
      tyre_life: tyreLife,
      traffic_risk: trafficHit > 0 ? 1 : 0,
      out_of_support: isOod && tyreLife > 24,
    });
  }

  return {
    year: payload.year,
    grand_prix: gp,
    driver: payload.driver,
    actual_total_time_s: 4412.6,
    counterfactual_total_time_s: Number((4412.6 + cumDeltaP50).toFixed(3)),
    net_delta_s: Number(cumDeltaP50.toFixed(3)),
    p10_delta_s: Number(cumDeltaP10.toFixed(3)),
    p50_delta_s: Number(cumDeltaP50.toFixed(3)),
    p90_delta_s: Number(cumDeltaP90.toFixed(3)),
    pit_loss_s: spec.pitLossS,
    traffic_penalty_s: Number((trafficLaps.length * 0.45).toFixed(2)),
    dirty_air_laps: trafficLaps.length,
    traffic_laps: trafficLaps,
    out_of_distribution: isOod,
    out_of_support_warning: isOod,
    ood_warnings: isOod
      ? [
          `Stint 2 (${secondStint.compound}: ${secondLen} laps) exceeds historical support horizon. Linear tail penalty applied.`,
        ]
      : [],
    laps_trace: lapsTrace,
  };
}
