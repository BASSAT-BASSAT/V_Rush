from __future__ import annotations

import asyncio

import pytest
from app.services.agent_tokens import create_token, hash_token, revoke_token, verify_token
from fastapi import HTTPException


def test_agent_token_is_hashed_scoped_and_revocable(monkeypatch: pytest.MonkeyPatch) -> None:
    asyncio.run(_exercise_token_lifecycle(monkeypatch))


async def _exercise_token_lifecycle(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("KERNELLAB_AUTH_DISABLED", "1")
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    raw, metadata = await create_token(
        "user-a",
        "test",
        ["tools:read", "vision:run"],
        30,
    )
    assert raw.startswith(f"vrush_pat_{metadata['prefix']}_")
    assert raw != hash_token(raw)

    principal = await verify_token(raw, "tools:read")
    assert principal.user_id == "user-a"
    with pytest.raises(HTTPException) as denied:
        await verify_token(raw, "annotations:write")
    assert denied.value.status_code == 403

    await revoke_token("user-a", metadata["id"])
    with pytest.raises(HTTPException) as revoked:
        await verify_token(raw, "tools:read")
    assert revoked.value.status_code == 401
