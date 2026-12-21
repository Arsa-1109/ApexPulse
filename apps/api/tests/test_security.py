"""Security tests for CORS regex, payload bounds, error sanitization, and rate limiting."""

from __future__ import annotations

from fastapi.testclient import TestClient
from app.main import app
from app.core.rate_limit import reset_rate_limits

client = TestClient(app)


def test_cors_allows_apexpulse_vercel_and_blocks_evil_origin():
    for origin in (
        "https://apexpulse-pr-42.vercel.app",
        "https://apex-pulse-f1.vercel.app",
    ):
        r_ok = client.options(
            "/api/v1/health",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
            },
        )
        assert r_ok.headers.get("access-control-allow-origin") == origin

    r_bad = client.options(
        "/api/v1/health",
        headers={
            "Origin": "https://evil-site.vercel.app",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert "access-control-allow-origin" not in r_bad.headers


def test_ai_payload_bounds_reject_oversized_inputs():
    r_long_q = client.post(
        "/api/v1/ai/diagnose",
        json={"query": "x" * 2005, "context": {}},
    )
    assert r_long_q.status_code == 422

    r_empty_q = client.post(
        "/api/v1/ai/diagnose",
        json={"query": "", "context": {}},
    )
    assert r_empty_q.status_code == 422

    r_big_ctx = client.post(
        "/api/v1/ai/diagnose",
        json={"query": "test", "context": {"blob": "a" * (17 * 1024)}},
    )
    assert r_big_ctx.status_code == 422


def test_rate_limiter_returns_429_with_retry_after(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "1")
    reset_rate_limits()
    from fastapi import Depends, FastAPI
    from app.core.rate_limit import rate_limit

    mini = FastAPI()

    @mini.get("/ping", dependencies=[Depends(rate_limit(2, 60, "test_ping"))])
    def ping():
        return {"ok": True}

    mc = TestClient(mini)
    assert mc.get("/ping").status_code == 200
    assert mc.get("/ping").status_code == 200
    r3 = mc.get("/ping")
    assert r3.status_code == 429
    assert int(r3.headers.get("retry-after", "0")) >= 1
    reset_rate_limits()


def test_workspace_scoped_crud_isolation():
    from uuid import uuid4
    from sqlmodel import SQLModel, Session, create_engine
    from sqlalchemy.pool import StaticPool
    from app.core.database import get_session

    iso_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    from app.models import schemas as _schemas  # noqa: F401
    SQLModel.metadata.create_all(iso_engine)

    def _override_session():
        with Session(iso_engine) as s:
            yield s

    prev = app.dependency_overrides.get(get_session)
    app.dependency_overrides[get_session] = _override_session
    try:
        ws_a = {"X-Apex-Workspace-Id": str(uuid4())}
        ws_b = {"X-Apex-Workspace-Id": str(uuid4())}

        # Workspace A creates a strategy and bookmark
        rs = client.post(
            "/api/v1/strategies/",
            headers=ws_a,
            json={"name": "WS A Plan", "grand_prix": "Monza", "year": 2026, "driver": "LEC", "stints": []},
        )
        assert rs.status_code == 201
        sid = rs.json()["id"]
        orig_updated = rs.json()["updated_at"]

        rb = client.post(
            "/api/v1/bookmarks/",
            headers=ws_a,
            json={"session_id": "2026-Monza-R", "driver1": "LEC", "driver2": "VER", "corner_or_sector": "T1"},
        )
        assert rb.status_code == 201
        bid = rb.json()["id"]

        # Workspace B cannot see, update, or delete A's resources
        assert all(item["id"] != sid for item in client.get("/api/v1/strategies/", headers=ws_b).json())
        assert client.get(f"/api/v1/strategies/{sid}", headers=ws_b).status_code == 404
        assert client.put(f"/api/v1/strategies/{sid}", headers=ws_b, json={"name": "Hijack"}).status_code == 404
        assert client.delete(f"/api/v1/strategies/{sid}", headers=ws_b).status_code == 404

        assert all(item["id"] != bid for item in client.get("/api/v1/bookmarks/", headers=ws_b).json())
        assert client.get(f"/api/v1/bookmarks/{bid}", headers=ws_b).status_code == 404
        assert client.delete(f"/api/v1/bookmarks/{bid}", headers=ws_b).status_code == 404

        # Workspace A updates and deletes cleanly; updated_at advances
        ru = client.put(f"/api/v1/strategies/{sid}", headers=ws_a, json={"notes": "Updated note"})
        assert ru.status_code == 200
        assert ru.json()["notes"] == "Updated note"
        assert ru.json()["updated_at"] >= orig_updated
        assert client.delete(f"/api/v1/strategies/{sid}", headers=ws_a).status_code == 204
        assert client.delete(f"/api/v1/bookmarks/{bid}", headers=ws_a).status_code == 204
    finally:
        if prev is not None:
            app.dependency_overrides[get_session] = prev
        else:
            app.dependency_overrides.pop(get_session, None)

