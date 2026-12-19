"""Rate limiter, result cache, step previews, and telemetry."""

from __future__ import annotations

import base64
import json

import cv2
import numpy as np
from app.main import app
from app.services.guardrails import (
    RateLimiter,
    ResultCache,
    limiter,
    pipeline_cache_key,
    process_cache,
)
from fastapi.testclient import TestClient

client = TestClient(app)


def test_rate_limiter_sliding_window() -> None:
    rl = RateLimiter({"x": 2}, window_seconds=10)
    assert rl.check("x", "u", now=0.0)[0]
    assert rl.check("x", "u", now=1.0)[0]
    allowed, _, retry = rl.check("x", "u", now=2.0)
    assert not allowed
    assert 7.9 < retry <= 8.0
    # Other subjects are independent; the window slides.
    assert rl.check("x", "other", now=2.0)[0]
    assert rl.check("x", "u", now=10.5)[0]


def test_rate_limiter_unknown_bucket_is_unlimited() -> None:
    rl = RateLimiter({})
    assert all(rl.check("nope", "u")[0] for _ in range(50))


def test_result_cache_evicts_by_bytes_and_count() -> None:
    cache = ResultCache(max_entries=2, max_bytes=100)
    cache.put("a", 1, 40)
    cache.put("b", 2, 40)
    assert cache.get("a") == 1  # a is now most recent
    cache.put("c", 3, 40)  # over 100 bytes → evict LRU (b)
    assert cache.get("b") is None
    assert cache.get("a") == 1 and cache.get("c") == 3
    cache.put("huge", 4, 1000)  # larger than the whole cache → ignored
    assert cache.get("huge") is None


def test_cache_key_depends_on_inputs() -> None:
    k1 = pipeline_cache_key(
        b"img",
        [{"op": "a", "params": {"x": 1, "y": 2}}],
        step_previews=False,
        filename="a.png",
        content_type="image/png",
    )
    k2 = pipeline_cache_key(
        b"img",
        [{"op": "a", "params": {"y": 2, "x": 1}}],
        step_previews=False,
        filename="b.png",
        content_type="image/png",
    )
    assert k1 == k2  # param order and basename do not matter
    assert k1 != pipeline_cache_key(
        b"img2",
        [{"op": "a", "params": {"x": 1, "y": 2}}],
        step_previews=False,
        filename="a.png",
        content_type="image/png",
    )
    assert k1 != pipeline_cache_key(
        b"img",
        [{"op": "a", "params": {"x": 1, "y": 2}}],
        step_previews=True,
        filename="a.png",
        content_type="image/png",
    )
    assert k1 != pipeline_cache_key(
        b"img",
        [{"op": "a", "params": {"x": 1, "y": 2}}],
        step_previews=False,
        filename="a.jpg",
        content_type="image/png",
    )


def _png() -> bytes:
    img = np.zeros((300, 400, 3), dtype=np.uint8)
    cv2.circle(img, (200, 150), 80, (255, 255, 255), -1)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def test_process_step_previews_and_cache() -> None:
    process_cache.clear()
    pipeline = json.dumps(
        [
            {"op": "gaussian_blur", "params": {"ksize": 5, "sigma": 1.0}},
            {"op": "canny", "params": {}},
        ]
    )
    payload = {"pipeline": pipeline, "step_previews": "true"}
    r1 = client.post("/api/process", files={"file": ("t.png", _png(), "image/png")}, data=payload)
    assert r1.status_code == 200, r1.text
    body = r1.json()
    assert r1.headers.get("x-vrush-cache") == "miss"
    assert body["cached"] is False
    assert len(body["step_diagnostics"]) == 2
    for diag in body["step_diagnostics"]:
        thumb = cv2.imdecode(
            np.frombuffer(base64.b64decode(diag["thumbnail_base64"]), np.uint8), cv2.IMREAD_COLOR
        )
        assert thumb is not None and max(thumb.shape[:2]) <= 160

    r2 = client.post("/api/process", files={"file": ("t.png", _png(), "image/png")}, data=payload)
    assert r2.status_code == 200
    assert r2.headers.get("x-vrush-cache") == "hit"
    assert r2.json()["cached"] is True
    assert r2.json()["image_base64"] == body["image_base64"]
    assert r2.headers.get("x-request-id")


def test_process_without_previews_has_no_thumbnails() -> None:
    pipeline = json.dumps([{"op": "invert", "params": {}}])
    r = client.post(
        "/api/process", files={"file": ("t.png", _png(), "image/png")}, data={"pipeline": pipeline}
    )
    assert r.status_code == 200
    assert all(d.get("thumbnail_base64") is None for d in r.json()["step_diagnostics"])


def test_process_rate_limited(monkeypatch) -> None:
    limiter.reset()
    monkeypatch.setitem(limiter._limits, "process", 2)
    pipeline = json.dumps([{"op": "invert", "params": {}}])
    codes = [
        client.post(
            "/api/process",
            files={"file": ("t.png", _png(), "image/png")},
            data={"pipeline": pipeline},
        ).status_code
        for _ in range(3)
    ]
    limiter.reset()
    assert codes == [200, 200, 429]


def test_client_error_telemetry_logs(capsys) -> None:
    r = client.post(
        "/api/telemetry/client-error", json={"message": "boom", "url": "/studio", "kind": "error"}
    )
    assert r.status_code == 204
    out = capsys.readouterr().out
    assert '"event": "client_error"' in out and "boom" in out


def test_client_error_rejects_oversized() -> None:
    r = client.post("/api/telemetry/client-error", json={"message": "x" * 5000})
    assert r.status_code == 422
