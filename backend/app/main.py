"""FastAPI application — V-Rush."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv

# Local dev: load ``backend/.env`` so SUPABASE_JWT_SECRET matches deployment (Vercel injects env vars).
_backend_dir = Path(__file__).resolve().parent.parent
load_dotenv(_backend_dir / ".env")

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.staticfiles import StaticFiles

from app.api.annotate_routes import router as annotate_router
from app.api.agent_routes import router as agent_router
from app.api.kaggle_routes import router as kaggle_router
from app.api.match_routes import router as match_router
from app.api.routes import router
from app.config import settings
from app.mcp.server import hosted_mcp, hosted_mcp_app
from app.observability import request_logging_middleware, telemetry_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    async with hosted_mcp.session_manager.run():
        yield

app = FastAPI(
    title="V-Rush",
    version="0.2.0",
    description="Classical CV preprocessing playground",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    # Bearer JWT only from the SPA — no cookies; avoids credentialed CORS footguns.
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "X-VRush-Cache", "Retry-After"],
)

app.include_router(router, prefix="/api")
app.include_router(match_router, prefix="/api")
app.include_router(kaggle_router, prefix="/api")
app.include_router(annotate_router, prefix="/api")
app.include_router(agent_router, prefix="/api")
app.include_router(telemetry_router, prefix="/api")
# Stripped paths for hosts (e.g. Vercel Services ``routePrefix: /api``) that forward ``/api/ops`` as ``/ops``.
app.include_router(router, prefix="")
app.include_router(match_router, prefix="")
app.include_router(kaggle_router, prefix="")
app.include_router(annotate_router, prefix="")
app.include_router(agent_router, prefix="")
app.include_router(telemetry_router, prefix="")
app.mount("/api/mcp", hosted_mcp_app, name="mcp")
app.mount("/mcp", hosted_mcp_app, name="mcp-stripped")


@app.middleware("http")
async def _mcp_no_slash(request, call_next):
    # Mounts redirect "/api/mcp" to a slash URL that Vercel's stripped prefix breaks, so serve it in place.
    if request.scope["path"] in ("/api/mcp", "/mcp"):
        request.scope["path"] += "/"
    return await call_next(request)
app.middleware("http")(request_logging_middleware)
# ``GET /health`` is provided by ``router`` (``api_health``) on the no-prefix mount; keep for Docker probes.


def _mount_frontend_dist() -> None:
    """Serve Vite build from STATIC_ROOT when set (production / Docker)."""
    raw = os.getenv("STATIC_ROOT", "").strip()
    if not raw:
        return
    root = Path(raw).resolve()
    if not root.is_dir():
        return
    index = root / "index.html"
    if not index.is_file():
        return
    app.mount("/", StaticFiles(directory=str(root), html=True), name="frontend")


_mount_frontend_dist()
