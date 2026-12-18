"""Durable user-scoped annotation project storage shared by MCP tools."""

from __future__ import annotations

import os
from datetime import UTC, datetime
from typing import Any

import httpx
from app.schemas import AnnotationProjectPayload
from fastapi import HTTPException

_memory_projects: dict[tuple[str, str], dict[str, Any]] = {}


def _config() -> tuple[str, str] | None:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    return (url, key) if url and key else None


def _headers(key: str) -> dict[str, str]:
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }


async def put_project(user_id: str, raw_project: dict[str, Any]) -> dict[str, Any]:
    project = AnnotationProjectPayload.model_validate(raw_project)
    if project.schemaVersion != 2:
        raise HTTPException(
            status_code=422,
            detail="MCP annotation projects require schemaVersion 2",
        )
    document = project.model_dump()
    document["updatedAt"] = datetime.now(UTC).isoformat()
    config = _config()
    if config is None:
        _memory_projects[(user_id, project.id)] = document
        return document
    url, key = config
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            f"{url}/rest/v1/agent_annotation_projects",
            headers={**_headers(key), "Prefer": "resolution=merge-duplicates,return=minimal"},
            params={"on_conflict": "user_id,id"},
            json={
                "id": project.id,
                "user_id": user_id,
                "project": document,
                "updated_at": document["updatedAt"],
            },
        )
    if response.status_code >= 300:
        raise HTTPException(status_code=502, detail="Could not save annotation project")
    return document


async def get_project(user_id: str, project_id: str) -> dict[str, Any]:
    config = _config()
    if config is None:
        project = _memory_projects.get((user_id, project_id))
        if project is None:
            raise HTTPException(status_code=404, detail="Annotation project not found")
        return project
    url, key = config
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            f"{url}/rest/v1/agent_annotation_projects",
            headers=_headers(key),
            params={
                "user_id": f"eq.{user_id}",
                "id": f"eq.{project_id}",
                "select": "project",
                "limit": "1",
            },
        )
    rows = response.json() if response.status_code < 300 else []
    if not rows:
        raise HTTPException(status_code=404, detail="Annotation project not found")
    return AnnotationProjectPayload.model_validate(rows[0]["project"]).model_dump()


def export_project_document(project: dict[str, Any]) -> dict[str, Any]:
    validated = AnnotationProjectPayload.model_validate(project)
    return {
        "format": "vrush-annotation-v2",
        "schemaVersion": 2,
        "project": validated.model_dump(),
        "classNames": sorted(
            {
                item.className.lower()
                for frame in validated.frames
                for item in [*frame.boxes, *frame.segmentations]
            }
        ),
    }
