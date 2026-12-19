import json
from uuid import UUID, NAMESPACE_DNS, uuid5
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select
from typing import Any, Dict, List
from app.core.database import get_session
from app.models.schemas import (
    RaceStrategy,
    RaceStrategyCreate,
    RaceStrategyRead,
    RaceStrategyUpdate,
    User,
    UserRole,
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


def _resolve_user(session: Session, user_id_raw: str) -> User:
    try:
        parsed_uuid = UUID(user_id_raw)
        user = session.get(User, parsed_uuid)
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        return user
    except ValueError:
        # Deterministic UUID for symbolic strategist IDs like "pitwall_strategist"
        derived_uuid = uuid5(NAMESPACE_DNS, f"apexpulse.{user_id_raw}")
        user = session.get(User, derived_uuid)
        if not user:
            user = User(
                id=derived_uuid,
                email=f"{user_id_raw}@apexpulse.local",
                full_name=f"Strategist ({user_id_raw})",
                hashed_password="seeded_demo_strategist",
                role=UserRole.STRATEGIST,
            )
            session.add(user)
            session.commit()
            session.refresh(user)
        return user


@router.get("/", response_model=List[RaceStrategyRead])
def list_strategies(
    skip: int = 0,
    limit: int = 50,
    session: Session = Depends(get_session),
):
    """Retrieve all saved race strategies."""
    statement = (
        select(RaceStrategy)
        .order_by(RaceStrategy.created_at.desc(), RaceStrategy.id.desc())
        .offset(skip)
        .limit(limit)
    )
    strategies = session.exec(statement).all()
    return [_serialize_strategy_read(s) for s in strategies]


@router.post("/", response_model=RaceStrategyRead, status_code=status.HTTP_201_CREATED)
def create_strategy(
    strategy_in: RaceStrategyCreate,
    user_id: str,
    session: Session = Depends(get_session),
):
    """Create a new race stint strategy for a given user."""
    user = _resolve_user(session, user_id)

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

    db_strategy = RaceStrategy(
        user_id=user.id,
        name=strategy_in.name or f"{strategy_in.grand_prix} Strategy",
        driver=strategy_in.driver or "LEC",
        grand_prix=strategy_in.grand_prix,
        year=strategy_in.year,
        planned_stops=planned_stops,
        stints_config=stints_json,
        predicted_race_time=strategy_in.predicted_race_time,
        projected_delta_s=strategy_in.projected_delta_s,
        tyre_deg_notes=notes,
    )
    session.add(db_strategy)
    session.commit()
    session.refresh(db_strategy)
    return _serialize_strategy_read(db_strategy)


@router.get("/{strategy_id}", response_model=RaceStrategyRead)
def get_strategy(
    strategy_id: UUID,
    session: Session = Depends(get_session),
):
    """Get a specific race strategy by UUID."""
    strategy = session.get(RaceStrategy, strategy_id)
    if not strategy:
        raise HTTPException(status_code=404, detail="Strategy not found")
    return _serialize_strategy_read(strategy)


@router.put("/{strategy_id}", response_model=RaceStrategyRead)
def update_strategy(
    strategy_id: UUID,
    strategy_update: RaceStrategyUpdate,
    session: Session = Depends(get_session),
):
    """Update an existing race strategy."""
    db_strategy = session.get(RaceStrategy, strategy_id)
    if not db_strategy:
        raise HTTPException(status_code=404, detail="Strategy not found")

    update_data = strategy_update.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(db_strategy, key, value)

    session.add(db_strategy)
    session.commit()
    session.refresh(db_strategy)
    return _serialize_strategy_read(db_strategy)


@router.delete("/{strategy_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_strategy(
    strategy_id: UUID,
    session: Session = Depends(get_session),
):
    """Delete a race strategy by UUID."""
    strategy = session.get(RaceStrategy, strategy_id)
    if not strategy:
        raise HTTPException(status_code=404, detail="Strategy not found")
    session.delete(strategy)
    session.commit()
    return None
