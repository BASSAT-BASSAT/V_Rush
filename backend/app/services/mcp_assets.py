"""Private, user-scoped MCP media handles with strict image validation."""

from __future__ import annotations

import base64
import binascii
import hashlib
import os
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
from app.config import settings
from app.processing.io_image import ImageDecodeError, decode_image_bytes
from fastapi import HTTPException

MAX_ASSET_BYTES = min(settings.max_image_bytes, 20 * 1024 * 1024)
ASSET_TTL_HOURS = 24
ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
_LOCAL_ROOT = Path(
    os.getenv("MCP_ASSET_DIR", Path(tempfile.gettempdir()) / "vrush-mcp-assets")
).resolve()
_local_metadata: dict[str, dict[str, Any]] = {}


def _supabase() -> tuple[str, str] | None:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    return (url, key) if url and key else None


def _headers(key: str) -> dict[str, str]:
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def _ensure_local_storage_allowed() -> None:
    allowed = (
        os.getenv("KERNELLAB_AUTH_DISABLED", "").strip().lower() in {"1", "true", "yes"}
        or os.getenv("VRUSH_MCP_LOCAL_STORAGE", "").strip().lower() in {"1", "true", "yes"}
    )
    if not allowed:
        raise HTTPException(
            status_code=503,
            detail="Durable MCP asset storage is not configured",
        )


def _validate(data: bytes, mime_type: str) -> tuple[int, int]:
    if mime_type not in ALLOWED_MIME:
        raise HTTPException(status_code=415, detail="Only JPEG, PNG, and WebP assets are allowed")
    if not data or len(data) > MAX_ASSET_BYTES:
        raise HTTPException(status_code=413, detail=f"Asset must be 1-{MAX_ASSET_BYTES} bytes")
    try:
        decoded = decode_image_bytes(
            data,
            max_bytes=MAX_ASSET_BYTES,
            max_dimension=settings.max_image_dimension,
        )
    except ImageDecodeError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    height, width = decoded.bgr.shape[:2]
    return width, height


