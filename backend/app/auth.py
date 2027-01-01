from dataclasses import dataclass
from functools import lru_cache

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientConnectionError, PyJWKClientError

from .config import get_settings

bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str | None


def get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> CurrentUser:
    settings = get_settings()
    if credentials is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Jeton d'authentification requis")
    try:
        payload = decode_supabase_token(credentials.credentials, settings.supabase_url, settings.supabase_jwt_secret)
        user_id = payload.get("sub")
        if not user_id:
            raise ValueError("sub manquant")
        return CurrentUser(id=str(user_id), email=payload.get("email"))
    except PyJWKClientConnectionError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service de vérification d'authentification temporairement indisponible",
        ) from exc
    except (jwt.PyJWTError, PyJWKClientError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Jeton invalide ou expiré") from exc


@lru_cache(maxsize=4)
def get_jwks_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True, lifespan=300)


def decode_supabase_token(token: str, supabase_url: str, legacy_secret: str) -> dict:
    """Verify modern Supabase signing keys (ES256/RS256 via JWKS), then fall back to legacy HS256."""
    modern_error: Exception | None = None
    connection_error: PyJWKClientConnectionError | None = None
    if supabase_url:
        base_url = supabase_url.rstrip("/")
        jwks_url = f"{base_url}/auth/v1/.well-known/jwks.json"
        issuer = f"{base_url}/auth/v1"
        try:
            signing_key = get_jwks_client(jwks_url).get_signing_key_from_jwt(token)
            return jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                audience="authenticated",
                issuer=issuer,
            )
        except PyJWKClientConnectionError as exc:
            connection_error = exc
        except (jwt.PyJWTError, PyJWKClientError) as exc:
            modern_error = exc

    if legacy_secret:
        try:
            return jwt.decode(
                token,
                legacy_secret,
                algorithms=["HS256"],
                audience="authenticated",
            )
        except jwt.PyJWTError as exc:
            modern_error = exc

    if connection_error is not None and modern_error is None:
        raise connection_error
    if modern_error is not None:
        raise modern_error
    raise jwt.InvalidTokenError("Aucune configuration de vérification JWT disponible")
