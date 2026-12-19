"""API schemas for KernelLab."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class PipelineStepIn(BaseModel):
    op: str
    params: dict[str, Any] = Field(default_factory=dict)


class OpInfo(BaseModel):
    id: str
    label: str
    category: str
    description: str
    default_params: dict[str, Any]
    output_kind: str = "spatial"
    param_help: dict[str, str] = Field(default_factory=dict)
    detail_doc: str = ""


class OpsListResponse(BaseModel):
    ops: list[OpInfo]


class DetectionItem(BaseModel):
    label: str
    confidence: float
    bbox: list[float] = Field(
        ...,
        description="Axis-aligned box [x1, y1, x2, y2] in pixels for the image YOLO saw.",
        min_length=4,
        max_length=4,
    )


class ImageStats(BaseModel):
    histogram_gray: list[int] = Field(..., description="256-bin luma histogram.")
    histogram_rgb: dict[str, list[int]] = Field(
        ..., description='Per-channel 256-bin histograms: {"r", "g", "b"}.'
    )
    mean: list[float] = Field(
        ..., min_length=3, max_length=3, description="Mean per channel [r,g,b]."
    )
    std: list[float] = Field(..., min_length=3, max_length=3)
    min: list[int] = Field(..., min_length=3, max_length=3)
    max: list[int] = Field(..., min_length=3, max_length=3)
    width: int
    height: int


class StepDiagnostic(BaseModel):
    index: int
    op: str
    elapsed_ms: float
    input_shape: list[int]
    output_shape: list[int]
    output_kind: str
    # Small JPEG (base64) of this step's output; present only when step previews are requested.
    thumbnail_base64: str | None = None


class ProcessResponse(BaseModel):
    image_base64: str
    mime: str = "image/png"
    warnings: list[str] = Field(default_factory=list)
    width: int
    height: int
    pipeline_applied: list[dict[str, Any]]
    last_output_kind: str = "spatial"
    detections: list[DetectionItem] = Field(default_factory=list)
    before_stats: ImageStats | None = None
    after_stats: ImageStats | None = None
    # Present when the pipeline included mobile_sam: PNG grayscale mask + BGR subject image (same size).
    sam_mask_png_base64: str | None = None
    sam_subject_png_base64: str | None = None
    step_diagnostics: list[StepDiagnostic] = Field(default_factory=list)
    # True when the response came from the in-memory result cache.
    cached: bool = False


# =========================
# MATCHER ( /match )
# =========================

class MatchOptions(BaseModel):
    algo: str = Field(default="sift", description="One of: sift, orb, akaze, brisk")
    matcher: str = Field(default="bf", description="One of: bf, flann")
    use_ratio_test: bool = True
    ratio: float = Field(default=0.75, ge=0.5, le=0.95)
    top_n: int = Field(default=50, ge=1, le=1000)
    max_features: int = Field(default=2000, ge=0, le=20000)
    estimate_homography: bool = True
    ransac_thresh: float = Field(default=4.0, ge=0.5, le=20.0)
    overlay: bool = False
    overlay_alpha: float = Field(default=0.5, ge=0.0, le=1.0)


class MatchStats(BaseModel):
    keypoints_a: int
    keypoints_b: int
    raw_matches: int
    good_matches: int
    inliers: int
    inlier_ratio: float
    avg_distance: float
    elapsed_ms: float
    algo: str
    matcher: str


class MatchResponse(BaseModel):
    match_image_base64: str
    overlay_image_base64: str | None = None
    mime: str = "image/png"
    width: int
    height: int
    homography: list[list[float]] | None = None
    stats: MatchStats
    warnings: list[str] = Field(default_factory=list)


class MatcherAlgoInfo(BaseModel):
    id: str
    label: str
    kind: str  # currently always "classical"
    descriptor: str
    sub: str


class MatcherCapabilities(BaseModel):
    algos: list[MatcherAlgoInfo]


# =========================
# KAGGLE ( /kaggle/* )
# =========================

class KaggleFileInfo(BaseModel):
    path: str = Field(..., description="File path inside the dataset")
    size: int = Field(default=0, description="File size in bytes (0 if unknown)")
    is_image: bool = False
    is_archive: bool = False


class KaggleFileListResponse(BaseModel):
    owner: str
    name: str
    files: list[KaggleFileInfo]


class KaggleImageResponse(BaseModel):
    image_base64: str
    mime: str = "image/png"
    width: int
    height: int
    path: str


class KaggleDatasetSummary(BaseModel):
    ref: str = Field(..., description='"owner/name" slug')
    title: str
    subtitle: str = ""
    last_updated: str = ""
    download_count: int = 0
    vote_count: int = 0
    url: str = ""


class KaggleSearchResponse(BaseModel):
    query: str
    datasets: list[KaggleDatasetSummary]


# =========================
# ANNOTATE ( /annotate/* )
# =========================


class AnnotateDetectResponse(BaseModel):
    width: int
    height: int
    detections: list[DetectionItem] = Field(default_factory=list)


class AnnotateCapabilitiesResponse(BaseModel):
    local_disk_enabled: bool
    local_annotations_dir: str | None = None


class AnnotationBoxIn(BaseModel):
    id: str
    className: str
    reidId: str
    bbox: list[float] = Field(..., min_length=4, max_length=4)
    confidence: float | None = None
    source: str = Field(default="manual", description="yolo26 | manual")
    caption: str = ""


class AnnotationSegmentationIn(BaseModel):
    id: str
    className: str
    reidId: str | None = None
    polygons: list[list[list[float]]] = Field(default_factory=list)
    maskDataUrl: str | None = None
    source: str = Field(default="polygon", description="mobile_sam | polygon | brush")
    caption: str = ""
    color: str = "#62d7e9"
    visible: bool = True
    locked: bool = False


class AnnotatedFrameIn(BaseModel):
    frameIndex: int
    timestampSec: float
    imageBase64: str | None = Field(
        default=None,
        description="Optional JPEG/PNG base64 for persisting frame to local disk.",
    )
    mime: str = "image/jpeg"
    boxes: list[AnnotationBoxIn] = Field(default_factory=list)
    segmentations: list[AnnotationSegmentationIn] = Field(default_factory=list)
    caption: str = ""
    tags: list[str] = Field(default_factory=list)


class ReIdIdentityIn(BaseModel):
    id: str
    displayName: str
    className: str
    color: str
    caption: str = ""


class AnnotationProjectPayload(BaseModel):
    schemaVersion: int = 2
    id: str
    videoName: str
    width: int
    height: int
    durationSec: float = 0.0
    sampleFps: float = 1.0
    targetClasses: list[str] = Field(default_factory=list)
    imageCaption: str = ""
    tags: list[str] = Field(default_factory=list)
    identities: dict[str, ReIdIdentityIn] = Field(default_factory=dict)
    frames: list[AnnotatedFrameIn] = Field(default_factory=list)
    updatedAt: str | None = None


class AnnotationProjectSummary(BaseModel):
    id: str
    videoName: str
    frameCount: int
    boxCount: int
    segmentationCount: int = 0
    identityCount: int
    updatedAt: str | None = None


class AnnotationProjectSaveResponse(BaseModel):
    id: str
    saved: bool
    path: str | None = None
