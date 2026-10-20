from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select
from typing import List
from app.core.database import get_session
from app.models.schemas import (
    RaceStrategy, RaceStrategyCreate, RaceStrategyRead, RaceStrategyUpdate,
    User
)

router = APIRouter(prefix="/strategies", tags=["Race Strategies"])


@router.get("/", response_model=List[RaceStrategyRead])
def list_strategies(
    skip: int = 0,
    limit: int = 50,
    session: Session = Depends(get_session)
):
    """Retrieve all saved race strategies."""
    statement = select(RaceStrategy).offset(skip).limit(limit)
    strategies = session.exec(statement).all()
    return strategies


@router.post("/", response_model=RaceStrategyRead, status_code=status.HTTP_201_CREATED)
def create_strategy(
    strategy_in: RaceStrategyCreate,
    user_id: UUID,
    session: Session = Depends(get_session)
):
    """Create a new race stint strategy for a given user."""
    # Verify user exists
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    db_strategy = RaceStrategy.model_validate(strategy_in, update={"user_id": user_id})
    session.add(db_strategy)
    session.commit()
    session.refresh(db_strategy)
    return db_strategy


@router.get("/{strategy_id}", response_model=RaceStrategyRead)
def get_strategy(
    strategy_id: UUID,
    session: Session = Depends(get_session)
):
    """Get a specific race strategy by UUID."""
    strategy = session.get(RaceStrategy, strategy_id)
    if not strategy:
        raise HTTPException(status_code=404, detail="Strategy not found")
    return strategy


@router.put("/{strategy_id}", response_model=RaceStrategyRead)
def update_strategy(
    strategy_id: UUID,
    strategy_update: RaceStrategyUpdate,
    session: Session = Depends(get_session)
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
    return db_strategy


@router.delete("/{strategy_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_strategy(
    strategy_id: UUID,
    session: Session = Depends(get_session)
):
    """Delete a race strategy by UUID."""
    strategy = session.get(RaceStrategy, strategy_id)
    if not strategy:
        raise HTTPException(status_code=404, detail="Strategy not found")
    session.delete(strategy)
    session.commit()
    return None
