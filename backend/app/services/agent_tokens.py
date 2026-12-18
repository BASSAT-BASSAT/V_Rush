"""Hashed, scoped personal agent tokens backed by Supabase REST."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import httpx
from fastapi import HTTPException

ALLOWED_SCOPES = frozenset(
    {"tools:read", "vision:run", "annotations:write", "exports:read"}
)
DEFAULT_DAILY_QUOTA = 1000
_memory_tokens: dict[str, dict[str, Any]] = {}


@dataclass(frozen=True)
class AgentPrincipal:
    user_id: str
    token_id: str
    scopes: frozenset[str]

    def require(self, scope: str) -> None:
        if scope not in self.scopes:
            raise HTTPException(status_code=403, detail=f"Agent token lacks scope: {scope}")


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


def _pepper() -> bytes:
    value = (
        os.getenv("AGENT_TOKEN_PEPPER", "").strip()
        or os.getenv("SUPABASE_JWT_SECRET", "").strip()
        or "v-rush-local-development-only"
    )
    return value.encode()


def hash_token(raw_token: str) -> str:
    return hmac.new(_pepper(), raw_token.encode(), hashlib.sha256).hexdigest()


def _public_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        key: row.get(key)
        for key in (
            "id",
            "name",
            "prefix",
            "scopes",
            "expires_at",
            "last_used_at",
            "revoked_at",
            "created_at",
        )
    }


async def create_token(
    user_id: str,
    name: str,
    scopes: list[str],
    expires_in_days: int | None,
) -> tuple[str, dict[str, Any]]:
    normalized = sorted(set(scopes))
    invalid = set(normalized) - ALLOWED_SCOPES
    if invalid or not normalized:
        raise HTTPException(status_code=422, detail=f"Invalid scopes: {sorted(invalid)}")
    prefix = secrets.token_hex(4)
    raw = f"vrush_pat_{prefix}_{secrets.token_urlsafe(32)}"
    now = datetime.now(UTC)
    expires_at = (
        (now + timedelta(days=expires_in_days)).isoformat()
        if expires_in_days is not None
        else None
    )
    row: dict[str, Any] = {
        "id": str(uuid4()),
        "user_id": user_id,
        "name": name.strip(),
        "prefix": prefix,
        "token_hash": hash_token(raw),
        "scopes": normalized,
        "expires_at": expires_at,
        "last_used_at": None,
        "revoked_at": None,
        "created_at": now.isoformat(),
    }
    config = _config()
    if config is None:
        if os.getenv("KERNELLAB_AUTH_DISABLED", "").lower() not in {"1", "true", "yes"}:
            raise HTTPException(status_code=503, detail="Agent token storage is not configured")
        _memory_tokens[row["token_hash"]] = row
    else:
        url, key = config
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                f"{url}/rest/v1/agent_tokens",
                headers={**_headers(key), "Prefer": "return=representation"},
                json=row,
            )
        if response.status_code >= 300:
            raise HTTPException(status_code=502, detail="Could not create agent token")
        row = response.json()[0]
    return raw, _public_row(row)


async def list_tokens(user_id: str) -> list[dict[str, Any]]:
    config = _config()
    if config is None:
        return [
            _public_row(row)
            for row in _memory_tokens.values()
            if row["user_id"] == user_id
        ]
    url, key = config
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            f"{url}/rest/v1/agent_tokens",
            headers=_headers(key),
            params={
                "user_id": f"eq.{user_id}",
                "select": "id,name,prefix,scopes,expires_at,last_used_at,revoked_at,created_at",
                "order": "created_at.desc",
            },
        )
    if response.status_code >= 300:
        raise HTTPException(status_code=502, detail="Could not list agent tokens")
    return response.json()


async def revoke_token(user_id: str, token_id: str) -> None:
    now = datetime.now(UTC).isoformat()
    config = _config()
    if config is None:
        for row in _memory_tokens.values():
            if row["id"] == token_id and row["user_id"] == user_id:
                row["revoked_at"] = now
                return
        raise HTTPException(status_code=404, detail="Agent token not found")
    url, key = config
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.patch(
            f"{url}/rest/v1/agent_tokens",
            headers={**_headers(key), "Prefer": "return=representation"},
            params={"id": f"eq.{token_id}", "user_id": f"eq.{user_id}"},
            json={"revoked_at": now},
        )
    if response.status_code >= 300 or not response.json():
        raise HTTPException(status_code=404, detail="Agent token not found")


async def _audit(
    principal: AgentPrincipal,
    action: str,
    scope: str,
    status: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    config = _config()
    if config is None:
        return
    url, key = config
    async with httpx.AsyncClient(timeout=5) as client:
        await client.post(
            f"{url}/rest/v1/agent_audit_logs",
            headers=_headers(key),
            json={
                "user_id": principal.user_id,
                "token_id": principal.token_id,
                "action": action,
                "scope": scope,
                "status": status,
                "metadata": metadata or {},
            },
        )


async def verify_token(
    raw_token: str,
    required_scope: str,
    *,
    action: str = "mcp_tool_call",
    consume_quota: bool = True,
) -> AgentPrincipal:
    if not raw_token.startswith("vrush_pat_"):
        raise HTTPException(status_code=401, detail="Invalid V-Rush agent token")
    digest = hash_token(raw_token)
    config = _config()
    if config is None:
        row = _memory_tokens.get(digest)
    else:
        url, key = config
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"{url}/rest/v1/agent_tokens",
                headers=_headers(key),
                params={"token_hash": f"eq.{digest}", "select": "*", "limit": "1"},
            )
        row = response.json()[0] if response.status_code < 300 and response.json() else None
    if not row or row.get("revoked_at"):
        raise HTTPException(status_code=401, detail="Invalid or revoked V-Rush agent token")
    expires_at = row.get("expires_at")
    expired = (
        expires_at
        and datetime.fromisoformat(expires_at.replace("Z", "+00:00")) <= datetime.now(UTC)
    )
    if expired:
        raise HTTPException(status_code=401, detail="V-Rush agent token has expired")
    principal = AgentPrincipal(
        user_id=str(row["user_id"]),
        token_id=str(row["id"]),
        scopes=frozenset(row.get("scopes") or []),
    )
    try:
        principal.require(required_scope)
    except HTTPException:
        await _audit(principal, action, required_scope, "denied")
        raise
    if config is not None:
        url, key = config
        async with httpx.AsyncClient(timeout=10) as client:
            if consume_quota:
                quota = await client.post(
                    f"{url}/rest/v1/rpc/consume_agent_quota",
                    headers=_headers(key),
                    json={
                        "p_user_id": principal.user_id,
                        "p_limit": int(os.getenv("AGENT_DAILY_QUOTA", DEFAULT_DAILY_QUOTA)),
                    },
                )
                if quota.status_code >= 300:
                    await _audit(principal, action, required_scope, "denied", {"reason": "quota"})
                    raise HTTPException(status_code=429, detail="Agent daily quota exceeded")
            await client.patch(
                f"{url}/rest/v1/agent_tokens",
                headers=_headers(key),
                params={"id": f"eq.{principal.token_id}"},
                json={"last_used_at": datetime.now(UTC).isoformat()},
            )
    await _audit(principal, action, required_scope, "allowed")
    return principal
