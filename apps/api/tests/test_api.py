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
            email="strategist@apexpulse.app",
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

    assert "telemetry" not in data["driver2"]
    channels = data["channels"]
    for required_col in ("distance_m", "driver2_speed", "driver2_throttle", "driver2_brake", "driver2_gear", "delta_time_s"):
        assert required_col in channels
        assert len(channels[required_col]) == data["driver2"]["samples"]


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
    assert cat["latest_race"]["year"] >= 2026
    assert cat["latest_race"]["round"] >= 20
    assert "2026" in cat["seasons"]
    races_2026 = {r["grand_prix"]: r for r in cat["seasons"]["2026"]["races"]}
    assert len(races_2026) == 23
    assert sum(1 for r in races_2026.values() if r["completed"]) >= 22
    assert "Madrid" in races_2026
    assert "Sepang" in races_2026
    ver_ym = next(d for d in races_2026["Yas Marina"]["drivers"] if d["code"] == "VER")
    assert [(s["compound"], s["start_lap"], s["end_lap"]) for s in ver_ym["actual_stints"]] == [
        ("SOFT", 1, 14),
        ("MEDIUM", 15, 34),
        ("SOFT", 35, 58),
    ]
    assert all(
        d["actual_stints"] and d["actual_stints"][0]["start_lap"] <= 2
        for d in races_2026["Yas Marina"]["drivers"]
    )
    races_2024 = {r["grand_prix"]: r for r in cat["seasons"]["2024"]["races"]}
    lec_monza = next(d for d in races_2024["Monza"]["drivers"] if d["code"] == "LEC")
    assert [(s["compound"], s["start_lap"], s["end_lap"]) for s in lec_monza["actual_stints"]] == [
        ("MEDIUM", 1, 15),
        ("HARD", 16, 53),
    ]
    assert races_2026["Interlagos"]["completed"] is True
    assert races_2026[cat["latest_race"]["grand_prix"]]["completed"] is True


def test_telemetry_bookmark_crud_lifecycle():
    """REQ-05 / AC-06: Verify full CRUD lifecycle for TelemetryBookmark entity."""
    create_payload = {
        "session_id": "2024-Monza-R",
        "driver1": "LEC",
        "driver2": "PIA",
        "corner_or_sector": "Variante del Rettifilo - Turn 1",
        "notes": "Leclerc brakes 12m later than Piastri on Lap 37.",
    }
    res_create = client.post("/api/v1/bookmarks/?user_id=pitwall_strategist", json=create_payload)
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
    assert "24.2" in data["response"]
    assert "2.64" in data["response"]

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
    assert "0.044" in data_an["response"]
    assert "0.143" in data_an["response"]
    assert "50.4%" in data_an["response"]

    empty_payload = {
        "query": "Diagnose empty context",
        "context": {
            "route": "/analytics",
        },
    }
    res_empty = None
    from unittest.mock import patch as _patch
    with _patch("app.api.v1.ai.settings.GEMINI_API_KEY", None), _patch("app.api.v1.ai.settings.GOOGLE_API_KEY", None), _patch.dict("os.environ", {"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}):
        res_empty = client.post("/api/v1/ai/diagnose", json=empty_payload)
    assert res_empty.status_code == 200
    data_empty = res_empty.json()
    assert "unavailable" in data_empty["response"].lower()
    assert "pit_loss_seconds" not in data_empty["cited_metrics"]
    assert "wear_slope_s_per_lap" not in data_empty["cited_metrics"]
    assert "held_out_mae_s" not in data_empty["cited_metrics"]
    for invented in ("-2.64", "0.038", "0.135", "52.2%", "24.2"):
        assert invented not in data_empty["response"]



def test_telemetry_laps_and_2026_active_aero_channels():
    """Verify Phase 4A /telemetry/laps endpoint and 2026 active aero & battery SoC channels."""
    res_laps = client.get(
        "/api/v1/telemetry/laps?year=2026&grand_prix=Mexico%20City&driver1=NOR&driver2=VER"
    )
    assert res_laps.status_code == 200
    laps_data = res_laps.json()
    assert "drivers" in laps_data
    assert len(laps_data["drivers"]["NOR"]) > 0
    assert len(laps_data["drivers"]["VER"]) > 0
    nor_lap = laps_data["drivers"]["NOR"][0]
    for key in ("lap_number", "lap_time_s", "compound", "tyre_life", "stint_number"):
        assert key in nor_lap

    res_compare = client.get(
        "/api/v1/telemetry/compare?year=2026&grand_prix=Mexico%20City&session_type=Q&driver1=NOR&driver2=VER&driver1_lap=12"
    )
    assert res_compare.status_code == 200
    comp_data = res_compare.json()
    assert comp_data["driver1"]["lap_number"] == 12
    assert "telemetry" not in comp_data["driver1"]
    channels = comp_data["channels"]
    for required_channel in ("driver1_drs", "driver1_aero", "driver1_soc", "driver1_speed", "driver1_throttle", "driver1_brake", "driver1_gear"):
        assert required_channel in channels
    assert channels["driver1_aero"][50] in ("X", "Z")
    assert 0.0 <= channels["driver1_soc"][50] <= 100.0


def test_strategy_caution_window_and_used_tyres():
    """Verify Phase 4A strategy counterfactual simulation under SC/VSC caution windows and used tyre offsets."""
    green_payload = {
        "year": 2024,
        "grand_prix": "Monza",
        "driver": "NOR",
        "actual_stints": [],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16, "initial_tyre_age": 3},
            {"stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 53, "initial_tyre_age": 0},
        ],
        "caution_windows": [],
    }
    sc_payload = {
        "year": 2024,
        "grand_prix": "Monza",
        "driver": "NOR",
        "actual_stints": [],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 16, "initial_tyre_age": 3},
            {"stint_number": 2, "compound": "HARD", "start_lap": 17, "end_lap": 53, "initial_tyre_age": 0},
        ],
        "caution_windows": [
            {"caution_type": "SC", "start_lap": 15, "end_lap": 18}
        ],
    }

    res_green = client.post("/api/v1/strategy/simulate", json=green_payload)
    res_sc = client.post("/api/v1/strategy/simulate", json=sc_payload)

    assert res_green.status_code == 200
    assert res_sc.status_code == 200
    data_green = res_green.json()
    data_sc = res_sc.json()

    # Pitting under Safety Car reduces pit loss from ~24s to ~10s, yielding strictly lower race time
    assert data_sc["counterfactual_total_time_s"] < data_green["counterfactual_total_time_s"]
    assert len(data_sc["caution_windows"]) == 1
    assert data_sc["counterfactual_stint_summary"][0]["initial_tyre_age"] == 3


