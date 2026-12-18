"""Shared MCP tool registrations for hosted HTTP and local stdio servers."""

from __future__ import annotations

import base64
import os
import time
from typing import Any

import cv2
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.fastmcp import FastMCP

from app.config import settings
from app.cv_ops.matchers import (
    detect_and_describe,
    draw_matches,
    estimate_homography,
    match_descriptors,
)
from app.cv_ops.registry import list_ops_public
from app.processing.io_image import decode_image_bytes
from app.schemas import MatchOptions
from app.services.agent_tokens import verify_token
from app.services.annotation_projects import (
    export_project_document,
    get_project,
    put_project,
)
from app.services.mcp_assets import (
    decode_base64_asset,
    ingest_local_path,
    load_asset,
    store_asset,
)
from app.services.vision import run_pipeline_bytes


async def _principal(required_scope: str, stdio: bool) -> str:
    if stdio:
        raw = os.getenv("VRUSH_AGENT_TOKEN", "").strip()
        if not raw and os.getenv("KERNELLAB_AUTH_DISABLED", "").lower() in {"1", "true", "yes"}:
            return os.getenv("KERNELLAB_TEST_USER_ID", "local-stdio")
        principal = await verify_token(
            raw,
            required_scope,
            action="mcp_stdio_tool",
            consume_quota=True,
        )
        return principal.user_id
    access = get_access_token()
    if access is None or required_scope not in access.scopes:
        raise PermissionError(f"MCP token lacks scope: {required_scope}")
    user_id = access.subject or (access.claims or {}).get("user_id")
    if not user_id:
        raise PermissionError("MCP token has no user identity")
    return str(user_id)


async def _output_asset(user_id: str, encoded: str, mime: str) -> dict[str, Any]:
    return await store_asset(user_id, base64.b64decode(encoded), mime)


