"""MCP bearer-token adapter for V-Rush personal agent tokens."""

from __future__ import annotations

import os

from mcp.server.auth.provider import AccessToken

from app.services.agent_tokens import verify_token


class VRushTokenVerifier:
    async def verify_token(self, token: str) -> AccessToken | None:
        try:
            principal = await verify_token(
                token,
                "tools:read",
                action="mcp_transport",
                consume_quota=True,
            )
        except Exception:  # MCP auth middleware expects None for denied credentials.
            return None
        return AccessToken(
            token=token,
            client_id=f"vrush-token-{principal.token_id}",
            subject=principal.user_id,
            scopes=sorted(principal.scopes),
            resource=(
                f"{os.getenv('PUBLIC_API_URL', 'http://localhost:8000').strip().rstrip('/')}"
                "/api/mcp"
            ),
            claims={
                "user_id": principal.user_id,
                "token_id": principal.token_id,
            },
        )
