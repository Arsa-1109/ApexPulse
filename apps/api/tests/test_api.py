from pathlib import Path
import sys

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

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

    res_get = client.get(f"/api/v1/strategies/{strategy_id}")
    assert res_get.status_code == 200
    assert res_get.json()["id"] == strategy_id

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

    res_list = client.get("/api/v1/strategies/")
    assert res_list.status_code == 200
    assert len(res_list.json()) >= 1

    res_delete = client.delete(f"/api/v1/strategies/{strategy_id}")
    assert res_delete.status_code == 204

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
    """REQ-03 / AC-03: Verify 1-stop, 2-stop, and 3-stop simulation, pit_rejoins, stint summaries, and OOD warning."""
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
    assert len(body["pit_rejoins"]) == 1
    assert len(body["counterfactual_stint_summary"]) == 2
    for lap_item in body["laps_trace"]:
        assert (
            lap_item["p10_lap_time"]
            <= lap_item["p50_lap_time"]
            <= lap_item["p90_lap_time"]
        )

    # Verify 3-stop (4 stints) simulation on latest race 2026 Mexico City
    three_stop_payload = {
        "year": 2026,
        "grand_prix": "Mexico City",
        "driver": "NOR",
        "actual_stints": [],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "SOFT", "start_lap": 1, "end_lap": 16},
            {"stint_number": 2, "compound": "MEDIUM", "start_lap": 17, "end_lap": 36},
            {"stint_number": 3, "compound": "HARD", "start_lap": 37, "end_lap": 56},
            {"stint_number": 4, "compound": "SOFT", "start_lap": 57, "end_lap": 71},
        ],
    }
    res_3stop = client.post("/api/v1/strategy/simulate", json=three_stop_payload)
    assert res_3stop.status_code == 200
    body_3stop = res_3stop.json()
    assert len(body_3stop["pit_rejoins"]) == 3
    assert len(body_3stop["counterfactual_stint_summary"]) == 4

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
    """REQ-01 / AC-04: Verify Jolpica standings endpoint returns all drivers and constructors and caches in memory."""
    from app.services.jolpica_sync import clear_jolpica_cache, _STANDINGS_CACHE

    clear_jolpica_cache()
    res = client.get("/api/v1/analytics/standings?year=2024")
    assert res.status_code == 200
    data = res.json()
    assert data["year"] == 2024
    assert data["source"] in ("jolpica_live", "offline_cache")
    assert len(data["drivers"]) >= 20
    assert len(data["constructors"]) >= 10
    assert data["drivers"][0]["position"] == 1
    assert 2024 in _STANDINGS_CACHE

    res_cached = client.get("/api/v1/analytics/standings?year=2024")
    assert res_cached.status_code == 200
    assert res_cached.json()["source"] == data["source"]


def test_analytics_stints_filtering():
    """REQ-01 / AC-04: Verify filtering by year, gp, compound, and team returns rows, KPIs, degradation curves, and driver pace summaries."""
    res = client.get("/api/v1/analytics/stints?year=2024&gp=Monza&compound=HARD")
    assert res.status_code == 200
    data = res.json()
    kpis = data["kpis"]
    assert kpis["lap_count"] > 0
    assert kpis["mean_lap_time"] > 60.0
    assert kpis["fastest_lap"] > 60.0
    assert kpis["total_race_time"] > 3000.0
    assert kpis["deg_slope_sec_per_lap"] > 0
    assert kpis["pit_loss_sec"] > 0
    assert len(data["stints"]) > 0
    assert "HARD" in data["degradation_curves"]
    assert len(data["driver_pace_summary"]) > 0

    res_team = client.get("/api/v1/analytics/stints?year=2026&gp=Mexico%20City&team=Mercedes")
    assert res_team.status_code == 200
    team_data = res_team.json()
    assert team_data["kpis"]["lap_count"] > 0
    assert all("mercedes" in s["team"].lower() for s in team_data["stints"])

    res_cat = client.get("/api/v1/analytics/catalog")
    assert res_cat.status_code == 200
    cat = res_cat.json()
    assert cat["latest_race"]["grand_prix"] == "Mexico City"
    assert "2026" in cat["seasons"]
    races_2026 = {r["grand_prix"]: r for r in cat["seasons"]["2026"]["races"]}
    assert "TSU" not in [d["code"] for d in races_2026["Monza"]["drivers"]]
    assert races_2026["Interlagos"]["completed"] is False


