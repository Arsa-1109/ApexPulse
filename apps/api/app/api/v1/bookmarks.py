"""
ApexPulse Telemetry Bookmark CRUD Router

Provides full relational CRUD for corner telemetry pins and bookmarks in SQLite / PostgreSQL.
"""

from uuid import UUID, NAMESPACE_DNS, uuid5
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlmodel import Session, select

from app.core.database import get_session
from app.models.schemas import (
    TelemetryBookmark,
    TelemetryBookmarkCreate,
    TelemetryBookmarkRead,
    TelemetryBookmarkUpdate,
    User,
    UserRole,
)

router = APIRouter(prefix="/bookmarks", tags=["Telemetry Bookmarks"])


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


@router.get("/", response_model=List[TelemetryBookmarkRead])
def list_bookmarks(
    session_id: Optional[str] = Query(default=None, description="Optional session filter"),
    skip: int = 0,
    limit: int = 50,
    session: Session = Depends(get_session),
):
    """Retrieve all saved corner telemetry bookmarks."""
    statement = select(TelemetryBookmark)
    if session_id:
        statement = statement.where(TelemetryBookmark.session_id == session_id)
    statement = (
        statement.order_by(TelemetryBookmark.created_at.desc(), TelemetryBookmark.id.desc())
        .offset(skip)
        .limit(limit)
    )
    return session.exec(statement).all()


@router.post("/", response_model=TelemetryBookmarkRead, status_code=status.HTTP_201_CREATED)
def create_bookmark(
    bookmark_in: TelemetryBookmarkCreate,
    user_id: str = Query(default="pitwall_strategist", description="User UUID or strategist identifier"),
    session: Session = Depends(get_session),
):
    """Save a corner telemetry bookmark pinning a critical delta or braking zone."""
    user = _resolve_user(session, user_id)

    db_bookmark = TelemetryBookmark(
        user_id=user.id,
        session_id=bookmark_in.session_id,
        driver1=bookmark_in.driver1.upper(),
        driver2=bookmark_in.driver2.upper(),
        corner_or_sector=bookmark_in.corner_or_sector,
        notes=bookmark_in.notes,
    )
    session.add(db_bookmark)
    session.commit()
    session.refresh(db_bookmark)
    return db_bookmark


@router.get("/{bookmark_id}", response_model=TelemetryBookmarkRead)
def get_bookmark(
    bookmark_id: UUID,
    session: Session = Depends(get_session),
):
    """Retrieve a single telemetry bookmark by UUID."""
    bookmark = session.get(TelemetryBookmark, bookmark_id)
    if not bookmark:
        raise HTTPException(status_code=404, detail="Telemetry bookmark not found")
    return bookmark


@router.put("/{bookmark_id}", response_model=TelemetryBookmarkRead)
def update_bookmark(
    bookmark_id: UUID,
    bookmark_update: TelemetryBookmarkUpdate,
    session: Session = Depends(get_session),
):
    """Update an existing telemetry bookmark by UUID."""
    db_bookmark = session.get(TelemetryBookmark, bookmark_id)
    if not db_bookmark:
        raise HTTPException(status_code=404, detail="Telemetry bookmark not found")

    update_data = bookmark_update.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        if key in ("driver1", "driver2") and isinstance(value, str):
            value = value.upper()
        setattr(db_bookmark, key, value)

    session.add(db_bookmark)
    session.commit()
    session.refresh(db_bookmark)
    return db_bookmark


@router.delete("/{bookmark_id}", response_model=None, status_code=status.HTTP_204_NO_CONTENT)
def delete_bookmark(
    bookmark_id: UUID,
    session: Session = Depends(get_session),
):
    """Delete a telemetry bookmark by UUID."""
    bookmark = session.get(TelemetryBookmark, bookmark_id)
    if not bookmark:
        raise HTTPException(status_code=404, detail="Telemetry bookmark not found")
    session.delete(bookmark)
    session.commit()
    return None
