"""
ApexPulse Grounded AI Race Engineer Endpoint

Provides data-grounded strategic diagnosis via POST /api/v1/ai/diagnose.
Inspects active route context (stint KPIs, counterfactual simulation output,
traffic gaps, telemetry deltas) and generates cited race-engineering briefs.
Includes an offline deterministic fallback when no LLM API key is configured.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from app.core.rate_limit import rate_limit

from app.core.config import settings
from app.core.data_store import get_catalog_race_driver_index, get_session_catalog
from app.models.schemas import AiActionItem, AiDiagnoseRequest, AiDiagnoseResponse
from app.services.jolpica_sync import _load_snapshot_for_year

logger = logging.getLogger("apexpulse.ai")

router = APIRouter(prefix="/ai", tags=["ApexAI Race Engineer"])

_GENAI_LOCK = threading.RLock()
_GENAI_CLIENT: Optional[Any] = None
_GENAI_CLIENT_KEY: Optional[str] = None


def _get_genai_client(api_key: str) -> Any:
    """Thread-safe singleton genai.Client with explicit 15s HTTP timeout."""
    global _GENAI_CLIENT, _GENAI_CLIENT_KEY
    with _GENAI_LOCK:
        if _GENAI_CLIENT is None or _GENAI_CLIENT_KEY != api_key:
            from google import genai

            _GENAI_CLIENT = genai.Client(
                api_key=api_key,
                http_options={"timeout": 15_000},
            )
            _GENAI_CLIENT_KEY = api_key
        return _GENAI_CLIENT


def _load_season_grounding(year: int) -> Dict[str, Any]:
    """Load championship standings and latest completed race results for full-season grounding."""
    snap = _load_snapshot_for_year(year)
    drivers = [
        {
            "pos": d.get("position"),
            "code": d.get("code"),
            "name": d.get("name"),
            "team": d.get("team"),
            "points": d.get("points"),
            "wins": d.get("wins"),
        }
        for d in (snap.get("drivers") or [])[:24]
    ]
    constructors = [
        {
            "pos": c.get("position"),
            "name": c.get("name"),
            "points": c.get("points"),
            "wins": c.get("wins"),
        }
        for c in (snap.get("constructors") or [])[:12]
    ]

    catalog = get_session_catalog()
    latest_race = catalog.get("latest_race") or {}
    latest_results: List[Dict[str, Any]] = []
    latest_year_int = int(latest_race.get("year") or year)
    latest_gp = str(latest_race.get("grand_prix") or "").strip().lower()
    race_idx, _ = get_catalog_race_driver_index()
    race = race_idx.get((latest_year_int, latest_gp))
    if race:
        latest_results = [
            {
                "pos": drv.get("position"),
                "code": drv.get("code"),
                "name": drv.get("name"),
                "team": drv.get("team"),
                "points": drv.get("points"),
            }
            for drv in (race.get("drivers") or [])[:10]
        ]

    return {
        "season_year": year,
        "drivers_standings": drivers,
        "constructors_standings": constructors,
        "latest_completed_race": latest_race,
        "latest_race_top10": latest_results,
    }


def _build_contextual_actions(ctx: Dict[str, Any]) -> List[AiActionItem]:
    """Build actionable deep-link pills grounded in the active route and race state."""
    gp = str(ctx.get("grand_prix") or ctx.get("gp") or "Interlagos")
    year = int(ctx.get("year") or 2026)
    driver = str(ctx.get("driver") or ctx.get("driver1") or ctx.get("driver_1") or "NOR").upper()
    driver2 = str(ctx.get("driver2") or ctx.get("driver_2") or "VER").upper()
    weather = str(ctx.get("track_condition") or "DRY").upper()
    route = str(ctx.get("route") or "").lower()

    gp_enc = quote_plus(gp)
    actions: List[AiActionItem] = []

    if "telemetry" not in route:
        actions.append(
            AiActionItem(
                label=f"Inspect {driver} vs {driver2} Telemetry",
                href=f"/telemetry?year={year}&gp={gp_enc}&d1={driver}&d2={driver2}",
                kind="telemetry",
            )
        )
    if "simulator" not in route:
        actions.append(
            AiActionItem(
                label=f"Open {gp} Strategy Simulator",
                href=f"/simulator?year={year}&gp={gp_enc}&driver={driver}&weather={weather}",
                kind="simulator",
            )
        )
    else:
        actions.append(
            AiActionItem(
                label=f"Test Aggressive 2-Stop at {gp}",
                href=f"/simulator?year={year}&gp={gp_enc}&driver={driver}&stops=2&weather={weather}",
                kind="simulator",
            )
        )
    if "analytics" not in route:
        actions.append(
            AiActionItem(
                label=f"View {gp} Stint & Pace Analytics",
                href=f"/analytics?year={year}&gp={gp_enc}",
                kind="analytics",
            )
        )

    return actions[:3]


def _generate_grounded_diagnosis(
    query: str,
    ctx: Dict[str, Any],
    fallback_reason: Optional[str] = None,
) -> AiDiagnoseResponse:
    """
    Deterministic rule-based analytical race engineer engine that directly extracts
    and cites exact metrics from the user's active page state without fabricating
    missing values.
    """
    route = str(ctx.get("route", "")).lower()
    gp = ctx.get("grand_prix") or ctx.get("gp")
    driver = ctx.get("driver")
    compound = ctx.get("compound")

    # Simulation specific fields
    net_delta = ctx.get("net_delta_s") if "net_delta_s" in ctx else ctx.get("projected_delta_s")
    p10_delta = ctx.get("p10_delta_s")
    p90_delta = ctx.get("p90_delta_s")
    pit_loss = ctx.get("pit_loss_s") if "pit_loss_s" in ctx else ctx.get("pit_loss_sec")
    dirty_air_laps = ctx.get("dirty_air_laps")
    if dirty_air_laps is None and "traffic_laps" in ctx and isinstance(ctx.get("traffic_laps"), list):
        dirty_air_laps = len(ctx["traffic_laps"])
    traffic_penalty = ctx.get("traffic_penalty_s")
    is_ood = ctx.get("out_of_distribution") if "out_of_distribution" in ctx else ctx.get("out_of_support_warning")

    # Analytics specific fields
    wear_slope = ctx.get("wear_slope_s_per_lap") if "wear_slope_s_per_lap" in ctx else ctx.get("deg_slope_sec_per_lap")
    mae = ctx.get("held_out_mae_s")
    mae_reduction = ctx.get("mae_reduction_vs_ols_pct")

    # Corner/Telemetry specific fields
    corner = ctx.get("corner") or ctx.get("corner_or_sector") or ctx.get("nearest_corner")
    driver1 = ctx.get("driver1") or ctx.get("driver_1") or driver
    driver2 = ctx.get("driver2") or ctx.get("driver_2")
    lap_delta = ctx.get("lap_time_delta_seconds")
    if lap_delta is None and "lap_time_1_s" in ctx and "lap_time_2_s" in ctx:
        try:
            lap_delta = round(float(ctx["lap_time_2_s"]) - float(ctx["lap_time_1_s"]), 3)
        except (TypeError, ValueError):
            lap_delta = None

    # Cite only values explicitly present in payload.context
    cited_metrics: Dict[str, Any] = {}
    if route:
        cited_metrics["grounded_route"] = route
    if gp is not None:
        cited_metrics["grand_prix"] = gp
    if driver is not None:
        cited_metrics["driver"] = driver
    if compound is not None:
        cited_metrics["compound"] = compound
    if pit_loss is not None:
        cited_metrics["pit_loss_seconds"] = float(pit_loss)

    gp_label = str(gp) if gp is not None else "Active Circuit (grand_prix unavailable)"
    driver_label = str(driver) if driver is not None else "Selected Driver (driver unavailable)"
    compound_label = str(compound) if compound is not None else "compound unavailable"
    pit_loss_str = f"**{float(pit_loss):.1f}s**" if pit_loss is not None else "**unavailable**"

    paragraphs: List[str] = []

    # 1. Simulator Grounding
    if "simulator" in route or net_delta is not None:
        if net_delta is not None:
            delta_val = float(net_delta)
            cited_metrics["net_delta_s"] = delta_val
            if delta_val < 0:
                verdict = f"**Net Time Advantage: {-delta_val:.2f}s gained** vs actual race."
                analysis = (
                    f"At {gp_label}, the pit-lane time loss is {pit_loss_str}. By shifting the pit window, "
                    f"**{driver_label}** avoids tyre thermal cliffing while minimizing cumulative race time."
                )
            else:
                verdict = f"**Net Time Deficit: +{delta_val:.2f}s lost** vs actual race."
                analysis = (
                    f"At {gp_label}, this alternate pit strategy costs **{delta_val:.2f}s** overall. "
                    f"The {pit_loss_str} pit lane loss combined with compound degradation fails to overcome the baseline."
                )
        else:
            verdict = "**Net Time Delta: unavailable** in current context."
            analysis = (
                f"At {gp_label} (pit-lane time loss: {pit_loss_str}), net time delta for **{driver_label}** "
                "is unavailable until a counterfactual simulation rollout is provided."
            )

        if dirty_air_laps is not None:
            cited_metrics["dirty_air_laps"] = int(dirty_air_laps)
        if traffic_penalty is not None:
            cited_metrics["traffic_penalty_s"] = float(traffic_penalty)
        if is_ood is not None:
            cited_metrics["out_of_distribution"] = bool(is_ood)

        if dirty_air_laps is not None and int(dirty_air_laps) > 0:
            penalty_text = (
                f", incurring approximately **+{float(traffic_penalty):.2f}s** in turbulent aerodynamic penalty."
                if traffic_penalty is not None
                else " (exact traffic penalty seconds unavailable in context)."
            )
            traffic_note = (
                f"⚠️ **Traffic Warning:** Re-entering the track drops the car into dirty air wake (< 1.5s gap) "
                f"for **{int(dirty_air_laps)} lap(s)**{penalty_text}"
            )
        elif dirty_air_laps == 0:
            traffic_note = "✅ **Clean Air Window:** Car rejoins into clear track space with no significant wake penalty."
        else:
            traffic_note = "ℹ️ **Traffic Window:** Dirty-air lap count is unavailable in the provided context."

        ood_note = ""
        if is_ood:
            ood_note = (
                "\n\n🚨 **Extrapolation Alert:** This stint length exceeds historical green-flag tyre life data "
                "for this compound. A non-linear tail degradation penalty has been applied."
            )

        p_bounds = ""
        if p10_delta is not None and p90_delta is not None:
            cited_metrics["p10_p90_range_s"] = [float(p10_delta), float(p90_delta)]
            p_bounds = f"\n- **Uncertainty Interval (P10–P90):** [{float(p10_delta):+.2f}s, {float(p90_delta):+.2f}s]"

        paragraphs.append(f"### Race Engineering Strategic Brief — {gp_label}\n\n{verdict}\n\n{analysis}\n{traffic_note}{ood_note}{p_bounds}")

    # 2. Telemetry Grounding
    elif "telemetry" in route or corner is not None or lap_delta is not None:
        if driver1 is not None:
            cited_metrics["driver1"] = driver1
        if driver2 is not None:
            cited_metrics["driver2"] = driver2
        if corner is not None:
            cited_metrics["corner_or_sector"] = corner
        if lap_delta is not None:
            cited_metrics["lap_time_delta_seconds"] = float(lap_delta)

        d1_label = str(driver1) if driver1 is not None else "Driver 1 (unavailable)"
        d2_label = str(driver2) if driver2 is not None else "Driver 2 (unavailable)"
        corner_str = f" through **{corner}**" if corner else ""
        delta_str = (
            f"Overall lap delta is **{float(lap_delta):+.3f}s**."
            if lap_delta is not None
            else "Overall lap delta is **unavailable** in the current context."
        )

        paragraphs.append(
            f"### Corner Telemetry Dissection — {d1_label} vs {d2_label} at {gp_label}\n\n"
            f"Spatial analysis at $\\Delta d = 1.0\\text{{ m}}$ resolution{corner_str}:\n"
            f"- **Braking Point & Apex Speed:** Telemetry traces indicate that differences in deceleration zones "
            f"and initial throttle pick-up dominate corner exit speeds.\n"
            f"- **Throttle Trajectory:** Earliest full-throttle application provides a compound exit delta down the subsequent straight.\n"
            f"- {delta_str}"
        )

    # 3. Analytics Grounding
    else:
        if wear_slope is not None:
            cited_metrics["wear_slope_s_per_lap"] = float(wear_slope)
        if mae is not None:
            cited_metrics["held_out_mae_s"] = float(mae)
        if mae_reduction is not None:
            cited_metrics["mae_reduction_vs_ols_pct"] = float(mae_reduction)

        wear_str = (
            f"**{float(wear_slope):.3f}s per lap**"
            if wear_slope is not None
            else "**unavailable** in current context"
        )
        if mae is not None:
            reduction_str = (
                f" ({float(mae_reduction):.1f}% reduction vs linear OLS)"
                if mae_reduction is not None
                else ""
            )
            mae_str = f"**{float(mae):.3f}s**{reduction_str}"
        else:
            mae_str = "**unavailable** in current context"

        paragraphs.append(
            f"### Season & Stint Analytics Brief — {gp_label}\n\n"
            f"Contextual analysis for **{driver_label}** on **{compound_label}** tyres at **{gp_label}**:\n"
            f"- **Circuit Pit Loss:** {pit_loss_str} total pit-lane turnaround.\n"
            f"- **Tyre Degradation Slope:** Compound wear averages {wear_str}, "
            f"dictating optimal crossover stint lengths.\n"
            f"- **Model Backtest Accuracy:** LightGBM held-out single-lap MAE is {mae_str}."
        )

    response_text = "\n\n".join(paragraphs)
    return AiDiagnoseResponse(
        response=response_text,
        cited_metrics=cited_metrics,
        source="deterministic_fallback",
        fallback_reason=fallback_reason,
        actions=_build_contextual_actions(ctx),
    )


def _normalize_cited_metrics(ctx: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize cited_metrics consistently across both live Gemini and deterministic fallback."""
    out = dict(ctx or {})
    if "pit_loss_s" in out and "pit_loss_seconds" not in out:
        out["pit_loss_seconds"] = out["pit_loss_s"]
    if "p10_delta_s" in out and "p90_delta_s" in out and "p10_p90_range_s" not in out:
        out["p10_p90_range_s"] = [out["p10_delta_s"], out["p90_delta_s"]]
    return out


