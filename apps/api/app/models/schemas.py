from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from uuid import UUID, uuid4
from enum import Enum
import json
from pydantic import BaseModel, Field as PydanticField, field_validator
from sqlalchemy import Index
from sqlmodel import SQLModel, Field, Relationship


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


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
    created_at: datetime = Field(default_factory=_utc_now)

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
    year: int = Field(default=2026, index=True)
    planned_stops: int = Field(default=1, ge=0, le=4)
    stints_config: str = Field(
        default="[]",
        description="JSON serialized list of stints e.g. [{'compound': 'MEDIUM', 'laps': 22}, {'compound': 'HARD', 'laps': 31}]",
    )
    predicted_race_time: Optional[float] = Field(default=None, description="Predicted total race time in seconds")
    projected_delta_s: Optional[float] = Field(default=None, description="Projected net time delta vs actual strategy (s)")
    tyre_deg_notes: Optional[str] = None


class RaceStrategy(RaceStrategyBase, table=True):
    __table_args__ = (
        Index("ix_racestrategy_user_year_gp", "user_id", "year", "grand_prix"),
        Index("ix_racestrategy_created_at", "created_at"),
    )
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=_utc_now)
    updated_at: datetime = Field(default_factory=_utc_now)

    user: Optional[User] = Relationship(back_populates="strategies")


class RaceStrategyCreate(SQLModel):
    name: Optional[str] = "Counterfactual Strategy Plan"
    driver: Optional[str] = "LEC"
    grand_prix: str
    year: int = 2026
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
    year: Optional[int] = PydanticField(default=None, ge=2020, le=2030)
    planned_stops: Optional[int] = None
    stints_config: Optional[str] = None
    stints: Optional[List[Dict[str, Any]]] = None
    pit_laps: Optional[List[int]] = None
    predicted_race_time: Optional[float] = None
    projected_delta_s: Optional[float] = None
    uncertainty_p10_p90: Optional[List[float]] = None
    tyre_deg_notes: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("pit_laps")
    @classmethod
    def validate_pit_laps_ascending(cls, v: Optional[List[int]]) -> Optional[List[int]]:
        if v is not None and any(b <= a for a, b in zip(v, v[1:])):
            raise ValueError("pit_laps must be strictly ascending")
        return v


class RaceStrategyRead(RaceStrategyBase):
    id: UUID
    user_id: UUID
    created_at: datetime
    updated_at: datetime
    stints: Optional[List[Dict[str, Any]]] = None
    pit_laps: Optional[List[int]] = None
    notes: Optional[str] = None
    uncertainty_p10_p90: Optional[List[float]] = None


# ==========================================
# Telemetry Bookmark Models (CRUD)
# ==========================================
class TelemetryBookmarkBase(SQLModel):
    session_id: str = Field(index=True, description="e.g. 2026-Mexico City-R")
    driver1: str = Field(description="3-letter driver code e.g. VER")
    driver2: str = Field(description="3-letter driver code e.g. LEC")
    corner_or_sector: str = Field(description="e.g. Turn 1 (Variante del Rettifilo)")
    notes: Optional[str] = None


class TelemetryBookmark(TelemetryBookmarkBase, table=True):
    __table_args__ = (
        Index("ix_telemetrybookmark_user_session", "user_id", "session_id"),
    )
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=_utc_now)

    user: Optional[User] = Relationship(back_populates="bookmarks")


class TelemetryBookmarkCreate(TelemetryBookmarkBase):
    pass


class TelemetryBookmarkUpdate(SQLModel):
    session_id: Optional[str] = None
    driver1: Optional[str] = None
    driver2: Optional[str] = None
    corner_or_sector: Optional[str] = None
    notes: Optional[str] = None


class TelemetryBookmarkRead(TelemetryBookmarkBase):
    id: UUID
    user_id: UUID
    created_at: datetime


# ==========================================
# Analytics Standings & Stints Models (Pydantic V2)
# ==========================================
class DriverStanding(BaseModel):
    position: int
    code: str
    name: str
    nationality: str
    team: str
    points: float
    wins: int


class ConstructorStanding(BaseModel):
    position: int
    name: str
    points: float
    wins: int


class StandingsResponse(BaseModel):
    year: int
    source: str
    drivers: List[DriverStanding]
    constructors: List[ConstructorStanding]


class StintsFilterState(BaseModel):
    year: Optional[int] = None
    grand_prix: Optional[str] = None
    driver: Optional[str] = None
    team: Optional[str] = None
    compound: Optional[str] = None
    stint_number: Optional[int] = None


class StintsKpiSummary(BaseModel):
    lap_count: int
    mean_lap_time: float
    fastest_lap: float
    total_race_time: float = 0.0
    deg_slope_sec_per_lap: float
    pit_loss_sec: float


class FilteredStintItem(BaseModel):
    session_key: str
    grand_prix: str
    year: int
    driver: str
    team: str = "Unknown"
    stint_number: int
    compound: str
    lap_count: int
    start_lap: int
    end_lap: int
    mean_lap_time: float
    fastest_lap: float
    deg_slope_sec_per_lap: float


class DegradationCurvePoint(BaseModel):
    tyre_life: int
    mean_lap_time: float
    mean_residual_s: float
    sample_count: int


class DriverPaceItem(BaseModel):
    driver: str
    team: str
    lap_count: int
    median_lap_time: float
    fastest_lap: float
    iqr_lap_time: float
    deg_slope_sec_per_lap: float
    dominant_compound: str


class StintsResponse(BaseModel):
    filters: StintsFilterState
    kpis: StintsKpiSummary
    stints: List[FilteredStintItem]
    degradation_curves: Dict[str, List[DegradationCurvePoint]] = PydanticField(default_factory=dict)
    driver_pace_summary: List[DriverPaceItem] = PydanticField(default_factory=list)
    data_source: str = "fastf1_real"


# ==========================================
# ApexAI Grounded Diagnose Models (Pydantic V2)
# ==========================================
class AiActionItem(BaseModel):
    label: str
    href: str
    kind: str = "navigate"


class AiChatTurn(BaseModel):
    role: str = PydanticField(pattern="^(user|assistant)$")
    content: str = PydanticField(min_length=1, max_length=4000)


class CitedMetric(BaseModel):
    key: str
    value: Any
    source: str = "server_verified"


class AiDiagnoseRequest(BaseModel):
    query: str = PydanticField(min_length=1, max_length=2000, description="User question or prompt chip")
    context: Dict[str, Any] = PydanticField(default_factory=dict, description="Active route grounding state")
    history: List[AiChatTurn] = PydanticField(default_factory=list, max_length=10)

    @field_validator("context")
    @classmethod
    def validate_context_size(cls, v: Dict[str, Any]) -> Dict[str, Any]:
        if len(json.dumps(v, default=str).encode("utf-8")) > 16 * 1024:
            raise ValueError("context payload exceeds 16 KB limit")
        return v


class AiDiagnoseResponse(BaseModel):
    response: str
    cited_metrics: Dict[str, Any]
    source: str
    fallback_reason: Optional[str] = None
    actions: List[AiActionItem] = PydanticField(default_factory=list)
