"""V-Rush API: operations list and process."""

from __future__ import annotations

import json
import os
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile

from app.auth_deps import require_user
from app.config import settings
from app.cv_ops.registry import list_ops_public
from app.processing.io_image import ImageDecodeError
from app.schemas import OpInfo, OpsListResponse, ProcessResponse
from app.services.guardrails import enforce_rate_limit, pipeline_cache_key, process_cache
from app.services.vision import run_pipeline_bytes

# Routes are defined without ``/api`` in the path; ``main`` mounts this router twice:
# ``prefix="/api"`` → ``/api/ops`` (browser, local dev behind proxy)
# ``prefix=""``     → ``/ops`` (Vercel Services often forwards the path *after* ``/api`` only)
router = APIRouter(tags=["cv"])

# Model-backed ops get a tighter rate-limit bucket than classical OpenCV steps.
ML_OP_IDS = frozenset({"yolo26_detect", "mobile_sam"})


@router.get("/health")
def api_health() -> dict[str, str]:
    """Same payload as ``GET /health``; use when the API is only routed under ``/api`` (e.g. Vercel Services)."""
    return {"status": "ok", "app": "kernellab"}


@router.get("/segmentation/status")
def segmentation_status(_user_id: str = Depends(require_user)) -> dict[str, Any]:
    """Spike: hosted segmentation is optional; keys stay server-side when wired."""
    provider = os.getenv("SEGMENTATION_PROVIDER", "").strip() or "none"
    has_url = bool(os.getenv("SEGMENTATION_API_URL", "").strip())
    has_key = bool(os.getenv("SEGMENTATION_API_KEY", "").strip())
    return {
        "provider": provider,
        "configured": has_url and has_key,
        "message": (
            "Set SEGMENTATION_API_URL and SEGMENTATION_API_KEY on the server to enable a hosted "
            "segmentation provider (e.g. Replicate, Hugging Face Inference). Self-hosting large SAM "
            "variants is GPU-heavy; an API is usually cheaper at small scale."
        ),
    }


@router.get("/ops", response_model=OpsListResponse)
def get_ops(_user_id: str = Depends(require_user)) -> OpsListResponse:
    raw = list_ops_public()
    ops = [OpInfo(**item) for item in raw]
    return OpsListResponse(ops=ops)


@router.get("/capabilities")
def get_capabilities(_user_id: str = Depends(require_user)) -> dict[str, Any]:
    """Unified, cache-friendly description of features exposed by this deployment."""
    operations = list_ops_public()
    op_ids = {item["id"] for item in operations}
    return {
        "schema": "vrush-capabilities-v1",
        "operations": {"count": len(operations), "ids": sorted(op_ids)},
        "models": {
            "yolo26": {"registered": "yolo26_detect" in op_ids},
            "mobile_sam": {"registered": "mobile_sam" in op_ids},
        },
        "matcher": {"algorithms": ["sift", "orb", "akaze", "brisk"]},
        "annotation": {
            "local_disk_enabled": (
                os.getenv("ENABLE_LOCAL_ANNOTATIONS", "").strip().lower() in {"1", "true", "yes", "on"}
                or bool(os.getenv("LOCAL_ANNOTATIONS_DIR", "").strip())
            )
        },
        "limits": {
            "max_image_bytes": settings.max_image_bytes,
            "max_image_dimension": settings.max_image_dimension,
        },
    }


@router.post("/process", response_model=ProcessResponse)
async def process_image(
    response: Response,
    user_id: str = Depends(require_user),
    file: UploadFile = File(...),
    pipeline: str = Form(default="[]"),
    step_previews: bool = Form(default=False),
) -> ProcessResponse:
    try:
        raw_steps: list[dict[str, Any]] = json.loads(pipeline)
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail=f"Invalid pipeline JSON: {e}") from e

    uses_ml = isinstance(raw_steps, list) and any(
        isinstance(step, dict) and step.get("op") in ML_OP_IDS for step in raw_steps
    )
    enforce_rate_limit("process_ml" if uses_ml else "process", user_id)

    data = await file.read()
    filename = file.filename or "image.png"
    content_type = file.content_type or "image/png"
    cache_key = pipeline_cache_key(
        data, raw_steps, step_previews=step_previews, filename=filename, content_type=content_type
    )
    cached = process_cache.get(cache_key)
    if cached is not None:
        response.headers["X-VRush-Cache"] = "hit"
        return cached.model_copy(update={"cached": True})
    try:
        result = run_pipeline_bytes(
            data,
            raw_steps,
            filename=filename,
            content_type=content_type,
            step_previews=step_previews,
        )
        response.headers["X-VRush-Cache"] = "miss"
        size = len(result.image_base64) + len(result.sam_mask_png_base64 or "") + len(
            result.sam_subject_png_base64 or ""
        ) + sum(len(d.thumbnail_base64 or "") for d in result.step_diagnostics)
        process_cache.put(cache_key, result, size)
        return result
    except (ImageDecodeError, ValueError) as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except RuntimeError as e:
        detail = str(e)
        if "ultralytics" in detail.lower() or "mobilesam" in detail.lower():
            raise HTTPException(
                status_code=503,
                detail=detail,
            ) from e
        raise