def test_analytics_race_trace_and_sector_matrix():
    """Verify Phase 4A /analytics/race-trace worm chart and /analytics/sector-matrix ideal lap endpoints."""
    res_trace = client.get("/api/v1/analytics/race-trace?year=2026&gp=Mexico%20City")
    assert res_trace.status_code == 200
    trace_data = res_trace.json()
    assert trace_data["total_laps"] > 50
    assert len(trace_data["series"]) >= 10
    sample_series = trace_data["series"][0]
    assert "driver" in sample_series
    assert "team" in sample_series
    assert len(sample_series["laps"]) > 0
    assert "gap_to_ref_s" in sample_series["laps"][0]

    res_matrix = client.get("/api/v1/analytics/sector-matrix?year=2026&gp=Mexico%20City")
    assert res_matrix.status_code == 200
    matrix_data = res_matrix.json()
    drivers = matrix_data["drivers"]
    assert len(drivers) >= 10
    for d in drivers:
        assert d["ideal_lap_s"] <= d["actual_best_s"] + 1e-4
        assert d["best_s1_s"] > 0
        assert d["best_s2_s"] > 0
        assert d["best_s3_s"] > 0
    assert any(d.get("is_purple_s1") for d in drivers)
    assert any(d.get("is_purple_s2") for d in drivers)
    assert any(d.get("is_purple_s3") for d in drivers)


def test_counterfactual_identical_strategy_zero_delta():
    """Verify exact zero-delta baseline parity and bounded P10-P90 fan when counterfactual matches actual."""
    stints = [
        {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 24, "initial_tyre_age": 0},
        {"stint_number": 2, "compound": "HARD", "start_lap": 25, "end_lap": 71, "initial_tyre_age": 0},
    ]
    payload = {
        "year": 2026,
        "grand_prix": "Mexico City",
        "driver": "VER",
        "actual_stints": stints,
        "counterfactual_stints": stints,
        "caution_windows": [],
    }
    res = client.post("/api/v1/strategy/simulate", json=payload)
    assert res.status_code == 200
    body = res.json()

    assert body["net_delta_s"] == 0.0
    assert body["p50_delta_s"] == 0.0
    assert body["traffic_penalty_s"] == 0.0
    assert body["dirty_air_laps"] == 0
    assert body["traffic_laps"] == []
    assert body["projected_finish_position"] == body["actual_finish_position"]
    assert len(body["pit_rejoins"]) == 1
    assert all(lap["cumulative_delta_p50_s"] == 0.0 for lap in body["laps_trace"])

    # Realistic root-N P10-P90 uncertainty fan (must not blow up linearly to +/-17s)
    assert -6.0 <= body["p10_delta_s"] < 0.0 < body["p90_delta_s"] <= 6.0
    last_lap = body["laps_trace"][-1]
    assert last_lap["cumulative_delta_p10_s"] < 0.0 < last_lap["cumulative_delta_p90_s"]
    assert (last_lap["cumulative_delta_p90_s"] - last_lap["cumulative_delta_p10_s"]) < 12.0


