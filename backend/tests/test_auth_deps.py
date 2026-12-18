"""require_user accepts Supabase ES256 tokens (new signing keys) via JWKS, and rejects forged ones."""

import asyncio
import json
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from app import auth_deps


def _jwk(private_key, kid: str) -> dict:
    pub = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(private_key.public_key()))
    return {**pub, "kid": kid, "alg": "ES256", "use": "sig"}


def _token(private_key, kid: str, sub: str = "user-123") -> str:
    claims = {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 600}
    return jwt.encode(claims, private_key, algorithm="ES256", headers={"kid": kid})


@pytest.fixture
def jwks(monkeypatch):
    key = ec.generate_private_key(ec.SECP256R1())
    monkeypatch.delenv("KERNELLAB_AUTH_DISABLED", raising=False)
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(auth_deps, "_jwks_clients", {})
    monkeypatch.setattr(jwt.PyJWKClient, "fetch_data", lambda self: {"keys": [_jwk(key, "k1")]})
    return key


def _call(token: str) -> str:
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    return asyncio.run(auth_deps.require_user(creds))


def test_es256_token_is_accepted(jwks):
    assert _call(_token(jwks, "k1")) == "user-123"


def test_es256_token_signed_by_another_key_is_rejected(jwks):
    forged = ec.generate_private_key(ec.SECP256R1())
    with pytest.raises(HTTPException) as exc:
        _call(_token(forged, "k1"))
    assert exc.value.status_code == 401
