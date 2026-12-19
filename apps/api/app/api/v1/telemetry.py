from fastapi import APIRouter, Query, HTTPException, Request, Response
from typing import Any, Dict, Literal, Optional
from app.core.data_store import get_latest_catalog_year, get_latest_race
from app.core.http_cache import CachePolicy, json_cached_response, serialize_json_compact
from app.services.telemetry import get_dual_driver_comparison, get_driver_session_laps

router = APIRouter(prefix="/telemetry", tags=["FastF1 Telemetry"])


@router.get("/compare")
def compare_driver_telemetry(
    request: Request,
    year: int = Query(default=2026, ge=2018, le=2026),
    grand_prix: str = Query(default="Monza", description="Circuit / Grand Prix name"),
    session_type: str = Query(default="R", description="Session type: 'FP1', 'FP2', 'FP3', 'Q', 'R', 'SQ', 'S'"),
    driver1: str = Query(default="VER", min_length=3, max_length=3, description="3-letter driver identifier"),
    driver2: str = Query(default="LEC", min_length=3, max_length=3, description="3-letter driver identifier"),
    driver1_lap: Optional[int] = Query(default=None, ge=1, le=90, description="Specific lap number for driver 1"),
    driver2_lap: Optional[int] = Query(default=None, ge=1, le=90, description="Specific lap number for driver 2"),
    step_meters: float = Query(default=1.0, ge=1.0, le=25.0, description="Spatial sampling stride in meters"),
    format: Literal["legacy", "columnar"] = Query(
        default="columnar",
        description="Payload format: 'columnar' omits duplicate row arrays (default); 'legacy' is deprecated",
    ),
) -> Response:
    """
    Ingest qualifying or race telemetry via FastF1 / spatial 1.0m engine, compute distance-interpolated
    speed, throttle, brake, gear, DRS, AeroMode, and BatterySoC traces, and return 1:1 comparable data arrays.
    """
    result = get_dual_driver_comparison(
        year=year,
        grand_prix=grand_prix,
        session_type=session_type,
        driver1=driver1.upper(),
        driver2=driver2.upper(),
        step_meters=step_meters,
        driver1_lap=driver1_lap,
        driver2_lap=driver2_lap,
        response_format=format,
    )
    if "error" in result:
        status_code = int(result.get("status_code") or 500)
        raise HTTPException(status_code=status_code, detail=result["error"])
    payload_bytes = serialize_json_compact(result)
    cache_control = CachePolicy.for_year(year, get_latest_catalog_year())
    resp = json_cached_response(request=request, content=payload_bytes, cache_control=cache_control)
    if format == "legacy":
        resp.headers["Deprecation"] = "true"
    return resp


@router.get("/laps")
def list_driver_telemetry_laps(
    request: Request,
    year: Optional[int] = Query(default=None, ge=2018, le=2026),
    grand_prix: Optional[str] = Query(default=None),
    driver1: str = Query(default="NOR", min_length=3, max_length=3),
    driver2: str = Query(default="VER", min_length=3, max_length=3),
) -> Response:
    latest_year, latest_gp = get_latest_race()
    target_year = int(year) if year is not None else latest_year
    target_gp = grand_prix.strip() if grand_prix and grand_prix.strip() else latest_gp
    result = get_driver_session_laps(
        year=target_year,
        grand_prix=target_gp,
        driver1=driver1.upper(),
        driver2=driver2.upper(),
    )
    payload_bytes = serialize_json_compact(result)
    cache_control = CachePolicy.for_year(target_year, get_latest_catalog_year())
    return json_cached_response(request=request, content=payload_bytes, cache_control=cache_control)