def decode_base64_asset(encoded: str) -> bytes:
    if len(encoded) > ((MAX_ASSET_BYTES + 2) // 3) * 4 + 16:
        raise HTTPException(status_code=413, detail="Base64 asset exceeds the upload limit")
    try:
        return base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(status_code=400, detail="Invalid base64 asset") from error


async def store_asset(user_id: str, data: bytes, mime_type: str) -> dict[str, Any]:
    await cleanup_expired_assets(user_id)
    width, height = _validate(data, mime_type)
    asset_id = str(uuid4())
    extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[mime_type]
    storage_path = f"{user_id}/{asset_id}.{extension}"
    expires_at = datetime.now(UTC) + timedelta(hours=ASSET_TTL_HOURS)
    row = {
        "id": asset_id,
        "user_id": user_id,
        "storage_path": storage_path,
        "mime_type": mime_type,
        "byte_size": len(data),
        "width": width,
        "height": height,
        "sha256": hashlib.sha256(data).hexdigest(),
        "expires_at": expires_at.isoformat(),
    }
    config = _supabase()
    if config is None:
        _ensure_local_storage_allowed()
        _LOCAL_ROOT.mkdir(parents=True, exist_ok=True)
        path = (_LOCAL_ROOT / storage_path).resolve()
        if _LOCAL_ROOT not in path.parents:
            raise HTTPException(status_code=400, detail="Invalid asset path")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        _local_metadata[asset_id] = {**row, "local_path": str(path)}
    else:
        url, key = config
        async with httpx.AsyncClient(timeout=20) as client:
            upload = await client.post(
                f"{url}/storage/v1/object/mcp-assets/{storage_path}",
                headers={**_headers(key), "Content-Type": mime_type, "x-upsert": "false"},
                content=data,
            )
            if upload.status_code >= 300:
                raise HTTPException(status_code=502, detail="Could not store MCP asset")
            metadata = await client.post(
                f"{url}/rest/v1/mcp_assets",
                headers={
                    **_headers(key),
                    "Content-Type": "application/json",
                    "Prefer": "return=minimal",
                },
                json=row,
            )
            if metadata.status_code >= 300:
                await client.delete(
                    f"{url}/storage/v1/object/mcp-assets/{storage_path}",
                    headers=_headers(key),
                )
                raise HTTPException(status_code=502, detail="Could not register MCP asset")
    return {
        "uri": f"vrush://assets/{asset_id}",
        "mime_type": mime_type,
        "byte_size": len(data),
        "width": width,
        "height": height,
        "expires_at": expires_at.isoformat(),
        "sha256": row["sha256"],
    }


def _asset_id(uri: str) -> str:
    prefix = "vrush://assets/"
    if not uri.startswith(prefix):
        raise HTTPException(
            status_code=400,
            detail="Use a vrush://assets/{id} handle; remote URLs are never accepted",
        )
    value = uri[len(prefix):]
    if not value or "/" in value or ".." in value:
        raise HTTPException(status_code=400, detail="Invalid V-Rush asset handle")
    return value


async def load_asset(user_id: str, uri: str) -> tuple[bytes, dict[str, Any]]:
    asset_id = _asset_id(uri)
    config = _supabase()
    if config is None:
        _ensure_local_storage_allowed()
        row = _local_metadata.get(asset_id)
        if not row or row["user_id"] != user_id:
            raise HTTPException(status_code=404, detail="Asset not found")
        if datetime.fromisoformat(row["expires_at"]) <= datetime.now(UTC):
            raise HTTPException(status_code=410, detail="Asset expired")
        return Path(row["local_path"]).read_bytes(), row
    url, key = config
    async with httpx.AsyncClient(timeout=20) as client:
        metadata = await client.get(
            f"{url}/rest/v1/mcp_assets",
            headers=_headers(key),
            params={
                "id": f"eq.{asset_id}",
                "user_id": f"eq.{user_id}",
                "select": "*",
                "limit": "1",
            },
        )
        rows = metadata.json() if metadata.status_code < 300 else []
        if not rows:
            raise HTTPException(status_code=404, detail="Asset not found")
        row = rows[0]
        if datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00")) <= datetime.now(UTC):
            raise HTTPException(status_code=410, detail="Asset expired")
        download = await client.get(
            f"{url}/storage/v1/object/authenticated/mcp-assets/{row['storage_path']}",
            headers=_headers(key),
        )
    if download.status_code >= 300:
        raise HTTPException(status_code=502, detail="Could not load MCP asset")
    _validate(download.content, row["mime_type"])
    return download.content, row


async def ingest_local_path(user_id: str, path_value: str, mime_type: str) -> dict[str, Any]:
    roots = [
        Path(value).expanduser().resolve()
        for value in os.getenv("VRUSH_MCP_ALLOWED_ROOTS", "").split(os.pathsep)
        if value.strip()
    ]
    if not roots:
        raise HTTPException(status_code=403, detail="No local MCP asset roots are configured")
    path = Path(path_value).expanduser().resolve()
    if not any(root == path or root in path.parents for root in roots):
        raise HTTPException(
            status_code=403,
            detail="Local path is outside configured allowlist roots",
        )
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Local asset not found")
    return await store_asset(user_id, path.read_bytes(), mime_type)


async def cleanup_expired_assets(user_id: str | None = None) -> int:
    now = datetime.now(UTC)
    config = _supabase()
    if config is None:
        expired = [
            asset_id
            for asset_id, row in _local_metadata.items()
            if datetime.fromisoformat(row["expires_at"]) <= now
            and (user_id is None or row["user_id"] == user_id)
        ]
        for asset_id in expired:
            row = _local_metadata.pop(asset_id)
            Path(row["local_path"]).unlink(missing_ok=True)
        return len(expired)
    url, key = config
    params = {"expires_at": f"lt.{now.isoformat()}", "select": "id,storage_path"}
    if user_id:
        params["user_id"] = f"eq.{user_id}"
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.get(
            f"{url}/rest/v1/mcp_assets",
            headers=_headers(key),
            params=params,
        )
        rows = response.json() if response.status_code < 300 else []
        for row in rows:
            await client.delete(
                f"{url}/storage/v1/object/mcp-assets/{row['storage_path']}",
                headers=_headers(key),
            )
        if rows:
            ids = ",".join(row["id"] for row in rows)
            await client.delete(
                f"{url}/rest/v1/mcp_assets",
                headers=_headers(key),
                params={"id": f"in.({ids})"},
            )
    return len(rows)
