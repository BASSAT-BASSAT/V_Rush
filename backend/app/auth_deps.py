"""Supabase JWT verification for protected API routes."""

from __future__ import annotations

import os

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import InvalidTokenError

security = HTTPBearer(auto_error=False)


def auth_disabled() -> bool:
    # Vercel/dashboard values may include trailing newlines — strip before compare.
    v = os.getenv("KERNELLAB_AUTH_DISABLED", "").strip().lower()
    return v in ("1", "true", "yes")


def jwt_secret() -> str | None:
    s = os.getenv("SUPABASE_JWT_SECRET", "").strip()
    return s or None


_jwks_clients: dict[str, jwt.PyJWKClient] = {}


def _verify_asymmetric(token: str) -> dict:
    """Supabase projects on the new signing keys (ES256/RS256) publish them at a JWKS URL."""
    base = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    if not base:
        raise HTTPException(
            status_code=503,
            detail="Server is not configured for authentication (missing SUPABASE_URL)",
        )
    url = f"{base}/auth/v1/.well-known/jwks.json"
    client = _jwks_clients.setdefault(url, jwt.PyJWKClient(url, cache_keys=True, lifespan=3600))
    try:
        key = client.get_signing_key_from_jwt(token)
        return jwt.decode(token, key.key, algorithms=["ES256", "RS256"], audience="authenticated")
    except (InvalidTokenError, jwt.PyJWKClientError) as e:
        raise HTTPException(status_code=401, detail="Invalid or expired token") from e


async def require_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> str:
    """Return authenticated user id (Supabase `sub`) or raise 401."""
    if auth_disabled():
        return os.getenv("KERNELLAB_TEST_USER_ID", "anonymous")

    if credentials is None or not credentials.credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")

    token = credentials.credentials
    try:
        alg = jwt.get_unverified_header(token).get("alg")
    except InvalidTokenError as e:
        raise HTTPException(status_code=401, detail="Invalid token") from e
    if alg in ("ES256", "RS256"):
        return _subject(_verify_asymmetric(token))

    secret = jwt_secret()
    if not secret:
        raise HTTPException(
            status_code=503,
            detail="Server is not configured for authentication (missing SUPABASE_JWT_SECRET)",
        )
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except InvalidTokenError:
        # Same Supabase HS256 token; some tokens omit or vary `aud` — still verify signature + `sub`.
        try:
            payload = jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                options={"verify_signature": True, "verify_aud": False},
            )
        except InvalidTokenError as e:
            raise HTTPException(
                status_code=401,
                detail=(
                    "Invalid or expired token. If you use login: set API SUPABASE_JWT_SECRET to the "
                    "same value as Supabase Project Settings → API → JWT Secret (Legacy JWT Secret). "
                    "For CV-only / no-login mode: set KERNELLAB_AUTH_DISABLED=1 on the API and redeploy."
                ),
            ) from e

    return _subject(payload)


def _subject(payload: dict) -> str:
    sub = payload.get("sub")
    if not sub or not isinstance(sub, str):
        raise HTTPException(status_code=401, detail="Invalid token payload")
    return sub