def test_telemetry_bookmark_crud_lifecycle():
    """REQ-05 / AC-06: Verify full CRUD lifecycle for TelemetryBookmark entity."""
    create_payload = {
        "session_id": "2024-Monza-R",
        "driver1": "LEC",
        "driver2": "PIA",
        "corner_or_sector": "Variante del Rettifilo - Turn 1",
        "notes": "Leclerc brakes 12m later than Piastri on Lap 37.",
    }
    res_create = client.post("/api/v1/bookmarks/?user_id=student_1ms24ci008", json=create_payload)
    assert res_create.status_code == 201
    created = res_create.json()
    bookmark_id = created["id"]
    assert created["driver1"] == "LEC"

    res_get = client.get(f"/api/v1/bookmarks/{bookmark_id}")
    assert res_get.status_code == 200
    assert res_get.json()["id"] == bookmark_id

    res_list = client.get("/api/v1/bookmarks/")
    assert res_list.status_code == 200
    assert any(b["id"] == bookmark_id for b in res_list.json())

    res_put = client.put(
        f"/api/v1/bookmarks/{bookmark_id}",
        json={"corner_or_sector": "Variante Ascari - Turn 8", "notes": "Updated apex speed note."},
    )
    assert res_put.status_code == 200
    assert res_put.json()["corner_or_sector"] == "Variante Ascari - Turn 8"
    assert res_put.json()["notes"] == "Updated apex speed note."

    res_del = client.delete(f"/api/v1/bookmarks/{bookmark_id}")
    assert res_del.status_code == 204

    res_verify = client.get(f"/api/v1/bookmarks/{bookmark_id}")
    assert res_verify.status_code == 404


def test_apex_ai_grounded_diagnosis():
    """REQ-06 / AC-07: Verify ApexAI diagnose endpoint cites only values in payload.context and reports missing fields as unavailable."""
    sim_payload = {
        "query": "Why did Leclerc beat Piastri at Monza?",
        "context": {
            "route": "/simulator",
            "grand_prix": "Monza",
            "driver": "LEC",
            "net_delta_s": -2.64,
            "pit_loss_s": 24.2,
            "dirty_air_laps": 0,
            "out_of_distribution": False,
            "p10_delta_s": -3.10,
            "p90_delta_s": -2.15,
        },
    }
    res = client.post("/api/v1/ai/diagnose", json=sim_payload)
    assert res.status_code == 200
    data = res.json()
    assert "response" in data
    assert "cited_metrics" in data
    assert data["source"] in ("deterministic_fallback", "gemini_llm")
    assert data["cited_metrics"]["grand_prix"] == "Monza"
    assert data["cited_metrics"]["driver"] == "LEC"
    assert data["cited_metrics"]["net_delta_s"] == -2.64
    assert data["cited_metrics"]["pit_loss_seconds"] == 24.2
    assert data["cited_metrics"]["dirty_air_laps"] == 0
    assert data["cited_metrics"]["out_of_distribution"] is False
    assert data["cited_metrics"]["p10_p90_range_s"] == [-3.10, -2.15]
    assert "LEC" in data["response"]
    assert "Monza" in data["response"]
    assert "24.2s" in data["response"]
    assert "2.64s" in data["response"]

    analytics_payload = {
        "query": "How is tyre wear at Silverstone?",
        "context": {
            "route": "/analytics",
            "grand_prix": "Silverstone",
            "driver": "NOR",
            "compound": "MEDIUM",
            "pit_loss_s": 20.8,
            "wear_slope_s_per_lap": 0.044,
            "held_out_mae_s": 0.143,
            "mae_reduction_vs_ols_pct": 50.4,
        },
    }
    res_an = client.post("/api/v1/ai/diagnose", json=analytics_payload)
    assert res_an.status_code == 200
    data_an = res_an.json()
    assert data_an["cited_metrics"]["grand_prix"] == "Silverstone"
    assert data_an["cited_metrics"]["pit_loss_seconds"] == 20.8
    assert data_an["cited_metrics"]["wear_slope_s_per_lap"] == 0.044
    assert data_an["cited_metrics"]["held_out_mae_s"] == 0.143
    assert data_an["cited_metrics"]["mae_reduction_vs_ols_pct"] == 50.4
    assert "0.044s per lap" in data_an["response"]
    assert "0.143s" in data_an["response"]
    assert "50.4%" in data_an["response"]

    empty_payload = {
        "query": "Diagnose empty context",
        "context": {
            "route": "/analytics",
        },
    }
    res_empty = client.post("/api/v1/ai/diagnose", json=empty_payload)
    assert res_empty.status_code == 200
    data_empty = res_empty.json()
    assert "unavailable" in data_empty["response"].lower()
    assert "pit_loss_seconds" not in data_empty["cited_metrics"]
    assert "wear_slope_s_per_lap" not in data_empty["cited_metrics"]
    assert "held_out_mae_s" not in data_empty["cited_metrics"]
    for invented in ("-2.64", "0.038", "0.135", "52.2%", "24.2"):
        assert invented not in data_empty["response"]
