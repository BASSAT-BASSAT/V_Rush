"""Hosted Streamable HTTP MCP server."""

from __future__ import annotations

import os

from mcp.server.auth.settings import AuthSettings
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings

from app.mcp.auth import VRushTokenVerifier
from app.mcp.tools import register_tools


def _csv_env(name: str, defaults: list[str]) -> list[str]:
    raw = os.getenv(name, "").strip()
    return [value.strip() for value in raw.split(",") if value.strip()] if raw else defaults


public_api_url = os.getenv("PUBLIC_API_URL", "http://localhost:8000").strip().rstrip("/")
hosted_mcp = FastMCP(
    "V-Rush",
    instructions=(
        "Annotate images and video frames with boxes, masks, captions, and identities. "
        "Use private vrush:// asset handles; never provide remote URLs."
    ),
    token_verifier=VRushTokenVerifier(),
    auth=AuthSettings(
        issuer_url=public_api_url,
        resource_server_url=f"{public_api_url}/api/mcp",
        required_scopes=["tools:read"],
        validate_token_resource=False,
    ),
    streamable_http_path="/",
    stateless_http=True,
    json_response=True,
    max_request_body_size=4 * 1024 * 1024,
    transport_security=TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=_csv_env(
            "MCP_ALLOWED_HOSTS",
            ["localhost:*", "127.0.0.1:*", "testserver", "v-rush.vercel.app"],
        ),
        allowed_origins=_csv_env(
            "MCP_ALLOWED_ORIGINS",
            ["https://v-rush.vercel.app", "http://localhost:*"],
        ),
    ),
)
register_tools(hosted_mcp, stdio=False)
hosted_mcp_app = hosted_mcp.streamable_http_app()
