"""Management endpoints for V-Rush personal agent tokens."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field

from app.auth_deps import require_user
from app.services.agent_tokens import create_token, list_tokens, revoke_token

router = APIRouter(prefix="/agent-tokens", tags=["agent-tokens"])

AgentScope = Literal["tools:read", "vision:run", "annotations:write", "exports:read"]


class CreateAgentTokenIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    scopes: list[AgentScope] = Field(min_length=1)
    expires_in_days: int | None = Field(default=90, ge=1, le=365)


@router.get("")
async def get_agent_tokens(user_id: str = Depends(require_user)) -> dict:
    return {"tokens": await list_tokens(user_id)}


@router.post("", status_code=status.HTTP_201_CREATED)
async def post_agent_token(
    payload: CreateAgentTokenIn,
    user_id: str = Depends(require_user),
) -> dict:
    raw_token, token = await create_token(
        user_id,
        payload.name,
        list(payload.scopes),
        payload.expires_in_days,
    )
    return {"token": raw_token, "metadata": token}


@router.delete("/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent_token(
    token_id: str,
    user_id: str = Depends(require_user),
) -> None:
    await revoke_token(user_id, token_id)
