import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from app.main import app
from app.core.database import get_session
from app.models.schemas import User, UserRole

# Use an in-memory SQLite database for deterministic unit testing
test_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})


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
    """Verify tactile health endpoint returns 200 OK."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def test_strategy_crud_lifecycle():
    """Verify complete CRUD lifecycle on Race Strategy entity."""
    # 1. Create a test user in DB
    with Session(test_engine) as session:
        test_user = User(
            email="arya@example.com",
            hashed_password="fakehashsecret",
            role=UserRole.STRATEGIST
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
        "tyre_deg_notes": "Low degradation on front-left expected."
    }
    res_create = client.post(f"/api/v1/strategies/?user_id={user_id}", json=create_payload)
    assert res_create.status_code == 201
    created_data = res_create.json()
    assert created_data["grand_prix"] == "Monza"
    strategy_id = created_data["id"]

    # 3. READ Strategy
    res_get = client.get(f"/api/v1/strategies/{strategy_id}")
    assert res_get.status_code == 200
    assert res_get.json()["id"] == strategy_id

    # 4. UPDATE Strategy
    update_payload = {"planned_stops": 2, "tyre_deg_notes": "Switch to 2-stop Medium-Hard-Hard."}
    res_update = client.put(f"/api/v1/strategies/{strategy_id}", json=update_payload)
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
