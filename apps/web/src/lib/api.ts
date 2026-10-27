/**
 * ApexPulse Canonical API Gateway Client
 * Strictly enforces REQ-07 (Anti-TARS Invariant):
 * - Exactly one typed API client across the entire web application
 * - Zero silent .catch(() => []) error swallowing
 * - Live performance.now() round-trip latency measurement on every request
 * - Explicit offline fallback state ("OFFLINE — CACHED PARQUET")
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

export interface RaceStrategyUpdatePayload {
  name?: string;
  driver?: string;
  grand_prix?: string;
  year?: number;
  planned_stops?: number;
  stints_config?: string;
  predicted_race_time?: number;
  projected_delta_s?: number;
  tyre_deg_notes?: string;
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

export interface CounterfactualLapTrace {
  lap: number;
  actual_lap_time: number;
  p50_lap_time: number;
  p10_lap_time: number;
  p90_lap_time: number;
  cumulative_delta_p10_s?: number;
  cumulative_delta_p50_s?: number;
  cumulative_delta_p90_s?: number;
  compound?: string;
  tyre_life?: number;
  traffic_risk: number;
  out_of_support?: boolean;
}

export interface CounterfactualSimResult {
  year?: number;
  driver: string;
  grand_prix: string;
  actual_total_time_s: number;
  counterfactual_total_time_s: number;
  net_delta_s: number;
  p10_delta_s: number;
  p50_delta_s: number;
  p90_delta_s: number;
  pit_loss_s?: number;
  traffic_penalty_s: number;
  dirty_air_laps: number;
  traffic_laps?: number[];
  out_of_distribution: boolean;
  out_of_support_warning?: boolean;
  ood_warnings?: string[];
  inference_latency_ms?: number;
  laps_trace: CounterfactualLapTrace[];
}

export interface BacktestRaceEntry {
  session_key: string;
  grand_prix: string;
  year: number;
  evaluated_laps: number;
  baseline_0_naive_median: {
    single_lap_mae_s: number;
    cumulative_stint_error_s: number;
  };
  baseline_1_ols_linear_slope: {
    single_lap_mae_s: number;
    cumulative_stint_error_s: number;
  };
  apexpulse_lightgbm_quantile: {
    single_lap_mae_s: number;
    single_lap_rmse_s: number;
    cumulative_stint_error_s: number;
    p10_p90_coverage_pct: number;
    mae_reduction_vs_ols_pct: number;
  };
}

export interface BacktestMetricsResponse {
  model_name: string;
  model_version: string;
  validation_scheme: string;
  total_corpus_laps: number;
  gamma_fuel_sec_per_lap: number;
  aggregate_held_out_metrics: {
    single_lap_mae_s: number;
    baseline_ols_mae_s: number;
    baseline_naive_mae_s: number;
    mae_reduction_vs_ols_pct: number;
    p10_p90_empirical_coverage_pct: number;
    beats_ols_baseline: boolean;
  };
  held_out_races: Record<string, BacktestRaceEntry>;
  support_horizon_max_laps: Record<string, Record<string, number>>;
}

export interface TelemetrySamplePoint {
  Distance: number;
  Speed: number;
  Throttle: number;
  Brake: number;
  RPM?: number;
  nGear: number;
  DeltaTime: number;
  X?: number;
  Y?: number;
}

export interface TelemetryCompareResponse {
  session: string;
  source?: string;
  step_meters: number;
  latency_ms?: number;
  samples_count?: number;
  driver1: {
    code: string;
    lap_time: number;
    compound: string;
    samples: number;
    telemetry: TelemetrySamplePoint[];
  };
  driver2: {
    code: string;
    lap_time: number;
    compound: string;
    samples: number;
    telemetry: TelemetrySamplePoint[];
  };
  channels?: {
    distance_m: number[];
    driver1_speed: number[];
    driver2_speed: number[];
    driver1_throttle: number[];
    driver2_throttle: number[];
    driver1_brake: number[];
    driver2_brake: number[];
    driver1_gear: number[];
    driver2_gear: number[];
    delta_time_s: number[];
    track_x: number[];
    track_y: number[];
  };
  lap_time_delta_seconds: number;
}


export interface DriverStanding {
  position: number;
  code: string;
  name: string;
  nationality: string;
  team: string;
  points: number;
  wins: number;
}

export interface ConstructorStanding {
  position: number;
  name: string;
  points: number;
  wins: number;
}

export interface StandingsResponse {
  year: number;
  source: string;
  drivers: DriverStanding[];
  constructors: ConstructorStanding[];
}

export interface StintsFilterState {
  year?: number | null;
  grand_prix?: string | null;
  driver?: string | null;
  compound?: string | null;
  stint_number?: number | null;
}

export interface StintsKpiSummary {
  lap_count: number;
  mean_lap_time: number;
  fastest_lap: number;
  deg_slope_sec_per_lap: number;
  pit_loss_sec: number;
}

export interface FilteredStintItem {
  session_key: string;
  grand_prix: string;
  year: number;
  driver: string;
  stint_number: number;
  compound: string;
  lap_count: number;
  start_lap: number;
  end_lap: number;
  mean_lap_time: number;
  fastest_lap: number;
  deg_slope_sec_per_lap: number;
}

export interface StintsResponse {
  filters: StintsFilterState;
  kpis: StintsKpiSummary;
  stints: FilteredStintItem[];
}

export interface TelemetryBookmarkCreatePayload {
  session_id: string;
  driver1: string;
  driver2: string;
  corner_or_sector: string;
  notes?: string | null;
}

export interface TelemetryBookmarkUpdatePayload {
  session_id?: string | null;
  driver1?: string | null;
  driver2?: string | null;
  corner_or_sector?: string | null;
  notes?: string | null;
}

export interface TelemetryBookmarkRead extends TelemetryBookmarkCreatePayload {
  id: string;
  user_id: string;
  created_at: string;
}

export interface AiDiagnoseRequest {
  query: string;
  context: Record<string, unknown>;
}

export interface AiDiagnoseResponse {
  response: string;
  cited_metrics: Record<string, unknown>;
  source: string;
  fallback_reason?: string | null;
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

    if (res.status === 204) {
      return {
        ok: true,
        status: res.status,
        data: null,
        error: null,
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
   * Update an existing counterfactual race strategy record
   */
  async updateStrategy(
    strategyId: string,
    payload: RaceStrategyUpdatePayload
  ): Promise<ApiResult<RaceStrategyRead>> {
    return requestJson<RaceStrategyRead>(`/api/v1/strategies/${encodeURIComponent(strategyId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Delete a saved strategy record
   */
  async deleteStrategy(strategyId: string): Promise<ApiResult<null>> {
    return requestJson<null>(`/api/v1/strategies/${encodeURIComponent(strategyId)}`, {
      method: "DELETE",
    });
  },

  /**
   * Simulate counterfactual stint scenario via LightGBM Quantile Regressor (REQ-03)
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
   * Fetch held-out race backtest metrics & model calibration proof (REQ-02)
   */
  async getBacktestMetrics(): Promise<ApiResult<BacktestMetricsResponse>> {
    return requestJson<BacktestMetricsResponse>("/api/v1/strategy/backtest");
  },

  /**
   * Fetch uniform 1.0m spatial telemetry comparison (REQ-04)
   */
  async compareTelemetry(params: {
    year?: number;
    grand_prix: string;
    session_type?: string;
    driver1: string;
    driver2: string;
  }): Promise<ApiResult<TelemetryCompareResponse>> {
    const query = new URLSearchParams({
      year: String(params.year ?? 2024),
      grand_prix: params.grand_prix,
      session_type: params.session_type ?? "R",
      driver1: params.driver1,
      driver2: params.driver2,
    }).toString();
    return requestJson<TelemetryCompareResponse>(`/api/v1/telemetry/compare?${query}`);
  },

  /**
   * Request context-grounded strategic diagnosis from ApexAI (REQ-06)
   */
  async diagnoseAI(payload: AiDiagnoseRequest): Promise<ApiResult<AiDiagnoseResponse>> {
    return requestJson<AiDiagnoseResponse>(
      "/api/v1/ai/diagnose",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  /**
   * Fetch live driver & constructor standings (REQ-01)
   */
  async getStandings(year = 2024): Promise<ApiResult<StandingsResponse>> {
    return requestJson<StandingsResponse>(`/api/v1/analytics/standings?year=${encodeURIComponent(String(year))}`);
  },

  /**
   * Multi-dimensional session stint filter & KPIs (REQ-01)
   */
  async getStints(params: {
    year?: number;
    grand_prix?: string;
    driver?: string;
    compound?: string;
    stint_number?: number;
  }): Promise<ApiResult<StintsResponse>> {
    const query = new URLSearchParams();
    if (params.year) query.set('year', String(params.year));
    if (params.grand_prix && params.grand_prix !== 'All') query.set('gp', params.grand_prix);
    if (params.driver && params.driver !== 'All') query.set('driver', params.driver);
    if (params.compound && params.compound !== 'All') query.set('compound', params.compound);
    if (params.stint_number) query.set('stint', String(params.stint_number));
    return requestJson<StintsResponse>(`/api/v1/analytics/stints?${query.toString()}`);
  },

  /**
   * List saved telemetry corner bookmarks (REQ-05)
   */
  async listBookmarks(sessionId?: string): Promise<ApiResult<TelemetryBookmarkRead[]>> {
    const query = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : '';
    return requestJson<TelemetryBookmarkRead[]>(`/api/v1/bookmarks/${query}`);
  },

  /**
   * Create a new telemetry corner bookmark (REQ-05)
   */
  async createBookmark(
    userId: string,
    payload: TelemetryBookmarkCreatePayload
  ): Promise<ApiResult<TelemetryBookmarkRead>> {
    const query = new URLSearchParams({ user_id: userId }).toString();
    return requestJson<TelemetryBookmarkRead>(`/api/v1/bookmarks/?${query}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Update a saved telemetry corner bookmark (REQ-05)
   */
  async updateBookmark(
    bookmarkId: string,
    payload: TelemetryBookmarkUpdatePayload
  ): Promise<ApiResult<TelemetryBookmarkRead>> {
    return requestJson<TelemetryBookmarkRead>(`/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Delete a saved telemetry corner bookmark (REQ-05)
   */
  async deleteBookmark(bookmarkId: string): Promise<ApiResult<null>> {
    return requestJson<null>(`/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}`, {
      method: 'DELETE',
    });
  },

  /**
   * Explicit Offline Fallback Telemetry Cache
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
