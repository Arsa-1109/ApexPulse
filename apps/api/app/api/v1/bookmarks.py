"""
ApexPulse Telemetry Bookmark CRUD Router (workspace-isolated).
"""

from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, select

from app.core.database import get_session
from app.core.workspace import get_current_workspace_user
from app.models.schemas import (
    TelemetryBookmark,
    TelemetryBookmarkCreate,
    TelemetryBookmarkRead,
    TelemetryBookmarkUpdate,
    User,
)

router = APIRouter(prefix="/bookmarks", tags=["Telemetry Bookmarks"])


@router.get("/", response_model=List[TelemetryBookmarkRead])
def list_bookmarks(
    session_id: Optional[str] = Query(default=None, description="Optional session filter"),
    skip: int = 0,
    limit: int = 50,
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Retrieve saved corner telemetry bookmarks scoped strictly to the active workspace."""
    statement = select(TelemetryBookmark).where(TelemetryBookmark.user_id == workspace_user.id)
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
    user_id: Optional[str] = Query(default=None, description="Deprecated; ignored in favor of workspace header"),
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Save a corner telemetry bookmark inside the active workspace."""
    _ = user_id
    db_bookmark = TelemetryBookmark(
        user_id=workspace_user.id,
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
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Retrieve a single telemetry bookmark belonging to the active workspace."""
    bookmark = session.get(TelemetryBookmark, bookmark_id)
    if not bookmark or bookmark.user_id != workspace_user.id:
        raise HTTPException(status_code=404, detail="Telemetry bookmark not found")
    return bookmark


@router.put("/{bookmark_id}", response_model=TelemetryBookmarkRead)
def update_bookmark(
    bookmark_id: UUID,
    bookmark_update: TelemetryBookmarkUpdate,
    session: Session = Depends(get_session),
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Update an existing telemetry bookmark belonging to the active workspace."""
    db_bookmark = session.get(TelemetryBookmark, bookmark_id)
    if not db_bookmark or db_bookmark.user_id != workspace_user.id:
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
    workspace_user: User = Depends(get_current_workspace_user),
):
    """Delete a telemetry bookmark belonging to the active workspace."""
    bookmark = session.get(TelemetryBookmark, bookmark_id)
    if not bookmark or bookmark.user_id != workspace_user.id:
        raise HTTPException(status_code=404, detail="Telemetry bookmark not found")
    session.delete(bookmark)
    session.commit()
    return None