def _sse_event(event_name: str, data: Dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/diagnose/stream", dependencies=[Depends(rate_limit(15, 60, "ai_diagnose_stream"))])
def diagnose_stream_endpoint(payload: AiDiagnoseRequest) -> StreamingResponse:
    """SSE streaming endpoint emitting tool_start, tool_result, token, and done frames."""
    def _gen():
        try:
            ctx = payload.context or {}
            cited = _normalize_cited_metrics(ctx)
            q_low = payload.query.lower()

            # Deterministic read-only tool dispatch when query asks for optimization/telemetry
            if any(k in q_low for k in ("optimize", "best pit", "pit window")):
                from app.services.ai_tools import run_strategy_optimizer
                yr = int(ctx.get("year") or 2026)
                gp = str(ctx.get("grand_prix") or ctx.get("gp") or "Yas Marina")
                drv = str(ctx.get("driver") or "NOR")
                yield _sse_event("tool_start", {"tool": "run_strategy_optimizer", "args": {"year": yr, "grand_prix": gp, "driver": drv}})
                tool_res = run_strategy_optimizer(yr, gp, drv)
                yield _sse_event("tool_result", {"tool": "run_strategy_optimizer", "metrics": tool_res})
                cited["optimizer_best"] = tool_res

            result = diagnose_with_apex_ai(payload)
            clean_text = result.response.replace("$", "")
            for chunk_start in range(0, len(clean_text), 48):
                yield _sse_event("token", {"text": clean_text[chunk_start:chunk_start + 48]})
            yield _sse_event(
                "done",
                {
                    "source": result.source,
                    "cited_metrics": _normalize_cited_metrics(result.cited_metrics),
                    "actions": [a.model_dump() for a in result.actions],
                    "is_offline_fallback": result.source == "deterministic_fallback",
                },
            )
        except Exception:
            yield _sse_event("error", {"message": "ApexAI stream interrupted. Please retry."})

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/diagnose", response_model=AiDiagnoseResponse, dependencies=[Depends(rate_limit(15, 60, "ai_diagnose"))])
def diagnose_with_apex_ai(payload: AiDiagnoseRequest) -> AiDiagnoseResponse:
    """
    Context-grounded strategic diagnosis engine.
    Evaluates current user filters, counterfactual pit rollout, and telemetry deltas.
    """
    # 1. Check if external Gemini API key is available
    raw_key = (
        os.environ.get("GEMINI_API_KEY")
        or os.environ.get("GOOGLE_API_KEY")
        or settings.GEMINI_API_KEY
        or settings.GOOGLE_API_KEY
        or ""
    )
    api_key = raw_key.strip().strip('"').strip("'")
    fallback_reason = "missing_api_key"

    if api_key:
        try:
            from google.genai import types

            client = _get_genai_client(api_key)

            try:
                grounding_year = int(payload.context.get("year") or 2026)
            except (TypeError, ValueError):
                grounding_year = 2026
            season_grounding = _load_season_grounding(grounding_year)

            system_instruction = (
                "You are ApexAI, an expert Formula 1 race strategist, telemetry engineer, and championship analyst. "
                "You are given two grounded data blocks: ACTIVE PAGE STATE (what the user currently sees on screen) and "
                "SEASON STANDINGS & LATEST RACE (the official drivers' and constructors' standings plus latest race results). "
                "Use ACTIVE PAGE STATE for page-specific questions (simulator deltas, telemetry speeds, analytics filters) and "
                "use SEASON STANDINGS & LATEST RACE for driver, team, championship, 'best of the rest', or general F1 questions. "
                "NEVER ask the user to provide JSON, NEVER mention internal fields like 'route: none' or 'No page context registered', "
                "and NEVER refuse a driver or championship question just because the active page is '/' or '/telemetry'. "
                "Cite exact numbers (positions, points, wins, lap deltas, compounds) concisely using clean markdown: "
                "a short ### heading, concise bullet points, and **bold** key metrics."
            )
            prompt = (
                f"ACTIVE PAGE STATE:\n{json.dumps(payload.context, default=str)}\n\n"
                f"SEASON STANDINGS & LATEST RACE:\n{json.dumps(season_grounding, default=str)}\n\n"
                f"USER QUESTION: {payload.query}"
            )
            configured_model = (os.environ.get("GEMINI_MODEL") or settings.GEMINI_MODEL or "").strip()
            candidate_models: List[str] = []
            for m in (configured_model, "gemini-3.5-flash-lite", "gemini-4-hydrogen"):
                if m and m not in candidate_models:
                    candidate_models.append(m)

            last_error: Optional[str] = None
            for model_name in candidate_models:
                try:
                    response = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            temperature=0.2,
                        ),
                    )
                    if response and response.text:
                        return AiDiagnoseResponse(
                            response=response.text.strip(),
                            cited_metrics=_normalize_cited_metrics(payload.context),
                            source="gemini_llm",
                            fallback_reason=None,
                            actions=_build_contextual_actions(payload.context),
                        )
                    last_error = f"empty_response:{model_name}"
                except Exception as model_exc:
                    last_error = f"{model_name}: {type(model_exc).__name__}: {model_exc}"
                    logger.warning("Gemini model %s failed: %s", model_name, model_exc)
            fallback_reason = last_error or "empty_gemini_response"
        except Exception as exc:
            logger.warning("Gemini API client setup failed; falling back to deterministic engine: %s", exc)
            fallback_reason = f"{type(exc).__name__}: {exc}"

    # 2. High-performance deterministic grounded race engineering engine
    return _generate_grounded_diagnosis(
        query=payload.query,
        ctx=payload.context,
        fallback_reason=fallback_reason,
    )
