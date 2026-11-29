"""Check a Google sign-in credential (an ID token from Google Identity Services).

The browser gets a signed ID token from Google and sends it to us. We check its RS256
signature against Google's published keys, the audience (our client id), the issuer and the
expiry. Only then do we trust the Google account id, email and name inside it.
"""

from dataclasses import dataclass
from typing import Protocol

import jwt

from app.services.errors import InvalidCredentialsError

GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
_FAILED = "Google sign-in didn't work. Please try again."


@dataclass(frozen=True)
class GoogleIdentity:
    """The verified facts we use from a Google ID token."""

    sub: str
    email: str | None
    email_verified: bool
    name: str


class GoogleVerifier(Protocol):
    def verify(self, credential: str) -> GoogleIdentity: ...


class GoogleTokenVerifier:
    """Verifies Google ID tokens for one OAuth client id. Google's keys are cached."""

    def __init__(self, client_id: str) -> None:
        self.client_id = client_id
        self._keys = jwt.PyJWKClient(GOOGLE_CERTS_URL, cache_keys=True, lifespan=3600)

    def verify(self, credential: str) -> GoogleIdentity:
        """Return the identity in a valid token, or raise InvalidCredentialsError."""
        try:
            key = self._keys.get_signing_key_from_jwt(credential)
            claims = jwt.decode(
                credential,
                key.key,
                algorithms=["RS256"],
                audience=self.client_id,
                issuer=GOOGLE_ISSUERS,
                options={"require": ["exp", "iat", "sub", "aud", "iss"]},
            )
        except (jwt.PyJWTError, ValueError) as exc:
            raise InvalidCredentialsError(_FAILED) from exc
        return identity_from_claims(claims)


def identity_from_claims(claims: dict[str, object]) -> GoogleIdentity:
    """Pick the fields we need out of verified token claims."""
    sub = str(claims.get("sub") or "")
    if not sub:
        raise InvalidCredentialsError(_FAILED)
    email = claims.get("email")
    return GoogleIdentity(
        sub=sub,
        email=str(email).strip().lower() if email else None,
        email_verified=claims.get("email_verified") is True,
        name=str(claims.get("name") or "").strip(),
    )
