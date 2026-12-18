"""Run V-Rush MCP over local stdio."""

from __future__ import annotations

import asyncio

from mcp.server.fastmcp import FastMCP

from app.mcp.tools import register_tools

stdio_mcp = FastMCP(
    "V-Rush local",
    instructions=(
        "Local V-Rush MCP. Set VRUSH_AGENT_TOKEN and optionally "
        "VRUSH_MCP_ALLOWED_ROOTS before starting."
    ),
)
register_tools(stdio_mcp, stdio=True)


def main() -> None:
    asyncio.run(stdio_mcp.run_stdio_async())


if __name__ == "__main__":
    main()
