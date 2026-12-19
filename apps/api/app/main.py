import logging
from uuid import uuid4
from contextlib import asynccontextmanager
import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from app.core.config import settings
from app.core.data_store import preload_data_store
from app.core.database import init_db
from app.ml.predictor import load_model_bundle
from app.services.jolpica_sync import set_shared_http_client
from app.api.v1.strategies import router as strategies_router
from app.api.v1.strategy import router as strategy_sim_router
from app.api.v1.telemetry import router as telemetry_router
from app.api.v1.bookmarks import router as bookmarks_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.ai import router as ai_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Preload DB schema, categorical laps/catalog caches, native LightGBM boosters, and pooled HTTP client."""
    init_db()
    preload_data_store()
    load_model_bundle()
    http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(3.5),
        limits=httpx.Limits(max_connections=20),
    )
    app.state.http_client = http_client
    set_shared_http_client(http_client)
    try:
        yield
    finally:
        set_shared_http_client(None)
        await http_client.aclose()


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="Formula 1 Telemetry Intelligence & Race Strategy Platform",
    lifespan=lifespan,
)

# CORS configuration for Next.js frontend (disable credentials if wildcard origin is ever set)
_allow_credentials = "*" not in settings.BACKEND_CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_origin_regex=settings.BACKEND_CORS_ORIGIN_REGEX,
    allow_credentials=_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)
# Register GZipMiddleware after CORSMiddleware so CORS headers wrap compressed responses cleanly
app.add_middleware(GZipMiddleware, minimum_size=500, compresslevel=6)

_logger = logging.getLogger("apexpulse.server")


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = uuid4().hex[:12]
    _logger.exception("request_id=%s unhandled error on %s %s", request_id, request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error", "request_id": request_id},
    )


@app.get("/health", tags=["Health"])
@app.get(f"{settings.API_V1_STR}/health", tags=["Health"])
def health_check():
    """Liveness probe for tactile verification & dev server checks."""
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
    }


# Mount API V1 routers
app.include_router(strategies_router, prefix=settings.API_V1_STR)
app.include_router(strategy_sim_router, prefix=settings.API_V1_STR)
app.include_router(telemetry_router, prefix=settings.API_V1_STR)
app.include_router(bookmarks_router, prefix=settings.API_V1_STR)
app.include_router(analytics_router, prefix=settings.API_V1_STR)
app.include_router(ai_router, prefix=settings.API_V1_STR)
