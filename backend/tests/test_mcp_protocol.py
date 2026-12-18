from __future__ import annotations

import asyncio
import os
import sys

from app.main import app
from app.services.agent_tokens import create_token
from fastapi.testclient import TestClient
from mcp.client.stdio import StdioServerParameters, stdio_client

from mcp import ClientSession


def test_streamable_http_lists_tools(monkeypatch) -> None:
    monkeypatch.setenv("KERNELLAB_AUTH_DISABLED", "1")
    raw, _ = asyncio.run(
        create_token(
            "00000000-0000-0000-0000-000000000001",
            "http-test",
            ["tools:read"],
            1,
        )
    )
    headers = {
        "Authorization": f"Bearer {raw}",
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    }
    # The advertised URL has no trailing slash; it must answer in place, not redirect.
    with TestClient(app) as client:  # one client: the MCP session manager can only start once
        for path in ("/api/mcp/", "/api/mcp"):
            response = client.post(
                path,
                headers=headers,
                json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
                follow_redirects=False,
            )
            assert response.status_code == 200, path
            names = {tool["name"] for tool in response.json()["result"]["tools"]}
            assert {"run_pipeline", "segment_image", "create_annotation_project"} <= names


def test_stdio_lists_same_tools(monkeypatch) -> None:
    monkeypatch.setenv("KERNELLAB_AUTH_DISABLED", "1")

    async def run() -> set[str]:
        env = dict(os.environ)
        params = StdioServerParameters(
            command=sys.executable,
            args=["-m", "app.mcp.stdio"],
            cwd=os.getcwd(),
            env=env,
        )
        async with stdio_client(params) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                tools = await session.list_tools()
                return {tool.name for tool in tools.tools}

    names = asyncio.run(run())
    assert {"run_pipeline", "segment_image", "create_annotation_project"} <= names