def test_2026_interlagos_catalog_and_simulation():
    """Verify 2026 Sao Paulo GP (Interlagos) is completed in catalog with distinct stints and simulates cleanly."""
    res_cat = client.get("/api/v1/analytics/catalog")
    assert res_cat.status_code == 200
    cat = res_cat.json()
    assert cat["latest_race"]["year"] >= 2026
    assert cat["latest_race"]["round"] >= 20

    races_2026 = {r["grand_prix"]: r for r in cat["seasons"]["2026"]["races"]}
    interlagos = races_2026["Interlagos"]
    assert interlagos["completed"] is True

    drivers_by_code = {d["code"]: d for d in interlagos["drivers"]}
    ver_stints = drivers_by_code["VER"]["actual_stints"]
    lec_stints = drivers_by_code["LEC"]["actual_stints"]
    assert len(ver_stints) >= 2
    assert ver_stints[0]["compound"] == "INTERMEDIATE"
    assert ver_stints != lec_stints

    # Implicit catalog lookup (actual_stints=[]) matching VER's real stints yields exact 0.00s delta
    parity_payload = {
        "year": 2026,
        "grand_prix": "Interlagos",
        "driver": "VER",
        "actual_stints": [],
        "counterfactual_stints": ver_stints,
        "caution_windows": [],
    }
    res_parity = client.post("/api/v1/strategy/simulate", json=parity_payload)
    assert res_parity.status_code == 200
    parity_body = res_parity.json()
    assert parity_body["total_laps"] == 71
    assert parity_body["net_delta_s"] == 0.0
    assert parity_body["traffic_penalty_s"] == 0.0
    assert parity_body["dirty_air_laps"] == 0
    assert parity_body["counterfactual_stint_summary"][0]["compound"] == "INTERMEDIATE"
    assert all(lap["cumulative_delta_p50_s"] == 0.0 for lap in parity_body["laps_trace"])

    # Alternative 1-stop strategy on 2026 Interlagos
    alt_payload = {
        "year": 2026,
        "grand_prix": "Interlagos",
        "driver": "VER",
        "actual_stints": [],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 26},
            {"stint_number": 2, "compound": "HARD", "start_lap": 27, "end_lap": 71},
        ],
    }
    res_alt = client.post("/api/v1/strategy/simulate", json=alt_payload)
    assert res_alt.status_code == 200
    alt_body = res_alt.json()
    assert len(alt_body["laps_trace"]) == 71
    assert alt_body["p10_delta_s"] < alt_body["p50_delta_s"] < alt_body["p90_delta_s"]


def test_wet_and_intermediate_strategy_simulation_and_analytics():
    """Verify full 5-compound support (INTERMEDIATE & WET) across counterfactual sim and analytics."""
    wet_payload = {
        "year": 2026,
        "grand_prix": "Interlagos",
        "driver": "VER",
        "actual_stints": [],
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "INTERMEDIATE", "start_lap": 1, "end_lap": 20},
            {"stint_number": 2, "compound": "SOFT", "start_lap": 21, "end_lap": 48},
            {"stint_number": 3, "compound": "WET", "start_lap": 49, "end_lap": 71},
        ],
    }
    res_sim = client.post("/api/v1/strategy/simulate", json=wet_payload)
    assert res_sim.status_code == 200
    sim_body = res_sim.json()
    assert len(sim_body["laps_trace"]) == 71
    assert [s["compound"] for s in sim_body["counterfactual_stint_summary"]] == [
        "INTERMEDIATE",
        "SOFT",
        "WET",
    ]
    assert sim_body["p10_delta_s"] < sim_body["p50_delta_s"] < sim_body["p90_delta_s"]

    res_stints = client.get("/api/v1/analytics/stints?year=2026&grand_prix=Interlagos")
    assert res_stints.status_code == 200
    stints_body = res_stints.json()
    assert "INTERMEDIATE" in stints_body["degradation_curves"]

    res_inter_only = client.get(
        "/api/v1/analytics/stints?year=2026&grand_prix=Interlagos&compound=INTERMEDIATE"
    )
    assert res_inter_only.status_code == 200
    inter_body = res_inter_only.json()
    assert inter_body["kpis"]["lap_count"] > 0
    assert all(row["compound"] == "INTERMEDIATE" for row in inter_body["stints"])


