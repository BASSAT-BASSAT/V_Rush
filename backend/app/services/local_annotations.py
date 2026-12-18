"""Local-disk annotation project persistence shared by the Annotate REST API."""

from __future__ import annotations

import base64
import json
import os
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from app.schemas import AnnotationProjectPayload, AnnotationProjectSummary


def local_annotations_enabled() -> bool:
    flag = os.getenv("ENABLE_LOCAL_ANNOTATIONS", "").strip().lower()
    if flag in ("1", "true", "yes"):
        return True
    return bool(os.getenv("LOCAL_ANNOTATIONS_DIR", "").strip())


def local_annotations_root() -> Path:
    raw = os.getenv("LOCAL_ANNOTATIONS_DIR", "").strip()
    if raw:
        return Path(raw).resolve()
    backend_dir = Path(__file__).resolve().parent.parent.parent
    return (backend_dir / "annotations").resolve()


def _safe_segment(value: str, label: str) -> str:
    safe = "".join(ch for ch in value if ch.isalnum() or ch in {"-", "_", "."})
    if not safe or safe in {".", ".."}:
        raise HTTPException(status_code=400, detail=f"Invalid {label}")
    return safe


def user_root(user_id: str) -> Path:
    return local_annotations_root() / _safe_segment(user_id, "user id")


def project_dir(user_id: str, project_id: str) -> Path:
    return user_root(user_id) / _safe_segment(project_id, "project id")


def require_local_disk() -> Path:
    if not local_annotations_enabled():
        raise HTTPException(
            status_code=403,
            detail="Local annotation disk storage is disabled on this deployment.",
        )
    root = local_annotations_root()
    root.mkdir(parents=True, exist_ok=True)
    return root


def load_project_json(path: Path) -> dict[str, Any] | None:
    project_file = path / "project.json"
    if not project_file.is_file():
        return None
    try:
        return json.loads(project_file.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def migrate_project_document(doc: dict[str, Any]) -> dict[str, Any]:
    """Normalize legacy v1 Re-ID projects to schema v2 without dropping data."""
    frames = []
    for frame in doc.get("frames") or []:
        frames.append(
            {
                **frame,
                "boxes": frame.get("boxes") or [],
                "segmentations": frame.get("segmentations") or [],
                "caption": frame.get("caption") or "",
                "tags": frame.get("tags") or [],
            }
        )
    return {
        **doc,
        "schemaVersion": 2,
        "imageCaption": doc.get("imageCaption") or "",
        "tags": doc.get("tags") or [],
        "frames": frames,
    }


def save_project(user_id: str, payload: AnnotationProjectPayload) -> Path:
    require_local_disk()
    proj = project_dir(user_id, payload.id)
    proj.mkdir(parents=True, exist_ok=True)
    frames_dir = proj / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    frames_meta: list[dict[str, Any]] = []
    for frame in payload.frames:
        rel_image: str | None = None
        if frame.imageBase64:
            try:
                raw = base64.b64decode(frame.imageBase64, validate=True)
            except Exception as error:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid base64 for frame {frame.frameIndex}: {error}",
                ) from error
            ext = ".jpg" if "jpeg" in frame.mime.lower() else ".png"
            fname = f"frame_{frame.frameIndex:06d}{ext}"
            (frames_dir / fname).write_bytes(raw)
            rel_image = f"frames/{fname}"
        frames_meta.append(
            {
                "frameIndex": frame.frameIndex,
                "timestampSec": frame.timestampSec,
                "imagePath": rel_image,
                "mime": frame.mime,
                "boxes": [box.model_dump() for box in frame.boxes],
                "segmentations": [seg.model_dump() for seg in frame.segmentations],
                "caption": frame.caption,
                "tags": frame.tags,
            }
        )

    updated = payload.updatedAt or datetime.now(UTC).isoformat()
    document = migrate_project_document(
        {
            "schemaVersion": 2,
            "id": payload.id,
            "videoName": payload.videoName,
            "width": payload.width,
            "height": payload.height,
            "durationSec": payload.durationSec,
            "sampleFps": payload.sampleFps,
            "targetClasses": payload.targetClasses,
            "imageCaption": payload.imageCaption,
            "tags": payload.tags,
            "identities": {key: value.model_dump() for key, value in payload.identities.items()},
            "frames": frames_meta,
            "updatedAt": updated,
        }
    )
    (proj / "project.json").write_text(json.dumps(document, indent=2), encoding="utf-8")
    return proj


def list_projects(user_id: str) -> list[AnnotationProjectSummary]:
    require_local_disk()
    root = user_root(user_id)
    summaries: list[AnnotationProjectSummary] = []
    if not root.is_dir():
        return summaries
    for child in sorted(root.iterdir()):
        if not child.is_dir():
            continue
        doc = load_project_json(child)
        if not doc:
            continue
        doc = migrate_project_document(doc)
        frames = doc.get("frames") or []
        identities = doc.get("identities") or {}
        summaries.append(
            AnnotationProjectSummary(
                id=str(doc.get("id", child.name)),
                videoName=str(doc.get("videoName", child.name)),
                frameCount=len(frames),
                boxCount=sum(len(frame.get("boxes") or []) for frame in frames),
                segmentationCount=sum(
                    len(frame.get("segmentations") or []) for frame in frames
                ),
                identityCount=len(identities) if isinstance(identities, dict) else 0,
                updatedAt=doc.get("updatedAt"),
            )
        )
    return summaries


def get_project(user_id: str, project_id: str) -> AnnotationProjectPayload:
    require_local_disk()
    proj = project_dir(user_id, project_id)
    doc = load_project_json(proj)
    if not doc:
        raise HTTPException(status_code=404, detail="Project not found")
    doc = migrate_project_document(doc)

    frames_in: list[dict[str, Any]] = []
    for frame in doc.get("frames") or []:
        image_b64: str | None = None
        mime = str(frame.get("mime") or "image/jpeg")
        rel = frame.get("imagePath")
        if rel:
            img_path = proj / str(rel)
            if img_path.is_file():
                image_b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
        frames_in.append(
            {
                "frameIndex": frame.get("frameIndex", 0),
                "timestampSec": frame.get("timestampSec", 0.0),
                "imageBase64": image_b64,
                "mime": mime,
                "boxes": frame.get("boxes") or [],
                "segmentations": frame.get("segmentations") or [],
                "caption": frame.get("caption") or "",
                "tags": frame.get("tags") or [],
            }
        )

    identities_raw = doc.get("identities") or {}
    return AnnotationProjectPayload(
        schemaVersion=2,
        id=str(doc.get("id", project_id)),
        videoName=str(doc.get("videoName", project_id)),
        width=int(doc.get("width", 0)),
        height=int(doc.get("height", 0)),
        durationSec=float(doc.get("durationSec", 0.0)),
        sampleFps=float(doc.get("sampleFps", 1.0)),
        targetClasses=list(doc.get("targetClasses") or []),
        imageCaption=str(doc.get("imageCaption") or ""),
        tags=list(doc.get("tags") or []),
        identities=identities_raw if isinstance(identities_raw, dict) else {},
        frames=frames_in,
        updatedAt=doc.get("updatedAt"),
    )


def delete_project(user_id: str, project_id: str) -> None:
    require_local_disk()
    proj = project_dir(user_id, project_id)
    if not proj.is_dir():
        raise HTTPException(status_code=404, detail="Project not found")
    shutil.rmtree(proj)
