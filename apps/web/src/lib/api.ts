/**
 * ApexPulse Canonical API Gateway Client
 * - Single typed client across the web application
 * - Explicit error reporting and round-trip latency measurement
 * - Graceful offline fallback state
 */

import { getWorkspaceId } from "@/lib/workspace";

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
  laps?: number;
  initial_tyre_age?: number;
}

export interface CautionWindowSpec {
  caution_type: "VSC" | "SC";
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

export type TrackCondition = "DRY" | "DAMP" | "WET";

export interface CounterfactualSimPayload {
  year: number;
  grand_prix: string;
  driver: string;
  actual_stints: StintConfig[];
  counterfactual_stints: StintConfig[];
  caution_windows?: CautionWindowSpec[];
  track_condition?: TrackCondition;
}

export interface StrategyOptimizePayload {
  year: number;
  grand_prix: string;
  driver: string;
  actual_stints: StintConfig[];
  caution_windows?: CautionWindowSpec[];
  track_condition?: TrackCondition;
  max_stops?: number;
}

export interface OptimizedCandidate {
  stops: number;
  label: string;
  pit_laps: number[];
  stints: StintConfig[];
  net_delta_s: number;
  traffic_penalty_s: number;
  projected_finish_position: number;
  counterfactual_total_time_s: number;
}

export interface StrategyOptimizeResponse {
  year: number;
  grand_prix: string;
  driver: string;
  track_condition: TrackCondition;
  evaluated_candidates: number;
  inference_latency_ms: number;
  best_strategy: OptimizedCandidate | null;
  top_candidates: OptimizedCandidate[];
}

export interface CounterfactualLapTrace {
  lap: number;
  actual_lap_time: number;
  actual_compound?: string;
  p50_lap_time: number;
  p10_lap_time: number;
  p90_lap_time: number;
  cumulative_delta_p10_s?: number;
  cumulative_delta_p50_s?: number;
  cumulative_delta_p90_s?: number;
  compound?: string;
  tyre_life?: number;
  is_pit_lap?: boolean;
  is_actual_pit_lap?: boolean;
  traffic_risk: number;
  rival_ahead?: string | null;
  out_of_support?: boolean;
}

export interface PitRejoinRival {
  driver: string;
  team: string;
  compound: string;
  tyre_age: number;
  gap_s: number;
  is_ahead: boolean;
  in_dirty_air: boolean;
}

export interface PitRejoinStop {
  stop_number: number;
  pit_lap: number;
  compound_from: string;
  compound_to: string;
  position_before: number;
  position_after: number;
  positions_lost: number;
  rejoin_status: "DIRTY_AIR" | "CLEAN_AIR";
  dirty_air_rival?: string | null;
  dirty_air_gap_s?: number | null;
  nearby_rivals: PitRejoinRival[];
}

export type PitRejoinAnalysis = PitRejoinStop;

export interface StintSummaryRow {
  stint_number: number;
  compound: string;
  start_lap: number;
  end_lap: number;
  laps: number;
  mean_pace_s: number;
  deg_rate_s_per_lap: number;
  total_time_s: number;
  initial_tyre_age?: number;
}

export interface CounterfactualSimResult {
  year?: number;
  driver: string;
  grand_prix: string;
  total_laps?: number;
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
  crossover_lap?: number | null;
  actual_finish_position?: number;
  projected_finish_position?: number;
  pit_rejoins?: PitRejoinStop[];
  actual_stint_summary?: StintSummaryRow[];
  counterfactual_stint_summary?: StintSummaryRow[];
  caution_windows?: CautionWindowSpec[];
  track_condition?: TrackCondition;
  laps_trace: CounterfactualLapTrace[];
}

export interface CatalogDriverEntry {
  code: string;
  name: string;
  team: string;
  grid?: number;
  position?: number;
  status?: string;
  points?: number;
  actual_stints?: StintConfig[];
}

export interface CatalogRaceEntry {
  round: number;
  grand_prix: string;
  race_name: string;
  circuit_id: string;
  date: string;
  completed: boolean;
  total_laps: number;
  pit_loss_s: number;
  drivers: CatalogDriverEntry[];
  teams: string[];
}

export interface CatalogSeasonEntry {
  year: number;
  races: CatalogRaceEntry[];
  drivers: Array<{ code: string; name: string; team: string }>;
  teams: string[];
}

export interface CatalogSummaryResponse {
  latest_race: {
    year: number;
    grand_prix: string;
    round: number;
  };
  years: number[];
  total_races: number;
  total_laps: number;
  circuits: Array<{ grand_prix: string; years: number[] }>;
}

export interface SessionCatalogResponse {
  latest_race: {
    year: number;
    grand_prix: string;
    round: number;
    date: string;
    race_name: string;
  };
  seasons: Record<string, CatalogSeasonEntry>;
  all_drivers: Array<{ code: string; name: string; team: string }>;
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
  data_source?: string;
  real_races_count?: number;
  p50_objective?: string;
  monotone_constraints_models?: string[];
  validation_scheme: string;
  total_corpus_laps: number;
  gamma_fuel_sec_per_lap: number;
  feature_columns?: string[];
  monotone_constraints?: Record<string, number>;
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
  DRS?: number;
  AeroMode?: "X" | "Z";
  BatterySoC?: number;
}

export interface DriverLapOption {
  lap_number: number;
  lap_time_s: number;
  compound: string;
  tyre_life: number;
  stint_number: number;
  is_personal_best: boolean;
}

export interface TelemetryLapsResponse {
  year: number;
  grand_prix: string;
  drivers: Record<string, DriverLapOption[]>;
}

export interface RaceTracePoint {
  lap: number;
  gap_to_ref_s: number;
  lap_time_s: number;
  compound: string;
  tyre_life: number;
  is_pit_lap: boolean;
}

export interface RaceTraceDriverSeries {
  driver: string;
  team: string;
  final_gap_s: number;
  laps: RaceTracePoint[];
}

export interface RaceTraceResponse {
  year: number;
  grand_prix: string;
  total_laps: number;
  ref_lap_time_s: number;
  series: RaceTraceDriverSeries[];
  data_source?: string;
}

export interface SectorMatrixRow {
  driver: string;
  team: string;
  compound: string;
  best_s1_s: number;
  best_s2_s: number;
  best_s3_s: number;
  ideal_lap_s: number;
  actual_best_s: number;
  unclaimed_s: number;
  is_purple_s1?: boolean;
  is_purple_s2?: boolean;
  is_purple_s3?: boolean;
}

export interface SectorMatrixResponse {
  year: number;
  grand_prix: string;
  drivers: SectorMatrixRow[];
  data_source?: string;
}

export interface TelemetryCompareResponse {
  session: string;
  source?: string;
  format?: "legacy" | "columnar";
  delta_convention?: string;
  telemetry_source?: string;
  estimated_channels?: string[];
  is_projected_circuit?: boolean;
  channel_provenance?: Record<string, string>;
  step_meters: number;
  latency_ms?: number;
  samples_count?: number;
  driver1: {
    code: string;
    lap_time: number;
    compound: string;
    samples: number;
    lap_number?: number | null;
    telemetry?: TelemetrySamplePoint[];
  };
  driver2: {
    code: string;
    lap_time: number;
    compound: string;
    samples: number;
    lap_number?: number | null;
    telemetry?: TelemetrySamplePoint[];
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
    driver1_drs?: number[];
    driver2_drs?: number[];
    driver1_aero?: ("X" | "Z")[];
    driver2_aero?: ("X" | "Z")[];
    driver1_soc?: number[];
    driver2_soc?: number[];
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
  team?: string | null;
  compound?: string | null;
  stint_number?: number | null;
}

export interface StintsKpiSummary {
  lap_count: number;
  mean_lap_time: number;
  fastest_lap: number;
  total_race_time?: number;
  deg_slope_sec_per_lap: number;
  pit_loss_sec: number;
}

export interface FilteredStintItem {
  session_key: string;
  grand_prix: string;
  year: number;
  driver: string;
  team?: string;
  stint_number: number;
  compound: string;
  lap_count: number;
  start_lap: number;
  end_lap: number;
  mean_lap_time: number;
  fastest_lap: number;
  deg_slope_sec_per_lap: number;
}

export interface DegradationCurvePoint {
  tyre_life: number;
  mean_lap_time: number;
  mean_residual_s: number;
  sample_count: number;
}

export interface DriverPaceItem {
  driver: string;
  team: string;
  lap_count: number;
  median_lap_time: number;
  fastest_lap: number;
  iqr_lap_time: number;
  deg_slope_sec_per_lap: number;
  dominant_compound: string;
}

export interface StintsResponse {
  filters: StintsFilterState;
  kpis: StintsKpiSummary;
  stints: FilteredStintItem[];
  degradation_curves?: Record<string, DegradationCurvePoint[]>;
  driver_pace_summary?: DriverPaceItem[];
  data_source?: string;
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

export interface AiActionItem {
  label: string;
  href: string;
  kind: string;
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
  actions?: AiActionItem[];
}

export interface ApiRequestOptions {
  signal?: AbortSignal;
  bypassCache?: boolean;
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

const _GET_CACHE = new Map<string, { expiresAt: number; value: ApiResult<unknown> }>();
const _IN_FLIGHT = new Map<string, Promise<ApiResult<unknown>>>();
const _MAX_CACHE_ENTRIES = 128;

function getTtlForPath(path: string): number {
  if (path.startsWith("/api/v1/analytics/catalog")) return 10 * 60 * 1000;
  if (path.startsWith("/api/v1/strategy/backtest")) return 5 * 60 * 1000;
  if (path.includes("year=2023") || path.includes("year=2024") || path.includes("year=2025")) {
    return 5 * 60 * 1000;
  }
  if (path.startsWith("/api/v1/analytics/")) return 60 * 1000;
  if (path.startsWith("/api/v1/telemetry/")) return 2 * 60 * 1000;
  return 0;
}

function normalizeCacheKey(path: string): string {
  const [pathname, rawQuery] = path.split("?");
  if (!rawQuery) return pathname;
  const params = new URLSearchParams(rawQuery);
  const sorted = new URLSearchParams();
  Array.from(params.keys())
    .sort()
    .forEach((k) => {
      params.getAll(k).forEach((v) => sorted.append(k, v));
    });
  const qs = sorted.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

function invalidateCachePrefix(prefix: string): void {
  for (const key of Array.from(_GET_CACHE.keys())) {
    if (key.startsWith(prefix)) _GET_CACHE.delete(key);
  }
}

export function clearApiCache(): void {
  _GET_CACHE.clear();
  _IN_FLIGHT.clear();
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 30000,
  reqOpts: ApiRequestOptions = {}
): Promise<ApiResult<T>> {
  const method = (options.method || "GET").toUpperCase();
  const isGet = method === "GET";
  const ttlMs = isGet ? getTtlForPath(path) : 0;
  const cacheKey = isGet ? normalizeCacheKey(path) : "";
  const effectiveSignal = reqOpts.signal || options.signal || undefined;

  if (isGet && ttlMs > 0 && !reqOpts.bypassCache) {
    const cached = _GET_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value as ApiResult<T>;
    }
    if (!effectiveSignal) {
      const pending = _IN_FLIGHT.get(cacheKey);
      if (pending) {
        return pending as Promise<ApiResult<T>>;
      }
    }
  }

  const exec = async (): Promise<ApiResult<T>> => {
    const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
    const start = performance.now();

    try {
      const workspaceHeader: Record<string, string> = {};
      if (path.startsWith("/api/v1/strategies") || path.startsWith("/api/v1/bookmarks")) {
        const wsId = getWorkspaceId();
        if (wsId) workspaceHeader["X-Apex-Workspace-Id"] = wsId;
      }
      const res = await fetch(url, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...workspaceHeader,
          ...options.headers,
        },
        signal: effectiveSignal || AbortSignal.timeout(timeoutMs),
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
      const result: ApiResult<T> = {
        ok: true,
        status: res.status,
        data,
        error: null,
        measured_roundtrip_ms: elapsed,
      };
      if (isGet && ttlMs > 0) {
        if (_GET_CACHE.size >= _MAX_CACHE_ENTRIES) {
          const oldestKey = _GET_CACHE.keys().next().value;
          if (oldestKey) _GET_CACHE.delete(oldestKey);
        }
        _GET_CACHE.set(cacheKey, { expiresAt: Date.now() + ttlMs, value: result });
      }
      if (!isGet && path.startsWith("/api/v1/strategies")) {
        invalidateCachePrefix("/api/v1/strategies");
      } else if (!isGet && path.startsWith("/api/v1/bookmarks")) {
        invalidateCachePrefix("/api/v1/bookmarks");
      }
      return result;
    } catch (err: unknown) {
      const elapsed = Math.round(performance.now() - start);
      let errorMessage = "Network failure: Unable to reach FastAPI backend";

      if (err instanceof DOMException && err.name === "TimeoutError") {
        errorMessage = `Gateway timeout: Backend took > ${Math.round(timeoutMs / 1000)}s to respond`;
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
  };

  if (isGet && ttlMs > 0 && !reqOpts.bypassCache && !effectiveSignal) {
    const promise = exec().finally(() => {
      _IN_FLIGHT.delete(cacheKey);
    });
    _IN_FLIGHT.set(cacheKey, promise);
    return promise;
  }

  return exec();
}

export const apexApi = {
  async checkHealth(opts?: ApiRequestOptions): Promise<ApiResult<HealthResponse>> {
    return requestJson<HealthResponse>("/api/v1/health", {}, 3500, {
      ...opts,
      bypassCache: true,
    });
  },

  async getSessionCatalog(opts?: ApiRequestOptions): Promise<ApiResult<SessionCatalogResponse>> {
    return requestJson<SessionCatalogResponse>("/api/v1/analytics/catalog", {}, 30000, opts);
  },

  async listStrategies(opts?: ApiRequestOptions): Promise<ApiResult<RaceStrategyRead[]>> {
    return requestJson<RaceStrategyRead[]>("/api/v1/strategies/", {}, 30000, opts);
  },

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

  async updateStrategy(
    strategyId: string,
    payload: RaceStrategyUpdatePayload
  ): Promise<ApiResult<RaceStrategyRead>> {
    return requestJson<RaceStrategyRead>(`/api/v1/strategies/${encodeURIComponent(strategyId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteStrategy(strategyId: string): Promise<ApiResult<null>> {
    return requestJson<null>(`/api/v1/strategies/${encodeURIComponent(strategyId)}`, {
      method: "DELETE",
    });
  },

  async simulateStrategy(
    payload: CounterfactualSimPayload,
    opts?: ApiRequestOptions
  ): Promise<ApiResult<CounterfactualSimResult>> {
    return requestJson<CounterfactualSimResult>(
      "/api/v1/strategy/simulate",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      30000,
      opts
    );
  },

  async optimizeStrategy(
    payload: StrategyOptimizePayload,
    opts?: ApiRequestOptions
  ): Promise<ApiResult<StrategyOptimizeResponse>> {
    return requestJson<StrategyOptimizeResponse>(
      "/api/v1/strategy/optimize",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      30000,
      opts
    );
  },

  async getBacktestMetrics(opts?: ApiRequestOptions): Promise<ApiResult<BacktestMetricsResponse>> {
    return requestJson<BacktestMetricsResponse>("/api/v1/strategy/backtest", {}, 30000, opts);
  },

  async compareTelemetry(
    params: {
      year?: number;
      grand_prix: string;
      session_type?: string;
      driver1: string;
      driver2: string;
      driver1_lap?: number | null;
      driver2_lap?: number | null;
      step_meters?: number;
      format?: "legacy" | "columnar";
    },
    opts?: ApiRequestOptions
  ): Promise<ApiResult<TelemetryCompareResponse>> {
    const query = new URLSearchParams({
      year: String(params.year ?? 2026),
      grand_prix: params.grand_prix,
      session_type: params.session_type ?? "R",
      driver1: params.driver1,
      driver2: params.driver2,
    });
    if (params.driver1_lap !== undefined && params.driver1_lap !== null) {
      query.set("driver1_lap", String(params.driver1_lap));
    }
    if (params.driver2_lap !== undefined && params.driver2_lap !== null) {
      query.set("driver2_lap", String(params.driver2_lap));
    }
    if (params.step_meters !== undefined) {
      query.set("step_meters", String(params.step_meters));
    }
    if (params.format) {
      query.set("format", params.format);
    }
    return requestJson<TelemetryCompareResponse>(
      `/api/v1/telemetry/compare?${query.toString()}`,
      {},
      30000,
      opts
    );
  },

  async getTelemetryLaps(
    params: {
      year: number;
      grand_prix: string;
      session_type?: string;
      driver1: string;
      driver2: string;
    },
    opts?: ApiRequestOptions
  ): Promise<ApiResult<TelemetryLapsResponse>> {
    const query = new URLSearchParams({
      year: String(params.year),
      grand_prix: params.grand_prix,
      driver1: params.driver1,
      driver2: params.driver2,
    });
    if (params.session_type) query.set("session_type", params.session_type);
    return requestJson<TelemetryLapsResponse>(
      `/api/v1/telemetry/laps?${query.toString()}`,
      {},
      30000,
      opts
    );
  },

  async getRaceTrace(
    params: {
      year: number;
      grand_prix: string;
    },
    opts?: ApiRequestOptions
  ): Promise<ApiResult<RaceTraceResponse>> {
    const query = new URLSearchParams({
      year: String(params.year),
      gp: params.grand_prix,
    }).toString();
    return requestJson<RaceTraceResponse>(`/api/v1/analytics/race-trace?${query}`, {}, 30000, opts);
  },

  async getSectorMatrix(
    params: {
      year: number;
      grand_prix: string;
    },
    opts?: ApiRequestOptions
  ): Promise<ApiResult<SectorMatrixResponse>> {
    const query = new URLSearchParams({
      year: String(params.year),
      gp: params.grand_prix,
    }).toString();
    return requestJson<SectorMatrixResponse>(`/api/v1/analytics/sector-matrix?${query}`, {}, 30000, opts);
  },

  async diagnoseAI(payload: AiDiagnoseRequest, opts?: ApiRequestOptions): Promise<ApiResult<AiDiagnoseResponse>> {
    return requestJson<AiDiagnoseResponse>(
      "/api/v1/ai/diagnose",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      30000,
      opts
    );
  },

  async streamAiDiagnose(
    payload: AiDiagnoseRequest,
    handlers: {
      onToken?: (text: string) => void;
      onToolStart?: (tool: string, args: Record<string, unknown>) => void;
      onToolResult?: (tool: string, metrics: Record<string, unknown>) => void;
      onDone?: (meta: Record<string, unknown>) => void;
      onError?: (message: string) => void;
    },
    signal?: AbortSignal
  ): Promise<void> {
    const res = await fetch(`${API_BASE_URL}/api/v1/ai/diagnose/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok || !res.body) {
      handlers.onError?.(`HTTP ${res.status}: Unable to stream ApexAI response.`);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        let ev = "message";
        let dataLine = "";
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event: ")) ev = line.slice(7).trim();
          else if (line.startsWith("data: ")) dataLine = line.slice(6).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine) as Record<string, unknown>;
          if (ev === "token" && typeof parsed.text === "string") handlers.onToken?.(parsed.text);
          else if (ev === "tool_start") handlers.onToolStart?.(String(parsed.tool), (parsed.args as Record<string, unknown>) ?? {});
          else if (ev === "tool_result") handlers.onToolResult?.(String(parsed.tool), (parsed.metrics as Record<string, unknown>) ?? {});
          else if (ev === "done") handlers.onDone?.(parsed);
          else if (ev === "error") handlers.onError?.(String(parsed.message ?? "Stream error"));
        } catch {
          // Ignore malformed SSE chunk
        }
      }
    }
  },

