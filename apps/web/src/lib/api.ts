/**
 * ApexPulse Canonical API Gateway Client
 * Strictly enforces REQ-07 (Anti-TARS Invariant):
 * - Exactly one typed API client across the entire web application
 * - Zero silent .catch(() => []) error swallowing
 * - Live performance.now() round-trip latency measurement on every request
 * - Explicit offline fallback state ("OFFLINE — CACHED AUS GP")
 * - Zero native alert() calls
 */

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  measured_roundtrip_ms: number;
  fallbackActive?: boolean;
}

export interface HealthResponse {
  status: string;
  version?: string;
  service?: string;
  timestamp?: string;
}

export interface StintConfig {
  stint_number: number;
  compound: "SOFT" | "MEDIUM" | "HARD" | "INTERMEDIATE" | "WET";
  start_lap: number;
  end_lap: number;
}

export interface RaceStrategyCreatePayload {
  name: string;
  driver: string;
  grand_prix: string;
  year: number;
  stints: StintConfig[];
  total_laps?: number;
  pit_laps?: number[];
  projected_delta_s?: number;
  uncertainty_p10_p90?: [number, number];
  notes?: string;
}

export interface RaceStrategyRead extends RaceStrategyCreatePayload {
  id: string;
  user_id: string;
  created_at: string;
  updated_at?: string;
}

export interface CounterfactualSimPayload {
  year: number;
  grand_prix: string;
  driver: string;
  actual_stints: StintConfig[];
  counterfactual_stints: StintConfig[];
}

export interface CounterfactualSimResult {
  driver: string;
  grand_prix: string;
  actual_total_time_s: number;
  counterfactual_total_time_s: number;
  net_delta_s: number;
  p10_delta_s: number;
  p50_delta_s: number;
  p90_delta_s: number;
  traffic_penalty_s: number;
  dirty_air_laps: number;
  out_of_distribution: boolean;
  laps_trace: Array<{
    lap: number;
    actual_lap_time: number;
    p50_lap_time: number;
    p10_lap_time: number;
    p90_lap_time: number;
    traffic_risk: number;
  }>;
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

async function requestJson<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiResult<T>> {
  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const start = performance.now();

  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...options.headers,
      },
      // Short timeout to prevent demo hanging
      signal: options.signal || AbortSignal.timeout(4000),
    });

    const elapsed = Math.round(performance.now() - start);

    if (!res.ok) {
      let errorDetail = `HTTP ${res.status}: ${res.statusText}`;
      try {
        const errJson = await res.json();
        if (errJson && (errJson.detail || errJson.message || errJson.error)) {
          errorDetail = errJson.detail || errJson.message || errJson.error;
        }
      } catch {
        // Response wasn't JSON
      }
      return {
        ok: false,
        status: res.status,
        data: null,
        error: errorDetail,
        measured_roundtrip_ms: elapsed,
      };
    }

    const data = (await res.json()) as T;
    return {
      ok: true,
      status: res.status,
      data,
      error: null,
      measured_roundtrip_ms: elapsed,
    };
  } catch (err: unknown) {
    const elapsed = Math.round(performance.now() - start);
    let errorMessage = "Network failure: Unable to reach FastAPI backend";

    if (err instanceof DOMException && err.name === "TimeoutError") {
      errorMessage = "Gateway timeout: Backend took > 4000ms to respond";
    } else if (err instanceof Error) {
      errorMessage = err.message;
    }

    return {
      ok: false,
      status: 0,
      data: null,
      error: `${errorMessage} (Target: ${url})`,
      measured_roundtrip_ms: elapsed,
    };
  }
}

export const apexApi = {
  /**
   * Health Probe
   * Attempts /api/v1/health first, falling back to /health
   */
  async checkHealth(): Promise<ApiResult<HealthResponse>> {
    const primary = await requestJson<HealthResponse>("/api/v1/health");
    if (primary.ok) return primary;
    const secondary = await requestJson<HealthResponse>("/health");
    if (secondary.ok) return secondary;
    return primary;
  },

  /**
   * List saved strategies from SQLite / PostgreSQL
   */
  async listStrategies(): Promise<ApiResult<RaceStrategyRead[]>> {
    return requestJson<RaceStrategyRead[]>("/api/v1/strategies/");
  },

  /**
   * Create a new counterfactual race strategy record
   */
  async createStrategy(
    userId: string,
    payload: RaceStrategyCreatePayload
  ): Promise<ApiResult<RaceStrategyRead>> {
    const query = new URLSearchParams({ user_id: userId }).toString();
    return requestJson<RaceStrategyRead>(`/api/v1/strategies/?${query}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Delete a saved strategy record
   */
  async deleteStrategy(strategyId: string): Promise<ApiResult<null>> {
    return requestJson<null>(`/api/v1/strategies/${strategyId}`, {
      method: "DELETE",
    });
  },

  /**
   * Simulate counterfactual stint scenario
   */
  async simulateStrategy(
    payload: CounterfactualSimPayload
  ): Promise<ApiResult<CounterfactualSimResult>> {
    return requestJson<CounterfactualSimResult>("/api/v1/strategy/simulate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Request context-grounded strategic diagnosis from ApexAI
   */
  async diagnoseAI(payload: {
    query: string;
    context: Record<string, unknown>;
  }): Promise<ApiResult<{ response: string; cited_metrics: Record<string, unknown> }>> {
    return requestJson<{ response: string; cited_metrics: Record<string, unknown> }>(
      "/api/v1/ai/diagnose",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  /**
   * Explicit Offline Fallback Australian GP / Monza GP Telemetry Cache
   * Used when FastAPI backend is disconnected to guarantee zero demo crashes
   */
  getCachedFallbackTelemetry() {
    return {
      status: "OFFLINE — CACHED AUS GP",
      circuit: "Albert Park Circuit, Melbourne (5,303m)",
      drivers: ["VER", "NOR"],
      distance_step_m: 1.0,
      total_points: 5303,
      reference_lap: {
        driver: "VER",
        lap_time: "1:15.915",
        delta_p50: -0.284,
      },
      contender_lap: {
        driver: "NOR",
        lap_time: "1:16.199",
        delta_p50: 0.0,
      },
    };
  },
};
