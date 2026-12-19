"""Security tests for CORS regex, payload bounds, error sanitization, and rate limiting."""

from __future__ import annotations

from fastapi.testclient import TestClient
from app.main import app
from app.core.rate_limit import reset_rate_limits

client = TestClient(app)


def test_cors_allows_apexpulse_vercel_and_blocks_evil_origin():
    r_ok = client.options(
        "/api/v1/health",
        headers={
            "Origin": "https://apexpulse-pr-42.vercel.app",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert r_ok.headers.get("access-control-allow-origin") == "https://apexpulse-pr-42.vercel.app"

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