  async getStandings(year = 2026, opts?: ApiRequestOptions): Promise<ApiResult<StandingsResponse>> {
    return requestJson<StandingsResponse>(
      `/api/v1/analytics/standings?year=${encodeURIComponent(String(year))}`,
      {},
      30000,
      opts
    );
  },

  async getStints(
    params: {
      year?: number;
      grand_prix?: string;
      driver?: string;
      team?: string;
      compound?: string;
      stint_number?: number;
    },
    opts?: ApiRequestOptions
  ): Promise<ApiResult<StintsResponse>> {
    const query = new URLSearchParams();
    if (params.year) query.set("year", String(params.year));
    if (params.grand_prix && params.grand_prix !== "All") query.set("gp", params.grand_prix);
    if (params.driver && params.driver !== "All") query.set("driver", params.driver);
    if (params.team && params.team !== "All") query.set("team", params.team);
    if (params.compound && params.compound !== "All") query.set("compound", params.compound);
    if (params.stint_number) query.set("stint", String(params.stint_number));
    return requestJson<StintsResponse>(`/api/v1/analytics/stints?${query.toString()}`, {}, 30000, opts);
  },

  async listBookmarks(sessionId?: string, opts?: ApiRequestOptions): Promise<ApiResult<TelemetryBookmarkRead[]>> {
    const query = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
    return requestJson<TelemetryBookmarkRead[]>(`/api/v1/bookmarks/${query}`, {}, 30000, opts);
  },

  async createBookmark(
    userId: string,
    payload: TelemetryBookmarkCreatePayload
  ): Promise<ApiResult<TelemetryBookmarkRead>> {
    const query = new URLSearchParams({ user_id: userId }).toString();
    return requestJson<TelemetryBookmarkRead>(`/api/v1/bookmarks/?${query}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateBookmark(
    bookmarkId: string,
    payload: TelemetryBookmarkUpdatePayload
  ): Promise<ApiResult<TelemetryBookmarkRead>> {
    return requestJson<TelemetryBookmarkRead>(`/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteBookmark(bookmarkId: string): Promise<ApiResult<null>> {
    return requestJson<null>(`/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}`, {
      method: "DELETE",
    });
  },
};
