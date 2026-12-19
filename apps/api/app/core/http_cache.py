"""
HTTP caching helpers for ApexPulse API responses.

Provides deterministic weak SHA-256 ETags, Cache-Control presets for historical
vs active seasons, Vary: Accept-Encoding headers, and safe empty 304 responses.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any, Optional

from fastapi import Request, Response

HISTORICAL_CACHE = "public, max-age=86400, stale-while-revalidate=604800"
ACTIVE_CACHE = "public, max-age=300, stale-while-revalidate=3600"


class CachePolicy:
    """Cache-Control policy presets."""

    HISTORICAL = HISTORICAL_CACHE
    ACTIVE = ACTIVE_CACHE

    @staticmethod
    def for_year(year: Optional[int], latest_year: int) -> str:
        if year is not None and int(year) < int(latest_year):
            return HISTORICAL_CACHE
        return ACTIVE_CACHE


def make_etag(payload_bytes: bytes) -> str:
    """Generate a deterministic weak ETag from raw JSON bytes."""
    digest = hashlib.sha256(payload_bytes).hexdigest()[:16]
    return f'W/"{digest}"'


def serialize_json_compact(data: Any) -> bytes:
    """Serialize Python objects to minified UTF-8 JSON bytes."""
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _normalize_etag(token: str) -> str:
    t = token.strip()
    if t.startswith("W/") or t.startswith("w/"):
        t = t[2:].strip()
    return t


def check_not_modified(request: Request, etag: str) -> bool:
    """Return True if the request's If-None-Match header matches etag."""
    header = request.headers.get("if-none-match")
    if not header:
        return False
    target = _normalize_etag(etag)
    for part in header.split(","):
        candidate = part.strip()
        if candidate == "*":
            return True
        if _normalize_etag(candidate) == target:
            return True
    return False


def _append_vary_accept_encoding(response: Response) -> None:
    existing = response.headers.get("Vary")
    if not existing:
        response.headers["Vary"] = "Accept-Encoding"
        return
    values = [v.strip().lower() for v in existing.split(",") if v.strip()]
    if "accept-encoding" not in values:
        response.headers["Vary"] = f"{existing}, Accept-Encoding"


def apply_cache_headers(
    response: Response,
    cache_control: str,
    etag: Optional[str] = None,
) -> Response:
    """Apply Cache-Control, Vary: Accept-Encoding, and optional ETag headers."""
    response.headers["Cache-Control"] = cache_control
    _append_vary_accept_encoding(response)
    if etag:
        response.headers["ETag"] = etag
    return response


def json_cached_response(
    request: Request,
    content: bytes,
    cache_control: str,
    etag: Optional[str] = None,
) -> Response:
    """Return an empty 304 Not Modified on ETag match, else compact JSON 200."""
    resolved_etag = etag or make_etag(content)
    if check_not_modified(request, resolved_etag):
        resp = Response(status_code=304)
        return apply_cache_headers(resp, cache_control=cache_control, etag=resolved_etag)
    resp = Response(content=content, media_type="application/json")
    return apply_cache_headers(resp, cache_control=cache_control, etag=resolved_etag)
