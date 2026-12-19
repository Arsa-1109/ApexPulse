"""
Workspace-scoped ownership isolation dependency.

Parses validated UUIDv4 `X-Apex-Workspace-Id` header and resolves it to an
isolated User record. Missing headers fall back to a dedicated `"ws_legacy_anon"`
bucket (unless REQUIRE_WORKSPACE_HEADER=true), which cannot enumerate or touch
any UUID workspace's records.
"""

from __future__ import annotations

import os
import re
from uuid import NAMESPACE_DNS, UUID, uuid5

from fastapi import Depends, Header, HTTPException
from sqlmodel import Session

from app.core.database import get_session
from app.models.schemas import User, UserRole

_UUID_V4_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


def _get_or_create_workspace_user(session: Session, bucket: str) -> User:
    derived_uuid = uuid5(NAMESPACE_DNS, f"apexpulse.workspace.{bucket}")
    user = session.get(User, derived_uuid)
    if user is None:
        user = User(
            id=derived_uuid,
            email=f"{bucket}@apexpulse.local",
            full_name=f"Workspace ({bucket[:12]})",
            hashed_password="workspace_isolated",
            role=UserRole.STRATEGIST,
        )
        session.add(user)
        session.commit()
        session.refresh(user)
    return user


def get_current_workspace_user(
    x_apex_workspace_id: str | None = Header(default=None, alias="X-Apex-Workspace-Id"),
    session: Session = Depends(get_session),
) -> User:
    raw = (x_apex_workspace_id or "").strip()
    if not raw:
        if os.getenv("REQUIRE_WORKSPACE_HEADER", "").lower() == "true":
            raise HTTPException(status_code=400, detail="Missing X-Apex-Workspace-Id header")
        return _get_or_create_workspace_user(session, "ws_legacy_anon")

    if not _UUID_V4_RE.match(raw):
        raise HTTPException(status_code=400, detail="Invalid X-Apex-Workspace-Id header; expected UUIDv4")

    return _get_or_create_workspace_user(session, f"ws_{raw.lower()}")
