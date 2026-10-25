from datetime import datetime
from typing import Optional, List, Dict, Any
from uuid import UUID, uuid4
from enum import Enum
import json
from sqlmodel import SQLModel, Field, Relationship


class UserRole(str, Enum):
    FAN = "fan"
    STRATEGIST = "strategist"
    ADMIN = "admin"


# ==========================================
# User Models
# ==========================================
class UserBase(SQLModel):
    email: str = Field(unique=True, index=True)
    full_name: Optional[str] = None
    role: UserRole = Field(default=UserRole.STRATEGIST)
    is_active: bool = Field(default=True)


class User(UserBase, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    hashed_password: str
    created_at: datetime = Field(default_factory=datetime.utcnow)

    strategies: List["RaceStrategy"] = Relationship(back_populates="user")
    bookmarks: List["TelemetryBookmark"] = Relationship(back_populates="user")


class UserCreate(SQLModel):
    email: str
    password: str
    full_name: Optional[str] = None
    role: Optional[UserRole] = UserRole.STRATEGIST


class UserRead(UserBase):
    id: UUID
    created_at: datetime


# ==========================================
# Race Strategy Models (CRUD)
# ==========================================
class RaceStrategyBase(SQLModel):
    name: Optional[str] = Field(default="Counterfactual Strategy Plan")
    driver: Optional[str] = Field(default="LEC")
    grand_prix: str = Field(index=True, description="Grand Prix name (e.g. Monza, Silverstone)")
    year: int = Field(default=2024, index=True)
    planned_stops: int = Field(default=1, ge=0, le=4)
    stints_config: str = Field(
        default="[]",
        description="JSON serialized list of stints e.g. [{'compound': 'MEDIUM', 'laps': 22}, {'compound': 'HARD', 'laps': 31}]",
    )
    predicted_race_time: Optional[float] = Field(default=None, description="Predicted total race time in seconds")
    projected_delta_s: Optional[float] = Field(default=None, description="Projected net time delta vs actual strategy (s)")
    tyre_deg_notes: Optional[str] = None


class RaceStrategy(RaceStrategyBase, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)

    user: Optional[User] = Relationship(back_populates="strategies")


class RaceStrategyCreate(SQLModel):
    name: Optional[str] = "Counterfactual Strategy Plan"
    driver: Optional[str] = "LEC"
    grand_prix: str
    year: int = 2024
    planned_stops: Optional[int] = None
    stints_config: Optional[str] = None
    stints: Optional[List[Dict[str, Any]]] = None
    pit_laps: Optional[List[int]] = None
    predicted_race_time: Optional[float] = None
    projected_delta_s: Optional[float] = None
    uncertainty_p10_p90: Optional[List[float]] = None
    tyre_deg_notes: Optional[str] = None
    notes: Optional[str] = None


class RaceStrategyUpdate(SQLModel):
    name: Optional[str] = None
    driver: Optional[str] = None
    grand_prix: Optional[str] = None
    year: Optional[int] = None
    planned_stops: Optional[int] = None
    stints_config: Optional[str] = None
    predicted_race_time: Optional[float] = None
    projected_delta_s: Optional[float] = None
    tyre_deg_notes: Optional[str] = None


class RaceStrategyRead(RaceStrategyBase):
    id: UUID
    user_id: UUID
    created_at: datetime
    updated_at: datetime
    stints: Optional[List[Dict[str, Any]]] = None
    pit_laps: Optional[List[int]] = None
    notes: Optional[str] = None


# ==========================================
# Telemetry Bookmark Models (CRUD)
# ==========================================
class TelemetryBookmarkBase(SQLModel):
    session_id: str = Field(index=True, description="e.g. 2024-Monza-Qualifying")
    driver1: str = Field(description="3-letter driver code e.g. VER")
    driver2: str = Field(description="3-letter driver code e.g. LEC")
    corner_or_sector: str = Field(description="e.g. Turn 1 (Variante del Rettifilo)")
    notes: Optional[str] = None


class TelemetryBookmark(TelemetryBookmarkBase, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=datetime.utcnow)

    user: Optional[User] = Relationship(back_populates="bookmarks")


class TelemetryBookmarkCreate(TelemetryBookmarkBase):
    pass


class TelemetryBookmarkRead(TelemetryBookmarkBase):
    id: UUID
    user_id: UUID
    created_at: datetime
