from __future__ import annotations

import asyncio

import cv2
import numpy as np
import pytest
from app.services.mcp_assets import load_asset, store_asset
from fastapi import HTTPException


def _png() -> bytes:
    ok, encoded = cv2.imencode(".png", np.zeros((12, 16, 3), dtype=np.uint8))
    assert ok
    return encoded.tobytes()


def test_asset_handles_are_user_scoped_and_reject_urls(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.setenv("KERNELLAB_AUTH_DISABLED", "1")

    async def run() -> None:
        metadata = await store_asset("user-a", _png(), "image/png")
        data, row = await load_asset("user-a", metadata["uri"])
        assert data == _png()
        assert row["width"] == 16

        with pytest.raises(HTTPException) as cross_user:
            await load_asset("user-b", metadata["uri"])
        assert cross_user.value.status_code == 404

        with pytest.raises(HTTPException) as remote_url:
            await load_asset("user-a", "https://169.254.169.254/latest/meta-data")
        assert remote_url.value.status_code == 400

        with pytest.raises(HTTPException) as file_url:
            await load_asset("user-a", "file:///etc/passwd")
        assert file_url.value.status_code == 400

    asyncio.run(run())

