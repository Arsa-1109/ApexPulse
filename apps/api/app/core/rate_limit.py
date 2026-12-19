"""
Thread-safe sliding-window in-memory rate limiter dependency for FastAPI.
Respects X-Forwarded-For from Render proxy and returns HTTP 429 + Retry-After.
"""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque
from typing import Callable, Deque, Dict

from fastapi import HTTPException, Request

_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)
_LOCK = threading.Lock()


def reset_rate_limits() -> None:
    """Clear all sliding-window buckets (used in tests)."""
    with _LOCK:
        _BUCKETS.clear()


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def rate_limit(max_requests: int, window_seconds: int = 60, scope: str = "default") -> Callable[[Request], None]:
    def _dep(request: Request) -> None:
        if os.getenv("RATE_LIMIT_ENABLED", "1") == "0":
            return
        now = time.monotonic()
        key = f"{scope}:{_client_ip(request)}"
        cutoff = now - window_seconds
        with _LOCK:
            q = _BUCKETS[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                retry_after = max(1, int(window_seconds - (now - q[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Rate limit exceeded. Please retry shortly.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)

    return _dep
