"""Local development settings."""

import os

from .base import *  # noqa: F403

DEBUG = True

# Local Compose PostgreSQL does not enable TLS.
if DATABASES["default"]["HOST"] in {"localhost", "127.0.0.1", "::1"}:
    DATABASES["default"]["OPTIONS"]["sslmode"] = "disable"

# The frontend and API use different ports in local development. CORS must
# allow both common loopback spellings because browsers treat their origins
# as distinct, and credentialed requests require an exact origin match.
_local_origins = [
	*parse_origins(os.environ.get(
		"CORS_ALLOWED_ORIGINS",
		"http://localhost:3000,http://127.0.0.1:3000",
	)),
	*parse_origins(os.environ.get(
		"CSRF_TRUSTED_ORIGINS",
		"http://localhost:3000,http://127.0.0.1:3000",
	)),
]
CORS_ALLOWED_ORIGINS = list(dict.fromkeys([*CORS_ALLOWED_ORIGINS, *_local_origins]))
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys([*CSRF_TRUSTED_ORIGINS, *_local_origins]))