def register_tools(server: FastMCP, *, stdio: bool) -> None:
    @server.resource(
        "vrush://assets/{asset_id}",
        name="V-Rush private asset",
        description=(
            "Metadata for a private user-scoped media handle. "
            "Binary pixels stay out of the resource payload; use vision tools with the URI."
        ),
        mime_type="application/json",
    )
    async def asset_metadata(asset_id: str) -> dict[str, Any]:
        user_id = await _principal("tools:read", stdio)
        _, metadata = await load_asset(user_id, f"vrush://assets/{asset_id}")
        return {
            "uri": f"vrush://assets/{asset_id}",
            "mime_type": metadata.get("mime_type"),
            "byte_size": metadata.get("byte_size"),
            "width": metadata.get("width"),
            "height": metadata.get("height"),
            "sha256": metadata.get("sha256"),
            "expires_at": metadata.get("expires_at"),
            "payloadPolicy": "metadata-only",
        }

    @server.tool(
        name="vrush_capabilities",
        description="List V-Rush vision, annotation, export, and media-handle capabilities.",
    )
    async def capabilities() -> dict[str, Any]:
        await _principal("tools:read", stdio)
        operations = list_ops_public()
        return {
            "schema": "vrush-mcp-capabilities-v1",
            "annotationSchema": 2,
            "operations": [item["id"] for item in operations],
            "tools": [
                "upload_asset",
                "ingest_local_asset",
                "run_pipeline",
                "match_images",
                "detect_boxes",
                "segment_image",
                "create_annotation_project",
                "get_annotation_project",
                "update_annotation_project",
                "export_annotation_project",
            ],
            "resources": ["vrush://assets/{id}"],
            "mediaPolicy": {
                "remoteUrlsAccepted": False,
                "assetUriScheme": "vrush://assets/{id}",
                "maxBytes": settings.max_image_bytes,
                "ttlHours": 24,
            },
        }

    @server.tool(
        name="upload_asset",
        description=(
            "Upload a capped base64 JPEG, PNG, or WebP and receive a private "
            "V-Rush asset URI."
        ),
    )
    async def upload_asset(image_base64: str, mime_type: str) -> dict[str, Any]:
        user_id = await _principal("vision:run", stdio)
        return await store_asset(user_id, decode_base64_asset(image_base64), mime_type)

    @server.tool(
        name="ingest_local_asset",
        description=(
            "Local stdio only: ingest an image path under VRUSH_MCP_ALLOWED_ROOTS. "
            "Hosted clients must use upload_asset."
        ),
    )
    async def ingest_local_asset(path: str, mime_type: str) -> dict[str, Any]:
        if not stdio:
            raise PermissionError("Local paths are disabled on hosted MCP")
        user_id = await _principal("vision:run", stdio)
        return await ingest_local_path(user_id, path, mime_type)

    @server.tool(
        name="run_pipeline",
        description="Run a validated V-Rush CV pipeline against a private asset URI.",
    )
    async def run_pipeline(asset_uri: str, pipeline: list[dict[str, Any]]) -> dict[str, Any]:
        user_id = await _principal("vision:run", stdio)
        data, metadata = await load_asset(user_id, asset_uri)
        result = run_pipeline_bytes(
            data,
            pipeline,
            filename="asset.png",
            content_type=metadata["mime_type"],
        )
        output = await _output_asset(user_id, result.image_base64, result.mime)
        mask = (
            await _output_asset(user_id, result.sam_mask_png_base64, "image/png")
            if result.sam_mask_png_base64
            else None
        )
        response = result.model_dump(
            exclude={"image_base64", "sam_mask_png_base64", "sam_subject_png_base64"}
        )
        response["output_asset"] = output
        response["mask_asset"] = mask
        return response

    @server.tool(
        name="detect_boxes",
        description="Detect objects with YOLO26 and return pixel bounding boxes.",
    )
    async def detect_boxes(
        asset_uri: str,
        confidence: float = 0.25,
        max_detections: int = 100,
        classes: list[str] | None = None,
    ) -> dict[str, Any]:
        user_id = await _principal("vision:run", stdio)
        data, metadata = await load_asset(user_id, asset_uri)
        result = run_pipeline_bytes(
            data,
            [{
                "op": "yolo26_detect",
                "params": {
                    "conf": confidence,
                    "max_det": max_detections,
                    "classes": classes or [],
                },
            }],
            filename="asset.png",
            content_type=metadata["mime_type"],
        )
        return {
            "width": result.width,
            "height": result.height,
            "detections": [item.model_dump() for item in result.detections],
            "warnings": result.warnings,
        }

    @server.tool(
        name="segment_image",
        description="Create a MobileSAM binary mask from a point or normalized box prompt.",
    )
    async def segment_image(
        asset_uri: str,
        prompt_type: str = "point",
        point_x_frac: float = 0.5,
        point_y_frac: float = 0.5,
        box_x1_frac: float = 0.2,
        box_y1_frac: float = 0.2,
        box_x2_frac: float = 0.8,
        box_y2_frac: float = 0.8,
    ) -> dict[str, Any]:
        user_id = await _principal("vision:run", stdio)
        data, metadata = await load_asset(user_id, asset_uri)
        result = run_pipeline_bytes(
            data,
            [{
                "op": "mobile_sam",
                "params": {
                    "prompt_type": prompt_type,
                    "output": "mask",
                    "point_x_frac": point_x_frac,
                    "point_y_frac": point_y_frac,
                    "box_x1_frac": box_x1_frac,
                    "box_y1_frac": box_y1_frac,
                    "box_x2_frac": box_x2_frac,
                    "box_y2_frac": box_y2_frac,
                },
            }],
            filename="asset.png",
            content_type=metadata["mime_type"],
        )
        if not result.sam_mask_png_base64:
            raise RuntimeError("MobileSAM returned no mask")
        return {
            "mask_asset": await _output_asset(
                user_id, result.sam_mask_png_base64, "image/png"
            ),
            "width": result.width,
            "height": result.height,
            "warnings": result.warnings,
        }

    @server.tool(
        name="match_images",
        description="Match local features between two private image assets.",
    )
    async def match_images(
        asset_a_uri: str,
        asset_b_uri: str,
        algorithm: str = "sift",
        matcher: str = "bf",
        ratio: float = 0.75,
    ) -> dict[str, Any]:
        user_id = await _principal("vision:run", stdio)
        bytes_a, _ = await load_asset(user_id, asset_a_uri)
        bytes_b, _ = await load_asset(user_id, asset_b_uri)
        image_a = decode_image_bytes(
            bytes_a,
            max_bytes=settings.max_image_bytes,
            max_dimension=settings.max_image_dimension,
        ).bgr
        image_b = decode_image_bytes(
            bytes_b,
            max_bytes=settings.max_image_bytes,
            max_dimension=settings.max_image_dimension,
        ).bgr
        options = MatchOptions(algo=algorithm, matcher=matcher, ratio=ratio)
        started = time.perf_counter()
        features_a = detect_and_describe(
            image_a, options.algo, max_features=options.max_features
        )
        features_b = detect_and_describe(
            image_b, options.algo, max_features=options.max_features
        )
        matches = match_descriptors(
            features_a.descriptors,
            features_b.descriptors,
            matcher=options.matcher,
            algo=options.algo,
            use_ratio_test=options.use_ratio_test,
            ratio=options.ratio,
        )
        homography = None
        inlier_mask = None
        inliers = 0
        if options.estimate_homography and len(matches.good) >= 4:
            estimate = estimate_homography(
                matches.good,
                features_a.keypoints,
                features_b.keypoints,
                ransac_thresh=options.ransac_thresh,
            )
            if estimate.H is not None:
                homography = estimate.H.tolist()
                inlier_mask = estimate.inlier_mask
                inliers = estimate.inliers
        preview = draw_matches(
            image_a,
            features_a.keypoints,
            image_b,
            features_b.keypoints,
            matches.good,
            inlier_mask=inlier_mask,
            top_n=options.top_n,
        )
        ok, buffer = cv2.imencode(".png", preview)
        if not ok:
            raise RuntimeError("Could not encode match preview")
        return {
            "preview_asset": await store_asset(user_id, buffer.tobytes(), "image/png"),
            "homography": homography,
            "stats": {
                "keypoints_a": len(features_a.keypoints),
                "keypoints_b": len(features_b.keypoints),
                "raw_matches": matches.raw_count,
                "good_matches": len(matches.good),
                "inliers": inliers,
                "elapsed_ms": round((time.perf_counter() - started) * 1000, 2),
            },
        }

    @server.tool(name="create_annotation_project")
    async def create_annotation_project(project: dict[str, Any]) -> dict[str, Any]:
        user_id = await _principal("annotations:write", stdio)
        return await put_project(user_id, project)

    @server.tool(name="update_annotation_project")
    async def update_annotation_project(project: dict[str, Any]) -> dict[str, Any]:
        user_id = await _principal("annotations:write", stdio)
        await get_project(user_id, str(project.get("id", "")))
        return await put_project(user_id, project)

    @server.tool(name="get_annotation_project")
    async def get_annotation_project(project_id: str) -> dict[str, Any]:
        user_id = await _principal("tools:read", stdio)
        return await get_project(user_id, project_id)

    @server.tool(name="export_annotation_project")
    async def export_annotation_project(project_id: str) -> dict[str, Any]:
        user_id = await _principal("exports:read", stdio)
        return export_project_document(await get_project(user_id, project_id))
