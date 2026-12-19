"""Execute validated pipelines on BGR images."""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
from time import perf_counter
from typing import Any

import cv2
import numpy as np

from app.cv_ops.mobile_sam import mobile_sam_segment_step
from app.cv_ops.registry import OPERATIONS
from app.cv_ops.validate import ValidatedPipeline
from app.cv_ops.yolo26 import yolo26_detect_step


@dataclass
class ExecutionResult:
    image_bgr: np.ndarray
    warnings: list[str] = field(default_factory=list)
    last_output_kind: str = "spatial"
    detections: list[dict[str, Any]] = field(default_factory=list)
    # Last MobileSAM binary mask (0/255) at SAM input resolution, if mobile_sam ran.
    sam_mask_u8: np.ndarray | None = None
    # BGR image fed into the last mobile_sam step (for client-side mask refine compose).
    sam_subject_bgr: np.ndarray | None = None
    step_diagnostics: list[dict[str, Any]] = field(default_factory=list)


def step_thumbnail_base64(
    image_bgr: np.ndarray, max_px: int = 160, quality: int = 70
) -> str | None:
    """Small JPEG of an intermediate result, so the UI can show every stage cheaply."""
    h, w = image_bgr.shape[:2]
    if h < 1 or w < 1:
        return None
    scale = min(1.0, max_px / float(max(h, w)))
    thumb = image_bgr
    if scale < 1.0:
        size = (max(1, round(w * scale)), max(1, round(h * scale)))
        thumb = cv2.resize(image_bgr, size, interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", thumb, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return None
    return base64.b64encode(buf.tobytes()).decode("ascii")


def execute_pipeline(
    bgr: np.ndarray,
    validated: ValidatedPipeline,
    *,
    step_previews: bool = False,
    preview_max_px: int = 160,
) -> ExecutionResult:
    out = bgr.copy()
    warnings = list(validated.warnings)
    last_kind = "spatial"
    detections: list[dict[str, Any]] = []
    sam_mask_u8: np.ndarray | None = None
    sam_subject_bgr: np.ndarray | None = None
    step_diagnostics: list[dict[str, Any]] = []

    for index, (op_id, params) in enumerate(validated.steps):
        spec = OPERATIONS[op_id]
        input_shape = [int(value) for value in out.shape]
        started = perf_counter()
        if op_id == "yolo26_detect":
            out, step_det = yolo26_detect_step(out, params)
            detections = step_det
        elif op_id == "mobile_sam":
            sam_subject_bgr = out.copy()
            out, step_det, mask_u8 = mobile_sam_segment_step(out, params)
            detections = step_det
            sam_mask_u8 = mask_u8
        else:
            out = spec.apply(out, params)
        last_kind = spec.output_kind

        if out.dtype != np.uint8:
            out = np.clip(out, 0, 255).astype(np.uint8)
        if out.ndim == 2:
            out = cv2.cvtColor(out, cv2.COLOR_GRAY2BGR)
        diagnostic: dict[str, Any] = {
            "index": index,
            "op": op_id,
            "elapsed_ms": round((perf_counter() - started) * 1000, 3),
            "input_shape": input_shape,
            "output_shape": [int(value) for value in out.shape],
            "output_kind": spec.output_kind,
        }
        if step_previews:
            diagnostic["thumbnail_base64"] = step_thumbnail_base64(out, preview_max_px)
        step_diagnostics.append(diagnostic)

    return ExecutionResult(
        image_bgr=out,
        warnings=warnings,
        last_output_kind=last_kind,
        detections=detections,
        sam_mask_u8=sam_mask_u8,
        sam_subject_bgr=sam_subject_bgr,
        step_diagnostics=step_diagnostics,
    )
