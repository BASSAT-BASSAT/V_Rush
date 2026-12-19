"""Structured request logs and a browser error sink — no third-party SDK.

Each request emits one JSON line (method, path, status, duration, request id) to
stdout, which Vercel's log drain and dashboard already capture. The SPA reports
uncaught errors to ``POST /api/telemetry/client-error``; they land in the same
log stream, so one search covers both sides without a Sentry account or the
extra bundle weight.
"""

from __future__ import annotations

import json
import logging
import sys
import time
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.services.guardrails import enforce_rate_limit


class _StdoutHandler(logging.StreamHandler):
    """Resolve ``sys.stdout`` at emit time so redirected/captured stdout still works."""

    @property
    def stream(self):  # type: ignore[override]
        return sys.stdout

    @stream.setter
    def stream(self, _value) -> None:
        pass


logger = logging.getLogger("vrush")
if not logger.handlers:
    _handler = _StdoutHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

# Paths that are polled or noisy and add nothing to the log.
_QUIET_PATHS = {"/health", "/api/health"}


def log_event(event: str, **fields: Any) -> None:
    logger.info(json.dumps({"event": event, "ts": round(time.time(), 3), **fields}, default=str))


async def request_logging_middleware(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
    started = time.perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["X-Request-ID"] = request_id
        return response
    finally:
        path = request.url.path
        if path not in _QUIET_PATHS:
            log_event(
                "http_request",
                request_id=request_id,
                method=request.method,
                path=path,
                status=status,
                duration_ms=round((time.perf_counter() - started) * 1000, 1),
            )


class ClientErrorReport(BaseModel):
    message: str = Field(max_length=2000)
    stack: str | None = Field(default=None, max_length=8000)
    url: str | None = Field(default=None, max_length=500)
    kind: str = Field(default="error", max_length=40)
    user_agent: str | None = Field(default=None, max_length=300)
    release: str | None = Field(default=None, max_length=80)


telemetry_router = APIRouter(tags=["telemetry"])


@telemetry_router.post("/telemetry/client-error", status_code=204)
async def client_error(report: ClientErrorReport, request: Request) -> None:
    # Unauthenticated on purpose (errors happen before sign-in too), so limit by client address.
    forwarded = request.headers.get("x-forwarded-for", "")
    client = forwarded.split(",")[0].strip() or (
        request.client.host if request.client else "unknown"
    )
    try:
        enforce_rate_limit("telemetry", client)
    except HTTPException:
        return None  # Drop silently; the reporter never retries.
    log_event("client_error", **report.model_dump(), client=client)
    return None
