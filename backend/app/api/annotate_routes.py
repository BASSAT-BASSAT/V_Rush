"""Video annotation API: YOLO frame detect + optional local disk project storage."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.auth_deps import require_user
from app.config import settings
from app.cv_ops.yolo26 import validate_yolo26_params, yolo26_detect_step
from app.processing.io_image import ImageDecodeError, decode_image_bytes
from app.schemas import (
    AnnotateCapabilitiesResponse,
    AnnotateDetectResponse,
    AnnotationProjectPayload,
    AnnotationProjectSaveResponse,
    AnnotationProjectSummary,
    DetectionItem,
)
from app.services import local_annotations
from app.services.guardrails import rate_limited

router = APIRouter(prefix="/annotate", tags=["annotate"])


@router.get("/capabilities", response_model=AnnotateCapabilitiesResponse)
def annotate_capabilities(_user_id: str = Depends(require_user)) -> AnnotateCapabilitiesResponse:
    enabled = local_annotations.local_annotations_enabled()
    return AnnotateCapabilitiesResponse(
        local_disk_enabled=enabled,
        local_annotations_dir=str(local_annotations.local_annotations_root()) if enabled else None,
    )


@router.post("/detect", response_model=AnnotateDetectResponse)
async def annotate_detect(
    _user_id: str = Depends(rate_limited("detect")),
    file: UploadFile = File(...),
    conf: float = Form(default=0.25),
    max_det: int = Form(default=100),
    classes: str = Form(default="[]"),
) -> AnnotateDetectResponse:
    try:
        raw_classes: list[Any] = json.loads(classes)
        if not isinstance(raw_classes, list):
            raise ValueError("classes must be a JSON array")
    except (json.JSONDecodeError, ValueError) as e:
        raise HTTPException(status_code=400, detail=f"Invalid classes JSON: {e}") from e

    try:
        params = validate_yolo26_params(
            {"conf": conf, "max_det": max_det, "draw": False, "classes": raw_classes}
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    data = await file.read()
    try:
        decoded = decode_image_bytes(
            data,
            max_bytes=settings.max_image_bytes,
            max_dimension=settings.max_image_dimension,
        )
    except ImageDecodeError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    try:
        _, detections_raw = yolo26_detect_step(decoded.bgr, params)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    h, w = decoded.bgr.shape[:2]
    detections = [DetectionItem(**d) for d in detections_raw]
    return AnnotateDetectResponse(width=w, height=h, detections=detections)


@router.post("/local/save", response_model=AnnotationProjectSaveResponse)
def annotate_local_save(
    payload: AnnotationProjectPayload,
    user_id: str = Depends(require_user),
) -> AnnotationProjectSaveResponse:
    proj_dir = local_annotations.save_project(user_id, payload)
    return AnnotationProjectSaveResponse(id=payload.id, saved=True, path=str(proj_dir))


@router.get("/local/list", response_model=list[AnnotationProjectSummary])
def annotate_local_list(user_id: str = Depends(require_user)) -> list[AnnotationProjectSummary]:
    return local_annotations.list_projects(user_id)


@router.get("/local/{project_id}", response_model=AnnotationProjectPayload)
def annotate_local_get(
    project_id: str,
    user_id: str = Depends(require_user),
) -> AnnotationProjectPayload:
    return local_annotations.get_project(user_id, project_id)


@router.delete("/local/{project_id}")
def annotate_local_delete(
    project_id: str,
    user_id: str = Depends(require_user),
) -> dict[str, bool]:
    local_annotations.delete_project(user_id, project_id)
    return {"deleted": True}
