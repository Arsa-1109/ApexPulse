import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select

from app.core.database import get_session
from app.core.workspace import get_current_workspace_user
from app.models.schemas import (
    RaceStrategy,
    RaceStrategyCreate,
    RaceStrategyRead,
    RaceStrategyUpdate,
    User,
)

router = APIRouter(prefix="/strategies", tags=["Race Strategies"])


def _serialize_strategy_read(db_strategy: RaceStrategy) -> RaceStrategyRead:
    parsed_stints: List[Dict[str, Any]] = []
    pit_laps: List[int] = []
    try:
        raw = json.loads(db_strategy.stints_config or "[]")
        if isinstance(raw, list):
            parsed_stints = raw
            for s in raw[:-1]:
                if isinstance(s, dict) and "end_lap" in s:
                    pit_laps.append(int(s["end_lap"]))
    except Exception:
        parsed_stints = []

    data = db_strategy.model_dump()
    data["stints"] = parsed_stints
    data["pit_laps"] = pit_laps
    data["notes"] = db_strategy.tyre_deg_notes
    return RaceStrategyRead(**data)


@router.get("/", response_model=List[RaceStrategyRead])
def list_strategies(
    skip: int = 0,
    limit: int = 50,
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Retrieve saved race strategies scoped strictly to the active workspace."""
    statement = (
        select(RaceStrategy)
        .where(RaceStrategy.user_id == workspace_user.id)
        .order_by(RaceStrategy.created_at.desc(), RaceStrategy.id.desc())
        .offset(skip)
        .limit(limit)
    )
    strategies = session.exec(statement).all()
    return [_serialize_strategy_read(s) for s in strategies]


@router.post("/", response_model=RaceStrategyRead, status_code=status.HTTP_201_CREATED)
def create_strategy(
    strategy_in: RaceStrategyCreate,
    user_id: Optional[str] = None,  # Deprecated; ignored in favor of workspace header isolation
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Create a new race stint strategy inside the active workspace."""
    _ = user_id
    stints_json = strategy_in.stints_config
    if not stints_json and strategy_in.stints is not None:
        stints_json = json.dumps(strategy_in.stints)
    if not stints_json:
        stints_json = "[]"

    planned_stops = strategy_in.planned_stops
    if planned_stops is None:
        if strategy_in.stints:
            planned_stops = max(0, len(strategy_in.stints) - 1)
        elif strategy_in.pit_laps:
            planned_stops = len(strategy_in.pit_laps)
        else:
            planned_stops = 1

    notes = strategy_in.tyre_deg_notes or strategy_in.notes
    now = datetime.now(timezone.utc)

    db_strategy = RaceStrategy(
        user_id=workspace_user.id,
        name=strategy_in.name or f"{strategy_in.grand_prix} Strategy",
        driver=strategy_in.driver or "LEC",
        grand_prix=strategy_in.grand_prix,
        year=strategy_in.year,
        planned_stops=planned_stops,
        stints_config=stints_json,
        predicted_race_time=strategy_in.predicted_race_time,
        projected_delta_s=strategy_in.projected_delta_s,
        tyre_deg_notes=notes,
        created_at=now,
        updated_at=now,
    )
    session.add(db_strategy)
    session.commit()
    session.refresh(db_strategy)
    res = _serialize_strategy_read(db_strategy)
    if strategy_in.uncertainty_p10_p90 is not None:
        res.uncertainty_p10_p90 = strategy_in.uncertainty_p10_p90
    return res


@router.get("/{strategy_id}", response_model=RaceStrategyRead)
def get_strategy(
    strategy_id: UUID,
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Get a specific race strategy belonging to the active workspace."""
    strategy = session.get(RaceStrategy, strategy_id)
    if not strategy or strategy.user_id != workspace_user.id:
        raise HTTPException(status_code=404, detail="Strategy not found")
    return _serialize_strategy_read(strategy)


@router.put("/{strategy_id}", response_model=RaceStrategyRead)
def update_strategy(
    strategy_id: UUID,
    strategy_update: RaceStrategyUpdate,
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Update an existing race strategy belonging to the active workspace."""
    db_strategy = session.get(RaceStrategy, strategy_id)
    if not db_strategy or db_strategy.user_id != workspace_user.id:
        raise HTTPException(status_code=404, detail="Strategy not found")

    update_data = strategy_update.model_dump(exclude_unset=True)
    if "stints" in update_data and update_data["stints"] is not None:
        db_strategy.stints_config = json.dumps(update_data.pop("stints"))
        if "planned_stops" not in update_data:
            raw_s = json.loads(db_strategy.stints_config)
            db_strategy.planned_stops = max(0, len(raw_s) - 1)
    update_data.pop("pit_laps", None)
    update_data.pop("uncertainty_p10_p90", None)
    if "notes" in update_data:
        db_strategy.tyre_deg_notes = update_data.pop("notes")

    for key, value in update_data.items():
        if hasattr(db_strategy, key):
            setattr(db_strategy, key, value)

    db_strategy.updated_at = datetime.now(timezone.utc)
    session.add(db_strategy)
    session.commit()
    session.refresh(db_strategy)
    return _serialize_strategy_read(db_strategy)


@router.delete("/{strategy_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_strategy(
    strategy_id: UUID,
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Delete a race strategy belonging to the active workspace."""
    strategy = session.get(RaceStrategy, strategy_id)
    if not strategy or strategy.user_id != workspace_user.id:
        raise HTTPException(status_code=404, detail="Strategy not found")
    session.delete(strategy)
    session.commit()
    return None