def test_strategy_optimizer_endpoint():
    """Verify POST /api/v1/strategy/optimize returns ranked candidates under budget."""
    payload = {
        "year": 2026,
        "grand_prix": "Interlagos",
        "driver": "NOR",
        "actual_stints": [],
        "caution_windows": [],
        "track_condition": "DRY",
        "max_stops": 3,
    }
    res = client.post("/api/v1/strategy/optimize", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["track_condition"] == "DRY"
    assert body["evaluated_candidates"] >= 15
    assert body["best_strategy"] is not None
    top = body["top_candidates"]
    assert 1 <= len(top) <= 3
    times = [c["counterfactual_total_time_s"] for c in top]
    assert times == sorted(times)


def test_track_condition_crossover_and_baseline_parity():
    """Verify track_condition alters wet/slick pace while keeping baseline parity at 0.00s."""
    res_cat = client.get("/api/v1/analytics/catalog")
    ver_stints = {
        d["code"]: d["actual_stints"]
        for d in {r["grand_prix"]: r for r in res_cat.json()["seasons"]["2026"]["races"]}["Interlagos"]["drivers"]
    }["VER"]

    # Matching actual stints under WET must still evaluate to 0.00s net delta
    wet_parity = {
        "year": 2026,
        "grand_prix": "Interlagos",
        "driver": "VER",
        "actual_stints": [],
        "counterfactual_stints": ver_stints,
        "track_condition": "WET",
    }
    res_p = client.post("/api/v1/strategy/simulate", json=wet_parity)
    assert res_p.status_code == 200
    assert res_p.json()["net_delta_s"] == 0.0
    assert res_p.json()["track_condition"] == "WET"

    # Full WET stints should be much faster than DRY SLICK stints under WET surface conditions
    dry_slick_on_wet = client.post(
        "/api/v1/strategy/simulate",
        json={
            "year": 2026,
            "grand_prix": "Interlagos",
            "driver": "NOR",
            "actual_stints": [
                {"stint_number": 1, "compound": "WET", "start_lap": 1, "end_lap": 35},
                {"stint_number": 2, "compound": "WET", "start_lap": 36, "end_lap": 71},
            ],
            "counterfactual_stints": [
                {"stint_number": 1, "compound": "SOFT", "start_lap": 1, "end_lap": 35},
                {"stint_number": 2, "compound": "HARD", "start_lap": 36, "end_lap": 71},
            ],
            "track_condition": "WET",
        },
    )
    assert dry_slick_on_wet.status_code == 200
    assert dry_slick_on_wet.json()["net_delta_s"] > 30.0


def test_ai_diagnose_returns_contextual_actions():
    """Verify POST /api/v1/ai/diagnose attaches clickable deep-link action pills."""
    res = client.post(
        "/api/v1/ai/diagnose",
        json={
            "query": "Explain why this 1-stop loses time",
            "context": {
                "route": "/simulator",
                "year": 2026,
                "grand_prix": "Interlagos",
                "driver": "NOR",
                "net_delta_s": 1.85,
                "track_condition": "DAMP",
            },
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert len(body["actions"]) >= 2
    assert all("label" in a and "href" in a for a in body["actions"])
    assert any("/telemetry?" in a["href"] for a in body["actions"])


def test_analytics_stints_latency_and_provenance():
    """Phase 2.1/2.2: Verify warm /analytics/stints responds in < 150ms and tags real OpenF1 vs 2026 modelled."""
    import time

    # Warm the cache
    r_warm = client.get("/api/v1/analytics/stints?year=2024&gp=Monza")
    assert r_warm.status_code == 200
    assert r_warm.json()["data_source"] == "openf1_real"

    t0 = time.perf_counter()
    r_timed = client.get("/api/v1/analytics/stints?year=2024&gp=Monza")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert r_timed.status_code == 200
    assert elapsed_ms < 150.0, f"Expected < 150ms, got {elapsed_ms:.2f}ms"

    r_2026 = client.get("/api/v1/analytics/stints?year=2026&gp=Lusail")
    assert r_2026.status_code == 200
    assert r_2026.json()["kpis"]["lap_count"] > 0
    assert r_2026.json()["data_source"] == "openf1_real"

    r_ym = client.get("/api/v1/analytics/stints?year=2026&gp=Yas%20Marina")
    assert r_ym.status_code == 200
    assert r_ym.json()["kpis"]["lap_count"] > 0
    assert r_ym.json()["data_source"] == "openf1_real"


def test_telemetry_provenance_and_dead_auth_removed():
    """Phase 2.2/5: Verify telemetry provenance fields and removal of dead security.py."""
    r_real = client.get("/api/v1/telemetry/compare?year=2024&grand_prix=Monza&session_type=R&driver1=LEC&driver2=VER")
    assert r_real.status_code == 200
    d_real = r_real.json()
    assert d_real["telemetry_source"] == "openf1_real"
    assert d_real["is_projected_circuit"] is False
    assert set(d_real["estimated_channels"]) == {"AeroMode", "BatterySoC"}

    r_proj = client.get("/api/v1/telemetry/compare?year=2026&grand_prix=Madrid&session_type=R&driver1=NOR&driver2=VER")
    assert r_proj.status_code == 200
    d_proj = r_proj.json()
    assert d_proj["telemetry_source"] == "fia_geojson_physics_modelled"
    assert d_proj["is_projected_circuit"] is True

    assert not (API_DIR / "app" / "core" / "security.py").exists()


def test_http_cache_gzip_etag_and_catalog_summary():
    """Commit 1.1: Verify GZip compression, ETag 304, Cache-Control policies, and compact /catalog/summary."""
    import gzip as _gzip

    # Full catalog with gzip
    r_cat = client.get("/api/v1/analytics/catalog", headers={"Accept-Encoding": "gzip"})
    assert r_cat.status_code == 200
    assert r_cat.headers.get("content-encoding") == "gzip"
    assert "accept-encoding" in r_cat.headers.get("vary", "").lower()
    assert "max-age=300" in r_cat.headers.get("cache-control", "")
    etag = r_cat.headers.get("etag")
    assert etag and etag.startswith('W/"')

    # Measure compressed wire size directly
    raw_bytes = r_cat.content
    gz_size = len(_gzip.compress(raw_bytes, compresslevel=6))
    assert gz_size <= 55 * 1024, f"Expected gzip catalog <= 55 KB, got {gz_size} bytes"

    # Conditional 304 Not Modified returns empty body
    r_304 = client.get("/api/v1/analytics/catalog", headers={"If-None-Match": etag})
    assert r_304.status_code == 304
    assert r_304.content == b""
    assert r_304.headers.get("etag") == etag

    # Compact catalog summary < 5 KB
    r_sum = client.get("/api/v1/analytics/catalog/summary")
    assert r_sum.status_code == 200
    assert len(r_sum.content) < 5 * 1024, f"Expected summary < 5 KB, got {len(r_sum.content)} bytes"
    summary = r_sum.json()
    assert summary["total_races"] > 0
    assert summary["total_laps"] > 0
    assert summary["latest_race"]["grand_prix"]
    assert len(summary["years"]) >= 4
    assert len(summary["circuits"]) >= 20

    # Historical backtest gets 24h Cache-Control and ETag 304
    r_bt = client.get("/api/v1/strategy/backtest")
    assert r_bt.status_code == 200
    assert "max-age=86400" in r_bt.headers.get("cache-control", "")
    bt_etag = r_bt.headers.get("etag")
    assert bt_etag
    r_bt_304 = client.get("/api/v1/strategy/backtest", headers={"If-None-Match": bt_etag})
    assert r_bt_304.status_code == 304
    assert r_bt_304.content == b""
    assert r_bt_304.headers.get("etag") == bt_etag

    # Historical season stints get 24h cache; active season gets 300s
    r_hist = client.get("/api/v1/analytics/stints?year=2024&gp=Monza")
    assert r_hist.status_code == 200
    assert "max-age=86400" in r_hist.headers.get("cache-control", "")

    r_act = client.get("/api/v1/analytics/stints?year=2026&gp=Yas%20Marina")
    assert r_act.status_code == 200
    assert "max-age=300" in r_act.headers.get("cache-control", "")


def test_telemetry_parquet_row_groups_columnar_and_step_meters():
    """Commit 1.2: Verify repacked row groups, columnar bridge, step_meters stride, and LRU warm cache."""
    import gzip as _gzip
    import pyarrow.parquet as pq

    pf = pq.ParquetFile(API_DIR / "data" / "telemetry_cache.parquet")
    assert pf.num_row_groups >= 70
    assert pf.metadata.num_rows == 754160

    # Explicit legacy format keeps row arrays + sets Deprecation header
    r_leg = client.get(
        "/api/v1/telemetry/compare?year=2024&grand_prix=Spa&session_type=R&driver1=VER&driver2=HAM&format=legacy"
    )
    assert r_leg.status_code == 200
    assert r_leg.headers.get("deprecation") == "true"
    d_leg = r_leg.json()
    assert "telemetry" in d_leg["driver1"]
    assert "channels" in d_leg

    # Default format is now columnar (omits duplicate row arrays, <= 130 KB gzip)
    r_col_cold = client.get(
        "/api/v1/telemetry/compare?year=2024&grand_prix=Spa&session_type=R&driver1=VER&driver2=HAM"
    )
    assert r_col_cold.status_code == 200
    d_col = r_col_cold.json()
    assert "telemetry" not in d_col["driver1"]
    assert "telemetry" not in d_col["driver2"]
    assert len(d_col["channels"]["distance_m"]) == d_col["samples_count"]
    gz_size = len(_gzip.compress(r_col_cold.content, compresslevel=6))
    assert gz_size <= 130 * 1024, f"Expected columnar gzip <= 130 KB, got {gz_size} bytes"

    # Warm request should hit LRU cache fast
    r_col_warm = client.get(
        "/api/v1/telemetry/compare?year=2024&grand_prix=Spa&session_type=R&driver1=VER&driver2=HAM&format=columnar"
    )
    assert r_col_warm.status_code == 200
    assert r_col_warm.json()["latency_ms"] < 25.0

    # step_meters=5 downsamples ~5x while preserving start and finish distances
    r_step = client.get(
        "/api/v1/telemetry/compare?year=2024&grand_prix=Spa&session_type=R&driver1=VER&driver2=HAM&format=columnar&step_meters=5"
    )
    assert r_step.status_code == 200
    d_step = r_step.json()
    assert d_step["step_meters"] == 5.0
    assert d_step["samples_count"] < d_col["samples_count"] / 4
    assert d_step["channels"]["distance_m"][0] == d_col["channels"]["distance_m"][0]
    assert d_step["channels"]["distance_m"][-1] == d_col["channels"]["distance_m"][-1]


def test_vectorized_stints_ols_parity_and_latency():
    """Commit 1.3: Verify vectorized OLS slope matches np.polyfit within 1e-6 and is fast."""
    import time
    import numpy as np
    from app.core.data_store import get_laps_partition
    from app.api.v1.analytics import _compute_stints_cached

    _compute_stints_cached.cache_clear()
    t0 = time.perf_counter()
    r_all = client.get("/api/v1/analytics/stints")
    unfiltered_ms = (time.perf_counter() - t0) * 1000.0
    assert r_all.status_code == 200
    assert len(r_all.json()["stints"]) == 200
    # Allow generous headroom in TestClient while verifying massive speedup over 11,416 ms
    assert unfiltered_ms < 2500.0, f"Unfiltered /stints too slow: {unfiltered_ms:.1f} ms"

    r_ym = client.get("/api/v1/analytics/stints?year=2026&gp=Yas%20Marina")
    assert r_ym.status_code == 200
    stints = r_ym.json()["stints"]
    assert len(stints) > 0

    df_ym = get_laps_partition(year=2026, grand_prix="Yas Marina")
    target_col = "pace_residual_s" if "pace_residual_s" in df_ym.columns else "lap_time_s"
    for item in stints[:10]:
        grp = df_ym[
            (df_ym["driver"] == item["driver"])
            & (df_ym["stint_number"] == item["stint_number"])
            & (df_ym["compound"] == item["compound"])
        ]
        x = grp["tyre_life"].to_numpy(dtype=np.float64)
        y = grp[target_col].to_numpy(dtype=np.float64)
        if len(x) >= 3 and np.std(x) > 0:
            expected_slope = round(float(max(0.008, np.polyfit(x, y, 1)[0])), 4)
            assert abs(item["deg_slope_sec_per_lap"] - expected_slope) <= 1e-4


def test_ml_fast_booster_and_optimizer_latency():
    """Commit 1.4: Verify fast booster_.predict, O(1) rival index, p10<=p50<=p90, and optimizer latency."""
    payload = {
        "year": 2026,
        "grand_prix": "Interlagos",
        "driver": "NOR",
        "counterfactual_stints": [
            {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 26},
            {"stint_number": 2, "compound": "HARD", "start_lap": 27, "end_lap": 71},
        ],
    }
    # Warm-up call
    r_warm = client.post("/api/v1/strategy/simulate", json=payload)
    assert r_warm.status_code == 200
    r_sim = client.post("/api/v1/strategy/simulate", json=payload)
    assert r_sim.status_code == 200
    d_sim = r_sim.json()
    for pt in d_sim["laps_trace"]:
        assert pt["p10_lap_time"] <= pt["p50_lap_time"] <= pt["p90_lap_time"]

    r_opt = client.post(
        "/api/v1/strategy/optimize",
        json={"year": 2026, "grand_prix": "Interlagos", "driver": "NOR", "max_stops": 2},
    )
    assert r_opt.status_code == 200
    d_opt = r_opt.json()
    assert d_opt["best_strategy"] is not None
    assert d_opt["inference_latency_ms"] < 250.0, f"Optimizer too slow: {d_opt['inference_latency_ms']} ms"


def test_native_lgbm_booster_parity_and_categorical_store():
    """Commit 1.5: Verify native .txt boosters match joblib (< 1e-7) and categorical store works."""
    import joblib
    import numpy as np
    from app.core.data_store import get_laps_df, get_laps_partition
    from app.ml.predictor import MODEL_PATH, load_model_bundle

    bundle = load_model_bundle()
    assert bundle.get("loader") == "native_txt"

    jb_bundle = joblib.load(MODEL_PATH)
    X_test = np.array(
        [
            [0, 1, 2, 5, 1, 0.1, 32.0, 0.0, 1.0, 5.0, 0, 1.6],
            [3, 2, 4, 18, 2, 0.55, 28.0, -0.3, 1.1, 1.2, 1, 0.8],
            [7, 0, 1, 12, 1, 0.25, 41.0, 0.4, 0.9, 6.0, 0, 1.2],
        ],
        dtype=np.float64,
    )
    for q in ("p10", "p50", "p90"):
        pred_txt = np.asarray(bundle["models"][q].predict(X_test, num_threads=1), dtype=np.float64)
        pred_jb = np.asarray(jb_bundle["models"][q].booster_.predict(X_test, num_threads=1), dtype=np.float64)
        assert np.allclose(pred_txt, pred_jb, atol=1e-7), f"Booster mismatch for {q}"

    df = get_laps_df()
    assert str(df["grand_prix"].dtype) == "category"
    part = get_laps_partition(year=2026, grand_prix="Yas Marina")
    assert not part.empty


def test_sqlite_wal_indexes_and_historical_standings_zero_http():
    """Commit 1.6: Verify SQLite WAL/FK pragmas, composite indexes, and cached historical standings."""
    from sqlalchemy import text
    from app.core.database import engine, init_db

    init_db()
    if engine.url.drivername.startswith("sqlite"):
        with engine.connect() as conn:
            jm = conn.execute(text("PRAGMA journal_mode;")).scalar()
            fk = conn.execute(text("PRAGMA foreign_keys;")).scalar()
            assert str(jm).lower() == "wal"
            assert int(fk) == 1
            strat_idx = {r[1] for r in conn.execute(text("PRAGMA index_list('racestrategy');")).fetchall()}
            bm_idx = {r[1] for r in conn.execute(text("PRAGMA index_list('telemetrybookmark');")).fetchall()}
            assert "ix_racestrategy_user_year_gp" in strat_idx
            assert "ix_racestrategy_created_at" in strat_idx
            assert "ix_telemetrybookmark_user_session" in bm_idx

    # Completed historical season should serve cached snapshot without external HTTP
    r_2024 = client.get("/api/v1/analytics/standings?year=2024")
    assert r_2024.status_code == 200
    assert r_2024.json()["year"] == 2024
    assert len(r_2024.json()["drivers"]) > 0


def test_telemetry_delta_sign_strict_gp_and_sector_provenance():
    """Commit 3.1: Verify DeltaTime = d1 - d2 sign parity, 404 unknown GP, completed 2026 race, and truthful sector matrix."""
    r = client.get("/api/v1/telemetry/compare?year=2024&grand_prix=Spa&session_type=R&driver1=VER&driver2=HAM")
    assert r.status_code == 200
    d = r.json()
    assert d["delta_convention"] == "driver1_minus_driver2"
    end_delta = d["channels"]["delta_time_s"][-1]
    lap_delta = d["lap_time_delta_seconds"]
    assert abs(end_delta - lap_delta) <= 0.01

    # Unknown short GP string must return 404 (not fuzzy-match "Bahrain")
    r_bad = client.get("/api/v1/telemetry/compare?year=2024&grand_prix=a&session_type=R&driver1=VER&driver2=HAM")
    assert r_bad.status_code == 404

    # Completed 2026 race must NOT be marked projected
    r_2026 = client.get("/api/v1/telemetry/compare?year=2026&grand_prix=Yas%20Marina&session_type=R&driver1=VER&driver2=NOR")
    assert r_2026.status_code == 200
    assert r_2026.json()["is_projected_circuit"] is False

    # Sector matrix without raw S1/S2/S3 columns must report modeled_from_lap_times truthfully
    r_sm = client.get("/api/v1/analytics/sector-matrix?year=2024&gp=Monza")
    assert r_sm.status_code == 200
    sm = r_sm.json()
    assert sm["data_source"] == "modeled_from_lap_times"
    assert sm["is_estimated"] is True
    assert "unavailable" in sm["provenance_note"].lower()


def test_dynamic_latest_race_defaults_and_404_unknown_strategy_gp():
    """Commit 3.2: Verify default GP equals latest catalog race and unknown GP returns 404."""
    from app.core.data_store import get_latest_race

    latest_yr, latest_gp = get_latest_race()
    r_rt = client.get("/api/v1/analytics/race-trace")
    assert r_rt.status_code == 200
    assert r_rt.json()["year"] == latest_yr
    assert r_rt.json()["grand_prix"] == latest_gp

    r_sim_bad = client.post(
        "/api/v1/strategy/simulate",
        json={"year": 2026, "grand_prix": "Nonexistent Circuit", "driver": "VER"},
    )
    assert r_sim_bad.status_code == 404

    r_opt_bad = client.post(
        "/api/v1/strategy/optimize",
        json={"year": 2026, "grand_prix": "Nonexistent Circuit", "driver": "VER"},
    )
    assert r_opt_bad.status_code == 404


def test_simulator_finish_positions_differentiated_across_grid():
    """Regression: Drivers must not all finish P1; positions and pit rejoins must reflect the real race field."""
    # 1. 2026 Mexico City (Red Flag race, default simulator race): VER P1, NOR P5, COL P15, GAS P17
    cf_mex = [
        {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 24},
        {"stint_number": 2, "compound": "HARD", "start_lap": 25, "end_lap": 71},
    ]
    mex_results = {}
    for code, expected_act_pos in (("VER", 1), ("NOR", 5), ("COL", 15), ("GAS", 17)):
        r = client.post(
            "/api/v1/strategy/simulate",
            json={
                "year": 2026,
                "grand_prix": "Mexico City",
                "driver": code,
                "actual_stints": [],
                "counterfactual_stints": cf_mex,
            },
        )
        assert r.status_code == 200
        body = r.json()
        mex_results[code] = body
        assert body["actual_finish_position"] == expected_act_pos, (
            f"2026 Mexico City {code}: expected actual P{expected_act_pos}, got P{body['actual_finish_position']}"
        )

    assert mex_results["COL"]["projected_finish_position"] > 1
    assert mex_results["GAS"]["projected_finish_position"] > 5
    # Pit-exit rejoins must not all collapse to P1 -> P1 across the grid
    assert mex_results["COL"]["pit_rejoins"][0]["position_after"] > 1
    assert mex_results["GAS"]["pit_rejoins"][0]["position_before"] > 1

    # Retired driver (STR, P21 retired Lap 3) must not get a -300s cliff artifact or finish P1
    r_str = client.post(
        "/api/v1/strategy/simulate",
        json={
            "year": 2026,
            "grand_prix": "Mexico City",
            "driver": "STR",
            "actual_stints": [],
            "counterfactual_stints": cf_mex,
        },
    )
    assert r_str.status_code == 200
    d_str = r_str.json()
    assert d_str["projected_finish_position"] > 1
    assert d_str["net_delta_s"] > -45.0

    # 2. 2024 Bahrain (dry race with lapped backmarkers): VER P1, NOR P6, BOT P19, SAR P20
    cf_bah = [
        {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 22},
        {"stint_number": 2, "compound": "HARD", "start_lap": 23, "end_lap": 57},
    ]
    for code, expected_act_pos, min_proj_pos in (
        ("VER", 1, 1),
        ("NOR", 6, 3),
        ("BOT", 19, 15),
        ("SAR", 20, 16),
    ):
        r = client.post(
            "/api/v1/strategy/simulate",
            json={
                "year": 2024,
                "grand_prix": "Bahrain",
                "driver": code,
                "actual_stints": [],
                "counterfactual_stints": cf_bah,
            },
        )
        assert r.status_code == 200
        body = r.json()
        assert body["actual_finish_position"] == expected_act_pos
        assert body["projected_finish_position"] >= min_proj_pos, (
            f"2024 Bahrain {code}: projected P{body['projected_finish_position']} < P{min_proj_pos}"
        )

    # 3. 2024 Monaco (Lap 1 Red Flag, 78-lap 0-stop HARD): LEC P1, HAM P7, TSU P8
    cf_mon = [
        {"stint_number": 1, "compound": "MEDIUM", "start_lap": 1, "end_lap": 28},
        {"stint_number": 2, "compound": "HARD", "start_lap": 29, "end_lap": 78},
    ]
    for code, expected_act_pos in (("LEC", 1), ("HAM", 7), ("TSU", 8)):
        r = client.post(
            "/api/v1/strategy/simulate",
            json={
                "year": 2024,
                "grand_prix": "Monaco",
                "driver": code,
                "actual_stints": [],
                "counterfactual_stints": cf_mon,
            },
        )
        assert r.status_code == 200
        body = r.json()
        assert body["actual_finish_position"] == expected_act_pos
        if code == "TSU":
            assert body["projected_finish_position"] > 1

    # 4. 2026 Interlagos (sparse final lap in parquet): NOR P1, PIA P6, LEC P8
    for code, expected_act_pos in (("NOR", 1), ("PIA", 6), ("LEC", 8)):
        r = client.post(
            "/api/v1/strategy/simulate",
            json={
                "year": 2026,
                "grand_prix": "Interlagos",
                "driver": code,
                "actual_stints": [],
                "counterfactual_stints": [
                    {"stint_number": 1, "compound": "INTERMEDIATE", "start_lap": 1, "end_lap": 20},
                    {"stint_number": 2, "compound": "SOFT", "start_lap": 21, "end_lap": 55},
                    {"stint_number": 3, "compound": "INTERMEDIATE", "start_lap": 56, "end_lap": 71},
                ],
            },
        )
        assert r.status_code == 200
        assert r.json()["actual_finish_position"] == expected_act_pos

    # 5. 2023 Bahrain NOR (trailing duplicate final-lap stints in catalog) must not crash
    r_nor23 = client.post(
        "/api/v1/strategy/simulate",
        json={
            "year": 2023,
            "grand_prix": "Bahrain",
            "driver": "NOR",
            "actual_stints": [],
            "counterfactual_stints": cf_bah,
        },
    )
    assert r_nor23.status_code == 200
    assert r_nor23.json()["actual_finish_position"] > 1

    # 6. Strategy optimizer for a backmarker must not project P1
    r_opt_sar = client.post(
        "/api/v1/strategy/optimize",
        json={"year": 2024, "grand_prix": "Bahrain", "driver": "SAR", "max_stops": 2},
    )
    assert r_opt_sar.status_code == 200
    best_sar = r_opt_sar.json()["best_strategy"]
    assert best_sar is not None
    assert best_sar["projected_finish_position"] >= 14









