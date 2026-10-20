from datetime import datetime
from typing import Optional, List, Dict, Any
from uuid import UUID, uuid4
from enum import Enum
from sqlmodel import SQLModel, Field, Relationship
from pydantic import EmailStr


class UserRole(str, Enum):
    FAN = "fan"
    STRATEGIST = "strategist"
    ADMIN = "admin"


# ==========================================
# User Models
# ==========================================
class UserBase(SQLModel):
    email: EmailStr = Field(unique=True, index=True)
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
    email: EmailStr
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
    grand_prix: str = Field(index=True, description="Grand Prix name (e.g. Monza, Silverstone)")
    year: int = Field(default=2024, index=True)
    planned_stops: int = Field(default=1, ge=0, le=4)
    stints_config: str = Field(
        description="JSON serialized list of stints e.g. [{'compound': 'MEDIUM', 'laps': 22}, {'compound': 'HARD', 'laps': 31}]"
    )
    predicted_race_time: Optional[float] = Field(default=None, description="Predicted total race time in seconds")
    tyre_deg_notes: Optional[str] = None


class RaceStrategy(RaceStrategyBase, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)

    user: Optional[User] = Relationship(back_populates="strategies")


class RaceStrategyCreate(RaceStrategyBase):
    pass


class RaceStrategyUpdate(SQLModel):
    grand_prix: Optional[str] = None
    year: Optional[int] = None
    planned_stops: Optional[int] = None
    stints_config: Optional[str] = None
    predicted_race_time: Optional[float] = None
    tyre_deg_notes: Optional[str] = None


class RaceStrategyRead(RaceStrategyBase):
    id: UUID
    user_id: UUID
    created_at: datetime
    updated_at: datetime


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
