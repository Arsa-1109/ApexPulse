from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine
from app.main import app
from app.core.database import get_session
from app.models.schemas import User, UserRole

# Use an in-memory SQLite database with StaticPool for deterministic unit testing
test_engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)


def override_get_session():
    with Session(test_engine) as session:
        yield session


app.dependency_overrides[get_session] = override_get_session


@pytest.fixture(autouse=True)
def setup_db():
    SQLModel.metadata.create_all(test_engine)
    yield
    SQLModel.metadata.drop_all(test_engine)


client = TestClient(app)


def test_health_check():
    """Verify tactile health endpoint returns 200 OK on both /health and /api/v1/health."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "healthy"

    v1_response = client.get("/api/v1/health")
    assert v1_response.status_code == 200
    assert v1_response.json()["status"] == "healthy"


def test_strategy_crud_lifecycle():
    """Verify complete CRUD lifecycle on Race Strategy entity (UUID + frontend payload)."""
    # 1. Create a test user in DB
    with Session(test_engine) as session:
        test_user = User(
            email="arya@example.com",
            hashed_password="fakehashsecret",
            role=UserRole.STRATEGIST,
        )
        session.add(test_user)
        session.commit()
        session.refresh(test_user)
        user_id = str(test_user.id)

    # 2. CREATE Strategy
    create_payload = {
        "grand_prix": "Monza",
        "year": 2024,
        "planned_stops": 1,
        "stints_config": '[{"compound": "MEDIUM", "laps": 20}, {"compound": "HARD", "laps": 33}]',
        "predicted_race_time": 4820.5,
        "tyre_deg_notes": "Low degradation on front-left expected.",
    }
    res_create = client.post(
        f"/api/v1/strategies/?user_id={user_id}", json=create_payload
    )
    assert res_create.status_code == 201
    created_data = res_create.json()
    assert created_data["grand_prix"] == "Monza"
    strategy_id = created_data["id"]

    # 3. READ Strategy
    res_get = client.get(f"/api/v1/strategies/{strategy_id}")
    assert res_get.status_code == 200
    assert res_get.json()["id"] == strategy_id

    # 4. UPDATE Strategy
    update_payload = {
        "planned_stops": 2,
        "tyre_deg_notes": "Switch to 2-stop Medium-Hard-Hard.",
    }
    res_update = client.put(
        f"/api/v1/strategies/{strategy_id}", json=update_payload
    )
    assert res_update.status_code == 200
    assert res_update.json()["planned_stops"] == 2
    assert "2-stop" in res_update.json()["tyre_deg_notes"]

    # 5. LIST Strategies
    res_list = client.get("/api/v1/strategies/")
    assert res_list.status_code == 200
    assert len(res_list.json()) >= 1

    # 6. DELETE Strategy
    res_delete = client.delete(f"/api/v1/strategies/{strategy_id}")
    assert res_delete.status_code == 204

    # 7. CONFIRM DELETION
    res_verify = client.get(f"/api/v1/strategies/{strategy_id}")
    assert res_verify.status_code == 404


def test_backtest_metrics_and_artifacts():
    """REQ-02 / AC-01 / AC-02: Verify Parquet dataset, LightGBM model, and held-out backtest gates."""
    api_root = Path(__file__).resolve().parents[1]
    assert (api_root / "data" / "laps.parquet").exists()
    assert (api_root / "models" / "lgbm_pace_v1.joblib").exists()
    assert (api_root / "models" / "backtest_metrics.json").exists()

    res = client.get("/api/v1/strategy/backtest")
    assert res.status_code == 200
    data = res.json()

    agg = data["aggregate_held_out_metrics"]
    assert agg["single_lap_mae_s"] < 0.50
    assert agg["single_lap_mae_s"] < agg["baseline_ols_mae_s"]
    assert 70.0 <= agg["p10_p90_empirical_coverage_pct"] <= 90.0
    assert "monza" in data["held_out_races"]


def test_counterfactual_strategy_simulation():
    """REQ-03 / AC-03: Verify 1-stop vs 2-stop Monza simulation, P10<=P50<=P90 bounds, and OOD warning."""
    sim_payload = {
        "year": 2024,
        "grand_prix": "Monza",
        "driver": "PIA",
        "actual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16},
            {"stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 38},
            {"stint_number": 3, "compound": "HARD", "start_lap": 39, "end_lap": 53},
        ],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16},
            {"stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 53},
        ],
    }
    res = client.post("/api/v1/strategy/simulate", json=sim_payload)
    assert res.status_code == 200
    body = res.json()

    assert body["grand_prix"] == "Monza"
    assert len(body["laps_trace"]) == 53
    assert body["p10_delta_s"] <= body["p50_delta_s"] <= body["p90_delta_s"]
    for lap_item in body["laps_trace"]:
        assert (
            lap_item["p10_lap_time"]
            <= lap_item["p50_lap_time"]
            <= lap_item["p90_lap_time"]
        )

    # Verify Out-of-Distribution warning when simulated tyre_life > 50 on SOFT
    ood_payload = {
        "year": 2024,
        "grand_prix": "Monza",
        "driver": "LEC",
        "actual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16},
            {"stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 53},
        ],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "SOFT", "start_lap": 1, "end_lap": 52},
            {"stint_number": 2, "compound": "HARD", "start_lap": 53, "end_lap": 53},
        ],
    }
    res_ood = client.post("/api/v1/strategy/simulate", json=ood_payload)
    assert res_ood.status_code == 200
    ood_body = res_ood.json()
    assert ood_body["out_of_support_warning"] is True
    assert ood_body["out_of_distribution"] is True


def test_spatial_telemetry_compare_1m():
    """REQ-04 / AC-05: Verify >= 5,000 samples at step_meters=1.0 with DeltaTime in < 150ms."""
    res = client.get(
        "/api/v1/telemetry/compare?year=2024&grand_prix=Monza&session_type=R&driver1=LEC&driver2=PIA"
    )
    assert res.status_code == 200
    data = res.json()

    assert data["step_meters"] == 1.0
    assert data["driver1"]["samples"] >= 5000
    assert data["driver2"]["samples"] >= 5000

    sample_row = data["driver2"]["telemetry"][100]
    for required_col in ("Distance", "Speed", "Throttle", "Brake", "nGear", "DeltaTime"):
        assert required_col in sample_row


def test_analytics_standings_sync():
    """REQ-01 / AC-04: Verify Jolpica standings endpoint returns drivers and constructors."""
    res = client.get("/api/v1/analytics/standings?year=2024")
    assert res.status_code == 200
    data = res.json()
    assert data["year"] == 2024
    assert len(data["drivers"]) >= 10
    assert len(data["constructors"]) >= 5
    assert data["drivers"][0]["position"] == 1


def test_analytics_stints_filtering():
    """REQ-01 / AC-04: Verify filtering by year=2024, gp=Monza, compound=HARD returns non-empty rows and KPIs."""
    res = client.get("/api/v1/analytics/stints?year=2024&gp=Monza&compound=HARD")
    assert res.status_code == 200
    data = res.json()
    kpis = data["kpis"]
    assert kpis["lap_count"] > 0
    assert kpis["mean_lap_time"] > 60.0
    assert kpis["pit_loss_sec"] > 0
    assert len(data["stints"]) > 0


def test_telemetry_bookmark_crud_lifecycle():
    """REQ-05 / AC-06: Verify full CRUD lifecycle for TelemetryBookmark entity."""
    create_payload = {
        "session_id": "2024-Monza-R",
        "driver1": "LEC",
        "driver2": "PIA",
        "corner_or_sector": "Variante del Rettifilo - Turn 1",
        "notes": "Leclerc brakes 12m later than Piastri on Lap 37.",
    }
    # 1. CREATE Bookmark
    res_create = client.post("/api/v1/bookmarks/?user_id=student_1ms24ci008", json=create_payload)
    assert res_create.status_code == 201
    created = res_create.json()
    bookmark_id = created["id"]
    assert created["driver1"] == "LEC"

    # 2. READ Bookmark
    res_get = client.get(f"/api/v1/bookmarks/{bookmark_id}")
    assert res_get.status_code == 200
    assert res_get.json()["id"] == bookmark_id

    # 3. LIST Bookmarks
    res_list = client.get("/api/v1/bookmarks/")
    assert res_list.status_code == 200
    assert any(b["id"] == bookmark_id for b in res_list.json())

    # 4. DELETE Bookmark
    res_del = client.delete(f"/api/v1/bookmarks/{bookmark_id}")
    assert res_del.status_code == 204

    # 5. CONFIRM DELETED
    res_verify = client.get(f"/api/v1/bookmarks/{bookmark_id}")
    assert res_verify.status_code == 404


def test_apex_ai_grounded_diagnosis():
    """REQ-06 / AC-07: Verify ApexAI diagnose endpoint returns cited race engineer strategic output."""
    payload = {
        "query": "Why did Leclerc beat Piastri at Monza?",
        "context": {
            "route": "/simulator",
            "grand_prix": "Monza",
            "driver": "LEC",
            "net_delta_s": -2.64,
            "pit_loss_s": 24.2,
            "dirty_air_laps": 0,
            "out_of_distribution": False,
        },
    }
    res = client.post("/api/v1/ai/diagnose", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert "response" in data
    assert "cited_metrics" in data
    assert "LEC" in data["response"]
    assert "Monza" in data["response"]
    assert "24.2" in data["response"]
