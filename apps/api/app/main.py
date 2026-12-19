from contextlib import asynccontextmanager
import httpx
from fastapi import FastAPI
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

# CORS configuration for Next.js frontend (permits localhost, preview, and production domains)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_origin_regex=settings.BACKEND_CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
# Register GZipMiddleware after CORSMiddleware so CORS headers wrap compressed responses cleanly
app.add_middleware(GZipMiddleware, minimum_size=500, compresslevel=6)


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
