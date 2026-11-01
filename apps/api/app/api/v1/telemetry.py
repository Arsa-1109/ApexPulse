from fastapi import APIRouter, Query, HTTPException
from typing import Dict, Any
from app.services.telemetry import get_dual_driver_comparison

router = APIRouter(prefix="/telemetry", tags=["FastF1 Telemetry"])


@router.get("/compare")
def compare_driver_telemetry(
    year: int = Query(default=2026, ge=2018, le=2026),
    grand_prix: str = Query(default="Monza", description="Circuit / Grand Prix name"),
    session_type: str = Query(default="Q", description="Session type: 'FP1', 'FP2', 'FP3', 'Q', 'R', 'SQ', 'S'"),
    driver1: str = Query(default="VER", min_length=3, max_length=3, description="3-letter driver identifier"),
    driver2: str = Query(default="LEC", min_length=3, max_length=3, description="3-letter driver identifier")
) -> Dict[str, Any]:
    """
    Ingest qualifying or race telemetry via FastF1, compute distance-interpolated
    speed, throttle, brake, and gear traces, and return 1:1 comparable data arrays.
    """
    result = get_dual_driver_comparison(
        year=year,
        grand_prix=grand_prix,
        session_type=session_type,
        driver1=driver1.upper(),
        driver2=driver2.upper()
    )
    if "error" in result:
        raise HTTPException(status_code=500, detail=result["error"])
    return result
