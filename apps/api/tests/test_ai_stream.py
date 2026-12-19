"""Tests for Commit 4.6 ApexAI SSE streaming, tool wrappers, and cited_metrics normalization."""

from __future__ import annotations

import json
from fastapi.testclient import TestClient
from app.main import app
from app.services.ai_tools import query_stint_degradation

client = TestClient(app)


def test_ai_tool_query_stint_degradation():
    res = query_stint_degradation(2024, "Monza", "HARD")
    assert res["lap_count"] > 0
    assert res["mean_lap_time_s"] > 70.0


def test_ai_sse_stream_protocol_and_no_latex():
    res = client.post(
        "/api/v1/ai/diagnose/stream",
        json={
            "query": "Summarize current Monza strategy",
            "context": {
                "route": "/simulator",
                "grand_prix": "Monza",
                "driver": "LEC",
                "net_delta_s": -1.2,
                "pit_loss_s": 24.2,
                "p10_delta_s": -1.9,
                "p90_delta_s": -0.5,
            },
            "history": [{"role": "user", "content": "Hi"}],
        },
    )
    assert res.status_code == 200
    assert "text/event-stream" in res.headers.get("content-type", "")
    assert res.headers.get("x-accel-buffering") == "no"
    body = res.text
    assert "event: token" in body
    assert "event: done" in body
    assert "$" not in body
    # Parse final done payload
    for block in body.split("\n\n"):
        if "event: done" in block:
            data_line = [ln for ln in block.splitlines() if ln.startswith("data: ")][0]
            payload = json.loads(data_line[6:])
            assert payload["cited_metrics"]["pit_loss_seconds"] == 24.2
            assert payload["cited_metrics"]["p10_p90_range_s"] == [-1.9, -0.5]
