"""Shared validated vision operations used by REST and MCP transports."""

from __future__ import annotations

import base64
from typing import Any

import cv2
from app.config import settings
from app.cv_ops.executor import execute_pipeline
from app.cv_ops.validate import validate_pipeline
from app.processing.encode_image import encode_bgr_for_download
from app.processing.io_image import decode_image_bytes
from app.processing.stats import image_stats
from app.schemas import DetectionItem, ImageStats, ProcessResponse


def run_pipeline_bytes(
    data: bytes,
    raw_steps: list[dict[str, Any]],
    *,
    filename: str = "image.png",
    content_type: str = "image/png",
    step_previews: bool = False,
) -> ProcessResponse:
    decoded = decode_image_bytes(
        data,
        max_bytes=settings.max_image_bytes,
        max_dimension=settings.max_image_dimension,
    )
    validated = validate_pipeline(raw_steps)
    before_stats = ImageStats(**image_stats(decoded.bgr))
    result = execute_pipeline(decoded.bgr, validated, step_previews=step_previews)
    height, width = result.image_bgr.shape[:2]
    output, mime = encode_bgr_for_download(
        result.image_bgr,
        filename=filename,
        content_type=content_type,
    )
    mask_base64: str | None = None
    subject_base64: str | None = None
    if result.sam_mask_u8 is not None:
        ok, buffer = cv2.imencode(".png", result.sam_mask_u8)
        if ok:
            mask_base64 = base64.b64encode(buffer.tobytes()).decode("ascii")
    if result.sam_subject_bgr is not None:
        ok, buffer = cv2.imencode(".png", result.sam_subject_bgr)
        if ok:
            subject_base64 = base64.b64encode(buffer.tobytes()).decode("ascii")
    return ProcessResponse(
        image_base64=base64.b64encode(output).decode("ascii"),
        mime=mime,
        warnings=result.warnings,
        width=width,
        height=height,
        pipeline_applied=[
            {"op": operation_id, "params": dict(params)}
            for operation_id, params in validated.steps
        ],
        last_output_kind=result.last_output_kind,
        detections=[DetectionItem(**item) for item in result.detections],
        before_stats=before_stats,
        after_stats=ImageStats(**image_stats(result.image_bgr)),
        sam_mask_png_base64=mask_base64,
        sam_subject_png_base64=subject_base64,
        step_diagnostics=result.step_diagnostics,
    )
